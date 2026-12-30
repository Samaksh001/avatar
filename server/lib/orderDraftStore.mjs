import { openMetaDb, ensureSchemaOnce } from './metaDbRuntime.mjs';
import * as Core from './orderDraftCore.mjs';

const now = () => new Date().toISOString();

let _db = null;
function db() {
  if (!_db) _db = openMetaDb();
  ensureSchemaOnce(_db, Core.ensureOrderDraftSchema);
  return _db;
}

export function createDraft(d) { return Core.createDraft(db(), d, now()); }
export function getDraft(id) { return Core.getDraft(db(), id); }
export function sourcesForOrders(ids) {
  const out = new Map();
  const list = (ids || []).map(Number).filter(Number.isFinite);
  if (!list.length) return out;
  try {
    const rows = db().prepare(`SELECT linked_order_id id, source_channel ch FROM canonical_order_drafts WHERE linked_order_id IN (${list.map(() => '?').join(',')})`).all(...list);
    for (const r of rows) out.set(Number(r.id), r.ch);
  } catch {  }
  return out;
}
export function findByOrderId(orderId) {
  try { return db().prepare('SELECT raw_input, note, source_channel, created_by, created_at FROM canonical_order_drafts WHERE linked_order_id = ? ORDER BY id DESC LIMIT 1').get(Number(orderId)) || null; } catch { return null; }
}
export function listDrafts(filters = {}) { return Core.listDrafts(db(), filters); }
export function updateDraft(id, patch) { return Core.updateDraft(db(), id, patch, now()); }
export function logAudit({ draftId, action, author, detail }) {
  return Core.logDraftAudit(db(), { draftId, action, author, detail, timestamp: now() });
}
export function listAudit(draftId) { return Core.listDraftAudit(db(), draftId); }
export function _purgeByCreatedBy(createdBy) { return Core.purgeDraftsByCreatedBy(db(), createdBy); }
