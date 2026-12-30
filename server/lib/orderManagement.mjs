import { isShop, resolveWarehouses } from './warehouseRuntime.mjs';
import { computeOutstanding } from './reports.mjs';
import { round2, normName } from './util.mjs';
import { mergeStockSearchResults, rankStockSearch } from './stockSearch.mjs';
import * as Store from './orderManagementStore.mjs';
import { inCombinedScope } from './combinedFirms.mjs';
import * as Credit from './creditControl.mjs';
import { getActivePriceForItem } from './pricing/activePriceLookup.mjs';
import { getRetailerItemPrice, resolveRetailerPriceLevel } from './pricing/retailerPricingCore.mjs';
import { itemsBilledTo } from './lastBilledRate.mjs';
import { pickCatalogueRows, repriceForRetailer } from './orderPickPricing.mjs';
import { orderQueueCounts } from './orderQueues.mjs';
import { lineChecks, worklistCounts } from './orderWorklist.mjs';
import { rememberOrderLine } from './aiOrderWriterCore.mjs';
import * as PI from './productIntelligence.mjs';
import * as Iam from './iamDirectory.mjs';
import { notifyPartySalesman, salesmanUserIdsFor } from './partyNotify.mjs';
import { notifyNewToPack } from './dispatchNotify.mjs';
import { bellNewOrder } from './orderBells.mjs';
import { orderItemsNumberError } from './securityRules.mjs';
import { companyFamily, isTestingCompany, successionOf } from './companyFamily.mjs';
import * as OrderHolds from './orderHolds.mjs';
import * as OrderRepeats from './orderRepeats.mjs';
import { billedOrderIds, openOrdersOf, orderValue, promisedStock, shortItems, stillToBill, withFreeStock } from './orderPromised.mjs';
import { isOverCreditLimit } from './creditLimitRule.mjs';
import { changedSince, linesKeyOf, stockShortOf, lineChangeText } from './orderApprovalRules.mjs';
import { unitForLine, unitMismatchNote, unitsDiffer, withoutUnitNote } from './orderUnits.mjs';
import * as DispatchItems from './dispatchItemsStore.mjs';
import { orderMadeForShop } from './fieldForce.mjs';
import * as TallyAttempts from './tallyExportAttempts.mjs';
import { APP_KEY_PREFIX, mergeItems } from './dispatchProgress.mjs';
export { stockShortOf, lineChangeText };


function notifyOrderEvent(order, { title, message, priority = 'Normal' }) {
  try {
    if (order.salesman_user_id) Iam.notify({ userId: order.salesman_user_id, firm: order.firm, title, message, module: 'Orders', entityType: 'order', entityId: order.id, priority, party: order.retailer_ledger_name });
    else notifyPartySalesman({ firm: order.firm, party: order.retailer_ledger_name, title, message, module: 'Orders', entityType: 'order', entityId: order.id, priority });
  } catch {  }
}

function resolveSalesmanUserId({ firm, retailerLedgerName, tallySalesmanGroup }) {
  try {
    const manual = Iam.getRetailerMapping(firm, retailerLedgerName);
    if (manual && manual.assigned_salesman_user_id) return manual.assigned_salesman_user_id;
  } catch {  }
  const byGroup = tallySalesmanGroup ? Iam.salesmanProfileIndex().get(normName(tallySalesmanGroup)) || null : null;
  if (byGroup) return byGroup;
  try {
    const owners = salesmanUserIdsFor(firm, retailerLedgerName, tallySalesmanGroup);
    if (owners.length === 1) return owners[0];
  } catch {  }
  return null;
}

export const isReplacementGodown = (g) => /repla\w*ment/i.test(String(g || ''));
export function sellableQty(wh, name, closingQty) {
  const split = wh?.godownSource === 'tally' ? wh.godownStock?.get(normName(name)) : null;
  if (!split) return round2(Number(closingQty) || 0);
  let q = 0;
  for (const [g, v] of split) if (!isReplacementGodown(g)) q += Number(v) || 0;
  return round2(q);
}

export function stockItemSearch({ firm, search = '', elsewhere = null }) {
  const whs = resolveWarehouses(firm);
  if (!whs.length) return { rows: [] };
  const perCompany = whs.map((wh) => ({
    rows: rankStockSearch(wh.stockSummary, search, { metaOf: (r) => wh.itemMeta?.get(normName(r.name)) })
      .map((r) => {
        const split = wh.godownSource === 'tally' ? wh.godownStock?.get(normName(r.name)) : null;
        return { name: r.name, group: r.group, unit: wh.itemMeta?.get(normName(r.name))?.unit || '', closingQty: sellableQty(wh, r.name, r.closingQty), ...(split ? { godowns: Object.fromEntries(split), godownsAt: wh.godownStockAt } : {}) };
      }),
  }));
  if (perCompany.length > 1) return mergeStockSearchResults(perCompany, search);
  // One company's own stock, with what the other companies hold beside it, never added in.
  const others = typeof elsewhere === 'function' ? resolveWarehouses('__combined__').filter((w) => w.key !== whs[0].key && elsewhere(w.key)) : [];
  if (others.length) {
    const held = others.map((w) => ({ w, qty: new Map((w.stockSummary || []).map((r) => [normName(r.name), sellableQty(w, r.name, r.closingQty)])) }));
    for (const r of perCompany[0].rows) {
      const has = held.map(({ w, qty }) => ({ firm: w.key, name: w.name, qty: Number(qty.get(normName(r.name))) || 0 })).filter((x) => x.qty > 0);
      if (has.length) r.elsewhere = has;
    }
  }
  return perCompany[0];
}
function retailerPriceOrNull(firm, retailerLedgerName, itemName) {
  let r = null;
  try { r = getRetailerItemPrice({ firm, retailerLedgerName, itemName }); } catch { r = null; }
  return r?.ok && Number(r.rate) > 0 ? { rate: round2(Number(r.rate)), priceLevel: r.priceLevel || null, source: r.source || null } : null;
}

export function pickCatalogue({ firm }) {
  const whs = resolveWarehouses(firm);
  const rows = pickCatalogueRows(whs, { listRate: (name) => getActivePriceForItem(name)?.sellingPrice });
  return { rows, builtAt: new Date().toISOString().slice(0, 10) };
}

export function offlineShopRates({ firm, retailerLedgerName }) {
  const wh = resolveWarehouses(firm)[0];
  const own = {};
  for (const name of itemsBilledTo(wh, retailerLedgerName).slice(0, 1500)) {
    const p = retailerPriceOrNull(firm, retailerLedgerName, name);
    if (p?.source === 'last_billed_rate') own[name] = p.rate;
  }
  const lv = resolveRetailerPriceLevel({ firm, retailerLedgerName });
  return { level: lv.status === 'assigned' ? lv.priceLevel : null, own };
}
export async function offlineLevelRates({ firm, retailerLedgerName }) {
  const lv = resolveRetailerPriceLevel({ firm, retailerLedgerName });
  const rates = {}; const any = {};
  let n = 0;
  for (const wh of resolveWarehouses(firm)) {
    for (const { name } of wh.stockSummary || []) {
      if (!name) continue;
      if (lv.status === 'assigned') {
        const p = retailerPriceOrNull(firm, retailerLedgerName, name);
        if (p?.source === 'tally_price_level') rates[name] = p.rate;
      }
      const base = retailerPriceOrNull(firm, undefined, name);
      if (base && !String(base.source).startsWith('default_price_list')) any[name] = { rate: base.rate, src: base.source };
      n += 1;
      if (n % 100 === 0) await new Promise((r) => { setImmediate(r); });
    }
  }
  return { level: lv.status === 'assigned' ? lv.priceLevel : null, rates, any };
}

export function priceItemsForRetailer({ firm, retailerLedgerName, items }) {
  return repriceForRetailer(items, {
    retailerRate: (name) => getRetailerItemPrice({ firm, retailerLedgerName, itemName: name }),
    listRate: (name) => getActivePriceForItem(name)?.sellingPrice,
  });
}

export function priceLookup({ firm, itemName }) { return { price: getActivePriceForItem(itemName) }; }
export function productStatusLookup({ firm, itemName }) { return { status: PI.getProductStatusByName({ firm, itemName }) }; }

export const PRICE_BATCH_LIMIT = 200;
export function priceLookupBatch({ firm, itemNames, retailerLedgerName }) {
  const names = Array.from(new Set((itemNames || [])
    .map((n) => (typeof n === 'string' ? n.trim() : ''))
    .filter(Boolean)))
    .slice(0, PRICE_BATCH_LIMIT);
  const rows = names.map((itemName) => ({
    itemName,
    price: getActivePriceForItem(itemName),
    status: PI.getProductStatusByName({ firm, itemName }),
    ...(retailerLedgerName ? { retailerPrice: retailerPriceOrNull(firm, retailerLedgerName, itemName) } : {}),
  }));
  return { rows, requested: (itemNames || []).length, resolved: rows.length, limit: PRICE_BATCH_LIMIT };
}

