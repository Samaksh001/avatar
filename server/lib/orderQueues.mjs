
export const OPEN_ORDER_STATUSES = Object.freeze(['Draft', 'Submitted', 'Approved', 'Partially Approved', 'Payment Hold', 'Shortage Pending', 'Sent to Dispatch']);
export const TO_CHECK_STATUSES = Object.freeze(['Submitted', 'Payment Hold', 'Shortage Pending']);
export const READY_TO_DISPATCH_STATUSES = Object.freeze(['Approved', 'Partially Approved']);
const CLOSED = ['Rejected', 'Cancelled'];

export function isOpenOrder(order) { return !!order && OPEN_ORDER_STATUSES.includes(order.status); }
export function isToCheck(order) { return !!order && TO_CHECK_STATUSES.includes(order.status); }
export function isReadyToDispatch(order) { return !!order && READY_TO_DISPATCH_STATUSES.includes(order.status); }
export function isTallyFailed(order) { return !!order && order.tally_export_status === 'Failed' && !CLOSED.includes(order.status); }
export const SHOP_ORDER_AUTHOR = /retailer|order page|shop app/i;
export function isShopOwnOrder(order) { return !!order && SHOP_ORDER_AUTHOR.test(String(order.created_by || '')); }
export function isShopOrderWaiting(order) { return isShopOwnOrder(order) && isToCheck(order); }
export function isWaitingOnOffice(order) { return isToCheck(order) || isReadyToDispatch(order) || isTallyFailed(order); }

export function orderQueueCounts(rows) {
  const out = { open: 0, toCheck: 0, readyToDispatch: 0, tallyFailed: 0 };
  for (const r of rows || []) {
    if (isOpenOrder(r)) out.open += 1;
    if (isToCheck(r)) out.toCheck += 1;
    if (isReadyToDispatch(r)) out.readyToDispatch += 1;
    if (isTallyFailed(r)) out.tallyFailed += 1;
  }
  return out;
}

export const ORDER_SOURCES = Object.freeze(['Salesman app', 'WhatsApp', 'Retailer app', 'Office']);
export function orderSourceOf(order, channel = null) {
  const c = channel || order?.source_channel || null;
  if (isShopOwnOrder(order) || c === 'retailer_app') return 'Retailer app';
  if (c === 'whatsapp') return 'WhatsApp';
  if (c === 'mobile') return 'Salesman app';
  return 'Office';
}

export function shopOrdersElsewhere(rows, firm, mayOpen = () => true) {
  if (!firm || firm === '__combined__') return [];
  const by = new Map();
  for (const r of rows || []) {
    if (!r || !r.firm || r.firm === firm || !isShopOrderWaiting(r)) continue;
    by.set(r.firm, (by.get(r.firm) || 0) + 1);
  }
  return [...by.entries()].filter(([f]) => mayOpen(f)).map(([f, waiting]) => ({ firm: f, waiting })).sort((a, b) => b.waiting - a.waiting);
}
