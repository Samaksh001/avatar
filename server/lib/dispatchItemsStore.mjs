import { openMetaDb, ensureSchemaOnce } from './metaDbRuntime.mjs';
import * as Store from './dispatchShortageStore.mjs';

const EXTRA_DISPATCH_COLUMNS = [['last_sent_at', 'TEXT'], ['last_by', 'TEXT'], ['prev_json', 'TEXT'], ['bilty_photo', 'TEXT']];

function ensureSchema(db) {
  Store.getDispatch('', '');
  db.exec(`
    CREATE TABLE IF NOT EXISTS dispatch_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      order_key TEXT NOT NULL,
      item_key TEXT NOT NULL,
      item_name TEXT NOT NULL,
      unit TEXT,
      ordered_qty REAL DEFAULT 0,
      sent_qty REAL DEFAULT 0,
      short_qty REAL DEFAULT 0,
      short_note TEXT,
      updated_by TEXT,
      updated_at TEXT NOT NULL,
      UNIQUE(firm, order_key, item_key)
    );
    CREATE INDEX IF NOT EXISTS idx_dispatch_items_firm ON dispatch_items(firm);
  `);
  const cols = db.prepare('PRAGMA table_info(dispatches)').all().map((c) => c.name);
  for (const [col, ddl] of EXTRA_DISPATCH_COLUMNS) if (!cols.includes(col)) db.exec(`ALTER TABLE dispatches ADD COLUMN ${col} ${ddl}`);
}

let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }

export function itemRecordMap(firm) {
  const rows = firm && firm !== '__combined__'
    ? db().prepare('SELECT * FROM dispatch_items WHERE firm = ?').all(firm)
    : db().prepare('SELECT * FROM dispatch_items').all();
  const m = new Map();
  for (const r of rows) {
    const k = `${r.firm}::${r.order_key}`;
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(r);
  }
  return m;
}
export function itemRecords(firm, orderKey) {
  return db().prepare('SELECT * FROM dispatch_items WHERE firm = ? AND order_key = ?').all(firm, orderKey);
}

export function dispatchColumns() {
  return db().prepare('PRAGMA table_info(dispatches)').all().map((c) => c.name);
}

export function getDispatchRow(firm, orderKey) {
  db();
  return Store.getDispatch(firm, orderKey);
}

export function saveAtomic({ firm, orderKey, seed, fields, items, author, expectUpdatedAt, nowIso }) {
  const database = db();
  const cols = new Set(dispatchColumns());
  const run = database.transaction(() => {
    const existing = Store.getDispatch(firm, orderKey);
    if (expectUpdatedAt !== undefined && expectUpdatedAt !== null && String(existing?.updated_at || '') !== String(expectUpdatedAt)) {
      return { conflict: true, current: existing };
    }
    const cur = existing || Store.getOrCreateDispatch(firm, orderKey, seed);
    const write = {};
    for (const [k, v] of Object.entries(fields || {})) if (cols.has(k) && k !== 'id' && k !== 'firm' && k !== 'order_number') write[k] = v;
    const keys = Object.keys(write);
    database.prepare(`UPDATE dispatches SET ${keys.map((k) => `${k} = @${k}`).join(', ')}${keys.length ? ', ' : ''}updated_at = @__ts WHERE id = @__id`)
      .run({ ...write, __ts: nowIso, __id: cur.id });
    if (Array.isArray(items)) {
      const up = database.prepare(`INSERT INTO dispatch_items (firm, order_key, item_key, item_name, unit, ordered_qty, sent_qty, short_qty, short_note, updated_by, updated_at)
        VALUES (@firm, @order_key, @item_key, @item_name, @unit, @ordered_qty, @sent_qty, @short_qty, @short_note, @updated_by, @updated_at)
        ON CONFLICT(firm, order_key, item_key) DO UPDATE SET item_name = excluded.item_name, unit = excluded.unit, ordered_qty = excluded.ordered_qty,
          sent_qty = excluded.sent_qty, short_qty = excluded.short_qty, short_note = excluded.short_note, updated_by = excluded.updated_by, updated_at = excluded.updated_at`);
      for (const it of items) {
        up.run({ firm, order_key: orderKey, item_key: String(it.key), item_name: it.name || '', unit: it.unit || '', ordered_qty: it.orderedQty || 0,
          sent_qty: it.sentQty || 0, short_qty: it.shortQty || 0, short_note: it.shortNote || null, updated_by: author || null, updated_at: nowIso });
      }
    }
    return { conflict: false, before: cur, after: Store.getDispatch(firm, orderKey) };
  });
  return run();
}

export function replaceItems({ firm, orderKey, items, author, nowIso }) {
  const database = db();
  database.transaction(() => {
    database.prepare('DELETE FROM dispatch_items WHERE firm = ? AND order_key = ?').run(firm, orderKey);
    const ins = database.prepare(`INSERT INTO dispatch_items (firm, order_key, item_key, item_name, unit, ordered_qty, sent_qty, short_qty, short_note, updated_by, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
    for (const it of items || []) ins.run(firm, orderKey, String(it.item_key), it.item_name || '', it.unit || '', it.ordered_qty || 0, it.sent_qty || 0, it.short_qty || 0, it.short_note || null, author || null, nowIso);
  })();
}

export function setPhoto(firm, orderKey, seed, file) {
  db();
  const cur = Store.getOrCreateDispatch(firm, orderKey, seed);
  db().prepare('UPDATE dispatches SET bilty_photo = ? WHERE id = ?').run(file, cur.id);
  return Store.getDispatch(firm, orderKey);
}
