import { round2, normName, num, todayIndiaYmd, indiaYmdOf } from './util.mjs';
import { buildOrderFulfillment, flattenItems } from './orderFulfillment.mjs';
import { resolveWarehouses } from './warehouseRuntime.mjs';
import { salesmanMap } from './billLifecycle.mjs';
import * as Store from './dispatchShortageStore.mjs';
import * as OrderMgmt from './orderManagementStore.mjs';
import { inCombinedScope } from './combinedFirms.mjs';
import * as Items from './dispatchItemsStore.mjs';
import { APP_KEY_PREFIX, mergeItems, progressOf, planSave, qtyText, tallyProgress, trackerStage, unitWord } from './dispatchProgress.mjs';
import { addActivity } from './retailerStore.mjs';
import * as Iam from './iamDirectory.mjs';
import { notifyPartySalesman } from './partyNotify.mjs';
import { sellableQty } from './orderManagement.mjs';
import * as OrderHolds from './orderHolds.mjs';
import { ringShop } from './orderBells.mjs';

// A cancelled or returned dispatch is over: nothing on it is still to send or short.
const CLOSED_DISPATCH = ['Cancelled', 'Returned'];
const APP_ACTIONABLE_STATUSES = ['Approved', 'Partially Approved', 'Sent to Dispatch'];

function tallyOrderRows(firm, { onlyRetailer = null, orders = buildOrderFulfillment(firm, { onlyRetailer }) } = {}) {
  const today = todayIndiaYmd();
  const dispatchMap = new Map(Store.listDispatches(firm).map((d) => [`${d.firm}::${d.order_number}`, d]));
  const unitOf = itemUnits(firm);
  const rows = [];
  for (const o of orders.values()) {
    const items = flattenItems(o).map((it) => ({ ...it, unit: unitOf(o.firm, it.name) }));
    const d = dispatchMap.get(`${o.firm}::${o.orderNumber}`);
    const t = tallyProgress({ items, d, orderDate: o.orderDate, today });
    const { orderedQty: totalOrderedQty, billedQty: totalBilledQty, hasShortage, progress: p } = t;
    rows.push({
      source: 'tally', firm: o.firm, orderNumber: o.orderNumber, orderVoucherNo: o.orderVoucherNo, orderDate: o.orderDate,
      retailer: o.retailer, salesman: o.salesman, itemCount: items.length,
      totalOrderedQty, totalBilledQty, hasShortage,
      status: t.status, oneUnit: t.oneUnit, overBilled: t.overBilled,
      orderedText: p.orderedText, billedText: p.billedText, sentText: p.sentText, leftText: p.leftText, progress: p, statusLine: t.label,
      dispatcher: d?.dispatcher || '', transporterName: d?.transporter_name || '', lrNumber: d?.lr_number || '',
      vehicleNumber: d?.vehicle_number || '', driverName: d?.driver_name || '',
      transportDate: d?.transport_date || '', expectedDeliveryDate: d?.expected_delivery_date || '',
      packedAt: d?.packed_at || '', dispatchedAt: d?.dispatched_at || '', deliveredAt: d?.delivered_at || '',
      issueReason: d?.issue_reason || '', deliveryNote: d?.delivery_note || '', biltyNumber: d?.bilty_number || '',
      packedQty: d?.packed_qty || 0, dispatchedQty: p.sentQty, pendingQty: p.leftQty,
      items,
    });
    Object.assign(rows[rows.length - 1], dispatchExtras(d, rows[rows.length - 1], today));
  }
  return rows;
}

function itemUnits(firm) {
  const meta = new Map();
  try { for (const wh of resolveWarehouses(firm || '__combined__')) { if (wh.key) meta.set(wh.key, wh.itemMeta); meta.set(wh.name, wh.itemMeta); } } catch {  }
  return (rowFirm, name) => unitWord(meta.get(rowFirm)?.get(normName(name))?.unit || '');
}

function dispatchExtras(d, row, today) {
  const status = row.status;
  const expected = String(row.expectedDeliveryDate || '').replace(/-/g, '');
  const sentSome = (row.dispatchedQty || 0) > 0 || ['Dispatched', 'In Transport', 'Delivered'].includes(status);
  const p = row.progress || {
    orderedQty: row.totalOrderedQty, sentQty: row.source === 'tally' && !d ? row.totalBilledQty : (row.dispatchedQty || 0),
    leftQty: row.pendingQty || 0, shortQty: 0, shortText: '0', leftText: String(row.pendingQty || 0), sentText: String(row.dispatchedQty || 0),
  };
  return {
    updatedAt: d?.updated_at || '', lastBy: d?.last_by || '', lastSentAt: d?.last_sent_at || '',
    biltyPhoto: d?.bilty_photo || '', station: d?.freight_station || '', nag: d?.nag ?? null,
    city: d?.city || '', 
    freightAmount: d?.freight_amount ?? null, freightPayer: d?.freight_payer || '',
    canUndo: !!d?.prev_json,
    late: !!expected && expected < today && sentSome && !['Delivered', 'Returned', 'Cancelled'].includes(status),
    statusLine: row.statusLine || statusLineFor(status, p, d),
    stage: trackerStage(status, p),
  };
}
function statusLineFor(status, p, d) {
  const left = p.leftQty > 0.001, sent = p.sentQty > 0.001;
  if (['Partially Dispatched', 'Dispatched', 'In Transport'].includes(status) && sent && left) return `Part sent: ${p.sentQty} of ${p.orderedQty}, ${p.leftQty} to come`;
  return ({ 'Packing Pending': 'Being packed', Packed: 'Packed, waiting for transport', 'Partially Dispatched': 'Part sent', Dispatched: 'On the way', 'In Transport': 'On the way',
    Delivered: 'Delivered', 'Delivery Issue': `Delivery problem${d?.issue_reason ? `: ${d.issue_reason}` : ''}`, Returned: 'Returned', Cancelled: 'Cancelled' })[status] || status;
}

