import crypto from 'node:crypto';
import { openMetaDb } from './metaDbRuntime.mjs';
import { realKind } from './uploads.mjs';

const KEEP_DAYS = 30;
const MAX_BYTES = 8 * 1024 * 1024;
const MIMES = new Set(['application/pdf', 'image/png', 'image/jpeg']);

const REAL = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg' };

let schemaReady = false;
function db() {
  const d = openMetaDb();
  if (!schemaReady) {
    d.exec(`
      CREATE TABLE IF NOT EXISTS shared_files (
        token TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        mime TEXT NOT NULL,
        bytes BLOB NOT NULL,
        created_by TEXT,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_shared_files_expires ON shared_files(expires_at);
    `);
    schemaReady = true;
  }
  return d;
}

const cleanName = (s) => String(s || 'file').replace(/[\\/:*?"<>|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'file';

export function saveFile({ name, mime, base64, createdBy }) {
  const type = String(mime || '').toLowerCase();
  if (!MIMES.has(type)) return { ok: false, error: 'Only PDF and photo files can be shared this way.' };
  const bytes = Buffer.from(String(base64 || ''), 'base64');
  if (!bytes.length) return { ok: false, error: 'The file is empty.' };
  if (`${REAL[realKind(bytes)] || ''}` !== type) return { ok: false, error: 'This file is not a real PDF or photo.' };
  if (bytes.length > MAX_BYTES) return { ok: false, error: 'The file is larger than 8 MB.' };
  const d = db();
  const now = new Date();
  d.prepare('DELETE FROM shared_files WHERE expires_at < ?').run(now.toISOString());
  const token = crypto.randomBytes(16).toString('hex');
  const expiresAt = new Date(now.getTime() + KEEP_DAYS * 86400_000).toISOString();
  d.prepare('INSERT INTO shared_files (token, name, mime, bytes, created_by, created_at, expires_at) VALUES (?,?,?,?,?,?,?)')
    .run(token, cleanName(name), type, bytes, createdBy || null, now.toISOString(), expiresAt);
  return { ok: true, token, path: `/f/${token}`, expiresAt };
}

export function readFile(token) {
  if (!/^[0-9a-f]{32}$/.test(String(token || ''))) return null;
  const row = db().prepare('SELECT name, mime, bytes, expires_at FROM shared_files WHERE token = ?').get(token);
  if (!row || row.expires_at < new Date().toISOString()) return null;
  return row;
}
