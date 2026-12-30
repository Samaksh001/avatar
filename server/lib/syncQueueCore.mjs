import {openMetaDb, ensureSchemaOnce} from './metaDbRuntime.mjs';
import { resolveWarehouses, listCompanies } from './warehouseRuntime.mjs';
import * as Orders from './orderManagement.mjs';
import * as OrderStore from './orderManagementStore.mjs';
import * as FieldForce from './fieldForce.mjs';
import * as RetailerStore from './retailerStore.mjs';
import * as Credit from './creditControl.mjs';
import * as Ads from './advertisement.mjs';
import * as Tasks from './taskEngine.mjs';
import * as Perm from './permissions.mjs';
import { companyOpen } from './billAccess.mjs';
import * as VisitScope from './visitScope.mjs';
import * as VisitAccess from './visitAccess.mjs';
import * as Iam from './iamDirectory.mjs';
import { resolveOrderSalesman } from './firmScope.mjs';
import { orderLinesFor } from './pricing/priceLevelAccess.mjs';
import { normName } from './util.mjs';
import { taskStatusRefusal } from './securityRules.mjs';

export const ENTITY_TYPES = ['order', 'order_draft_text', 'attendance_check_in', 'attendance_check_out', 'visit_start', 'visit_end', 'note', 'collection_promise', 'advertisement_request', 'task_update', 'task_create', 'dispatch_save'];

export const REQUIRED_CAPABILITY = {
  order: 'createOrders',
  order_draft_text: 'createOrders',
  task_create: 'createTasks',
  dispatch_save: ['manageDispatch', 'manageCreditControl'],
};