export function listOrders(params) {
  const rows = Store.listOrders(params);
  if (params?.firm !== '__combined__') return { rows };
  const keep = inCombinedScope(params.firm);
  return { rows: rows.filter((r) => keep(r.firm)) };
}
export function getOverview({ firm, keepRows = null }) {
  const keep = inCombinedScope(firm);
  const every = Store.listOrders({ firm }).filter((r) => keep(r.firm));
  const rows = keepRows ? keepRows(every) : every;
  const active = rows.filter((r) => !['Rejected', 'Cancelled'].includes(r.status));
  const by = (s) => rows.filter((r) => r.status === s);
  const queues = orderQueueCounts(rows);
  const work = worklistCounts(withHolds(withBillMade(rows.map((r) => ({ ...r }))), firm));
  return {
    toCheck: queues.toCheck,
    needsApproval: work.approve,
    onHold: work.hold,
    tallyQueue: work.tally,
    approvedToday: work.today,
    readyToDispatch: queues.readyToDispatch,
    tallyFailed: queues.tallyFailed,
    totalOrders: rows.length,
    draft: by('Draft').length,
    submitted: by('Submitted').length,
    approved: by('Approved').length,
    partiallyApproved: by('Partially Approved').length,
    paymentHold: by('Payment Hold').length,
    shortagePending: by('Shortage Pending').length,
    rejected: by('Rejected').length,
    sentToDispatch: by('Sent to Dispatch').length,
    cancelled: by('Cancelled').length,
    totalValue: round2(withApprovedValue(active).reduce((a, r) => a + (r.approved_value ?? r.total_amount), 0)),
    pendingApprovalValue: round2(by('Submitted').reduce((a, r) => a + r.total_amount, 0)),
  };
}
export function getOrderDetail(id, { withShop = false } = {}) {
  const order = Store.getOrder(id);
  if (!order) return { ok: false, error: 'order not found' };
  const items = withBilledUnits(order, itemsWithStock(order));
  return {
    ok: true, order, items, linesKey: linesKeyOf(items), statusHistory: Store.listStatusHistory(id),
    approvedValue: approvedValueOf(order, items),
    hold: OrderHolds.holdForOrder(order),
    twin: twinOf(order),
    paymentCheck: paymentCheckOf(order),
    ...(withShop ? { shop: shopMoneyFor(order) } : {}),
  };
}
function twinOf(order) {
  try { return OrderRepeats.attachTwins([{ ...order }])[0].twin || null; } catch (e) { console.error(`order twin: ${e?.message || e}`); return null; }
}
export function withBillMade(rows) {
  const billed = billedOrderIds((rows || []).filter((r) => typeof r.id === 'number').map((r) => r.id));
  for (const r of rows || []) if (billed.has(Number(r.id))) r.billMade = true;
  return rows;
}
const itemsWithStock = (order) => withFreeStock(withStockEverywhere(order, Store.getOrderItems(order.id)), promisedStock(order.firm, { except: order.id }));
const APPROVED_LIKE = ['Approved', 'Partially Approved', 'Sent to Dispatch', 'Shortage Pending'];
export function approvedValueOf(order, items) {
  if (!order || !APPROVED_LIKE.includes(order.status) && !(order.status === 'Payment Hold' && APPROVED_LIKE.includes(order.pre_hold_status))) return null;
  if (!(items || []).some((it) => it.approved_qty != null)) return null;
  return round2((items || []).reduce((a, it) => a + (Number(it.approved_qty) || 0) * (Number(it.rate) || 0), 0));
}
export function withLineChecks(rows) {
  const open = (rows || []).filter((r) => !r.readOnly && typeof r.id === 'number' && !['Rejected', 'Cancelled', 'Dispatched', 'Delivered'].includes(r.status));
  if (!open.length) return rows;
  const by = new Map();
  for (const it of Store.itemChecksFor(open.map((r) => r.id))) { const l = by.get(it.order_id) || []; l.push(it); by.set(it.order_id, l); }
  for (const r of open) r.lineChecks = lineChecks(by.get(r.id) || []);
  OrderRepeats.attachTwins(open); 
  return rows;
}
/** What was approved, on rows where it is not what was ordered: the money in play once an order is approved. */
export function withApprovedValue(rows) {
  for (const r of rows || []) {
    if (!r || r.readOnly || !(r.status === 'Partially Approved' || (r.approved_at && ['Approved', 'Sent to Dispatch', 'Dispatched', 'Delivered'].includes(r.status)))) continue;
    const v = round2(Store.getOrderItems(r.id).reduce((a, it) => a + (Number(it.approved_qty ?? it.ordered_qty) || 0) * (Number(it.rate) || 0), 0));
    if (Math.abs(v - (Number(r.total_amount) || 0)) > 0.5) r.approved_value = v;
  }
  return rows;
}
export function withHolds(rows, firm) {
  if (!Array.isArray(rows) || !rows.length) return rows;
  const idx = OrderHolds.holdIndex(firm);
  for (const r of rows) {
    if (!r || r.readOnly || typeof r.id !== 'number') continue;
    const h = OrderHolds.holdForOrder(r, idx);
    if (h) r.hold = h;
  }
  return rows;
}
export function withStockEverywhere(order, items) {
  let all = [];
  try { all = resolveWarehouses('__combined__'); } catch { all = []; }
  const succ = successionOf(all.map((w) => ({ name: w.name, first: w.voucherMinDate, last: w.voucherMaxDate })));
  const whs = all.filter((w) => !succ.get(w.name)?.retired);
  if (!whs.length) return items;
  const ownFamily = companyFamily(order.firm);
  const isOwn = (wh) => wh.key === order.firm || wh.name === order.firm
    || (!!ownFamily && companyFamily(wh.name) === ownFamily && isTestingCompany(wh.name) === isTestingCompany(order.firm));
  return items.map((it) => {
    const key = normName(it.stock_item_name);
    if (!key || isUnmatchedItem(it)) return it;
    const stockElsewhere = [];
    for (const wh of whs) {
      const row = wh.stockSummary?.find((s) => normName(s.name) === key);
      if (!row) continue;
      const split = wh.godownSource === 'tally' ? wh.godownStock?.get(key) : null;
      stockElsewhere.push({
        firm: wh.name || wh.key, own: isOwn(wh),
        qty: sellableQty(wh, row.name, row.closingQty),
        godowns: split ? Object.fromEntries([...split].map(([g, q]) => [g, round2(Number(q) || 0)])) : null,
      });
    }
    if (!stockElsewhere.length) return it;
    const own = stockElsewhere.find((x) => x.own);
    return { ...it, ...(own ? { available_stock: own.qty } : {}), stock_elsewhere: stockElsewhere };
  });
}
export function getAudit(params) { return { rows: Store.listAudit(params) }; }
export function paymentHoldThreshold() { try { const t = Credit.getSettings()?.require_promise_threshold; return Number(t) > 0 ? Number(t) : null; } catch { return null; } }

let shopCreditLookup = null;
export function setShopCreditLookup(fn) { shopCreditLookup = typeof fn === 'function' ? fn : null; }
function shopCredit(firm, retailer) {
  if (!shopCreditLookup) return { shop: null, notReady: null };
  try { return { shop: shopCreditLookup(firm, retailer), notReady: null }; }
  catch (e) { return { shop: null, notReady: e?.code === 'BOOKS_LOADING' ? 'loading' : 'failed' }; }
}

export function paymentNotReadyText(why) {
  return why === 'loading'
    ? 'The books are still loading after a restart. What this shop owes and the stock are not known yet, so the payment check is not ready.'
    : 'What this shop owes could not be read from the books, so the payment check is not ready.';
}