function appOrderRows(firm, { onlyRetailer = null } = {}) {
  const keep = inCombinedScope(firm);
  const orders = OrderMgmt.listOrders({ firm: firm && firm !== '__combined__' ? firm : undefined })
    .filter((o) => APP_ACTIONABLE_STATUSES.includes(o.status) && keep(o.firm) && (!onlyRetailer || onlyRetailer(o.retailer_ledger_name)));
  const dispatchMap = new Map(Store.listDispatches(firm).filter((d) => d.source === 'app').map((d) => [`${d.firm}::${d.order_number}`, d]));
  const recordMap = Items.itemRecordMap(firm);
  const today = todayIndiaYmd();
  const rows = [];
  for (const o of orders) {
    const key = APP_KEY_PREFIX + o.order_number;
    const d = dispatchMap.get(`${o.firm}::${key}`);
    const row = appRowOf(o, d, recordMap.get(`${o.firm}::${key}`) || []);
    Object.assign(row, dispatchExtras(d, row, today));
    rows.push(row);
  }
  return rows;
}

function appOrderLines(orderId) {
  return OrderMgmt.getOrderItems(orderId)
    .map((it) => ({ key: String(it.id), name: it.stock_item_name || it.display_product_name || '(unnamed item)', unit: it.unit || '', rate: Number(it.rate) || 0, orderedQty: round2(it.approved_qty != null ? it.approved_qty : it.ordered_qty) }))
    .filter((it) => it.orderedQty > 0);
}

function appRowOf(o, d, records) {
  const lines = appOrderLines(o.id);
  const { items: merged, itemsKnown } = mergeItems(lines, records, d);
  const p = progressOf(merged, d, itemsKnown);
  const status = d?.status || 'Packing Pending';
  const closed = CLOSED_DISPATCH.includes(status);
  return {
    source: 'app', firm: o.firm, orderNumber: o.order_number, orderVoucherNo: o.order_number, orderDate: o.order_date,
    retailer: o.retailer_ledger_name, salesman: o.salesman || '', salesmanUserId: o.salesman_user_id || null, salesman_user_id: o.salesman_user_id || null, itemCount: merged.length,
    totalOrderedQty: p.orderedQty, totalBilledQty: 0, hasShortage: p.shortQty > 0 && !closed, appOrderStatus: o.status,
    status,
    dispatcher: d?.dispatcher || '', transporterName: d?.transporter_name || '', lrNumber: d?.lr_number || '',
    vehicleNumber: d?.vehicle_number || '', driverName: d?.driver_name || '',
    transportDate: d?.transport_date || '', expectedDeliveryDate: d?.expected_delivery_date || '',
    packedAt: d?.packed_at || '', dispatchedAt: d?.dispatched_at || '', deliveredAt: d?.delivered_at || '',
    issueReason: d?.issue_reason || '', deliveryNote: d?.delivery_note || '', biltyNumber: d?.bilty_number || '',
    packedQty: d?.packed_qty || 0, dispatchedQty: p.sentQty,
    pendingQty: closed ? 0 : p.leftQty, shortQty: p.shortQty, itemsKnown,
    orderedText: p.orderedText, sentText: p.sentText, leftText: closed ? '0' : p.leftText,shortText: p.shortText, shortItems: p.shortItems,
    progress: p, statusLine: p.label,
    items: merged.map((it) => ({ ...it, unit: unitWord(it.unit) || it.unit, billedQty: it.sentQty, shortageQty: it.leftQty, shortageValue: 0, fullyBilled: it.leftQty <= 0 })),
  };
}

export function appDispatchIndex(firm) {
  const dispatches = Store.listDispatches(firm).filter((d) => d.source === 'app');
  if (!dispatches.length) return new Map();
  const recordMap = Items.itemRecordMap(firm);
  const today = todayIndiaYmd();
  const out = new Map();
  const orderMap = new Map(OrderMgmt.listOrders({ firm: firm && firm !== '__combined__' ? firm : undefined }).map((o) => [`${o.firm}::${o.order_number}`, o]));
  for (const d of dispatches) {
    const orderNumber = String(d.order_number || '').slice(APP_KEY_PREFIX.length);
    const o = orderMap.get(`${d.firm}::${orderNumber}`);
    if (!o) continue;
    const row = appRowOf(o, d, recordMap.get(`${d.firm}::${d.order_number}`) || []);
    Object.assign(row, dispatchExtras(d, row, today));
    out.set(`${d.firm}::${orderNumber}`, publicDispatch(row));
  }
  return out;
}