let dispatchSaver = null;
export function setDispatchSaver(fn) { dispatchSaver = typeof fn === 'function' ? fn : null; }

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS offline_sync_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_id TEXT,
      idempotency_key TEXT NOT NULL UNIQUE,
      entity_type TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      client_created_at TEXT,
      user_id INTEGER,
      user_name TEXT,
      firm TEXT,
      status TEXT NOT NULL DEFAULT 'Pending',
      result_json TEXT,
      error TEXT,
      conflict_reason TEXT,
      synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sync_status ON offline_sync_queue(status);
    CREATE INDEX IF NOT EXISTS idx_sync_firm ON offline_sync_queue(firm);
  `);
  for (const col of ['discarded_at', 'discarded_by', 'discard_note', 'retried_at', 'retried_by', 'app_format', 'try_at', 'made_json']) {
    try { db.prepare(`ALTER TABLE offline_sync_queue ADD COLUMN ${col} TEXT`).run(); } catch {  }
  }
}
let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }
const now = () => new Date().toISOString();

let phoneIdsCache = null;
export function phoneOrderIds() {
  if (phoneIdsCache && Date.now() - phoneIdsCache.at < 60_000) return phoneIdsCache.ids;
  const ids = new Set();
  try {
    for (const row of db().prepare("SELECT result_json FROM offline_sync_queue WHERE entity_type IN ('order', 'order_draft_text') AND status = 'Synced' AND result_json IS NOT NULL").all()) {
      try { const r = JSON.parse(row.result_json); if (Number(r?.id) > 0) ids.add(Number(r.id)); } catch {  }
    }
  } catch {  }
  phoneIdsCache = { at: Date.now(), ids };
  return ids;
}

function getByKey(key) { return db().prepare('SELECT * FROM offline_sync_queue WHERE idempotency_key = ?').get(key) || null; }
export function getItem(id) { return db().prepare('SELECT * FROM offline_sync_queue WHERE id = ?').get(id) || null; }

// These always belong to a company, so one must be named.
const NEEDS_COMPANY = new Set(['dispatch_save', 'order', 'order_draft_text', 'collection_promise', 'note', 'visit_start', 'advertisement_request']);
const NO_COMPANY_NEEDED = new Set(['attendance_check_in', 'attendance_check_out']); // a day at work belongs to the person
const isReal = (firm) => { let all = []; try { all = listCompanies()?.companies || []; } catch { return true; } return !all.length || all.some((c) => c.key === firm || c.name === firm); };
const senderOf = (ctx) => ({ ...((ctx.userId && Iam.getUser(ctx.userId)) || {}), id: ctx.userId, role: ctx.role });
/** Everything the phone sends later follows the same company, visit and task rules as the direct routes. */
function companyRefusal(entityType, payload, ctx) {
  const user = senderOf(ctx), closed = (firm) => firm && firm !== '__combined__' && !companyOpen(user, [String(firm)]);
  // "All firms" is a way to look, never a place to save.
  const firm = payload?.firm, unnamed = firm == null || firm === '';
  if (ctx.userId && !NO_COMPANY_NEEDED.has(entityType) && (unnamed ? NEEDS_COMPANY.has(entityType) : typeof firm !== 'string' || firm === '__combined__')) return { ok: false, error: 'Pick a company first.' };
  if (closed(firm)) return { ok: false, error: 'Firm access denied' };
  if (ctx.userId && !NO_COMPANY_NEEDED.has(entityType) && !unnamed && !isReal(firm)) return { ok: false, error: 'Pick a company first.' };
  if (entityType === 'task_update' && ctx.userId) {
    const firm = db().prepare('SELECT firm FROM tasks WHERE id = ?').get(Number(payload?.taskId) || 0)?.firm;
    if (closed(firm)) return { ok: false, error: 'Firm access denied' };
  }
  return null;
}
function visitEndRefusal(visitId, ctx) {
  if (!ctx.userId) return null;
  const visit = db().prepare('SELECT user_id, firm FROM retailer_visits WHERE id = ?').get(Number(visitId) || 0);
  const bad = VisitScope.endVisitRefusal(senderOf(ctx), visit);
  return bad ? { ok: false, error: bad.error } : null;
}

const PHONE_DAYS_BACK = 60;
function madeOnPhoneAt(row) {
  const made = Date.parse(row.client_created_at || ''), arrived = Date.parse(row.created_at);
  if (!Number.isFinite(made) || made > arrived + 86400e3 || made < arrived - PHONE_DAYS_BACK * 86400e3) return null;
  return new Date(Math.min(made, arrived)).toISOString();
}
const ORDER_DAYS_BACK = 7; // an older one is dated the day it came, so a wrong phone clock cannot put it in a closed month
const orderTakenAt = (madeAt) => (Date.now() - Date.parse(madeAt || '') <= ORDER_DAYS_BACK * 86400e3 ? madeAt : null);
export const OLD_APP_UNTIL = '2027-03-01';
const fromOldApp = (row) => !row.app_format && row.created_at < OLD_APP_UNTIL;

const parsed = (text) => { try { return JSON.parse(text || 'null'); } catch { return null; } };
const cutOffSince = (row) => row.try_at || (row.try_at === null && row.status === 'Pending' ? row.created_at : null);
function madeSoFar(row) {
  const made = parsed(row.made_json);
  if (made) return made;
  const r = parsed(row.result_json);
  return { ...(r?.createdOrder?.id || r?.orderId ? { orderId: Number(r.createdOrder?.id || r.orderId) } : {}), ...(r?.draftId ? { draftId: Number(r.draftId) } : {}) };
}
const MADE_WITHIN_MS = 10 * 60_000; 
function leftBehind(row, payload, made, since) {
  const p = payload || {}, by = row.user_name || 'admin', until = new Date(Date.parse(since) + MADE_WITHIN_MS).toISOString();
  const all = (sql, ...args) => { try { return db().prepare(sql).all(...args); } catch (e) { if (/no such (table|column)/i.test(String(e?.message))) return []; throw e; } };
  const others = (types, idOf) => new Set(all(`SELECT made_json, result_json FROM offline_sync_queue WHERE id <> ? AND user_id IS ? AND entity_type IN (${types.map(() => '?').join(',')})`, row.id, row.user_id, ...types)
    .map((r) => Number(idOf(parsed(r.made_json) || {}, parsed(r.result_json) || {}))).filter(Boolean));
  const done = (sql, ...args) => { const taken = others([row.entity_type], (m, r) => r.id); const hit = all(sql, ...args).find((x) => !taken.has(Number(x.id))); return hit ? { done: { ok: true, id: Number(hit.id), fromEarlierTry: true } } : {}; };
  const line = (name, qty) => `${normName(name)}|${Number(qty)}`;
  const orderWith = (firm, shop, fits) => {
    const taken = others(['order', 'order_draft_text'], (m, r) => m.orderId || r.createdOrder?.id || r.id);
    for (const o of all('SELECT id, status FROM orders WHERE firm = ? AND retailer_ledger_name = ? AND created_by = ? AND created_at >= ? AND created_at <= ? ORDER BY id', firm, shop, by, since, until)) {
      if (taken.has(Number(o.id))) continue;
      const fit = fits(all('SELECT stock_item_name, ordered_qty FROM order_items WHERE order_id = ?', o.id).map((i) => line(i.stock_item_name, i.ordered_qty)));
      if (fit === 'all') return { orderId: Number(o.id) };
      if (fit === 'some' && o.status === 'Draft') Orders.cancelOrder(o.id, { author: 'Avatar', role: 'Admin', reason: 'Only part of it was saved when the server stopped. The whole order is entered again.' });
    }
    return {};
  };
  switch (row.entity_type) {
    case 'order': {
      if (made.orderId) return {};
      const want = (p.items || []).map((i) => line(i.stockItemName, i.quantity));
      return orderWith(p.firm, p.retailerLedgerName, (have) => {
        const rest = [...want];
        for (const h of have) { const at = rest.indexOf(h); if (at < 0) return null; rest.splice(at, 1); }
        return rest.length ? 'some' : 'all';
      });
    }
    case 'order_draft_text': {
      const taken = others(['order_draft_text'], (m, r) => m.draftId || r.draftId);
      const draftId = made.draftId || Number(all('SELECT id FROM canonical_order_drafts WHERE created_by = ? AND retailer_ledger_name IS ? AND raw_input = ? AND created_at >= ? AND created_at <= ? ORDER BY id', by, p.retailerLedgerName ?? null, String(p.text || ''), since, until).find((d) => !taken.has(Number(d.id)))?.id) || null;
      const draft = draftId ? all('SELECT firm, retailer_ledger_name, linked_order_id, lines_json FROM canonical_order_drafts WHERE id = ?', draftId)[0] : null;
      if (!draft) return {};
      if (made.orderId || draft.linked_order_id) return { draftId };
      const lines = (parsed(draft.lines_json) || []).filter((l) => !l.removed).length;
      return { draftId, ...orderWith(draft.firm, draft.retailer_ledger_name, (have) => (have.length === lines ? 'all' : have.length < lines ? 'some' : null)) };
    }
    case 'collection_promise':
      return done('SELECT id FROM collection_promises WHERE firm = ? AND retailer_ledger_name = ? AND promise_amount = ? AND promise_date = ? AND requested_by_user_id IS ? AND updated_at >= ? ORDER BY id', p.firm, p.retailerLedgerName, Number(p.promiseAmount), String(p.promiseDate || '').slice(0, 10), row.user_id, since);
    case 'note':
      return done('SELECT id FROM retailer_notes WHERE firm = ? AND ledger_name = ? AND note = ? AND author = ? AND created_at >= ? AND created_at <= ? ORDER BY id', p.firm, p.retailerLedgerName, String(p.note || '').trim(), by, since, until);
    case 'advertisement_request':
      return done('SELECT id FROM ad_requests WHERE firm = ? AND retailer_ledger_name = ? AND item_type = ? AND requested_by_user_id IS ? AND created_at >= ? AND created_at <= ? ORDER BY id', p.firm, p.retailerLedgerName, p.itemType ?? null, row.user_id, since, until);
    case 'task_create':
      return done('SELECT id FROM tasks WHERE title = ? AND created_by = ? AND created_at >= ? AND created_at <= ? ORDER BY id', String(p.title || ''), by, since, until);
    default: return {}; 
  }
}
const saidAlready = (r) => r?.ok === false && /^(Already checked in today|Already checked out|visit already ended)$/.test(r.error || '');
const savedByThatTry = (entityType, r, ctx, since) => entityType === 'dispatch_save' && r?.ok === false && r.conflict === true
  && !!r.row?.lastBy && r.row.lastBy === ctx.userName
  && String(r.row.updatedAt || '') >= since && Date.parse(r.row.updatedAt) <= Date.parse(since) + MADE_WITHIN_MS;

function submitMadeOrder(created, payload, ctx) {
  const order = OrderStore.getOrder(created.id);
  if (payload.submit && order.status === 'Draft') {
    const submitted = Orders.submitOrder(created.id, { author: ctx.userName, role: ctx.role, salesmanNote: payload.note || null });
    if (!submitted?.ok) return { ...submitted, createdOrder: created };
  }
  return payload.submit ? { ...created, submitted: true, status: order.status === 'Draft' ? 'Submitted' : order.status } : created;
}

const OVER_BALANCE_NOTE = 'Taken on the phone. The shop owed less than this when it reached the office.';

function applyEntity(entityType, payload, ctx, OrderDraftEngine) {
  const otherCompany = companyRefusal(entityType, payload, ctx);
  if (otherCompany) return otherCompany;
  if (entityType === 'order' || entityType === 'order_draft_text' || entityType === 'collection_promise') {
    const refused = VisitAccess.shopAccessRefusal(ctx, payload?.firm, payload?.retailerLedgerName);
    if (refused) return refused;
  }
  switch (entityType) {
    case 'order': {
      const before = ctx.made.orderId ? OrderStore.getOrder(ctx.made.orderId) : null;
      if (before) {
        if (!before.source_channel) OrderStore.updateOrderFields(before.id, { source_channel: 'mobile' });
        return submitMadeOrder({ ok: true, id: before.id, orderNumber: before.order_number }, payload, ctx);
      }
      const lines = payload.priceForRetailer && Array.isArray(payload.items) && Orders.priceItemsForRetailer
        ? Orders.priceItemsForRetailer({ firm: payload.firm, retailerLedgerName: payload.retailerLedgerName, items: payload.items })
        : orderLinesFor({ id: ctx.userId, name: ctx.userName, role: ctx.role }, payload, Orders.priceItemsForRetailer);
      const credited = resolveOrderSalesman({ user: { id: ctx.userId, name: ctx.userName, role: ctx.role }, requestedSalesman: payload.salesman, profileFor: (uid) => Iam.getSalesmanProfileByUserId(uid) });
      const created = Orders.createOrder({ ...payload, items: lines, salesman: credited?.salesman ?? payload.salesman ?? null, sourceChannel: 'mobile', createdBy: ctx.userName, role: ctx.role }, { takenAt: orderTakenAt(ctx.madeAt) });
      if (!created?.ok) return created;
      ctx.keep({ orderId: created.id });
      return submitMadeOrder(created, payload, ctx);
    }
    case 'order_draft_text': {
      if (!OrderDraftEngine) throw new Error('order_draft_text requires an OrderDraftEngine dependency');
      const credited = resolveOrderSalesman({ user: { id: ctx.userId, name: ctx.userName, role: ctx.role }, requestedSalesman: payload.salesman, profileFor: (uid) => Iam.getSalesmanProfileByUserId(uid) });
      const created = ctx.made.draftId ? { ok: true, draftId: ctx.made.draftId } : OrderDraftEngine.createDraftFromText({
        firm: payload.firm, retailerLedgerName: payload.retailerLedgerName, salesman: credited?.salesman ?? payload.salesman ?? null,
        text: payload.text, author: ctx.userName, sourceChannel: 'mobile', sourceReference: payload.sourceReference || null, salesmanNote: payload.note || null,
      });
      if (!created.ok) return created;
      ctx.keep({ draftId: created.draftId });
      if (!payload.submit) return { ok: true, draftId: created.draftId };
      const submitted = OrderDraftEngine.submitDraft({ draftId: created.draftId, author: ctx.userName, role: ctx.role, acknowledgeWarnings: true, quick: payload.quick === true, orderId: ctx.made.orderId || null, takenAt: orderTakenAt(ctx.madeAt) });
      if (!submitted.ok) return { ...submitted, draftId: created.draftId };
      return { ok: true, id: submitted.orderId, orderNumber: submitted.orderNumber || OrderStore.getOrder(submitted.orderId)?.order_number, draftId: created.draftId, submitted: true, status: 'Submitted' };
    }
    case 'attendance_check_in': return FieldForce.checkIn({ ...payload, userId: ctx.userId, userName: ctx.userName });
    case 'attendance_check_out': return FieldForce.checkOut({ ...payload, userId: ctx.userId });
    case 'visit_start': {
      const unknown = VisitScope.unknownShopRefusal(payload.firm, payload.retailerLedgerName);
      if (unknown) return unknown;
      const started = FieldForce.startVisit({ ...payload, userId: ctx.userId, userName: ctx.userName });
      if (started?.ok && !started.alreadyRunning) Object.assign(started, VisitScope.noticeOutOfScopeVisit({ user: { id: ctx.userId, name: ctx.userName, role: ctx.role }, firm: payload.firm, retailerLedgerName: payload.retailerLedgerName, visitId: started.id }));
      return started;
    }
    case 'visit_end': {
      let visitId = payload.visitId;
      if (!visitId && payload.visitStartKey) {
        const start = getByKey(payload.visitStartKey);
        const result = start?.result_json ? JSON.parse(start.result_json) : null;
        visitId = result?.id || result?.visit?.id;
      }
      if (!visitId) return { ok: false, error: 'Visit start has not synced yet' };
      const notHis = visitEndRefusal(visitId, ctx);
      if (notHis) return notHis;
      return FieldForce.endVisit(visitId, { ...payload, author: ctx.userName });
    }
    case 'note': return VisitScope.unknownShopRefusal(payload.firm, payload.retailerLedgerName) || RetailerStore.addNote(payload.firm, payload.retailerLedgerName, payload.note, ctx.userName);
    case 'collection_promise': {
      let relatedOrder = payload.relatedOrder || null;
      if (!relatedOrder && payload.relatedOrderKey) {
        try { const r = JSON.parse(getByKey(String(payload.relatedOrderKey))?.result_json || 'null'); relatedOrder = r?.orderNumber || null; } catch { relatedOrder = null; }
      }
      const { relatedOrderKey, ...rest } = payload;
      const promiseNote = relatedOrder && !payload.relatedOrder && rest.promiseNote ? String(rest.promiseNote).replace(/^Taken with an order/, `Taken with order ${relatedOrder}`) : rest.promiseNote;
      const overReason = String(rest.overReason || '').trim() || OVER_BALANCE_NOTE;
      return Credit.createPromise(VisitAccess.promiseTakenBy({ id: ctx.userId, role: ctx.role, name: ctx.userName }, { ...rest, relatedOrder, promiseNote, confirmOver: true, overReason, requestedBy: ctx.userName, requestedByUserId: ctx.userId || null }), { takenAt: ctx.madeAt });
    }
    case 'advertisement_request': return Ads.createRequest({ ...payload, requestedByUserId: ctx.userId, requestedByName: ctx.userName });
    case 'task_update': {
      const me = { id: ctx.userId, role: ctx.role, name: ctx.userName };
      const notHis = taskStatusRefusal({ user: me, task: Tasks.getTask(payload.taskId), canCreateTasks: Perm.can(me, 'createTasks'), team: ctx.role === 'Admin' ? null : Perm.visibleSalesmanUserIds(me) });
      if (notHis) return { ok: false, error: notHis.error };
      return Tasks.markManualStatus(payload.taskId, { status: payload.status, note: payload.note, author: ctx.userName, role: ctx.role, userId: ctx.userId, byOffice: ctx.role === 'Admin' || Perm.can({ role: ctx.role }, 'createTasks') });
    }
    case 'task_create': {
      const team = ctx.role && ctx.role !== 'Admin' ? Perm.visibleSalesmanUserIds({ id: ctx.userId, role: ctx.role, name: ctx.userName }) : null;
      if (Array.isArray(team) && payload.assignedToUserId && !team.map(Number).includes(Number(payload.assignedToUserId))) return { ok: false, error: 'You can give tasks only to your own team.' };
      return Tasks.createTask({ ...payload, createdBy: ctx.userName });
    }
    case 'dispatch_save': {
      if (!dispatchSaver) throw new Error('Dispatch saves cannot be replayed here.');
      return dispatchSaver({ ...payload, author: ctx.userName, role: ctx.role, overrideReason: ctx.role === 'Admin' ? payload.overrideReason : undefined });
    }
    default: throw new Error(`unknown entity_type "${entityType}"`);
  }
}

const NEEDS_BOOKS = new Set(['order', 'order_draft_text', 'collection_promise', 'visit_start', 'dispatch_save']);
const BOOKS_WAIT = 'The books are still loading. It sends by itself in a minute.';
const waits = (more = {}) => ({ ok: false, status: 'Pending', waiting: true, error: BOOKS_WAIT, ...more });
function booksLoading(entityType, payload) {
  if (!NEEDS_BOOKS.has(entityType) || !payload?.firm) return false;
  try { resolveWarehouses(payload.firm); return false; } catch (e) { return e?.code === 'BOOKS_LOADING'; }
}

function resultError(result) {
  if (!result || result.ok !== false) return null;
  return String(result.error || result.message || 'entity application failed');
}

function applyAndPersist(id, entityType, payload, ctx, OrderDraftEngine) {
  const row = getItem(id);
  const capabilities = [].concat(REQUIRED_CAPABILITY[entityType] || []);
  if (capabilities.length && ctx.role !== 'Admin' && !capabilities.some((c) => Perm.can({ role: ctx.role }, c))) {
    const error = `Your role does not have permission to ${{ order: 'create orders', order_draft_text: 'create orders', dispatch_save: 'change dispatch' }[entityType] || capabilities[0]}.`;
    db().prepare(`UPDATE offline_sync_queue
      SET status = ?, error = ?, synced_at = NULL, updated_at = ?
      WHERE id = ?`)
      .run('Unauthorized', error, now(), id);
    return { ok: false, status: 'Unauthorized', id, error };
  }
  try {
    if (booksLoading(entityType, payload)) throw Object.assign(new Error(BOOKS_WAIT), { code: 'BOOKS_LOADING' });
    const since = cutOffSince(row);
    const { done, ...found } = since ? leftBehind(row, payload, madeSoFar(row), since) : {};
    let made = { ...madeSoFar(row), ...found };
    const keep = (more) => { made = { ...made, ...more }; db().prepare('UPDATE offline_sync_queue SET made_json = ? WHERE id = ?').run(JSON.stringify(made), id); };
    db().prepare("UPDATE offline_sync_queue SET status = 'Pending', try_at = ?, made_json = ?, updated_at = ? WHERE id = ?").run(now(), Object.keys(made).length ? JSON.stringify(made) : null, now(), id);
    let result = done || applyEntity(entityType, payload, { ...ctx, made, keep, madeAt: madeOnPhoneAt(row), oldApp: fromOldApp(row) }, OrderDraftEngine);
    if (since && saidAlready(result)) result = { ...result, ok: true, error: undefined, fromEarlierTry: true };
    if (since && savedByThatTry(entityType, result, ctx, since)) result = { ok: true, row: result.row, fromEarlierTry: true };
    const error = resultError(result);
    if (error) {
      db().prepare(`UPDATE offline_sync_queue
        SET status = ?, result_json = ?, error = ?, synced_at = NULL, try_at = '', updated_at = ?
        WHERE id = ?`)
        .run('Failed', JSON.stringify(result), error, now(), id);
      return { ok: false, status: 'Failed', id, result, error };
    }
    db().prepare(`UPDATE offline_sync_queue
      SET status = ?, result_json = ?, error = NULL, synced_at = ?, try_at = '', updated_at = ?
      WHERE id = ?`)
      .run('Synced', JSON.stringify(result ?? null), now(), now(), id);
    return { ok: true, status: 'Synced', id, result };
  } catch (e) {
    if (e?.code === 'BOOKS_LOADING') {
      db().prepare("UPDATE offline_sync_queue SET status = 'Pending', error = ?, updated_at = ? WHERE id = ?").run(BOOKS_WAIT, now(), id);
      return waits({ id });
    }
    const error = String(e.message || e);
    db().prepare(`UPDATE offline_sync_queue
      SET status = ?, result_json = NULL, error = ?, synced_at = NULL, updated_at = ?
      WHERE id = ?`)
      .run('Failed', error, now(), id);
    return { ok: false, status: 'Failed', id, error };
  }
}

export function enqueueOne({ clientId, idempotencyKey, entityType, payload, clientCreatedAt, app, userId, userName, role, firm }, orderDraftEngine) {
  if (!idempotencyKey) return { ok: false, error: 'idempotencyKey required' };
  const existing = getByKey(idempotencyKey);
  if (existing) {
    if (existing.status === 'Synced') {
      db().prepare('UPDATE offline_sync_queue SET conflict_reason = ?, updated_at = ? WHERE id = ?')
        .run(`Duplicate submission retried at ${now()}`, now(), existing.id);
      return { ok: true, status: 'Conflict', duplicate: true, id: existing.id, result: existing.result_json ? JSON.parse(existing.result_json) : null };
    }
    if (existing.status === 'Discarded') {
      return { ok: false, status: 'Failed', duplicate: true, id: existing.id, error: `The office discarded this${existing.discarded_by ? ` (${existing.discarded_by})` : ''}.` };
    }
    const storedPayload = JSON.parse(existing.payload_json || '{}');
    return {
      ...applyAndPersist(existing.id, existing.entity_type, storedPayload, { userId, userName, role }, orderDraftEngine),
      duplicate: true,
      retried: true,
    };
  }
  const ts = now();
  const r = db().prepare(`INSERT INTO offline_sync_queue (client_id, idempotency_key, entity_type, payload_json, client_created_at,
    app_format, user_id, user_name, firm, status, try_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,'Pending','',?,?)`)
    .run(clientId || null, idempotencyKey, entityType, JSON.stringify(payload || {}), clientCreatedAt || null, Number(app) > 0 ? String(Number(app)) : null, userId || null, userName || null, firm || null, ts, ts);
  const id = r.lastInsertRowid;
  return applyAndPersist(id, entityType, payload, { userId, userName, role }, orderDraftEngine);
}

export function syncBatch({ clientId, items, userId, userName, role, firm } = {}, orderDraftEngine) {
  let waiting = (items || []).some((it) => booksLoading(it.entityType, it.payload));
  const results = (items || []).map((it) => {
    if (waiting && !['Synced', 'Discarded'].includes(getByKey(it.idempotencyKey || '')?.status)) return waits();
    const r = enqueueOne({ clientId, idempotencyKey: it.idempotencyKey, entityType: it.entityType, payload: it.payload, clientCreatedAt: it.clientCreatedAt, app: it.app, userId, userName, role, firm }, orderDraftEngine);
    if (r.waiting) waiting = true;
    return r;
  });
  return {
    ok: true, total: results.length,
    synced: results.filter((r) => r.status === 'Synced').length,
    failed: results.filter((r) => r.status === 'Failed').length,
    conflicts: results.filter((r) => r.status === 'Conflict').length,
    unauthorized: results.filter((r) => r.status === 'Unauthorized').length,
    waiting: results.filter((r) => r.waiting).length,
    results,
  };
}

export const RETRYABLE = ['Failed', 'Unauthorized', 'Pending'];
export function retryItem(id, { by, role } = {}, orderDraftEngine) {
  const row = getItem(id);
  if (!row) return { ok: false, error: 'Not found.' };
  if (!RETRYABLE.includes(row.status)) return { ok: false, error: row.status === 'Discarded' ? 'This was discarded.' : 'This already went through.' };
  db().prepare('UPDATE offline_sync_queue SET retried_at = ?, retried_by = ? WHERE id = ?').run(now(), by || null, id);
  let payload = {};
  try { payload = JSON.parse(row.payload_json || '{}'); } catch { return { ok: false, error: 'The saved item cannot be read.' }; }
  const out = applyAndPersist(row.id, row.entity_type, payload, { userId: row.user_id, userName: row.user_name, role, byOffice: true }, orderDraftEngine);
  return { ...out, ...(out.waiting ? { error: 'The books are still loading. Try again in a minute.' } : {}), row: getItem(id) };
}

export function discardItem(id, { by, note } = {}) {
  const row = getItem(id);
  if (!row) return { ok: false, error: 'Not found.' };
  if (row.discarded_at) return { ok: false, error: 'Already discarded.' };
  const ts = now();
  const why = note ? String(note).slice(0, 300) : null;
  if (row.status === 'Synced') {
    if (!row.conflict_reason) return { ok: false, error: 'This went through. Nothing to discard.' };
    db().prepare('UPDATE offline_sync_queue SET discarded_at = ?, discarded_by = ?, discard_note = ?, updated_at = ? WHERE id = ?').run(ts, by || null, why, ts, id);
  } else {
    db().prepare("UPDATE offline_sync_queue SET status = 'Discarded', discarded_at = ?, discarded_by = ?, discard_note = ?, updated_at = ? WHERE id = ?").run(ts, by || null, why, ts, id);
  }
  return { ok: true, row: getItem(id) };
}

export function needsActionCount({ firm } = {}) {
  const rows = listQueue({ firm });
  const failed = rows.filter((r) => r.status === 'Failed').length;
  const unauthorized = rows.filter((r) => r.status === 'Unauthorized').length;
  const conflicts = rows.filter((r) => r.conflict_reason && !r.discarded_at).length;
  return { ok: true, failed, unauthorized, conflicts, needsAction: failed + unauthorized + conflicts };
}

export function listQueue({ firm, status, entityType } = {}) {
  let rows = db().prepare('SELECT * FROM offline_sync_queue ORDER BY created_at DESC').all();
  if (firm && firm !== '__combined__') rows = rows.filter((r) => r.firm === firm);
  if (status) rows = rows.filter((r) => r.status === status);
  if (entityType) rows = rows.filter((r) => r.entity_type === entityType);
  return rows;
}

export function getReports({ firm } = {}) {
  const rows = listQueue({ firm });
  const failed = rows.filter((r) => r.status === 'Failed').length;
  const unauthorized = rows.filter((r) => r.status === 'Unauthorized').length;
  const openConflict = (r) => r.conflict_reason && !r.discarded_at;
  const conflicts = rows.filter(openConflict).length;
  return {
    cards: {
      total: rows.length,
      pending: rows.filter((r) => r.status === 'Pending').length,
      synced: rows.filter((r) => r.status === 'Synced').length,
      failed,
      conflicts,
      unauthorized,
      discarded: rows.filter((r) => r.status === 'Discarded').length,
      needsAction: failed + unauthorized + conflicts,
    },
    offlineOrders: rows.filter((r) => r.entity_type === 'order' && r.status === 'Synced'),
    failedSync: rows.filter((r) => r.status === 'Failed'),
    unauthorizedSync: rows.filter((r) => r.status === 'Unauthorized'),
    conflictLog: rows.filter(openConflict),
    pendingSync: rows.filter((r) => r.status === 'Pending'),
    discardedSync: rows.filter((r) => r.discarded_at),
  };
}
