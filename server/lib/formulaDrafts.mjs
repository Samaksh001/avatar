import {openMetaDb, ensureSchemaOnce} from './metaDbRuntime.mjs';

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS formula_drafts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      system TEXT NOT NULL,
      scope_key TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      author TEXT,
      note TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      published_at TEXT,
      discarded_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_formula_drafts_lookup ON formula_drafts(system, scope_key, status);
  `);
  try {
    db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_formula_drafts_one_open ON formula_drafts(system, scope_key) WHERE status = 'open';`);
  } catch (err) {
    console.error('formulaDrafts: could not create partial unique index (older SQLite build?) -- duplicate-open-draft prevention relies on it:', err.message);
  }
}
let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }
function now() { return new Date().toISOString(); }

function rowToDraft(r) {
  if (!r) return null;
  return { id: r.id, system: r.system, scopeKey: r.scope_key, payload: JSON.parse(r.payload_json), status: r.status, author: r.author, note: r.note, createdAt: r.created_at, updatedAt: r.updated_at, publishedAt: r.published_at, discardedAt: r.discarded_at };
}

export function getOpenDraft(system, scopeKey) {
  const r = db().prepare(`SELECT * FROM formula_drafts WHERE system = ? AND scope_key = ? AND status = 'open'`).get(system, scopeKey);
  return rowToDraft(r);
}

export function saveDraft({ system, scopeKey, payload, author, note }) {
  if (!system || !scopeKey) return { ok: false, error: 'system and scopeKey are required' };
  const existing = db().prepare(`SELECT id FROM formula_drafts WHERE system = ? AND scope_key = ? AND status = 'open'`).get(system, scopeKey);
  const ts = now();
  if (existing) {
    db().prepare(`UPDATE formula_drafts SET payload_json = ?, author = ?, note = ?, updated_at = ? WHERE id = ?`)
      .run(JSON.stringify(payload), author || null, note || null, ts, existing.id);
    return { ok: true, draft: rowToDraft(db().prepare('SELECT * FROM formula_drafts WHERE id = ?').get(existing.id)) };
  }
  const info = db().prepare(`INSERT INTO formula_drafts (system, scope_key, payload_json, status, author, note, created_at, updated_at) VALUES (?,?,?,'open',?,?,?,?)`)
    .run(system, scopeKey, JSON.stringify(payload), author || null, note || null, ts, ts);
  return { ok: true, draft: rowToDraft(db().prepare('SELECT * FROM formula_drafts WHERE id = ?').get(info.lastInsertRowid)) };
}

export function discardDraft(system, scopeKey, author) {
  const existing = db().prepare(`SELECT id FROM formula_drafts WHERE system = ? AND scope_key = ? AND status = 'open'`).get(system, scopeKey);
  if (!existing) return { ok: false, error: 'no open draft to discard' };
  db().prepare(`UPDATE formula_drafts SET status = 'discarded', discarded_at = ?, author = ? WHERE id = ?`).run(now(), author || null, existing.id);
  return { ok: true };
}

export function markPublished(draftId) {
  db().prepare(`UPDATE formula_drafts SET status = 'published', published_at = ? WHERE id = ?`).run(now(), draftId);
}

export function listDraftsForScope(system, scopeKey, limit = 20) {
  return db().prepare(`SELECT * FROM formula_drafts WHERE system = ? AND scope_key = ? ORDER BY id DESC LIMIT ?`).all(system, scopeKey, limit).map(rowToDraft);
}