export function paymentCheckFor({ firm, retailer, outstanding, thisOrder = 0, openOrders = null } = {}) {
  const { shop, notReady } = shopCredit(firm, retailer);
  if (notReady) return { status: 'Not Ready', basis: 'not-ready', notReady, message: paymentNotReadyText(notReady), owes: null, limit: null, limitManual: false, over: false, overBy: 0, usedPct: null, threshold: null };
  const owes = round2(Number(outstanding != null ? outstanding : shop?.outstanding) || 0);
  const limit = shop && shop.creditLimit != null && Number.isFinite(Number(shop.creditLimit)) ? round2(Number(shop.creditLimit)) : null;
  if (limit != null) {
    const over = isOverCreditLimit(owes, limit);
    const ahead = withOrders(owes, limit, thisOrder, openOrders);
    return { status: over || ahead.afterOver ? 'Hold Suggested' : 'OK', basis: 'limit', owes, limit, limitManual: !!shop.creditLimitManual, over, overBy: over ? round2(owes - limit) : 0, usedPct: limit > 0 ? Math.round((owes / limit) * 100) : null, threshold: null, ...ahead };
  }
  const threshold = paymentHoldThreshold();
  const over = threshold != null && owes > threshold;
  const ahead = withOrders(owes, threshold, thisOrder, openOrders);
  return { status: over || ahead.afterOver ? 'Hold Suggested' : 'OK', basis: threshold != null ? 'threshold' : 'none', owes, limit: null, limitManual: false, over, overBy: over ? round2(owes - threshold) : 0, usedPct: null, threshold, ...ahead };
}
function withOrders(owes, line, thisOrder, openOrders) {
  const mine = round2(Math.max(0, Number(thisOrder) || 0));
  const others = round2(Math.max(0, Number(openOrders?.value) || 0));
  const after = round2(owes + mine + others);
  const afterOver = line != null && mine + others > 0 && isOverCreditLimit(after, line);
  return { thisOrder: mine, openOrders: others, openCount: Number(openOrders?.count) || 0, after, afterOver, afterOverBy: afterOver ? round2(after - line) : 0 };
}
/** The payment check with this order and the shop's other orders not billed yet counted in. */
export function paymentCheckOf(order) {
  const toBill = stillToBill(order);
  return paymentCheckFor({ firm: order.firm, retailer: order.retailer_ledger_name, thisOrder: toBill ? orderValue(order) : 0, openOrders: openOrdersOf(order.firm, order.retailer_ledger_name, { except: order.id }) });
}
/** What a shop's order would do to its limit, before it is placed. */
export function creditAhead({ firm, retailer, amount } = {}) {
  return paymentCheckFor({ firm, retailer, thisOrder: amount, openOrders: openOrdersOf(firm, retailer) });
}
const rupees = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
/** Questions the approver must say yes to. said = kinds already answered. qtyOf = pieces being approved on a line. */
export function approvalAsks(id, { said = [], qtyOf, only = null } = {}) {
  const order = Store.getOrder(id);
  if (!order) return [];
  const items = itemsWithStock(order);
  const qty = qtyOf || ((it) => Number(it.ordered_qty) || 0);
  const wants = (kind) => !said.includes(kind) && (!only || only.includes(kind));
  const asks = [];
  if (wants('free')) {
    const free = items.filter((it) => qty(it) > 0 && !(Number(it.rate) > 0) && !isUnmatchedItem(it));
    if (free.length) asks.push({ kind: 'free', title: 'No rate on a line', body: `${free.length} line${free.length === 1 ? ' has' : 's have'} no rate, so the shop would be billed ₹0 for ${free.length === 1 ? 'it' : 'them'}. Go back and set the rate, or approve only if it is a free item.`, lines: free.map((it) => `${it.display_product_name || it.stock_item_name}: ${qty(it)} ${it.unit || ''} at ₹0`), yes: 'Approve as free' });
  }
  if (wants('stock')) {
    const short = shortItems(items, qty);
    if (short.length) asks.push({ kind: 'stock', title: 'Stock would go below zero', body: 'These items would go below zero:', short, lines: short.map((l) => `${l.item}: ${l.inBooks} in stock${l.promised ? `, ${l.promised} promised to other orders` : ''}, ordered ${l.ordered} → ${l.after}`), yes: 'Approve anyway' });
  }
  if (wants('credit')) {
    const c = paymentCheckFor({ firm: order.firm, retailer: order.retailer_ledger_name, thisOrder: round2(items.reduce((a, it) => a + qty(it) * (Number(it.rate) || 0), 0)), openOrders: openOrdersOf(order.firm, order.retailer_ledger_name, { except: id }) });
    if (c.afterOver) asks.push({ kind: 'credit', title: c.basis === 'limit' ? 'Over the credit limit' : 'Over the credit hold line', body: `After this order the shop would owe ${rupees(c.after)}. Its ${c.basis === 'limit' ? 'limit' : 'hold line'} is ${rupees(c.limit ?? c.threshold)}, so it would be ${rupees(c.afterOverBy)} over.`, lines: [`Owes now: ${rupees(c.owes)}`, `This order: ${rupees(c.thisOrder)}`, ...(c.openCount ? [`${c.openCount} other order${c.openCount === 1 ? '' : 's'} not billed yet: ${rupees(c.openOrders)}`] : [])], yes: 'Approve anyway' });
  }
  return asks;
}
/** After approval (or on hold after it), a changed quantity or product must not slip past the stock question. */
export function editAsks(id, itemId, patch = {}, { said = [] } = {}) {
  if (orderItemsNumberError([{ quantity: patch.quantity ?? 1, rate: patch.rate ?? 0 }])) return []; // the save itself refuses these numbers
  return [...editStockAsk(id, itemId, patch), ...editMoneyAsks(id, itemId, patch)].filter((a) => !said.includes(a.kind));
}
/** A changed rate, quantity or product after approval: a line that would now go out free, or a shop taken over its limit. */
function editMoneyAsks(id, itemId, { quantity, rate, stockItemName } = {}) {
  const order = Store.getOrder(id);
  if (!order || !(AFTER_APPROVAL_STATUSES.includes(order.status) || heldAfterApproval(order))) return [];
  const items = Store.getOrderItems(id);
  const line = items.find((it) => it.id === Number(itemId));
  if (!line) return [];
  const newName = stockItemName && normName(stockItemName) !== normName(line.stock_item_name) ? String(stockItemName).trim() : null;
  const fill = !newName && !!stockItemName && rate == null && !(Number(line.rate) > 0);
  let ownUnit = '';
  if (newName) { try { ownUnit = bookOf(order)?.itemMeta?.get(normName(newName))?.unit || ''; } catch { ownUnit = ''; } }
  const unitOpen = !!ownUnit && !(quantity != null && rate != null) && unitsDiffer(line.unit, ownUnit); // saved with no rate until the count is set
  const newRate = unitOpen ? 0 : rate != null ? Number(rate) || 0 : newName || fill ? rateToday(order, newName || line.stock_item_name).rate : Number(line.rate) || 0;
  const qtyChange = quantity != null && Number(quantity) !== Number(line.ordered_qty);
  const wasQty = Number(line.approved_qty ?? line.ordered_qty) || 0;
  const newQty = qtyChange || newName ? Number(quantity ?? line.ordered_qty) || 0 : wasQty;
  const asks = [];
  const name = newName || line.display_product_name || line.stock_item_name;
  if (newQty > 0 && !(newRate > 0) && (newName || Number(line.rate) > 0)) {
    asks.push({ kind: 'free', title: 'No rate on this line', body: 'This order is already approved. With this change the shop would be billed ₹0 for this line. Go back and set the rate, or save only if it is a free item.', lines: [`${name}: ${newQty} ${line.unit || ''} at ₹0`], yes: 'Save as free' });
  }
  const valueOf = (rows) => round2(rows.reduce((a, it) => a + (Number(it.approved_qty ?? it.ordered_qty) || 0) * (Number(it.rate) || 0), 0));
  const before = valueOf(items);
  const after = valueOf(items.map((it) => (it === line ? { ...it, approved_qty: newQty, rate: newRate } : it)));
  if (after > before && stillToBill(order)) {
    const c = paymentCheckFor({ firm: order.firm, retailer: order.retailer_ledger_name, thisOrder: after, openOrders: openOrdersOf(order.firm, order.retailer_ledger_name, { except: id }) });
    if (c.afterOver) asks.push({ kind: 'credit', title: c.basis === 'limit' ? 'Over the credit limit' : 'Over the credit hold line', body: `This order is already approved. With this change it goes from ${rupees(before)} to ${rupees(after)}, and the shop would owe ${rupees(c.after)}. Its ${c.basis === 'limit' ? 'limit' : 'hold line'} is ${rupees(c.limit ?? c.threshold)}, so it would be ${rupees(c.afterOverBy)} over.`, lines: [`Owes now ${rupees(c.owes)}`, `This order ${rupees(after)}`, ...(c.openOrders > 0 ? [`${c.openCount} other order${c.openCount === 1 ? '' : 's'} not billed yet ${rupees(c.openOrders)}`] : [])], yes: 'Save anyway' });
  }
  return asks;
}
function editStockAsk(id, itemId, { quantity, stockItemName } = {}) {
  const order = Store.getOrder(id);
  if (!order || !(AFTER_APPROVAL_STATUSES.includes(order.status) || heldAfterApproval(order))) return [];
  const items = Store.getOrderItems(id);
  const line = items.find((it) => it.id === Number(itemId));
  if (!line) return [];
  const newName = stockItemName && normName(stockItemName) !== normName(line.stock_item_name) ? stockItemName : null;
  const newQty = quantity != null ? Number(quantity) : Number(line.ordered_qty);
  if (!newName && (newQty === Number(line.ordered_qty) || !(newQty > Number(line.approved_qty ?? line.ordered_qty)))) return [];
  const next = withFreeStock(withStockEverywhere(order, items.map((it) => (it === line ? { ...it, ordered_qty: newQty, approved_qty: newQty, ...(newName ? { stock_item_name: newName, available_stock: null } : {}) } : it))), promisedStock(order.firm, { except: id }));
  const key = normName(newName || line.stock_item_name);
  const short = shortItems(next, (it) => Number(it.approved_qty ?? it.ordered_qty) || 0).filter((s) => normName(s.item) === key);
  return short.length ? [{ kind: 'stock', title: 'Stock would go below zero', body: 'This order is already approved. With this change:', short, lines: short.map((l) => `${l.item}: ${l.inBooks} in stock${l.promised ? `, ${l.promised} promised to other orders` : ''}, ordered ${l.ordered} → ${l.after}`), yes: 'Save anyway' }] : [];
}
export function releaseAsks(id) {
  const order = Store.getOrder(id);
  if (!heldAfterApproval(order)) return [];
  return approvalAsks(id, { only: ['stock'], qtyOf: (it) => Number(it.approved_qty ?? it.ordered_qty) || 0 }).map((a) => ({ ...a, body: 'Releasing the hold puts this approved order back in line. These items would go below zero:', yes: 'Release anyway' }));
}