export function appShortageLines(firm) {
  const recordMap = Items.itemRecordMap(firm);
  const keep = inCombinedScope(firm);
  const dispatches = Store.listDispatches(firm).filter((d) => d.source === 'app' && keep(d.firm));
  if (!dispatches.length) return [];
  const orderMap = new Map(OrderMgmt.listOrders({ firm: firm && firm !== '__combined__' ? firm : undefined }).map((o) => [`${o.firm}::${o.order_number}`, o]));
  const out = [];
  for (const d of dispatches) {
    const records = recordMap.get(`${d.firm}::${d.order_number}`) || [];
    const anyShort = records.some((r) => Number(r.short_qty) > 0);
    if (!anyShort && d.status !== 'Delivered') continue;
    const orderNumber = String(d.order_number).slice(APP_KEY_PREFIX.length);
    const o = orderMap.get(`${d.firm}::${orderNumber}`);
    if (!o || ['Cancelled', 'Rejected'].includes(o.status) || CLOSED_DISPATCH.includes(d.status)) continue;
    const rates = new Map(appOrderLines(o.id).map((l) => [l.key, l.rate]));
    const row = appRowOf(o, d, records);
    const head = { firm: d.firm, orderNumber: d.order_number, orderVoucherNo: orderNumber, orderDate: o.order_date, source: 'app', retailer: o.retailer_ledger_name, salesman: o.salesman || '' };
    const totalOnly = row.itemsKnown === false;
    let named = 0;
    for (const it of row.items) {
      const owed = d.status === 'Delivered' && !totalOnly ? it.leftQty : it.shortQty;
      if (!(owed > 0.0001)) continue;
      named += owed;
      out.push({
        ...head, itemName: it.name, unit: it.unit,
        orderedQty: it.orderedQty, billedQty: it.sentQty, shortageQty: round2(owed), shortageValue: round2(owed * (rates.get(it.key) || 0)),
        shortNote: it.shortNote || '',
      });
    }
    const rest = totalOnly && d.status === 'Delivered' ? round2(row.pendingQty - named) : 0;
    if (rest > 0.0001) {
      const rate = new Set(rates.values()).size === 1 ? [...rates.values()][0] : 0;
      out.push({
        ...head, itemName: ITEMS_NOT_RECORDED, unit: new Set(row.items.map((it) => it.unit)).size === 1 ? row.items[0].unit : '',
        orderedQty: row.totalOrderedQty, billedQty: row.dispatchedQty, shortageQty: rest, shortageValue: round2(rest * rate),
        shortNote: '',
      });
    }
  }
  return out;
}
export const ITEMS_NOT_RECORDED = 'Still to come (which items was not recorded)';

export function attachDispatch(orderRows, firm) {
  try {
    const idx = appDispatchIndex(firm || '__combined__');
    for (const r of orderRows || []) if (r && r.order_number) r.dispatch = idx.get(`${r.firm}::${r.order_number}`) || null;
  } catch {  }
  return orderRows;
}
export function dispatchForOrder(order) {
  if (!order?.order_number) return null;
  try {
    const d = Items.getDispatchRow(order.firm, APP_KEY_PREFIX + order.order_number);
    if (!d) return null;
    const row = appRowOf(order, d, Items.itemRecords(order.firm, APP_KEY_PREFIX + order.order_number));
    Object.assign(row, dispatchExtras(d, row, todayIndiaYmd()));
    return publicDispatch(row);
  } catch { return null; }
}

export function publicDispatch(row) {
  return {
    status: row.status, statusLine: row.statusLine, stage: row.stage,
    orderedQty: row.totalOrderedQty, sentQty: row.dispatchedQty, leftQty: row.pendingQty, shortQty: row.shortQty || 0,
    orderedText: row.orderedText, sentText: row.sentText, leftText: row.leftText, shortText: row.shortText, shortItems: row.shortItems || [],
    transporterName: row.transporterName, lrNumber: row.lrNumber, biltyNumber: row.biltyNumber, vehicleNumber: row.vehicleNumber,
    transportDate: row.transportDate, expectedDeliveryDate: row.expectedDeliveryDate,
    dispatchedAt: row.dispatchedAt, lastSentAt: row.lastSentAt, deliveredAt: row.deliveredAt, issueReason: row.issueReason,
    late: row.late, dispatcher: row.dispatcher,
    items: (row.itemsKnown === false ? [] : row.items || []).map((it) => ({ name: it.name, unit: it.unit, orderedQty: it.orderedQty, sentQty: it.sentQty, shortQty: it.shortQty, leftQty: it.leftQty })),
  };
}

