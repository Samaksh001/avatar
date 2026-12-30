import { openMetaDb, ensureSchemaOnce } from './metaDbRuntime.mjs';

let cached = null;
function ensureSchema(database) {
  database.exec(`CREATE TABLE IF NOT EXISTS replacement_attachment_keys (
    idempotency_key TEXT PRIMARY KEY,
    attachment_id INTEGER NOT NULL,
    replacement_id INTEGER NOT NULL,
    created_at TEXT NOT NULL
  )`);
}
function db() {
  if (!cached) cached = openMetaDb();
  ensureSchemaOnce(cached, ensureSchema);
  return cached;
}
const keyOf = (key) => String(key || '').trim().slice(0, 200);

export function findUpload(key, replacementId) {
  const k = keyOf(key);
  if (!k) return null;
  const row = db().prepare('SELECT attachment_id FROM replacement_attachment_keys WHERE idempotency_key = ? AND replacement_id = ?').get(k, Number(replacementId));
  return row ? Number(row.attachment_id) : null;
}

export function recordUpload(key, replacementId, attachmentId) {
  const k = keyOf(key);
  if (!k) return;
  db().prepare('INSERT OR IGNORE INTO replacement_attachment_keys (idempotency_key, attachment_id, replacement_id, created_at) VALUES (?, ?, ?, ?)')
    .run(k, Number(attachmentId), Number(replacementId), new Date().toISOString());
}
