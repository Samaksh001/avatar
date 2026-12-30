import { openMetaDb, ensureSchemaOnce, createTableUnlessSynced } from './metaDbRuntime.mjs';

let cached = null;
function ensureSchema(d) {
  createTableUnlessSynced(d, 'retailer_complaint_codes', 'CREATE TABLE IF NOT EXISTS retailer_complaint_codes (complaint_id INTEGER PRIMARY KEY, code TEXT NOT NULL, updated_at TEXT NOT NULL)');
}
function db() { if (!cached) cached = openMetaDb(); ensureSchemaOnce(cached, ensureSchema); return cached; }

export function rememberShopCode(complaintId, code) {
  const id = Number(complaintId); const c = String(code || '').trim();
  if (!(id > 0) || !/^\d{4,8}$/.test(c)) return false;
  db().prepare('INSERT INTO retailer_complaint_codes (complaint_id, code, updated_at) VALUES (?, ?, ?) ON CONFLICT(complaint_id) DO UPDATE SET code = excluded.code, updated_at = excluded.updated_at').run(id, c, new Date().toISOString());
  return true;
}
export function replaceShopCode(complaintId, code) {
  const id = Number(complaintId); const c = String(code || '').trim();
  if (!(id > 0) || !/^\d{4,8}$/.test(c)) return false;
  return db().prepare('UPDATE retailer_complaint_codes SET code = ?, updated_at = ? WHERE complaint_id = ?').run(c, new Date().toISOString(), id).changes > 0;
}
export function shopCodes(ids) {
  const list = [...new Set((ids || []).map(Number).filter((n) => n > 0))];
  const out = new Map(); if (!list.length) return out;
  for (const row of db().prepare(`SELECT complaint_id, code FROM retailer_complaint_codes WHERE complaint_id IN (${list.map(() => '?').join(',')})`).all(...list)) out.set(Number(row.complaint_id), row.code);
  return out;
}