const ageingCache = new Map(); 
function partyOverdue(firm, retailer) {
  try {
    let c = ageingCache.get(firm);
    if (!c || Date.now() - c.at > 60_000) { c = { at: Date.now(), map: Credit.partyAgeing(firm) }; ageingCache.set(firm, c); }
    const a = c.map.get(`${firm}::${normName(retailer)}`);
    return a ? round2(a.overdueTotal) : 0;
  } catch { return null; }
}
export function shopMoneyFor(order) {
  if (!order) return null;
  const check = paymentCheckOf(order);
  const overdueRaw = partyOverdue(order.firm, order.retailer_ledger_name);
  const lastOrders = Store.listOrders({ firm: order.firm, retailerLedgerName: order.retailer_ledger_name })
    .filter((o) => o.id !== order.id).slice(0, 3)
    .map((o) => ({ id: o.id, number: o.order_number, date: o.order_date, status: o.status, total: round2(Number(o.total_amount) || 0) }));
  const overdue = overdueRaw == null || check.owes == null ? null :round2(Math.min(overdueRaw, Math.max(0, check.owes)));
  return { ...check, overdue, lastOrders, hold: OrderHolds.holdForOrder(order) };
}
export function addOrderNote(id, { author, role, note } = {}) {
  const order = Store.getOrder(id);
  if (!order) return { ok: false, error: 'order not found' };
  const text = String(note || '').trim();
  if (!text) return { ok: false, error: 'Write the note first.' };
  Store.addNote(Number(id), { author, role, note: `Note: ${text.slice(0, 480)}` });
  Store.audit({ firm: order.firm, action: 'Order note added', entity: 'order', entityId: Number(id), note: text.slice(0, 480), author });
  return { ok: true };
}

const ITEM_EDITABLE_STATUSES = ['Draft', 'Submitted', 'Payment Hold', 'Shortage Pending'];
const AFTER_APPROVAL_STATUSES = ['Approved', 'Partially Approved'];
const IN_TALLY = ['Exported'];
export function itemsEditable(order) {
  if (IN_TALLY.includes(order?.tally_export_status)) return false;
  return ITEM_EDITABLE_STATUSES.includes(order?.status) || AFTER_APPROVAL_STATUSES.includes(order?.status);
}
const WAITING_FOR_TALLY = ['Queued', 'Failed'];
export const waitingForTally = (order) => AFTER_APPROVAL_STATUSES.includes(order?.status) && WAITING_FOR_TALLY.includes(order?.tally_export_status);
function sendingWhy(order) {
  if (TallyAttempts.isSending(order.id)) return 'This order is being sent to Tally right now, so its lines cannot be changed. Once it is in, change it in Tally; if Tally does not take it, it can be changed here again.';
  let last = null;
  try { last = TallyAttempts.latestPushAttempt(order.id); } catch { last = null; }
  if (last?.status === 'success') return 'This order is already in Tally; change it there.';
  if (last?.status === 'pending' || last?.status === 'uncertain') return 'This order was sent to Tally and Tally has not answered yet, so it may be in already. Its lines can be changed once that is known (if it is in, change it in Tally).';
  return '';
}
const HELD_FROM = ['Approved', 'Partially Approved', 'Sent to Dispatch'];
const heldAfterApproval = (order) => order?.status === 'Payment Hold' && HELD_FROM.includes(order?.pre_hold_status);
function sentOfLine(order, itemId) {
  const key = APP_KEY_PREFIX + order.order_number;
  let d = null;
  try { d = DispatchItems.getDispatchRow(order.firm, key); } catch { d = null; }
  if (!d) return 0;
  const lines = Store.getOrderItems(order.id)
    .map((it) => ({ key: String(it.id), name: it.stock_item_name || '', unit: it.unit || '', orderedQty: round2(Number(it.approved_qty != null ? it.approved_qty : it.ordered_qty) || 0) }))
    .filter((it) => it.orderedQty > 0);
  const { items, itemsKnown } = mergeItems(lines, DispatchItems.itemRecords(order.firm, key), d);
  if (!itemsKnown) return null;
  return items.find((it) => it.key === String(itemId))?.sentQty || 0;
}
export const isUnmatchedItem = (it) => String(it?.stock_item_name || '').startsWith('To match: ');

function bookOf(order) {
  const whs = resolveWarehouses(order.firm);
  return whs.find((w) => w.name === order.firm) || whs[0] || null;
}
function withBilledUnits(order, items) {
  let wh = null;
  try { wh = bookOf(order); } catch { return items; }
  return items.map((it) => {
    const own = wh?.itemMeta?.get(normName(it.stock_item_name))?.unit;
    return own && unitsDiffer(it.unit, own) ? { ...it, billed_unit: own } : it;
  });
}

/** What this shop pays for a product now: its own rate, then the price list. 0 when none is known. */
function rateToday(order, name) {
  let priced = null;
  try { priced = getRetailerItemPrice({ firm: order.firm, retailerLedgerName: order.retailer_ledger_name, itemName: name }); } catch { priced = null; }
  if (priced?.ok && Number(priced.rate) > 0) return { rate: round2(Number(priced.rate)), note: priced.reason ? ` ${priced.reason}` : '' };
  const listed = Number(getActivePriceForItem(name)?.sellingPrice) || 0;
  return { rate: listed > 0 ? listed : 0, note: '' };
}

/** What the approver had on screen is not the order any more: who changed it and what it is now. null when nothing changed. */
export function changedAnswer(id, seen) {
  const order = seen ? Store.getOrder(id) : null;
  if (!order) return null;
  const items = Store.getOrderItems(id);
  if (!changedSince(seen, order, items)) return null;
  const last = Store.listAudit({ orderId: Number(id) }).find((a) => /^Order item/.test(a.action || ''));
  const lines = items.map((it) => `${it.display_product_name || it.stock_item_name}: ${it.ordered_qty} ${it.unit || ''} at ${Number(it.rate) > 0 ? `₹${Number(it.rate).toLocaleString('en-IN')}` : 'no rate'}`);
  return {
    ok: false, changed: true, changedBy: last?.author || null, lines, totalAmount: order.total_amount,
    error: `${last?.author || 'Somebody'} changed ${order.order_number} after you opened it, so it is not approved. It is now ${rupees(order.total_amount)}: ${lines.slice(0, 4).join('; ')}${lines.length > 4 ? ` and ${lines.length - 4} more` : ''}. Check it and approve again.`,
  };
}

