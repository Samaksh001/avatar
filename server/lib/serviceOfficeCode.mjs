import { openMetaDb, ensureSchemaOnce, createTableUnlessSynced } from './metaDbRuntime.mjs';

let cached = null;
function ensureSchema(d) {
  createTableUnlessSynced(d, 'service_office_codes', 'CREATE TABLE IF NOT EXISTS service_office_codes (complaint_id INTEGER PRIMARY KEY, code TEXT NOT NULL, updated_at TEXT NOT NULL)');
}
function db() { if (!cached) cached = openMetaDb(); ensureSchemaOnce(cached, ensureSchema); return cached; }

export function keepOfficeCode(complaintId, code) {
  const id = Number(complaintId); const c = String(code || '').trim();
  if (!(id > 0) || !/^\d{4,8}$/.test(c)) return false;
  db().prepare('INSERT INTO service_office_codes (complaint_id, code, updated_at) VALUES (?, ?, ?) ON CONFLICT(complaint_id) DO UPDATE SET code = excluded.code, updated_at = excluded.updated_at').run(id, c, new Date().toISOString());
  return true;
}
export function officeCodes() {
  const out = new Map();
  for (const row of db().prepare('SELECT complaint_id, code FROM service_office_codes').all()) out.set(Number(row.complaint_id), row.code);
  return out;
}
