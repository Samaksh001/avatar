// What other orders already count on: goods approved but not billed yet, and money ordered but not billed yet.
// Tally only knows about both once the bill is made.
import * as Store from './orderManagementStore.mjs';
import { round2, normName } from './util.mjs';

export const PROMISE_DAYS = 45; // an approved order never billed in this time is taken as dropped
const APPROVED = ['Approved', 'Partially Approved', 'Sent to Dispatch'];
const WAITING = ['Submitted', 'Shortage Pending'];
export const isApproved = (o) => APPROVED.includes(o.status) || (o.status === 'Payment Hold' && APPROVED.includes(o.pre_hold_status));
const isOpen = (o) => isApproved(o) || WAITING.includes(o.status) || o.status === 'Payment Hold';

export function billedOrderIds(ids) {
  const list = [...new Set((ids || []).map(Number).filter(Number.isFinite))];
  const out = new Set();
  for (let i = 0; i < list.length; i += 500) {
    const part = list.slice(i, i + 500);
    try { for (const r of Store.metaDb().prepare(`SELECT DISTINCT order_id FROM order_bill_links WHERE main = 1 AND order_id IN (${part.map(() => '?').join(',')})`).all(...part)) out.add(Number(r.order_id)); }
    catch { return out; } // no bill has been linked on this server yet
  }
  return out;
}

function notBilled(rows, now) {
  const since = new Date(now - PROMISE_DAYS * 86_400_000).toISOString();
  const recent = rows.filter((o) => String(o.approved_at || o.created_at || '') >= since);
  const billed = billedOrderIds(recent.map((o) => o.id));
  return recent.filter((o) => !billed.has(Number(o.id)));
}

const promisedQty = (it) => Number(it.approved_qty != null ? it.approved_qty : it.ordered_qty) || 0;
/** taxOf(item) gives the GST share, for example 0.18; leave it out for the value before GST. */
export function orderValue(order, items = null, taxOf = null) {
  if (!isApproved(order) && !taxOf) return round2(Number(order.total_amount) || 0);
  const lines = items || Store.getOrderItems(order.id);
  const qty = (it) => (isApproved(order) ? promisedQty(it) : Number(it.ordered_qty) || 0);
  return round2(lines.reduce((a, it) => a + qty(it) * (Number(it.rate) || 0) * (1 + (taxOf?.(it) || 0)), 0));
}

/** normName(item) -> pieces approved on other orders of this company and not billed yet. */
export function promisedStock(firm, { except = null, now = Date.now() } = {}) {
  const out = new Map();
  const orders = notBilled(Store.listOrders({ firm }).filter((o) => isApproved(o) && Number(o.id) !== Number(except)), now);
  for (const o of orders) for (const it of Store.getOrderItems(o.id)) {
    const q = promisedQty(it);
    if (q > 0) out.set(normName(it.stock_item_name), round2((out.get(normName(it.stock_item_name)) || 0) + q));
  }
  return out;
}

/** The shop's other orders that are not on a bill yet. */
export function openOrdersOf(firm, retailer, { except = null, now = Date.now(), taxOf = null } = {}) {
  const rows = notBilled(Store.listOrders({ firm, retailerLedgerName: retailer }).filter((o) => isOpen(o) && Number(o.id) !== Number(except)), now);
  return { count: rows.length, value: round2(rows.reduce((a, o) => a + orderValue(o, null, taxOf), 0)) };
}
export const stillToBill = (order) => !!order && (isOpen(order) || order.status === 'Draft') && !billedOrderIds([order.id]).has(Number(order.id));

/** Adds free_stock (books less what is promised elsewhere) and fits_qty (what this line can really have; the same item on two lines shares the stock). */
export function withFreeStock(items, promised) {
  const left = new Map();
  return (items || []).map((it) => {
    if (it.available_stock == null) return it;
    const key = normName(it.stock_item_name);
    const taken = promised.get(key) || 0;
    const free = round2(Number(it.available_stock) - taken);
    const now = left.has(key) ? left.get(key) : Math.max(0, free);
    const fits = round2(Math.min(Number(it.ordered_qty) || 0, now));
    left.set(key, round2(now - fits));
    return { ...it, promised_stock: taken, free_stock: free, fits_qty: fits };
  });
}

/** Items that would go below zero, summed over the lines. qtyOf says how many are being approved on a line. */
export function shortItems(items, qtyOf = (it) => Number(it.ordered_qty) || 0) {
  const by = new Map();
  for (const it of items || []) {
    if (it.free_stock == null) continue;
    const need = Number(qtyOf(it)) || 0;
    if (!(need > 0)) continue;
    const key = normName(it.stock_item_name);
    const row = by.get(key) || { item: it.stock_item_name, inStock: it.free_stock, inBooks: round2(Number(it.available_stock)), promised: it.promised_stock || 0, ordered: 0 };
    row.ordered = round2(row.ordered + need);
    by.set(key, row);
  }
  return [...by.values()].filter((r) => r.inStock - r.ordered < -0.0005).map((r) => ({ ...r, after: round2(r.inStock - r.ordered) }));
}
