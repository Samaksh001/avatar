import { openMetaDb, ensureSchemaOnce, createTableUnlessSynced } from './metaDbRuntime.mjs';

const OF_BUNDLES = 'bundle_id IN (SELECT id FROM replacement_bundles WHERE replacement_id = ?)';
const TABLES = [
  ['replacement_cases', 'id = ?'],
  ['replacement_events', 'replacement_id = ?'],
  ['replacement_attachments', 'replacement_id = ?'],
  ['replacement_bundles', 'replacement_id = ?'],
  ['replacement_bundle_items', OF_BUNDLES],
  ['replacement_bundle_follow_ups', OF_BUNDLES],
  ['replacement_bundle_events', OF_BUNDLES],
  ['replacement_inventory_movements', 'replacement_id = ?'],
];

let cached = null;
function ensureSchema(d) {
  createTableUnlessSynced(d, 'replacement_trash', `CREATE TABLE IF NOT EXISTS replacement_trash (id INTEGER PRIMARY KEY AUTOINCREMENT, batch TEXT NOT NULL, case_id INTEGER NOT NULL, reference TEXT, customer TEXT, payload_json TEXT NOT NULL, deleted_by TEXT, deleted_at TEXT NOT NULL, restored_at TEXT, restored_by TEXT);
    CREATE INDEX IF NOT EXISTS idx_replacement_trash_batch ON replacement_trash(batch);`);
}
function db() { if (!cached) cached = openMetaDb(); ensureSchemaOnce(cached, ensureSchema); return cached; }
const tableExists = (d, name) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);

export function keepBeforeDelete(ids, { by = null, why = '' } = {}) {
  const d = db(); const list = [...new Set((ids || []).map(Number).filter((n) => n > 0))];
  const batch = `${new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}-${Math.random().toString(36).slice(2, 8)}`;
  const t = new Date().toISOString();
  d.transaction(() => {
    for (const id of list) {
      const tables = {};
      for (const [name, where] of TABLES) if (tableExists(d, name)) tables[name] = d.prepare(`SELECT * FROM ${name} WHERE ${where}`).all(id);
      const rc = tables.replacement_cases?.[0]; if (!rc) continue;
      d.prepare('INSERT INTO replacement_trash (batch, case_id, reference, customer, payload_json, deleted_by, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(batch, id, rc.reference || null, rc.retailer_ledger_name || rc.customer_name || null, JSON.stringify({ why, tables }), by, t);
    }
  })();
  return batch;
}

export function listTrash({ limit = 20 } = {}) {
  const rows = db().prepare('SELECT batch, count(*) cases, min(deleted_at) at, max(deleted_by) by_name, sum(CASE WHEN restored_at IS NULL THEN 0 ELSE 1 END) restored, group_concat(reference, \', \') refs FROM replacement_trash GROUP BY batch ORDER BY at DESC LIMIT ?').all(Math.max(1, Math.min(100, Number(limit) || 20)));
  return { ok: true, rows: rows.map((r) => ({ batch: r.batch, cases: r.cases, at: r.at, by: r.by_name, restored: r.restored, references: String(r.refs || '').split(', ').slice(0, 12) })) };
}

export function restoreBatch({ batch, by = null }) {
  const d = db(); const t = new Date().toISOString();
  const rows = d.prepare('SELECT * FROM replacement_trash WHERE batch = ? AND restored_at IS NULL ORDER BY id').all(String(batch || ''));
  if (!rows.length) return { ok: false, error: 'Nothing to put back in that deletion.' };
  let restored = 0; const skipped = [];
  for (const row of rows) {
    const { tables } = JSON.parse(row.payload_json || '{}');
    const rc = tables?.replacement_cases?.[0];
    if (!rc) continue;
    if (d.prepare('SELECT 1 FROM replacement_cases WHERE id = ? OR reference = ?').get(rc.id, rc.reference)) { skipped.push(rc.reference); continue; }
    try {
      d.transaction(() => {
        for (const [name] of TABLES) {
          for (const r of tables[name] || []) {
            const rec = name === 'replacement_cases' ? { ...r, stock_inventory_id: null, stock_reserved_quantity: 0 } : r;
            const cols = Object.keys(rec);
            d.prepare(`INSERT INTO ${name} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...cols.map((c) => rec[c]));
          }
        }
        if (tableExists(d, 'replacement_events')) d.prepare('INSERT INTO replacement_events (replacement_id,event_type,from_status,to_status,note,actor_name,created_at) VALUES (?,?,?,?,?,?,?)').run(rc.id, 'restored', rc.status, rc.status, `Put back after deletion on ${String(row.deleted_at).slice(0, 10)}${Number(rc.stock_reserved_quantity) > 0 ? `; its ${rc.stock_reserved_quantity} reserved piece(s) were released then and are not reserved again` : ''}`, by, t);
        d.prepare('UPDATE replacement_trash SET restored_at = ?, restored_by = ? WHERE id = ?').run(t, by, row.id);
      })();
      restored++;
    } catch { skipped.push(rc.reference); }
  }
  return { ok: true, restored, skipped };
}