export function editOrderItem(orderId, itemId, { quantity, rate, stockItemName } = {}, { author, role, remember = true } = {}) {
  const order = Store.getOrder(orderId);
  if (!order) return { ok: false, error: 'order not found' };
  if (!itemsEditable(order)) return { ok: false, error: IN_TALLY.includes(order.tally_export_status) ? 'This order is already in Tally; change it there.' : `Cannot edit items on an order in status "${order.status}"` };
  const sending = sendingWhy(order);
  if (sending) return { ok: false, error: sending };
  const items = Store.getOrderItems(orderId);
  const item = items.find((it) => it.id === Number(itemId));
  if (!item) return { ok: false, error: 'order item not found' };
  // An empty box is not a rate of 0: it would slip past the "no rate" question.
  const noNumber = (v) => v != null && !((typeof v === 'number' || typeof v === 'string') && String(v).trim() !== '' && Number.isFinite(Number(v)));
  if (noNumber(quantity)) return { ok: false, error: 'Write the quantity as a number.' };
  if (noNumber(rate)) return { ok: false, error: 'Write the rate as a number.' };
  const approvedAlready = AFTER_APPROVAL_STATUSES.includes(order.status);
  const inLine = waitingForTally(order);
  if (approvedAlready && !inLine && quantity != null && Number(quantity) !== Number(item.ordered_qty)) {
    return { ok: false, error: 'The quantity was approved as it is. Change the rate or the product here, or put the order on hold to change quantities.' };
  }
  const wantedName = stockItemName ? String(stockItemName).trim() : '';
  const reprice = wantedName && wantedName === item.stock_item_name && !(Number(item.rate) > 0) && rate == null;
  const reapprove = heldAfterApproval(order) || inLine;
  const qtyChange = quantity != null && Number(quantity) !== Number(item.ordered_qty);
  const productChange = !!wantedName && wantedName !== item.stock_item_name;
  if (reapprove && (qtyChange || productChange)) {
    const gone = sentOfLine(order, item.id);
    const name = item.display_product_name || item.stock_item_name;
    if (gone === null && (productChange || Number(quantity) < Number(item.approved_qty ?? item.ordered_qty))) {
      return { ok: false, error: `Part of this order was sent before items were recorded, so ${productChange ? 'its products' : 'a quantity'} can't be ${productChange ? 'changed' : 'lowered'} here. Enter what went in Dispatch first.` };
    }
    if (gone > 0 && productChange) return { ok: false, error: `${gone} of ${name} have gone already, so the product can't be changed. Change the rate, or the quantity to ${gone} or more.` };
    if (gone > 0 && qtyChange && Number(quantity) < gone) return { ok: false, error: `${gone} of ${name} have gone already. The quantity can't be less than that.` };
  }
  const reapproved = (qty) => (reapprove && (qtyChange || productChange) ? { approved_qty: qty, shortage_qty: 0, item_status: 'Approved' } : {});
  let wh = null, booksLoading = null;
  try { wh = bookOf(order); } catch (e) { if (e?.code === 'BOOKS_LOADING') booksLoading = e.message; }
  const qtyLocked = approvedAlready && !inLine;
  const settled = quantity != null && rate != null && !qtyLocked;
  const unitAsk = (billed) => `This line was written as ${item.ordered_qty} ${item.unit}, but the item is billed per ${billed}. ${qtyLocked ? `Put the order on hold, then set how many ${billed} and the rate` : `Press Edit and set how many ${billed} and the rate`}.`;
  if (wantedName && (wantedName !== item.stock_item_name || reprice)) {
    const wanted = String(stockItemName).trim();
    if (booksLoading) return { ok: false, error: booksLoading };
    const stockRow = wh?.stockSummary?.find((s) => normName(s.name) === normName(wanted));
    const meta = wh?.itemMeta?.get(normName(wanted));
    if (!stockRow && !meta) return { ok: false, error: `"${wanted}" is not in this company's stock items.` };
    const name = stockRow?.name || meta?.name || wanted;
    let newRate = rate != null ? Number(rate) : 0;
    let priceNote = '';
    if (rate == null) ({ rate: newRate, note: priceNote } = rateToday(order, name));
    const ownUnit = String(meta?.unit || '').trim();
    let unit = item.unit, unitNote = '', unitOpen = false;
    if (ownUnit && unitsDiffer(item.unit, ownUnit) && !settled) {
      if (reprice) return { ok: false, unitDiffers: true, error: unitAsk(ownUnit) };
      unitOpen = true;
      unitNote = ` ${unitMismatchNote({ qty: quantity != null ? Number(quantity) : item.ordered_qty, written: item.unit, billed: ownUnit, rate: newRate })}`;
      newRate = 0;
    } else if (ownUnit) {
      const read = unitForLine(item.unit, ownUnit);
      unit = read.unit;
      if (read.check && !settled) unitNote = ` Check: ${read.check}`;
    }
    const numberError = orderItemsNumberError([{ stockItemName: name, quantity: quantity ?? item.ordered_qty, rate: rate ?? newRate }]);
    if (numberError) return { ok: false, error: numberError };
    const said = String(item.note || '').match(/wrote "([^"]+)"/)?.[1] || (isUnmatchedItem(item) ? String(item.stock_item_name).slice('To match: '.length) : '');
    const memory = said && !reprice && remember ? rememberOrderLine({ firm: order.firm, said, itemName: name }) : null;
    const qty = quantity != null ? Number(quantity) : Number(item.ordered_qty);
    if (!(qty > 0)) return { ok: false, error: 'Quantity must be greater than 0' };
    const amount = round2(qty * newRate);
    Store.updateItemFields(item.id, {
      stock_item_name: name, display_product_name: name, ordered_qty: qty, unit, rate: newRate, amount, ...reapproved(qty),
      available_stock: stockRow ? sellableQty(wh, stockRow.name, stockRow.closingQty) : null,
      note: (() => {
        const was = withoutUnitNote(item.note);
        const kept = newRate > 0 ? was.replace(/\s*No price found[^.]*\./g, '').trim() : was;
        const said = reprice ? (newRate > 0 ? ` Rate filled by ${author || 'staff'}.` : '') : ` Matched to "${name}" by ${author || 'staff'}.${memory?.learned ? ' Remembered for next time.' : ''}`;
        return `${kept}${said}${newRate > 0 ? priceNote : ''}${unitNote}`.trim() || null;
      })(),
    });
    const after = Store.getOrderItems(orderId);
    const subtotal = round2(after.reduce((a, it) => a + Number(it.amount || 0), 0));
    const totalQty = round2(after.reduce((a, it) => a + Number(it.ordered_qty || 0), 0));
    Store.updateOrderFields(orderId, { subtotal, total_qty: totalQty, total_amount: subtotal });
    Store.audit({
      firm: order.firm, action: 'Order item product changed', entity: 'order', entityId: orderId,
      before: { item: item.stock_item_name, rate: item.rate }, after: { item: name, rate: newRate, quantity: qty },
      author, note: `${item.display_product_name || item.stock_item_name} -> ${name}`,
    });
    Store.addNote(orderId, { author, role, note: lineChangeText(item, { name, qty, rate: newRate, newUnit: unitsDiffer(item.unit, unit) ? unit : null }, order.total_amount, subtotal) });
    return { ok: true, item: withBilledUnits(order, after).find((it) => it.id === item.id), subtotal, totalAmount: subtotal, remembered: !!memory?.learned, ...(unitOpen ? { unitDiffers: true } : {}) };
  }
  const qty = quantity != null ? Number(quantity) : Number(item.ordered_qty);
  const rt = rate != null ? Number(rate) : Number(item.rate);
  if (!(qty > 0)) return { ok: false, error: 'Quantity must be greater than 0' };
  if (!(rt >= 0)) return { ok: false, error: 'Rate cannot be negative' };
  const tooBig = (qtyChange || Number(rt) !== Number(item.rate)) && orderItemsNumberError([{ stockItemName: item.display_product_name || item.stock_item_name, quantity: qty, rate: rt }]);
  if (tooBig) return { ok: false, error: tooBig };
  const billed = wh?.itemMeta?.get(normName(item.stock_item_name))?.unit;
  const otherUnit = !!billed && rate != null && unitsDiffer(item.unit, billed);
  if (otherUnit && !settled && !(Number(item.rate) > 0) && rt > 0) return { ok: false, unitDiffers: true, error: unitAsk(billed) };
  const unitSet = otherUnit && rt > 0 ? { unit: billed, note: withoutUnitNote(item.note) || null } : {};
  const amount = round2(qty * rt);
  const before = { quantity: item.ordered_qty, rate: item.rate, amount: item.amount };
  const orderTotalBefore = { subtotal: order.subtotal, totalQty: order.total_qty, totalAmount: order.total_amount };
  const changed = { ordered_qty: qty, rate: rt, amount, ...unitSet, ...reapproved(qty) };
  Store.updateItemFields(item.id, changed);

  const updatedItems = items.map((it) => (it.id === item.id ? { ...it, ...changed } : it));
  const subtotal = round2(updatedItems.reduce((a, it) => a + Number(it.amount || 0), 0));
  const totalQty = round2(updatedItems.reduce((a, it) => a + Number(it.ordered_qty || 0), 0));
  Store.updateOrderFields(orderId, { subtotal, total_qty: totalQty, total_amount: subtotal });

  Store.audit({
    firm: order.firm, action: 'Order item edited', entity: 'order', entityId: orderId,
    before: { item: item.stock_item_name, ...before, ...(unitSet.unit ? { unit: item.unit } : {}) }, after: { item: item.stock_item_name, quantity: qty, rate: rt, amount, ...(unitSet.unit ? { unit: billed } : {}) },
    author, note: `${item.display_product_name || item.stock_item_name}: qty ${before.quantity}→${qty}, rate ${before.rate}→${rt}`,
  });
  if (Number(before.quantity) !== qty || Number(before.rate) !== rt || unitSet.unit) {
    Store.addNote(orderId, { author, role, note: lineChangeText(item, { qty, rate: rt, newUnit: unitSet.unit }, order.total_amount, subtotal) });
  }
  return { ok: true, item: { ...item, ...changed }, subtotal, totalAmount: subtotal, itemBefore: before, orderTotalBefore };
}

