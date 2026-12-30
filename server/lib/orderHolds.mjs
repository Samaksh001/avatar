import * as CreditStore from './creditControlStore.mjs';
import * as OrderStore from './orderManagementStore.mjs';
import { normName, round2 } from './util.mjs';
import { seesNoMoney, withoutFigures } from './dispatcherMoney.mjs';

const partyKey = (firm, party) => `${firm || ''}::${normName(party)}`;
const orderKey = (firm, orderNumber) => `${firm || ''}::${String(orderNumber || '').trim().toUpperCase()}`;

export function holdIndex(firm) {
  let rows = [];
  try { rows = CreditStore.listHolds(firm && firm !== '__combined__' ? firm : undefined, 'Active') || []; } catch { rows = []; }
  const shop = new Map(), byOrder = new Map();
  for (const h of rows) {
    const ref = String(h.order_ref || '').trim();
    if (ref) { if (!byOrder.has(orderKey(h.firm, ref))) byOrder.set(orderKey(h.firm, ref), h); }
    else if (!shop.has(partyKey(h.firm, h.retailer_ledger_name))) shop.set(partyKey(h.firm, h.retailer_ledger_name), h);
  }
  return { shop, byOrder };
}

function view(h, kind, extra = {}) {
  const amount = Number(h?.required_promise_amount) > 0 ? Number(h.required_promise_amount) : Number(h?.outstanding_amount) || 0;
  return {
    onHold: true, kind, holdId: h?.id ?? null,
    reason: String(h?.hold_reason || '').trim() || 'Payment due',
    amount: round2(amount),
    since: h?.created_at || null,
    retailer: h?.retailer_ledger_name || null,
    orderRef: h?.order_ref || null,
    ...extra,
  };
}

function approvedSince(h, order) {
  return !!order && order.status !== 'Payment Hold' && !!order.approved_at && !!h?.created_at && String(order.approved_at) > String(h.created_at);
}
function appOrderOf(idx, firm, orderNumber) {
  if (!idx.orders) {
    idx.orders = new Map();
    try { for (const o of OrderStore.listOrders({ firm: firm && firm !== '__combined__' ? firm : undefined }) || []) idx.orders.set(orderKey(o.firm, o.order_number), o); } catch {  }
  }
  return idx.orders.get(orderKey(firm, orderNumber)) || null;
}

export function holdForParty(firm, party, orderNumber, index = null, order = null) {
  if (!firm || !party) return null;
  const idx = index || holdIndex(firm);
  const own = orderNumber ? idx.byOrder.get(orderKey(firm, orderNumber)) : null;
  if (own && !approvedSince(own, order || appOrderOf(idx, firm, orderNumber))) return view(own, 'order');
  const shop = idx.shop.get(partyKey(firm, party));
  return shop ? view(shop, 'shop') : null;
}

export function holdForOrder(order, index = null) {
  if (!order) return null;
  const idx = index || holdIndex(order.firm);
  if (order.status === 'Payment Hold') {
    const h = idx.byOrder.get(orderKey(order.firm, order.order_number)) || null;
    return view(h || { id: order.linked_hold_id || null, hold_reason: order.payment_hold_reason, outstanding_amount: order.outstanding_amount, retailer_ledger_name: order.retailer_ledger_name, order_ref: order.order_number, created_at: order.updated_at }, 'order');
  }
  if (['Rejected', 'Cancelled'].includes(order.status)) return null;
  return holdForParty(order.firm, order.retailer_ledger_name, order.order_number, idx, order);
}

export function isOrderOnHold(ref) {
  let order = null;
  if (ref && typeof ref === 'object') order = ref;
  else if (/^\d+$/.test(String(ref || ''))) order = OrderStore.getOrder(Number(ref));
  else if (ref) order = (OrderStore.listOrders({ search: String(ref) }) || []).find((o) => String(o.order_number).toUpperCase() === String(ref).trim().toUpperCase()) || null;
  if (!order) return null;
  return holdForOrder(order);
}

