import { RETIRED_NAME } from './shopWords.mjs';

export function ensureOrderDraftSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS canonical_order_drafts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_channel TEXT NOT NULL,
      source_reference TEXT,
      firm TEXT NOT NULL,
      retailer_ledger_id TEXT,
      retailer_ledger_name TEXT,
      salesman TEXT,
      created_by TEXT,
      raw_input TEXT NOT NULL,
      parse_version INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'draft',
      linked_order_id INTEGER,
      lines_json TEXT NOT NULL DEFAULT '[]',
      note TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_cod_status ON canonical_order_drafts(status);
    CREATE INDEX IF NOT EXISTS idx_cod_firm ON canonical_order_drafts(firm);
    CREATE INDEX IF NOT EXISTS idx_cod_created_by ON canonical_order_drafts(created_by);
    CREATE INDEX IF NOT EXISTS idx_cod_source ON canonical_order_drafts(source_channel, source_reference);

    CREATE TABLE IF NOT EXISTS canonical_order_draft_audit (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      draft_id INTEGER NOT NULL,
      action TEXT NOT NULL,
      author TEXT,
      detail_json TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_cod_audit_draft ON canonical_order_draft_audit(draft_id, id);
  `);
}

export function createDraft(db, d, timestamp) {
  const r = db.prepare(`INSERT INTO canonical_order_drafts
    (source_channel, source_reference, firm, retailer_ledger_id, retailer_ledger_name, salesman,
     created_by, raw_input, parse_version, status, lines_json, note, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    d.sourceChannel, d.sourceReference ?? null, d.firm, d.retailerLedgerId ?? null, d.retailerLedgerName ?? null,
    d.salesman ?? null, d.createdBy ?? null, d.rawInput, d.parseVersion ?? 1, d.status || 'draft',
    JSON.stringify(d.lines || []), d.note ?? null, timestamp, timestamp,
  );
  return Number(r.lastInsertRowid);
}

export function getDraft(db, id) {
  const row = db.prepare('SELECT * FROM canonical_order_drafts WHERE id=?').get(Number(id));
  return row ? hydrate(row) : null;
}

export function listDrafts(db, { firm, status, createdBy, sourceChannel, sourceReference, limit = 200 } = {}) {
  let sql = 'SELECT * FROM canonical_order_drafts WHERE 1=1';
  const args = [];
  if (firm && firm !== '__combined__') { sql += ' AND firm=?'; args.push(firm); }
  if (status) { sql += ' AND status=?'; args.push(status); }
  if (createdBy) { sql += ' AND created_by=?'; args.push(createdBy); }
  if (sourceChannel) { sql += ' AND source_channel=?'; args.push(sourceChannel); }
  if (sourceReference) { sql += ' AND source_reference=?'; args.push(sourceReference); }
  sql += ' ORDER BY id DESC LIMIT ?';
  args.push(limit);
  return db.prepare(sql).all(...args).map(hydrate);
}

export function updateDraft(db, id, patch, timestamp) {
  const cols = {
    status: 'status', retailerLedgerId: 'retailer_ledger_id', retailerLedgerName: 'retailer_ledger_name',
    salesman: 'salesman', linkedOrderId: 'linked_order_id', note: 'note',
  };
  const sets = [], vals = [];
  for (const [key, col] of Object.entries(cols)) if (patch[key] !== undefined) { sets.push(`${col}=?`); vals.push(patch[key]); }
  if (patch.lines !== undefined) { sets.push('lines_json=?'); vals.push(JSON.stringify(patch.lines)); }
  if (!sets.length) return { ok: true };
  vals.push(timestamp, Number(id));
  db.prepare(`UPDATE canonical_order_drafts SET ${sets.join(', ')}, updated_at=? WHERE id=?`).run(...vals);
  return { ok: true };
}

export function logDraftAudit(db, { draftId, action, author, detail, timestamp }) {
  db.prepare('INSERT INTO canonical_order_draft_audit (draft_id, action, author, detail_json, created_at) VALUES (?,?,?,?,?)')
    .run(Number(draftId), action, author ?? null, detail ? JSON.stringify(detail) : null, timestamp);
}

export function listDraftAudit(db, draftId) {
  return db.prepare('SELECT * FROM canonical_order_draft_audit WHERE draft_id=? ORDER BY id ASC').all(Number(draftId));
}

export function purgeDraftsByCreatedBy(db, createdBy) {
  const ids = db.prepare('SELECT id FROM canonical_order_drafts WHERE created_by=?').all(createdBy).map((r) => r.id);
  for (const id of ids) db.prepare('DELETE FROM canonical_order_draft_audit WHERE draft_id=?').run(id);
  db.prepare('DELETE FROM canonical_order_drafts WHERE created_by=?').run(createdBy);
  return { purged: ids.length };
}

export function hydrateDraft(row) {
  return hydrate(row);
}

function hydrate(row) {
  let lines = [];
  try { lines = JSON.parse(row.lines_json || '[]'); } catch { lines = []; }
  for (const l of lines) if (l.candidates) l.candidates = l.candidates.filter((c) => !RETIRED_NAME.test(c.name));
  return { ...row, lines };
}