function buildOrderRows(firm, source, only = {}) {
  const rows = source === 'app' ? appOrderRows(firm, only) : source === 'tally' ? tallyOrderRows(firm, only) : [...appOrderRows(firm, only), ...tallyOrderRows(firm, only)];
  rows.sort((a, b) => (a.orderDate < b.orderDate ? 1 : -1));
  return rows;
}
function storageKey(row) { return row.source === 'app' ? APP_KEY_PREFIX + row.orderNumber : row.orderNumber; }

const OPEN_STATUSES = ['Packing Pending', 'Packed', 'Partially Dispatched', 'Dispatched', 'In Transport'];

export function getOverview({ firm, source, keepRows = null }) {
  const rows = keepRows ? keepRows(buildOrderRows(firm, source)) : buildOrderRows(firm, source);
  const todayYmd = todayIndiaYmd();
  const onToday = (iso) => !!iso && indiaYmdOf(iso) === todayYmd;
  const recorded = (r) => r.source === 'app' || !!r.updatedAt;
  const pendingPacking = rows.filter((r) => r.status === 'Packing Pending');
  const packedNotDispatched = rows.filter((r) => r.status === 'Packed');
  const dispatchedToday = rows.filter((r) => onToday(r.lastSentAt || r.dispatchedAt));
  const inTransport = rows.filter((r) => r.status === 'In Transport' || (r.status === 'Dispatched' && recorded(r)));
  const deliveredToday = rows.filter((r) => onToday(r.deliveredAt));
  const delayed = rows.filter((r) => OPEN_STATUSES.includes(r.status) && r.expectedDeliveryDate && r.expectedDeliveryDate.replace(/-/g, '') < todayYmd && recorded(r));
  const partial = rows.filter((r) => (r.dispatchedQty || 0) > 0 && (r.pendingQty || 0) > 0 && !['Delivered', 'Returned', 'Cancelled'].includes(r.status));
  const issues = rows.filter((r) => r.status === 'Delivery Issue');
  const shortageRows = rows.filter((r) => r.hasShortage);
  return {
    cards: {
      pendingPacking: pendingPacking.length, packedNotDispatched: packedNotDispatched.length,
      dispatchedToday: dispatchedToday.length, inTransport: inTransport.length, deliveredToday: deliveredToday.length,
      delayedDispatches: delayed.length, partialDispatches: partial.length, deliveryIssues: issues.length,
      ordersWithShortage: shortageRows.length,
      partLeftQty: round2(partial.reduce((a, r) => a + (r.pendingQty || 0), 0)),
      partLeftText: qtyText(partial.flatMap((r) => leftLines(r)), 'q'),
    },
    statusSplit: ['Packing Pending', 'Packed', 'Partially Dispatched', 'Dispatched', 'In Transport', 'Delivered', 'Returned', 'Delivery Issue']
      .map((s) => ({ label: s, value: rows.filter((r) => r.status === s).length })),
  };
}

function leftLines(r) {
  if (r.progress && r.progress.itemsKnown === false) return [{ unit: r.oneUnit ? r.items?.[0]?.unit : '', q: r.pendingQty }];
  return (r.items || []).map((i) => ({ unit: i.unit, q: i.shortageQty }));
}

export function listOrders({ firm, status, search, source, withItems = false, onlyRetailer = null, orders = undefined }) {
  let rows = buildOrderRows(firm, source, { onlyRetailer, orders });
  if (status) rows = rows.filter((r) => r.status === status);
  if (search) rows = rows.filter(searchMatcher(search));
  return { rows: rows.map(({ items, progress, ...rest }) => (withItems && items ? { ...rest, items: rest.itemsKnown === false ? [] : items.map(({ rate, ...it }) => it) } : rest)) };
}

export function searchMatcher(search) {
  const words = String(search || '').toLowerCase().split(/\s+/).filter(Boolean);
  const squash = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  return (r) => {
    const hay = [r.retailer, r.orderVoucherNo, r.orderNumber, r.salesman, r.transporterName, r.lrNumber, r.biltyNumber, r.vehicleNumber, r.dispatcher].join(' ').toLowerCase();
    const flat = squash(hay);
    return words.every((w) => hay.includes(w) || (squash(w) && flat.includes(squash(w))));
  };
}
function matchingRows(firm, orderNumber) {
  const app = appOrderRows(firm).filter((r) => r.orderNumber === orderNumber);
  if (app.length) return app;
  return tallyOrderRows(firm).filter((r) => r.orderNumber === orderNumber || r.orderVoucherNo === orderNumber);
}
function findRow(firm, orderNumber) {
  return matchingRows(firm, orderNumber)[0] || null;
}
export function getOrderDetail({ firm, orderNumber, party = '', date = '', key = '' }) {
  const rows = matchingRows(firm, orderNumber);
  const exact = key ? rows.find((r) => r.orderNumber === key) : null;
  const own = key && !exact ? tallyOrderDocument(firm, orderNumber, party, date, key) : null;
  if (own) return own;
  if (!rows.length) return tallyOrderDocument(firm, orderNumber, party, date);
  const chosen = exact || pickByParty(rows, party, (r) => r.retailer, date, (r) => r.orderDate);
  const others = rows.filter((r) => r !== chosen)
    .map((r) => ({ retailer: r.retailer, orderDate: r.orderDate, itemCount: r.itemCount, totalOrderedQty: r.totalOrderedQty }));
  return withStock(others.length ? { ...chosen, alsoMatching: others } : chosen);
}

