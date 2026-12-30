import { randomBytes } from 'node:crypto';
import { openMetaDb, ensureSchemaOnce } from './metaDbRuntime.mjs';

let cached;
function ensureSchema(d) {
  d.exec(`CREATE TABLE IF NOT EXISTS phone_offline_keys (
    user_id INTEGER PRIMARY KEY,
    key_b64 TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
}
function db() { if (!cached) cached = openMetaDb(); ensureSchemaOnce(cached, ensureSchema); return cached; }

export function offlineKeyFor(userId) {
  const id = Number(userId);
  if (!Number.isInteger(id) || id <= 0) return null;
  const d = db();
  const row = d.prepare('SELECT key_b64 FROM phone_offline_keys WHERE user_id = ?').get(id);
  if (row?.key_b64) return row.key_b64;
  d.prepare('INSERT OR IGNORE INTO phone_offline_keys (user_id, key_b64) VALUES (?, ?)').run(id, randomBytes(32).toString('base64'));
  return d.prepare('SELECT key_b64 FROM phone_offline_keys WHERE user_id = ?').get(id)?.key_b64 || null;
}