/** Books that carry no ledger or product list at all cannot be used to refuse a name. */
function shopInBooks(whs, name, same) {
  const withLedgers = whs.filter((w) => w.ledgersArr?.length);
  return !withLedgers.length || withLedgers.some((w) => w.ledgerByName?.get(normName(name)) || w.ledgersArr.some((l) => same(l.name)));
}
function itemInBooks(whs, name) {
  const key = normName(name);
  const withItems = whs.filter((w) => w.itemMeta?.size || w.stockSummary?.length);
  return !withItems.length || withItems.some((w) => w.itemMeta?.get(key) || w.stockSummary?.some((s) => normName(s.name) === key));
}
/** 20261229 or 2026-12-29, a day that exists, within a few years. */
function realDate(v) {
  const m = /^(\d{4})-?(\d{2})-?(\d{2})(T.*)?$/.exec(String(v || ''));
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] && Math.abs(+m[1] - new Date().getFullYear()) <= 5;
}
const SENT_LATER_MS = 10 * 60_000;
const takenWords = (iso) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
/** takenAt = when the phone saved it, for an order that waited there for a signal. Only our own sync gives it, never the request body. */
export function createOrder(payload, { takenAt = null } = {}) {
  if (!payload || !payload.firm || !payload.retailerLedgerName || !Array.isArray(payload.items) || !payload.items.length) {
    return { ok: false, error: 'firm, retailerLedgerName, and at least one item are required' };
  }
  if (!/^\d{8}$/.test(String(payload.orderDate || ''))) {
    return { ok: false, error: 'orderDate is required (YYYYMMDD)' };
  }
  if (!realDate(payload.orderDate)) return { ok: false, error: `The order date ${payload.orderDate} is not a real date.` };
  if (payload.expectedDispatchDate && !realDate(payload.expectedDispatchDate)) return { ok: false, error: 'The dispatch date is not a real date.' };
  const requestKey = OrderRepeats.requestKey(payload);
  const content = requestKey ? OrderRepeats.contentOf(payload) : null;
  const asked = OrderRepeats.firstRequest(requestKey);
  const first = asked ? Store.getOrder(asked.order_id) : null;
  if (first) {
    if (asked.content === content) return { ok: true, id: first.id, orderNumber: first.order_number, status: first.status, stockCheckStatus: first.stock_check_status, paymentStatus: first.payment_status, repeated: true };
    return { ok: false, alreadySaved: true, id: first.id, orderNumber: first.order_number, error: `${first.order_number} was already saved from this form before you changed it. Open it in the orders list to change it. To save what is on screen as one more order, press again.` };
  }
  const whs = resolveWarehouses(payload.firm);
  if (!whs.length) return { ok: false, error: `No synced data found for firm "${payload.firm}"` };
  const wh = whs[0];

  const thisShop = isShop(payload.firm, payload.retailerLedgerName);
  if (!shopInBooks(whs, payload.retailerLedgerName, thisShop)) return { ok: false, error: `"${String(payload.retailerLedgerName).slice(0, 120)}" is not in ${payload.firm}'s books. Pick the shop from the list.` };
  const outstandingRows = computeOutstanding(whs);
  const retailerOutstanding = [...outstandingRows.receivable, ...outstandingRows.ownFirms.rows.filter((r) => r.side === 'receivable')].find((r) => thisShop(r.name));
  const outstandingAmount = retailerOutstanding ? retailerOutstanding.amount : 0;

  const salesmanUserId = resolveSalesmanUserId({ firm: payload.firm, retailerLedgerName: payload.retailerLedgerName, tallySalesmanGroup: payload.salesman });

  const items = [];
  for (const it of payload.items) {
    if (!it.stockItemName || !it.quantity || it.rate == null) return { ok: false, error: `Item "${it.stockItemName || '?'}" is missing quantity or rate` };
    const numberError = orderItemsNumberError([it]);
    if (numberError) return { ok: false, error: numberError };
    if (!isUnmatchedItem({ stock_item_name: it.stockItemName }) && !itemInBooks(whs, it.stockItemName)) return { ok: false, error: `"${String(it.stockItemName).slice(0, 120)}" is not a product in ${payload.firm}'s books. Pick the product from the list.` };
    const expectedAmount = round2(Number(it.quantity) * Number(it.rate));
    if (!Number.isFinite(Number(it.amount))) return { ok: false, error: `Item "${it.stockItemName}": amount is required and must equal quantity x rate (${expectedAmount})` };
    if (Math.abs(expectedAmount - round2(Number(it.amount))) > 0.5) {
      return { ok: false, error: `Item "${it.stockItemName}": amount (${it.amount}) must equal quantity × rate (${expectedAmount})` };
    }
    const stockRow = wh.stockSummary.find((s) => normName(s.name) === normName(it.stockItemName));
    let classification = it.classification || null;
    let productStatus = it.productStatus || null;
    if (!classification || !productStatus) {
      const pi = PI.getProductStatusByName({ firm: payload.firm, itemName: it.stockItemName });
      if (pi) { classification = classification || pi.classification; productStatus = productStatus || pi.statuses; }
    }
    items.push({
      stockItemName: it.stockItemName, displayProductName: it.displayProductName || it.stockItemName,
      productCode: it.productCode || null, stockGroupPath: stockRow ? stockRow.group : (it.stockGroupPath || null),
      classification, productStatus, quantity: Number(it.quantity), unit: it.unit || wh.itemMeta?.get(normName(it.stockItemName))?.unit || null,
      rate: Number(it.rate), amount: Number(it.amount),
      availableStock: stockRow ? sellableQty(wh, stockRow.name, stockRow.closingQty) : null,
      note: it.note || null,
    });
  }

  const asRows = withFreeStock(items.map((it) => ({ stock_item_name: it.stockItemName, ordered_qty: it.quantity, available_stock: it.availableStock })), promisedStock(payload.firm));
  const stockCheckStatus = shortItems(asRows).length ? 'Shortage Risk' : asRows.some((it) => it.available_stock == null) ? 'Not checked' : 'OK';
  const paymentStatus = paymentCheckFor({ firm: payload.firm, retailer: payload.retailerLedgerName, outstanding: outstandingAmount, thisOrder: round2(items.reduce((a, it) => a + it.amount, 0)), openOrders: openOrdersOf(payload.firm, payload.retailerLedgerName) }).status;

  const sourceChannel = /^[a-z_]{1,20}$/.test(String(payload.sourceChannel || '')) ? String(payload.sourceChannel) : null;
  const sentLater = Date.now() - Date.parse(takenAt || '') > SENT_LATER_MS;
  const result = Store.createOrder({
    ...(sentLater ? { createdNote: `Order taken on ${takenWords(takenAt)}, sent later from the phone` } : {}),
    firm: payload.firm, tallyCompanyName: payload.tallyCompanyName || payload.firm, retailerLedgerName: payload.retailerLedgerName,
    salesman: payload.salesman || null, salesmanUserId, orderDate: payload.orderDate, expectedDispatchDate: payload.expectedDispatchDate,
    items, outstandingAmount, createdBy: payload.createdBy, role: payload.role,
    alsoSave: (orderDb, id) => OrderRepeats.rememberRequest(orderDb, requestKey, id, content),
  });
  if (!result.ok) return result;
  Store.updateOrderFields(result.id, { stock_check_status: stockCheckStatus, payment_status: paymentStatus, ...(sourceChannel ? { source_channel: sourceChannel } : {}), ...(sentLater ? { taken_at: takenAt } : {}) });
  try { orderMadeForShop({ shop: payload.retailerLedgerName, by: payload.createdBy, at: sentLater ? takenAt : new Date().toISOString(), orderNumber: result.orderNumber }); } catch (e) { console.error(`order on its visit: ${e?.message || e}`); }
  return { ok: true, id: result.id, orderNumber: result.orderNumber, stockCheckStatus, paymentStatus };
}

export function submitOrder(id, { author, role, salesmanNote } = {}) {
  const order = Store.getOrder(id);
  if (!order) return { ok: false, error: 'order not found' };
  if (order.status !== 'Draft') return { ok: false, error: `Cannot submit an order in status "${order.status}"` };
  const r = Store.transitionStatus(id, 'Submitted', { author, role, note: salesmanNote ? `Salesman's note: ${String(salesmanNote).slice(0, 500)}` : 'Submitted for accountant review' });
  const updated = Store.getOrder(id);
  if (r?.ok !== false) { try { bellNewOrder(updated); } catch {  } }
  if (r?.ok !== false) { try { afterSubmit(id); } catch {  } }
  return r;
}