function withStock(row) {
  if (!row || !Array.isArray(row.items) || !row.items.length) return row;
  let whs = [];
  try { whs = resolveWarehouses(row.firm || '__combined__'); } catch { return row; }
  const wh = whs.find((w) => w.key === row.firm || w.name === row.firm) || (whs.length === 1 ? whs[0] : null);
  if (!wh || !Array.isArray(wh.stockSummary)) return row;
  const index = new Map(wh.stockSummary.map((x) => [normName(x.name), x]));
  return {
    ...row,
    items: row.items.map((it) => {
      const x = index.get(normName(it.name));
      if (!x) return { ...it, stockQty: null };
      const split = wh.godownSource === 'tally' ? wh.godownStock?.get(normName(x.name)) : null;
      return { ...it, stockQty: sellableQty(wh, x.name, x.closingQty), ...(split ? { stockGodowns: Object.fromEntries([...split].map(([g, q]) => [g, round2(Number(q) || 0)])) } : {}) };
    }),
  };
}

function pickByParty(rows, party, nameOf, date = '', dateOf = null) {
  const wanted = normName(party);
  const theirs = wanted ? rows.filter((r) => normName(nameOf(r)) === wanted) : [];
  const pool = theirs.length ? theirs : rows;
  const day = String(date || '').replace(/-/g, '').slice(0, 8);
  return (day && dateOf && pool.find((r) => String(dateOf(r) || '').replace(/-/g, '').slice(0, 8) === day)) || pool[0];
}

function tallyOrderDocument(firm, orderNumber, party, date = '', key = '') {
  let whs;
  try { whs = resolveWarehouses(firm || '__combined__'); } catch { return null; }
  const candidates = [];
  for (const wh of whs) for (const order of (wh.salesOrders || [])) {
    if (order.no === orderNumber) candidates.push({ wh, order });
  }
  if (!candidates.length) return null;
  const byKey = key ? candidates.find((c) => c.order.key === key) : null;
  if (key && !byKey) return null; 
  const chosen = byKey || pickByParty(candidates, party, (c) => c.order.party, date, (c) => c.order.date);
  const { wh, order } = chosen;
  const lines = (wh.soItems || []).filter((line) => (order.key
    ? line.sales_order_external_key === order.key
    : line.order_number === orderNumber));
  const items = lines.map((line) => ({
    name: line.item_name || '(unnamed item)',
    orderedQty: round2(num(line.quantity)),
    billedQty: 0, shortageQty: 0, shortageValue: 0, fullyBilled: false,
  }));
  const smMap = salesmanMap(whs);
  const others = candidates.filter((c) => c !== chosen)
    .map((c) => ({ retailer: c.order.party, orderDate: c.order.date, itemCount: c.order.itemCount, totalOrderedQty: 0 }));
  return {
    source: 'tally-order', inDispatch: false, firm: wh.name,
    orderNumber: order.no, orderVoucherNo: order.no, orderDate: order.date,
    retailer: order.party, salesman: smMap.get(wh.name + '::' + normName(order.party)) || '',
    itemCount: items.length,
    totalOrderedQty: round2(items.reduce((sum, item) => sum + item.orderedQty, 0)),
    totalBilledQty: 0, hasShortage: false,
    status: 'Not in the dispatch flow yet', orderValue: order.amount, narration: order.narration || '',
    dispatcher: '', transporterName: '', lrNumber: '', vehicleNumber: '', driverName: '',
    transportDate: '', expectedDeliveryDate: '', packedAt: '', dispatchedAt: '', deliveredAt: '',
    issueReason: '', deliveryNote: '', biltyNumber: '', packedQty: 0, dispatchedQty: 0,
    pendingQty: round2(items.reduce((sum, item) => sum + item.orderedQty, 0)),
    items,
    ...(others.length ? { alsoMatching: others } : {}),
  };
}

function seedFromRow(row) {
  if (!row) return null;
  return { orderVoucherNo: row.orderVoucherNo, retailer: row.retailer, salesman: row.salesman, totalQty: row.totalOrderedQty, source: row.source, status: row.source === 'tally' ? row.status : undefined };
}

export function updateStatus({ firm, orderNumber, status, author, baseUpdatedAt, party, role, overrideReason }) {
  return saveOrder({ firm, orderNumber, party, baseUpdatedAt, author, role, overrideReason, status });
}
export function updateTransport({ firm, orderNumber, patch, author, baseUpdatedAt, party, role, overrideReason }) {
  const { status, issue_reason: issueReason, ...transport } = patch || {};
  return saveOrder({ firm, orderNumber, party, baseUpdatedAt, author, role, overrideReason, status, issueReason, transport });
}
export function updatePacking({ firm, orderNumber, packedQty, dispatchedQty, author, baseUpdatedAt, party, role, overrideReason }) {
  return saveOrder({ firm, orderNumber, party, baseUpdatedAt, author, role, overrideReason, packedQty, dispatchedQty });
}

