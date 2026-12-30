import { db as iamDb, listNotifications, markNotificationRead, juniorsOf } from './iamDirectory.mjs';
import { visitReviewStates } from './fieldForce.mjs';
import { sameBusiness } from './companyFamily.mjs';
import { getOrder } from './orderManagementStore.mjs';
import { shopOwnerResolver } from './partyNotify.mjs';

const KINDS = [
  { key: 'visit_flagged', label: 'Visit flagged', test: (n) => n.entityType === 'visit' },
  { key: 'order_new', label: 'New order', test: (n) => n.entityType === 'order' && /^new order (submitted|to approve|from the shop app)/i.test(n.title || '') },
  { key: 'order_tally', label: 'Order not in Tally', test: (n) => n.entityType === 'order_tally_export' || (n.entityType === 'order' && /tally/i.test(n.title || '')) },
  { key: 'order_update', label: 'Order update', test: (n) => n.entityType === 'order' },
  { key: 'wa_reply', label: 'WhatsApp reply needed', test: (n) => n.entityType === 'wa_conversation' },
  { key: 'ai_digest', label: 'AI daily findings', test: (n) => n.entityType === 'ai_daily_digest' },
  { key: 'bill_dispatched', label: 'Bill dispatched', test: (n) => n.entityType === 'bill_confirmation' },
  { key: 'bill_released', label: 'Bill hold released', test: (n) => n.entityType === 'bill_hold' && /released/i.test(n.title || '') },
  { key: 'bill_held', label: 'Bill held', test: (n) => n.entityType === 'bill_hold' },
  { key: 'dispatch', label: 'Dispatch update', test: (n) => n.entityType === 'dispatch' },
  { key: 'shortage', label: 'Stock short', test: (n) => n.entityType === 'shortage' },
  { key: 'stock_min', label: 'Below minimum stock', test: (n) => n.entityType === 'stock_min' },
  { key: 'promise', label: 'Payment promise', test: (n) => n.entityType === 'promise' },
  { key: 'hold', label: 'Shop on hold', test: (n) => n.entityType === 'hold' },
  { key: 'statement', label: 'Statement dispute', test: (n) => n.entityType === 'confirmation_request' || n.entityType === 'dispute' },
  { key: 'ad_request', label: 'Advertisement', test: (n) => n.entityType === 'ad_request' },
  { key: 'sales_target', label: 'Sales target', test: (n) => n.entityType === 'sales_target' },
  { key: 'task', label: 'Task', test: (n) => /^(task|task_create|product_task)$/.test(n.entityType || '') || n.module === 'Task' },
  { key: 'complaint', label: 'Complaint', test: (n) => /complaint|service_ticket/.test(n.entityType || '') },
  { key: 'shop_better', label: 'Shop found it cheaper or better', test: (n) => n.entityType === 'retailer_account' && / found something (cheaper|better) \(BE-\d+\)| sent the product for BE-\d+/.test(n.title || '') },
  { key: 'shop_request', label: 'Shop asked for an item', test: (n) => n.entityType === 'retailer_account' && / asked for an? /.test(n.title || '') },
  { key: 'shop_message', label: 'Shop message', test: (n) => n.entityType === 'retailer_account' },
];