export function tellTallyChange(order, what, { author, role } = {}) {
  const vch = order.tally_voucher_number ? `voucher ${order.tally_voucher_number}` : 'its voucher';
  const text = `${what}. This order is already in Tally as an optional Sales Order (${vch}): change it there too.`;
  try { Store.addNote(order.id, { author: author || 'System', role: role || 'System', note: text }); } catch {  }
  for (const roleTarget of ['Admin', 'Accountant']) {
    try {
      Iam.notify({ roleTarget, firm: order.firm, module: 'Orders', entityType: 'order', entityId: order.id, priority: 'High', party: order.retailer_ledger_name,
        title: 'Change this order in Tally too', message: `${order.order_number} · ${order.retailer_ledger_name} · ${text}`.slice(0, 500) });
    } catch {  }
  }
}
const inTally = (order) => IN_TALLY.includes(order?.tally_export_status);
export function tallyLock(order) { return inTally(order) ? 'This order is already in Tally; change it there.' : sendingWhy(order); }

let afterSubmit = () => {};
export function setAfterSubmit(fn) { afterSubmit = typeof fn === 'function' ? fn : () => {}; }

let afterApprove = () => {};
export function setAfterApprove(fn) { afterApprove = typeof fn === 'function' ? fn : () => {}; }

const REVIEWABLE = ['Submitted', 'Payment Hold', 'Shortage Pending'];
/** Ready for the approver's questions: right status and every line has a product. */
export const approvable = (id) => REVIEWABLE.includes(Store.getOrder(id)?.status) && !Store.getOrderItems(id).some(isUnmatchedItem);

export function holdGate(order, { role, author, overrideReason, action = 'approve it' } = {}) {
  const hold = OrderHolds.holdForOrder(order);
  const why = String(overrideReason || '').trim();
  if (!hold) {
    const check = paymentCheckFor({ firm: order.firm, retailer: order.retailer_ledger_name });
    if (!check.notReady) return null;
    if (why && role === 'Admin') {
      Store.addNote(order.id, { author, role, note: `Went ahead before the payment check was ready (${check.notReady === 'loading' ? 'books still loading' : 'books not readable'}). Owner's reason: ${why.slice(0, 300)}` });
      Store.audit({ firm: order.firm, action: 'Payment check not ready, overridden', entity: 'order', entityId: order.id, note: why.slice(0, 300), author, before: { notReady: check.notReady } });
      return null;
    }
    return { ok: false, error: `${check.message} Try again in a minute, or the owner can ${action} anyway with a reason.`, notReady: check.notReady, canOverride: role === 'Admin' };
  }
  if (why && role === 'Admin') {
    Store.addNote(order.id, { author, role, note: `Went ahead while on payment hold (${hold.reason}). Owner's reason: ${why.slice(0, 300)}` });
    Store.audit({ firm: order.firm, action: 'Payment hold overridden', entity: 'order', entityId: order.id, note: why.slice(0, 300), author, before: { hold } });
    return null;
  }
  return { ok: false, error: OrderHolds.holdMessage(hold, action, role), onHold: hold, canOverride: role === 'Admin' };
}

export function approveOrder(id, { author, role, note, overrideReason } = {}) {
  const unmatched = Store.getOrderItems(id).filter(isUnmatchedItem);
  if (unmatched.length) return { ok: false, error: `Pick the product for ${unmatched.length} line${unmatched.length === 1 ? '' : 's'} the salesman typed (${unmatched.map((it) => it.display_product_name).slice(0, 3).join(', ')}) before approving.` };
  const order = Store.getOrder(id);
  if (!order) return { ok: false, error: 'order not found' };
  if (!REVIEWABLE.includes(order.status)) return { ok: false, error: `Cannot approve an order in status "${order.status}"` };
  const blocked = holdGate(order, { role, author, overrideReason, action: 'approve it' });
  if (blocked) return blocked;
  if (order.status === 'Payment Hold' && order.linked_hold_id) { try { Credit.releaseHold(order.linked_hold_id, { author, note: 'Approved by the owner while on hold' }); } catch {  } }
  for (const it of Store.getOrderItems(id)) Store.updateItemFields(it.id, { approved_qty: it.ordered_qty, shortage_qty: 0, item_status: 'Approved' });
  Store.updateOrderFields(id, { approval_status: 'Approved', approved_by: author || null, approved_at: new Date().toISOString(), shortage_reason: null });
  const r = Store.transitionStatus(id, 'Approved', { author, role, note });
  try { afterApprove(id); } catch {  }
  notifyOrderEvent(order, { title: 'Order approved', message: `${order.order_number} fully approved`, priority: 'Normal' });
  notifyNewToPack(order, 'Approved'); 
  return r;
}

export function patchedQty(it, patch) {
  const q = patch ? Number(patch.approvedQty ?? it.ordered_qty) : Number(it.ordered_qty);
  return Math.max(0, Math.min(Number.isFinite(q) ? q : 0, Number(it.ordered_qty)));
}

export function partialApproveOrder(id, { author, role, items: itemPatches = [], note, overrideReason } = {}) {
  const unmatched = Store.getOrderItems(id).filter(isUnmatchedItem);
  if (unmatched.length) return { ok: false, error: `Pick the product for ${unmatched.length} line${unmatched.length === 1 ? '' : 's'} the salesman typed (${unmatched.map((it) => it.display_product_name).slice(0, 3).join(', ')}) before approving.` };
  const order = Store.getOrder(id);
  if (!order) return { ok: false, error: 'order not found' };
  if (!REVIEWABLE.includes(order.status)) return { ok: false, error: `Cannot approve an order in status "${order.status}"` };
  const patchMap = new Map(itemPatches.map((p) => [Number(p.orderItemId), p]));
  const lines = itemsWithStock(order).map((it) => {
    const patch = patchMap.get(it.id);
    const approvedQty = patchedQty(it, patch);
    const cutQty = round2(Math.max(0, it.ordered_qty - approvedQty));
    return { it, patch, approvedQty, cutQty, shortageQty: cutQty > 0.001 ? stockShortOf(it.ordered_qty, approvedQty, it.fits_qty ?? it.available_stock) : 0 };
  });
  if (lines.length && lines.every((l) => !(l.approvedQty > 0)) && !lines.some((l) => l.shortageQty > 0.001)) {
    return { ok: false, error: 'Every line is at 0, and the stock is there. To refuse the whole order, use Reject and write why.' };
  }
  if (!inTally(order) && lines.some((l) => l.cutQty > 0.001)) {
    const sending = sendingWhy(order);
    if (sending) return { ok: false, error: 'This order is going into Tally right now. Try again in a minute.' };
  }
  const blocked = holdGate(order, { role, author, overrideReason, action: 'approve it' });
  if (blocked) return blocked;
  if (order.status === 'Payment Hold' && order.linked_hold_id) { try { Credit.releaseHold(order.linked_hold_id, { author, note: 'Approved by the owner while on hold' }); } catch {  } }
  let anyShortage = false, anyApproved = false, anyCut = false;
  const cuts = [];
  for (const { it, patch, approvedQty, cutQty, shortageQty } of lines) {
    const itemStatus = cutQty > 0.001 ? (approvedQty > 0 ? 'Partially Approved' : (shortageQty > 0.001 ? 'Shortage Pending' : 'Cancelled')) : 'Approved';
    if (shortageQty > 0.001) anyShortage = true;
    if (cutQty > 0.001) { anyCut = true; cuts.push(`${it.display_product_name || it.stock_item_name}: approved ${approvedQty} of ${it.ordered_qty}${shortageQty > 0.001 ? ` (${shortageQty} short in stock)` : ''}`); }
    if (approvedQty > 0) anyApproved = true;
    const lineNote = String(patch?.note || '').trim();
    const keptNote = String(it.note || '').trim();
    Store.updateItemFields(it.id, { approved_qty: approvedQty, shortage_qty: shortageQty, item_status: itemStatus, note: lineNote ? `${keptNote ? `${keptNote} ` : ''}Approver: ${lineNote}`.slice(0, 500) : (keptNote || null) });
  }
  const orderStatus = !anyApproved ? 'Shortage Pending' : anyCut ? 'Partially Approved' : 'Approved';
  Store.updateOrderFields(id, {
    approval_status: orderStatus, approved_by: author || null, approved_at: new Date().toISOString(),
    shortage_reason: anyShortage ? (note || 'Stock shortage on one or more items') : (anyCut ? (note ? `Cut by approver: ${note}` : 'Cut by approver (not a stock shortage)') : null),
  });
  const said = [note, cuts.length ? cuts.join('; ') : ''].filter(Boolean).join(' · ');
  const r = Store.transitionStatus(id, orderStatus, { author, role, note: said.slice(0, 500) || note });
  try { afterApprove(id); } catch {  }
  if (anyCut && inTally(order)) tellTallyChange(order, `Quantities cut: ${cuts.join('; ')}`.slice(0, 350), { author, role });
  notifyOrderEvent(order, { title: `Order ${orderStatus.toLowerCase()}`, message: `${order.order_number} → ${orderStatus}`, priority: anyShortage ? 'High' : 'Normal' });
  notifyNewToPack(order, orderStatus); 
  return r;
}