const ALERT_PRIORITY = { 'Delivery Issue': 'High', Returned: 'High' };
function notifyDispatchChange({ row, before, after, plan, author }) {
  try {
    const firm = row.firm;
    const no = row.orderVoucherNo || row.orderNumber;
    const party = row.retailer;
    const to = (title, message, priority = 'Normal', accountant = false) => {
      notifyPartySalesman({ firm, party, salesman: row.salesman, title, message, module: 'Dispatch', entityType: 'dispatch', entityId: no, priority });
      if (accountant) Iam.notify({ roleTarget: 'Accountant', firm, title, message, module: 'Dispatch', entityType: 'dispatch', entityId: no, priority, party });
    };
    const fresh = after.progress || {};
    const how = [after.transporterName && `by ${after.transporterName}`, after.lrNumber && `LR ${after.lrNumber}`].filter(Boolean).join(' · ');
    if (plan.sentAfter > plan.sentBefore + 0.0001) {
      const part = (fresh.leftQty || 0) > 0;
      to(part ? `Part sent: ${no}` : `Sent: ${no}`, `${no} · ${party} · ${after.statusLine}${how ? ` · ${how}` : ''}`, part ? 'High' : 'Normal', true);
      ringShop({ firm, party, title: part ? 'Part of your order is on the way' : 'Your order is on the way', body: `${no}${how ? ` · ${how}` : ''}` });
    }
    if (plan.shortAdded.length) {
      const list = plan.shortAdded.map((s) => `${s.name} ${s.qty}${s.unit ? ` ${s.unit}` : ''} short${s.note ? ` (${s.note})` : ''}`).join('; ');
      to(`Items short: ${no}`, `${no} · ${party} · ${list}. Waiting for stock.`, 'High', true);
    }
    const st = plan.fields.status;
    if (st && ['Delivered', 'Delivery Issue', 'Returned'].includes(st)) {
      to(`Order ${st === 'Delivery Issue' ? 'has a delivery problem' : st.toLowerCase()}: ${no}`, `${no} · ${party} · ${after.statusLine}`, ALERT_PRIORITY[st] || 'Normal', st !== 'Delivered');
    }
  } catch {  }
}

const SNAPSHOT_FIELDS = ['status', 'dispatcher', 'packed_at', 'dispatched_at', 'delivered_at', 'last_sent_at', 'dispatched_qty', 'pending_qty', 'packed_qty', 'issue_reason',
  'transporter_name', 'lr_number', 'bilty_number', 'vehicle_number', 'driver_name', 'transport_date', 'expected_delivery_date', 'delivery_note',
  'nag', 'freight_amount', 'freight_payer', 'freight_rate', 'freight_station', 'freight_bilty', 'city'];