export function shopFromTitle(title) {
  const t = String(title || '');
  const m = t.match(/^(.+?) (?:found something (?:cheaper|better) \(BE-|sent the product for BE-|asked for an? )/) || t.match(/^Message from (.+)$/);
  return m ? m[1].trim() : null;
}

export const DEFAULT_MUTED = ['ai_digest', 'bill_dispatched', 'bill_released'];

function slug(s) { return String(s || 'general').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'general'; }

export function kindOf(n) {
  const k = KINDS.find((x) => { try { return x.test(n); } catch { return false; } });
  if (k) return { key: k.key, label: k.label };
  return { key: `x_${slug(n.entityType || n.module)}`, label: n.module || 'Other' };
}

function partyFromMessage(kind, n) {
  const msg = String(n.message || '');
  const dot = msg.split(' · ');
  let m;
  switch (kind) {
    case 'order_new': case 'order_update': case 'order_tally':
      if ((m = msg.match(/ for (.+?) was approved/))) return m[1];
      return dot.length >= 2 ? dot[1].replace(/ — .*$/, '').trim() : null;
    case 'bill_dispatched': case 'bill_held': case 'bill_released': case 'dispatch':
      return dot.length >= 2 ? dot[1].replace(/: [^:]*$/, '').replace(/ → .*$/, '').trim() : null;
    case 'visit_flagged':
      return (m = msg.match(/ @ (.+?): (Instant Order|Location Mismatch)/)) ? m[1] : null;
    case 'promise':
      return (m = msg.match(/^(?:[^:]+: )?(.+?) (?:—|promised)/)) ? m[1].trim() : null;
    case 'hold':
      return (m = msg.match(/^(.+?)(?: \(.*\))? is on hold/)) ? m[1].trim() : null;
    case 'statement':
      return (m = msg.match(/^(.+?) disputed /)) ? m[1] : null;
    case 'ad_request':
      return (m = msg.match(/ for (.+?)(?::| was )/)) ? m[1] : null;
    case 'shop_better': case 'shop_request': case 'shop_message':
      return shopFromTitle(n.title);
    default: return null;
  }
}

let schemaReady = false;
function prefsDb() {
  const d = iamDb();
  if (!schemaReady) {
    d.exec(`CREATE TABLE IF NOT EXISTS notification_kind_prefs (
      user_id INTEGER NOT NULL,
      kind TEXT NOT NULL,
      muted INTEGER NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, kind)
    )`);
    schemaReady = true;
  }
  return d;
}

export function mutedKindsFor(userId) {
  const set = new Set(DEFAULT_MUTED);
  if (userId == null) return set;
  for (const r of prefsDb().prepare('SELECT kind, muted FROM notification_kind_prefs WHERE user_id = ?').all(userId)) {
    if (r.muted) set.add(r.kind); else set.delete(r.kind);
  }
  return set;
}

export function setKindMuted(userId, kind, muted) {
  const key = String(kind || '').trim();
  if (!userId) return { ok: false, error: 'Sign in first.' };
  if (!/^[a-z0-9_]{1,48}$/.test(key)) return { ok: false, error: 'Unknown alert kind.' };
  prefsDb().prepare(`INSERT INTO notification_kind_prefs (user_id, kind, muted, updated_at) VALUES (?,?,?,?)
    ON CONFLICT(user_id, kind) DO UPDATE SET muted = excluded.muted, updated_at = excluded.updated_at`)
    .run(userId, key, muted ? 1 : 0, new Date().toISOString());
  return { ok: true, kind: key, muted: !!muted };
}

function enrich(rows, muted) {
  const visitIds = [];
  const out = rows.map((n) => {
    const k = kindOf(n);
    if (k.key === 'visit_flagged' && n.entityId) visitIds.push(Number(n.entityId));
    return { ...n, kind: k.key, kindLabel: k.label, muted: muted.has(k.key), party: n.party || partyFromMessage(k.key, n), done: null };
  });
  let states = new Map();
  try { states = visitReviewStates(visitIds); } catch {  }
  for (const n of out) {
    if (n.kind !== 'visit_flagged') continue;
    const st = states.get(Number(n.entityId));
    if (st && st.review_status && st.review_status !== 'Pending Review') {
      n.done = `Checked: ${st.review_status}${st.reviewed_by ? ` by ${st.reviewed_by}` : ''}`;
      if (n.status === 'Unread') n.status = 'Read';
    }
  }
  const orders = new Map();
  for (const n of out) {
    if (n.kind !== 'order_new' || !n.entityId) continue;
    let o = orders.get(n.entityId);
    if (o === undefined) { try { o = getOrder(Number(n.entityId)); } catch { o = null; } orders.set(n.entityId, o); }
    if (o && o.status && o.status !== 'Submitted') {
      n.done = `Already ${String(o.status).toLowerCase()}`;
      if (n.status === 'Unread') n.status = 'Read';
    }
  }
  return out;
}

export const KEEP_DAYS = 30;
const STATE_TYPES = new Set(['sync_watchdog', 'whatsapp_link']);
const SALES_ROLES = new Set(['Salesman', 'Senior Salesman']);

export function sameFirm(rowFirm, firm) {
  if (!firm || firm === '__combined__' || !rowFirm || rowFirm === '__combined__') return true;
  return rowFirm === firm || sameBusiness(rowFirm, firm);
}

export function groupKey(n) {
  if (STATE_TYPES.has(n.entityType)) return `state|${n.entityType}|${n.firm || ''}`;
  return ['same', n.kind, n.firm || '', n.entityType || '', n.entityId || '', n.party || '', n.title || '', n.message || ''].join('|');
}

export function collapseRepeats(rows) {
  const out = [];
  const by = new Map();
  for (const n of rows) {
    const k = groupKey(n);
    const g = by.get(k);
    if (!g) { const first = { ...n, ids: [n.id], repeats: 1, firstAt: n.createdAt }; by.set(k, first); out.push(first); continue; }
    g.ids.push(n.id); g.repeats += 1;
    if (String(n.createdAt || '') < String(g.firstAt || '')) g.firstAt = n.createdAt;
    if (n.status === 'Unread' && !g.done) g.status = 'Unread';
  }
  return out;
}

function onlyMine(rows, userId, role) {
  if (!SALES_ROLES.has(role)) return rows;
  const mine = new Set([Number(userId)]);
  if (role === 'Senior Salesman') { try { for (const j of juniorsOf(userId)) mine.add(Number(j)); } catch {  } }
  const resolvers = new Map();
  const ownersOf = (firm, party) => {
    if (!resolvers.has(firm)) { let r = () => []; try { r = shopOwnerResolver(firm); } catch {  } resolvers.set(firm, r); }
    try { return resolvers.get(firm)(party) || []; } catch { return []; }
  };
  return rows.filter((n) => {
    if (!n.broadcast) return true;
    let party = n.party;
    if (!party && n.entityType === 'order') { try { party = getOrder(Number(n.entityId))?.retailer_ledger_name || null; } catch { party = null; } }
    if (!party) return !SHOP_ITEM_TYPES.has(n.entityType);
    return ownersOf(n.firm, party).some((id) => mine.has(Number(id)));
  });
}
const SHOP_ITEM_TYPES = new Set(['bill_hold', 'order', 'hold', 'promise', 'dispatch', 'shortage', 'bill', 'complaint', 'confirmation_request', 'retailer_account', 'spare_request', 'statement_dispute', 'replacement']);

function cutoffIso(at = Date.now()) { return new Date(at - KEEP_DAYS * 86400_000).toISOString(); }

export function listForUser(userId, role, { all = false, limit = 200, firm = null, at = Date.now() } = {}) {
  const muted = mutedKindsFor(userId);
  const raw = listNotifications(userId, role, { limit: all ? Math.max(limit * 2, 400) : limit * 4 }).filter((n) => sameFirm(n.firm, firm));
  let rows = onlyMine(enrich(raw, muted), userId, role);
  if (!all) { const cut = cutoffIso(at); rows = rows.filter((n) => !n.muted && String(n.createdAt || '') >= cut); }
  return moneyFirst(collapseRepeats(rows), role).slice(0, limit);
}

const MONEY_KINDS = new Set(['promise', 'statement', 'hold', 'bill_held', 'bill_released']);
function moneyFirst(rows, role) {
  if (role !== 'Accountant') return rows;
  const top = (n) => n.status === 'Unread' && MONEY_KINDS.has(n.kind);
  return [...rows.filter(top), ...rows.filter((n) => !top(n))];
}

export function markRead(id, userId, role) {
  const want = Number(id);
  const rows = onlyMine(enrich(listNotifications(userId, role, { limit: 2000 }), mutedKindsFor(userId)), userId, role);
  const hit = rows.find((n) => Number(n.id) === want);
  if (!hit) return markNotificationRead(want, userId);
  const key = groupKey(hit);
  let marked = 0;
  for (const n of rows) {
    if (groupKey(n) !== key || n.status !== 'Unread') continue;
    markNotificationRead(n.id, userId); marked++;
  }
  if (!marked) markNotificationRead(want, userId);
  return { ok: true, marked: Math.max(1, marked) };
}

export function kindSummary(userId, role, { firm = null } = {}) {
  const muted = mutedKindsFor(userId);
  const rows = onlyMine(enrich(listNotifications(userId, role, { limit: 2000 }).filter((n) => sameFirm(n.firm, firm)), muted), userId, role);
  const by = new Map();
  for (const n of rows) {
    let k = by.get(n.kind);
    if (!k) { k = { key: n.kind, label: n.kindLabel, total: 0, unread: 0, muted: n.muted, mutedByDefault: DEFAULT_MUTED.includes(n.kind), latestAt: n.createdAt }; by.set(n.kind, k); }
    k.total++; if (n.status === 'Unread') k.unread++;
  }
  for (const key of DEFAULT_MUTED) {
    if (!by.has(key)) by.set(key, { key, label: (KINDS.find((x) => x.key === key) || {}).label || key, total: 0, unread: 0, muted: muted.has(key), mutedByDefault: true, latestAt: null });
  }
  return { ok: true, defaultMuted: DEFAULT_MUTED, kinds: [...by.values()].sort((a, b) => b.total - a.total) };
}
