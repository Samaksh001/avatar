import {openMetaDb, ensureSchemaOnce} from './metaDbRuntime.mjs';

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS formula_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      formula_key TEXT NOT NULL,
      snapshot_json TEXT NOT NULL,
      author TEXT,
      note TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_formula_versions_key ON formula_versions(formula_key, created_at);
  `);
}
let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }

export function recordVersion(formulaKey, snapshot, { author, note } = {}) {
  db().prepare('INSERT INTO formula_versions (formula_key, snapshot_json, author, note, created_at) VALUES (?,?,?,?,?)')
    .run(formulaKey, JSON.stringify(snapshot), author || null, note || null, new Date().toISOString());
}
export function listVersions(formulaKey, limit = 50) {
  return db().prepare('SELECT id, formula_key, snapshot_json, author, note, created_at FROM formula_versions WHERE formula_key = ? ORDER BY id DESC LIMIT ?')
    .all(formulaKey, limit)
    .map((r) => ({ id: r.id, formulaKey: r.formula_key, snapshot: JSON.parse(r.snapshot_json), author: r.author, note: r.note, createdAt: r.created_at }));
}
export function getVersion(id) {
  const r = db().prepare('SELECT id, formula_key, snapshot_json, author, note, created_at FROM formula_versions WHERE id = ?').get(id);
  return r ? { id: r.id, formulaKey: r.formula_key, snapshot: JSON.parse(r.snapshot_json), author: r.author, note: r.note, createdAt: r.created_at } : null;
}