export function saveOrder({ firm, orderNumber, party = '', baseUpdatedAt, author, role, overrideReason, status, items, sendAll, packedQty, dispatchedQty, transport, issueReason, note }) {
  const candidates = matchingRows(firm, orderNumber);
  if (!candidates.length) return { ok: false, error: 'This order is no longer in the dispatch list. Reload the list.' };
  const row = pickByParty(candidates, party, (r) => r.retailer);
  const realFirm = row.firm;
  const key = storageKey(row);
  const cur = Items.getDispatchRow(realFirm, key);
  const nowIso = new Date().toISOString();
  if (baseUpdatedAt !== undefined && baseUpdatedAt !== null && String(cur?.updated_at || '') !== String(baseUpdatedAt)) {
    return conflictAnswer(row, cur);
  }
  const lines = row.source === 'app'
    ? (row.items || []).map((it) => ({ key: it.key, name: it.name, unit: it.unit, orderedQty: it.orderedQty, sentQty: it.sentQty, shortQty: it.shortQty, leftQty: it.leftQty, shortNote: it.shortNote || '' }))
    : tallySaveLines(row);
  const itemsKnown = row.source === 'app' ? row.itemsKnown !== false : !!row.progress?.itemsKnown;
  const plan = planSave({
    row, items: lines, itemsKnown, cur, today: todayIndiaYmd(), nowIso, author, columns: Items.dispatchColumns(),
    input: { status, items: row.source === 'app' ? items : undefined, sendAll: row.source === 'app' ? sendAll : false, dispatchedQty, packedQty, transport, issueReason, note },
  });
  const holdStep = holdStepOf({ status, items, sendAll, packedQty, dispatchedQty, lines, row, sends: plan.ok ? plan.sentAfter > plan.sentBefore + 0.0001 : undefined });
  if (holdStep !== undefined) {
    const held = OrderHolds.dispatchHoldStop({ firm: realFirm, orderNumber, party: row.retailer, status: holdStep, role, author, overrideReason });
    if (held) return held;
  }
  if (!plan.ok) return { ok: false, error: plan.error, ...(plan.badInput ? { badInput: true } : {}) };
  const fields = { ...plan.fields };
  if (packedQty !== undefined && packedQty !== null && packedQty !== '') fields.packed_qty = Math.max(0, Number(packedQty) || 0);
  fields.prev_json = JSON.stringify({
    at: nowIso, by: author || '', shown: row.status, row: Object.fromEntries(SNAPSHOT_FIELDS.map((k) => [k, cur ? cur[k] ?? null : null])),
    existed: !!cur, items: Items.itemRecords(realFirm, key),
  });
  const result = Items.saveAtomic({
    firm: realFirm, orderKey: key, seed: seedFromRow(row), fields, items: plan.itemWrites, author, nowIso,
    expectUpdatedAt: baseUpdatedAt !== undefined && baseUpdatedAt !== null ? String(baseUpdatedAt) : undefined,
  });
  if (result.conflict) return conflictAnswer(row, result.current);
  Store.audit({ firm: realFirm, module: 'Dispatch', action: plan.fields.status ? `Status → ${plan.fields.status}` : 'Updated', entity: 'dispatch', entityKey: key,
    before: { status: cur?.status || row.status, sent: plan.sentBefore }, after: { ...plan.fields, sent: plan.sentAfter, items: plan.itemWrites ? plan.itemWrites.map((i) => ({ name: i.name, sent: i.sentQty, short: i.shortQty })) : undefined }, author });
  const fresh = findRowByKey(realFirm, row);
  if (row.retailer) {
    try { addActivity(realFirm, row.retailer, { eventDate: String(fields.transport_date || '').replace(/-/g, '') || undefined, module: 'Dispatch', action: plan.fields.status ? `Dispatch ${plan.fields.status}` : 'Dispatch updated', status: fresh?.status || plan.fields.status, note: fresh?.statusLine || plan.fields.issue_reason, author }); } catch {  }
  }
  if (fresh) notifyDispatchChange({ row, before: cur, after: fresh, plan, author });
  return { ok: true, dispatch: result.after, row: fresh ? stripRow(fresh) : null };
}

function tallySaveLines(row) {
  const gone = (row.progress?.sentQty || 0) > 0 && row.progress.itemsKnown;
  return (row.items || []).map((it) => {
    const orderedQty = Math.max(it.orderedQty, it.billedQty);
    const sentQty = gone ? it.billedQty : 0;
    return { key: it.name, name: it.name, unit: it.unit || '', orderedQty, sentQty, shortQty: round2(Math.max(0, orderedQty - it.billedQty)), leftQty: round2(orderedQty - sentQty), shortNote: '' };
  });
}

function holdStepOf({ status, items, sendAll, packedQty, dispatchedQty, lines, row, sends }) {
  if (sends) return 'Partially Dispatched';
  if (status) return status;
  const sentBefore = (key) => Number((lines || []).find((l) => l.key === key)?.sentQty) || 0;
  const sendsMore = Array.isArray(items) && items.some((i) => Number(i?.nowQty) > 0 || Number(i?.sentQty) > sentBefore(i?.key));
  if (sends === undefined && (sendAll || sendsMore || Number(dispatchedQty) > (Number(row?.dispatchedQty) || 0))) return 'Partially Dispatched';
  if (Number(packedQty) > 0) return null;
  return undefined;
}

