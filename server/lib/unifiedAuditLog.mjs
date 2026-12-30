import { openMetaDb } from './metaDbRuntime.mjs';

const SOURCES = [
  { table: 'audit_logs', source: 'IAM', sql: `SELECT id, 'IAM' as source, module, action, entity_type as entity, entity_id as entityId, firm, COALESCE(user_name, role) as author, note, timestamp as createdAt FROM audit_logs` },
  { table: 'order_audit_log', source: 'Orders', sql: `SELECT id, 'Orders' as source, module, action, entity, entity_id as entityId, firm, author, note, created_at as createdAt FROM order_audit_log` },
  { table: 'credit_audit_log', source: 'Credit Control', sql: `SELECT id, 'Credit Control' as source, module, action, entity, entity_id as entityId, firm, author, note, created_at as createdAt FROM credit_audit_log` },
  { table: 'dispatch_shortage_audit_log', source: 'Dispatch & Shortage', sql: `SELECT id, 'Dispatch & Shortage' as source, module, action, entity, entity_key as entityId, firm, author, note, created_at as createdAt FROM dispatch_shortage_audit_log` },
  { table: 'field_force_audit_log', source: 'Field Force', sql: `SELECT id, 'Field Force' as source, module, action, entity, entity_id as entityId, firm, author, note, created_at as createdAt FROM field_force_audit_log` },
  { table: 'scheme_audit_log', source: 'Schemes', sql: `SELECT id, 'Schemes' as source, module, action, entity, entity_id as entityId, firm, author, note, created_at as createdAt FROM scheme_audit_log` },
  { table: 'task_audit_log', source: 'Tasks', sql: `SELECT id, 'Tasks' as source, 'Task' as module, action, NULL as entity, entity_id as entityId, firm, author, note, created_at as createdAt FROM task_audit_log` },
  { table: 'ad_audit_log', source: 'Advertisement', sql: `SELECT id, 'Advertisement' as source, 'Advertisement' as module, action, NULL as entity, entity_id as entityId, firm, author, note, created_at as createdAt FROM ad_audit_log` },
];

let _db = null;
function db() { if (_db) return _db; _db = openMetaDb(); return _db; }

function existingTables() {
  const names = new Set(db().prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name));
  return SOURCES.filter((s) => names.has(s.table));
}

function ymdOf(createdAt) {
  return typeof createdAt === 'string' ? createdAt.slice(0, 10).replace(/-/g, '') : '';
}

export function listUnifiedAudit({ firm, source, module, search, from, to, limit = 500 } = {}) {
  const parts = existingTables();
  if (!parts.length) return [];
  let rows = parts.flatMap((p) => db().prepare(p.sql).all());
  rows.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  rows = rows.slice(0, 5000);
  if (firm && firm !== '__combined__') rows = rows.filter((r) => r.firm === firm || !r.firm);
  if (source) rows = rows.filter((r) => r.source === source);
  if (module) rows = rows.filter((r) => r.module === module);
  if (from) rows = rows.filter((r) => ymdOf(r.createdAt) >= from);
  if (to) rows = rows.filter((r) => ymdOf(r.createdAt) <= to);
  if (search) { const q = search.toLowerCase(); rows = rows.filter((r) => JSON.stringify(r).toLowerCase().includes(q)); }
  return rows.slice(0, limit);
}

export function listSources() { return existingTables().map((s) => s.source); }