const DISPATCH_FORWARD = ['Packed', 'Partially Dispatched', 'Dispatched', 'In Transport'];
export function dispatchHoldStop({ firm, orderNumber, party, status, role, author, overrideReason, action = 'pack or send it' } = {}) {
  if (status != null && !DISPATCH_FORWARD.includes(status)) return null;
  const hold = holdForParty(firm, party, orderNumber);
  if (!hold) return null;
  const why = String(overrideReason || '').trim();
  if (why && role === 'Admin') {
    try { OrderStore.audit({ firm, action: 'Payment hold overridden at dispatch', entity: 'dispatch', note: `${orderNumber} · ${party}: ${why}`.slice(0, 500), author, before: { hold } }); } catch {  }
    return null;
  }
  return { ok: false, error: holdMessage(hold, action, role), onHold: hold, canOverride: role === 'Admin' };
}

export function withDispatchHolds(out, firm) {
  const rows = Array.isArray(out?.rows) ? out.rows : null;
  if (!rows || !rows.length) return out;
  const idx = holdIndex(firm);
  for (const r of rows) {
    const h = r ? holdForParty(r.firm || firm, r.retailer, r.orderNumber, idx) : null;
    if (h) r.paymentHold = h;
  }
  return out;
}
export function withDispatchHold(detail, firm) {
  if (!detail || detail.ok === false) return detail;
  const h = holdForParty(detail.firm || firm, detail.retailer, detail.orderNumber);
  return h ? { ...detail, paymentHold: h } : detail;
}

export function activeOrderHolds(order) {
  if (!order?.firm || !order?.order_number) return [];
  let rows = [];
  try { rows = CreditStore.listHolds(order.firm, 'Active') || []; } catch { rows = []; }
  const no = String(order.order_number).trim().toUpperCase();
  return rows.filter((h) => (Number(order.linked_hold_id) > 0 && Number(h.id) === Number(order.linked_hold_id))
    || (String(h.order_ref || '').trim().toUpperCase() === no && normName(h.retailer_ledger_name) === normName(order.retailer_ledger_name)));
}

export function holdById(id) {
  if (!(Number(id) > 0)) return null;
  try { return (CreditStore.listHolds(undefined) || []).find((h) => Number(h.id) === Number(id)) || null; } catch { return null; }
}

export function holdMessage(hold, action = 'go ahead', role = '') {
  if (!hold) return '';
  const who = hold.kind === 'shop' ? 'This shop is on payment hold' : 'This order is on payment hold';
  if (seesNoMoney({ role })) return `${who}: ${withoutFigures(hold.reason) || 'payment due'}. Do not pack or send it until the office releases the hold.`;
  return `${who}: ${hold.reason}${hold.amount > 0 ? ` (owed ₹${Math.round(hold.amount).toLocaleString('en-IN')} when it was held)` : ''}. Release the hold first, or the owner can ${action} anyway with a reason.`;
}

export function restoreOrderFromHold(order, { author, role, note } = {}) {
  if (!order || order.status !== 'Payment Hold') return { ok: false, error: 'Order is not on hold' };
  const restoreTo = order.pre_hold_status || 'Submitted';
  OrderStore.updateOrderFields(order.id, { payment_hold_reason: null, pre_hold_status: null });
  return OrderStore.transitionStatus(order.id, restoreTo, { author, role, note: note || `Hold released, back to ${restoreTo}` });
}

export function releaseOrdersForHold(hold, { author, role } = {}) {
  if (!hold) return [];
  const ref = String(hold.order_ref || '').trim().toUpperCase();
  const held = (OrderStore.listOrders({ firm: hold.firm, status: 'Payment Hold' }) || [])
    .filter((o) => Number(o.linked_hold_id) === Number(hold.id) || (ref && String(o.order_number).toUpperCase() === ref && normName(o.retailer_ledger_name) === normName(hold.retailer_ledger_name)));
  const out = [];
  for (const o of held) {
    const r = restoreOrderFromHold(o, { author, role, note: `Hold released in Credit Control${author ? ` by ${author}` : ''}, back to ${o.pre_hold_status || 'Submitted'}` });
    out.push({ id: o.id, orderNumber: o.order_number, ok: r?.ok !== false, status: r?.order?.status || null });
  }
  return out;
}