function conflictAnswer(row, cur) {
  const who = cur?.last_by || cur?.dispatcher || 'Someone';
  const when = cur?.updated_at ? new Date(cur.updated_at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' }) : '';
  const fresh = findRowByKey(row.firm, row);
  return { ok: false, conflict: true, error: `${who} changed this order${when ? ` at ${when}` : ''} after you opened it. We loaded the change. Check and save again.`, row: fresh ? stripRow(fresh) : null };
}
function findRowByKey(firm, row) {
  return buildOrderRows(firm, row.source).find((r) => r.orderNumber === row.orderNumber && r.retailer === row.retailer && r.firm === row.firm) || null;
}
function stripRow({ progress, ...rest }) { return rest; }

export function undoLast({ firm, orderNumber, party = '', baseUpdatedAt, author }) {
  const candidates = matchingRows(firm, orderNumber);
  if (!candidates.length) return { ok: false, error: 'This order is no longer in the dispatch list.' };
  const row = pickByParty(candidates, party, (r) => r.retailer);
  const key = storageKey(row);
  const cur = Items.getDispatchRow(row.firm, key);
  if (!cur?.prev_json) return { ok: false, error: 'There is nothing to undo on this order.' };
  if (baseUpdatedAt !== undefined && baseUpdatedAt !== null && String(cur.updated_at || '') !== String(baseUpdatedAt)) return conflictAnswer(row, cur);
  let snap;
  try { snap = JSON.parse(cur.prev_json); } catch { return { ok: false, error: 'There is nothing to undo on this order.' }; }
  const nowIso = new Date().toISOString();
  const fields = { ...snap.row, status: snap.row?.status || (row.source === 'tally' && snap.shown) || 'Packing Pending', prev_json: null, last_by: author || null };
  const result = Items.saveAtomic({ firm: row.firm, orderKey: key, seed: seedFromRow(row), fields, items: null, author, nowIso, expectUpdatedAt: cur.updated_at });
  if (result.conflict) return conflictAnswer(row, result.current);
  Items.replaceItems({ firm: row.firm, orderKey: key, items: snap.items || [], author, nowIso });
  Store.audit({ firm: row.firm, module: 'Dispatch', action: `Undo → ${fields.status}`, entity: 'dispatch', entityKey: key, before: { status: cur.status }, after: { status: fields.status }, author });
  const fresh = findRowByKey(row.firm, row);
  return { ok: true, dispatch: result.after, row: fresh ? stripRow(fresh) : null };
}

export function setBiltyPhoto({ firm, orderNumber, party = '', file }) {
  const candidates = matchingRows(firm, orderNumber);
  if (!candidates.length) return { ok: false, error: 'This order is no longer in the dispatch list.' };
  const row = pickByParty(candidates, party, (r) => r.retailer);
  Items.setPhoto(row.firm, storageKey(row), seedFromRow(row), file);
  const fresh = findRowByKey(row.firm, row);
  return { ok: true, row: fresh ? stripRow(fresh) : null };
}

/** Every order and Tally bill with transport typed on it. `bills` are the Tally bills, from billFlow transportBills. */
export function getTransportReport({ firm, keepRows = null, bills = [] }) {
  const orders = rowsFor(firm, keepRows);
  const listed = new Set(orders.map((r) => `${r.firm}::${r.orderNumber}`));
  const more = bills.filter((b) => !listed.has(`${b.firm}::${b.orderNumber}`));
  const rows = [...orders, ...(keepRows ? keepRows(more) : more)].filter((r) => r.transporterName || r.lrNumber || r.biltyNumber || r.vehicleNumber);
  const todayYmd = todayIndiaYmd();
  return {
    rows: rows.map((r) => {
      const expected = (r.expectedDeliveryDate || '').replace(/-/g, '');
      const delivered = r.deliveredAt ? indiaYmdOf(new Date(r.deliveredAt)) : '';
      const delayDays = expected ? (delivered ? diffDays(delivered, expected) : (todayYmd > expected ? diffDays(todayYmd, expected) : 0)) : null;
      return { ...r, items: undefined, delayDays };
    }),
  };
}
function diffDays(a, b) { const pa = ymdToDate(a), pb = ymdToDate(b); return pa && pb ? Math.round((pa - pb) / 86400000) : null; }
function ymdToDate(s) { return s && s.length >= 8 ? new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8)) : null; }

// keepRows cuts a salesman's report to his own shops before anything is counted.
const rowsFor = (firm, keepRows) => (keepRows ? keepRows(buildOrderRows(firm)) : buildOrderRows(firm));
function groupOrderRows(firm, keyFn, keepRows = null) {
  const rows = rowsFor(firm, keepRows);
  const m = new Map();
  for (const r of rows) {
    const key = keyFn(r) || '(Unknown)';
    let a = m.get(key);
    if (!a) a = { key, orders: 0, delivered: 0, deliveryIssues: 0, returned: 0, pending: 0, shortageOrders: 0 };
    a.orders++;
    if (r.status === 'Delivered') a.delivered++;
    if (r.status === 'Delivery Issue') a.deliveryIssues++;
    if (r.status === 'Returned') a.returned++;
    if (OPEN_STATUSES.includes(r.status)) a.pending++;
    if (r.hasShortage) a.shortageOrders++;
    m.set(key, a);
  }
  return [...m.values()].sort((a, b) => b.orders - a.orders);
}
export function getRetailerWiseDispatch({ firm, keepRows }) { return { rows: groupOrderRows(firm, (r) => r.retailer, keepRows) }; }
export function getFirmWiseDispatch({ firm, keepRows }) { return { rows: groupOrderRows(firm, (r) => r.firm, keepRows) }; }

export function getDispatcherPerformance({ firm, keepRows = null }) {
  const rows = rowsFor(firm, keepRows);
  const m = new Map();
  for (const r of rows) {
    const d = r.dispatcher || '(Unassigned)';
    let a = m.get(d);
    if (!a) { a = { dispatcher: d, packed: 0, dispatched: 0, delayCount: 0, issueCount: 0, pendingPacking: 0, pendingDispatch: 0 }; m.set(d, a); }
    if (r.packedAt) a.packed++;
    if (r.dispatchedAt) a.dispatched++;
    if (r.status === 'Delivery Issue') a.issueCount++;
    if (r.status === 'Packing Pending') a.pendingPacking++;
    if (['Packed', 'Partially Dispatched'].includes(r.status) && (r.source === 'app' || r.updatedAt)) a.pendingDispatch++;
  }
  return { rows: [...m.values()].sort((a, b) => b.dispatched - a.dispatched) };
}