const forShop = (text) => String(text ?? '').trim().slice(0, 300) || null;
const NO_HOLD = { payment_hold_reason: null, linked_hold_id: null, pre_hold_status: null };
export function rejectOrder(id, { author, role, reason, shopMessage } = {}) {
  const order = Store.getOrder(id);
  if (!order) return { ok: false, error: 'order not found' };
  if (!REVIEWABLE.includes(order.status)) return { ok: false, error: `Cannot reject an order in status "${order.status}"` };
  reason = String(reason || '').trim();
  if (!reason) return { ok: false, error: 'Write why the order is rejected (the salesman sees this).' };
  Store.updateOrderFields(id, { rejected_by: author || null, rejected_at: new Date().toISOString(), rejection_reason: reason, shop_message: forShop(shopMessage), ...NO_HOLD });
  const r = Store.transitionStatus(id, 'Rejected', { author, role, note: reason });
  if (r?.ok !== false) releaseOrderHolds(order, { author, role, note: `Order ${order.order_number} rejected` });
  if (r?.ok !== false) afterClosed(order, `Rejected (${reason})`, { author, role });
  notifyOrderEvent(order, { title: 'Order rejected', message: `${order.order_number} rejected: ${reason}`, priority: 'High' });
  return r;
}

function releaseOrderHolds(order, { author, role, note }) {
  const rows = OrderHolds.activeOrderHolds(order);
  for (const h of rows) { try { Credit.releaseHold(h.id, { author, role, note }); } catch {  } }
  return rows.length;
}

const HOLDABLE = ['Submitted', 'Shortage Pending', 'Approved', 'Partially Approved', 'Sent to Dispatch'];
export function holdOrder(id, { author, role, reason } = {}) {
  const order = Store.getOrder(id);
  if (!order) return { ok: false, error: 'order not found' };
  if (!HOLDABLE.includes(order.status)) return { ok: false, error: `Cannot place a payment hold on an order in status "${order.status}"` };
  reason = String(reason || '').trim();
  if (!reason) return { ok: false, error: 'Write why the order is held (the salesman and the shop see this).' };
  const holdResult = Credit.createHold({
    firm: order.firm, orderRef: order.order_number, retailerLedgerName: order.retailer_ledger_name, salesman: order.salesman,
    holdReason: reason || 'Order held pending payment', outstandingAmount: order.outstanding_amount, note: `Order ${order.order_number}`, author,
  });
  Store.updateOrderFields(id, { payment_hold_reason: reason || null, linked_hold_id: holdResult.id || null, pre_hold_status: order.status });
  const r = Store.transitionStatus(id, 'Payment Hold', { author, role, note: reason });
  if (r?.ok !== false && inTally(order) && order.status === 'Submitted') tellTallyChange(order, `On payment hold (${reason}), do not bill it yet`, { author, role });
  notifyOrderEvent(order, { title: 'Order on payment hold', message: `${order.order_number} held: ${reason || ''}`, priority: 'High' });
  return r;
}

export function releaseHold(id, { author, role, note } = {}) {
  const order = Store.getOrder(id);
  if (!order) return { ok: false, error: 'order not found' };
  if (order.status !== 'Payment Hold') {
    const n = releaseOrderHolds(order, { author, role, note: note || `Released from order ${order.order_number}` });
    if (!n) return { ok: false, error: 'Order is not on hold' };
    Store.addNote(order.id, { author, role, note: `Payment hold released${note ? `: ${note}` : ''}` });
    return { ok: true, order: Store.getOrder(id) };
  }
  const r = OrderHolds.restoreOrderFromHold(order, { author, role, note });
  if (order.linked_hold_id) { try { Credit.releaseHold(order.linked_hold_id, { author }); } catch {  } }
  releaseOrderHolds(order, { author, role, note: `Released from order ${order.order_number}` });
  return r;
}

const REOPENABLE = ['Rejected', 'Cancelled'];
export function reopenOrder(id, { author, role, reason } = {}) {
  const order = Store.getOrder(id);
  if (!order) return { ok: false, error: 'order not found' };
  if (!REOPENABLE.includes(order.status)) return { ok: false, error: `Only a rejected or cancelled order can be reopened (this one is "${order.status}").` };
  for (const it of Store.getOrderItems(id)) Store.updateItemFields(it.id, { item_status: 'Ordered', approved_qty: null, shortage_qty: 0 });
  Store.updateOrderFields(id, { rejected_by: null, rejected_at: null, rejection_reason: null, shop_message: null, approval_status: null, approved_by: null, approved_at: null, shortage_reason: null, ...NO_HOLD });
  const why = String(reason || '').trim();
  const r = Store.transitionStatus(id, 'Submitted', { author, role, note: `Reopened (was ${order.status})${why ? `: ${why.slice(0, 300)}` : ''}` });
  notifyOrderEvent(order, { title: 'Order reopened', message: `${order.order_number} is back for approval${why ? `: ${why.slice(0, 120)}` : ''}`, priority: 'Normal' });
  return r;
}

const CANCELLABLE = ['Draft', 'Submitted', 'Payment Hold', 'Shortage Pending'];
export function cancelOrder(id, { author, role, reason, shopMessage } = {}) {
  const order = Store.getOrder(id);
  if (!order) return { ok: false, error: 'order not found' };
  if (!CANCELLABLE.includes(order.status)) return { ok: false, error: `Cannot cancel an order in status "${order.status}"` };
  for (const it of Store.getOrderItems(id)) Store.updateItemFields(it.id, { item_status: 'Cancelled' });
  const r = Store.transitionStatus(id, 'Cancelled', { author, role, note: reason });
  if (r?.ok !== false) releaseOrderHolds(order, { author, role, note: `Order ${order.order_number} cancelled` });
  if (r?.ok !== false) Store.updateOrderFields(id, { shop_message: forShop(shopMessage), ...NO_HOLD });
  if (r?.ok !== false) afterClosed(order, `Cancelled${reason ? ` (${reason})` : ''}`, { author, role });
  return r;
}
function afterClosed(order, what, by) { if (inTally(order)) tellTallyChange(order, what, by); }

export function markSentToDispatch(id, { author, role, overrideReason } = {}) {
  const order = Store.getOrder(id);
  if (!order) return { ok: false, error: 'order not found' };
  if (!['Approved', 'Partially Approved'].includes(order.status)) return { ok: false, error: `Cannot send to dispatch from status "${order.status}"` };
  const blocked = holdGate(order, { role, author, overrideReason, action: 'send it to dispatch' });
  if (blocked) return blocked;
  return Store.transitionStatus(id, 'Sent to Dispatch', { author, role, note: 'Queued for dispatch / Tally export' });
}

export function recordTallyExport(id, { status, voucherNumber, author, reason } = {}) {
  const order = Store.getOrder(id);
  if (!order) return { ok: false, error: 'order not found' };
  const allowed = ['Queued', 'Exported', 'Failed'];
  if (!allowed.includes(status)) return { ok: false, error: `status must be one of ${allowed.join(', ')}` };
  if (status === 'Queued' && order.tally_export_status === 'Exported') return { ok: true, order };
  Store.updateOrderFields(id, { tally_export_status: status, ...(voucherNumber ? { tally_voucher_number: String(voucherNumber) } : {}) });
  Store.audit({
    firm: order.firm, action: `Tally export ${status.toLowerCase()}${voucherNumber ? ` (voucher ${voucherNumber})` : ''}`,
    entity: 'order', entityId: id, before: { tally_export_status: order.tally_export_status },
    after: { tally_export_status: status, voucherNumber }, author,
  });
  if (status === 'Exported' && order.tally_export_status !== 'Exported' && ['Rejected', 'Cancelled', 'Payment Hold'].includes(order.status)) {
    tellTallyChange({ ...order, tally_voucher_number: voucherNumber || order.tally_voucher_number }, `${order.status} here while it was going in`, { author });
  }
  if (status === 'Failed' && order.tally_export_status !== 'Failed') {
    try {
      Iam.notify({
        roleTarget: 'Admin', firm: order.firm, module: 'Orders', entityType: 'order', entityId: id, priority: 'High', party: order.retailer_ledger_name,
        title: 'Order did not reach Tally',
        message: `${order.order_number || `Order #${id}`} · ${order.retailer_ledger_name}${reason ? ` — ${String(reason).slice(0, 200)}` : ''}. It is waiting in Orders → Tally failed; fix it and push again.`,
      });
    } catch {  }
  }
  return { ok: true, order: Store.getOrder(id) };
}
