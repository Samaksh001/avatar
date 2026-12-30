import { round2 } from './util.mjs';
import { buildOrderFulfillment, flattenItems } from './orderFulfillment.mjs';
import * as Store from './dispatchShortageStore.mjs';
import * as LifecycleStore from './billLifecycleStore.mjs';
import { resolveWarehouses, shopKey } from './warehouseRuntime.mjs';
import { appShortageLines } from './dispatchEngine.mjs';
import { attachBilling, billedPatch } from './shortageBilling.mjs';
import { arrivedTimes } from './restockWatch.mjs';
import { sellableQty } from './orderManagement.mjs';
import { isRetired } from './companySuccession.mjs';
import { isRealDay, plainNumber } from './dispatchProgress.mjs';

function topLevelSalesmanIndex(firm) {
  const whByFirm = new Map(resolveWarehouses(firm || '__combined__').map((wh) => [wh.firm, wh]));
  return (rowFirm, name) => {
    const wh = whByFirm.get(rowFirm);
    if (!wh || !name) return name;
    return wh.ledgerHier.resolve(name).salesmen || name;
  };
}

export function attachAutoReasons(rows, holds) {
  const holdMap = new Map((holds || []).map((h) => [`${h.firm}::${h.external_key}`, h]));
  return rows.map((r) => ({ ...r, autoReason: holdMap.get(`${r.firm}::${r.orderNumber}`)?.reason || null }));
}

function buildShortageRows(firm) {
  const orders = buildOrderFulfillment(firm);
  const statuses = Store.listShortageStatuses(firm);
  const statusMap = new Map(statuses.map((s) => [`${s.firm}::${s.order_number}::${s.item_name}`, s]));
  const rows = [];
  for (const o of orders.values()) {
    for (const it of flattenItems(o)) {
      if (it.shortageQty <= 0.001) continue;
      const st = statusMap.get(`${o.firm}::${o.orderNumber}::${it.name}`);
      rows.push({
        firm: o.firm, orderNumber: o.orderNumber, orderVoucherNo: o.orderVoucherNo, orderDate: o.orderDate,
        retailer: o.retailer, salesman: o.salesman, itemName: it.name,
        orderedQty: it.orderedQty, billedQty: it.billedQty, shortageQty: it.shortageQty, shortageValue: it.shortageValue,
        recoveryStatus: st?.recovery_status || 'Shortage Pending',
        expectedRestockDate: st?.expected_restock_date || null, followUpDate: st?.follow_up_date || null,
        reasonLost: st?.reason_lost || null, recoveredQty: st?.recovered_qty || 0, recoveredValue: st?.recovered_value || 0,
        lostQty: st?.lost_qty || 0, lostValue: st?.lost_value || 0, note: st?.note || null, assignedTo: st?.assigned_to || null,
        billedMark: st?.billed_state || null, billedMarkBy: st?.updated_by || null, billedBillNo: st?.billed_bill_no || null,
      });
    }
  }
  let appLines = [];
  try { appLines = appShortageLines(firm); } catch { appLines = []; }
  for (const line of appLines) {
    const st = statusMap.get(`${line.firm}::${line.orderNumber}::${line.itemName}`);
    rows.push({
      ...line,
      recoveryStatus: st?.recovery_status || 'Shortage Pending',
      expectedRestockDate: st?.expected_restock_date || null, followUpDate: st?.follow_up_date || null,
      reasonLost: st?.reason_lost || null, recoveredQty: st?.recovered_qty || 0, recoveredValue: st?.recovered_value || 0,
      lostQty: st?.lost_qty || 0, lostValue: st?.lost_value || 0, note: st?.note || line.shortNote || null, assignedTo: st?.assigned_to || null,
      billedMark: st?.billed_state || null, billedMarkBy: st?.updated_by || null, billedBillNo: st?.billed_bill_no || null,
    });
  }
  rows.sort((a, b) => (a.orderDate < b.orderDate ? 1 : -1));
  return attachAutoReasons(withBilling(rows, firm), LifecycleStore.listHolds(firm));
}

function withBilling(rows, firm) {
  if (!rows.length) return rows;
  const arrived = arrivedTimes();
  const books = new Map();
  for (const wh of resolveWarehouses(firm || '__combined__')) {
    let old = false; 
    try { old = isRetired(wh.name || wh.firm); } catch { old = false; }
    books.set(wh.firm, { wh, old, keyOf: shopKey(wh.firm), sellable: sellableQty, arrivedAt: (r) => arrived.get(`${r.firm}::${r.orderNumber}::${r.itemName}`) || null });
  }
  return attachBilling(rows, books);
}

export function getOverview({ firm, keepRows = null }) {
  const rows = keepRows ? keepRows(buildShortageRows(firm)) : buildShortageRows(firm);
  const pending = rows.filter((r) => r.recoveryStatus === 'Shortage Pending' || r.recoveryStatus === 'Follow-up Required');
  const restocked = rows.filter((r) => r.recoveryStatus === 'Restocked');
  const recovered = rows.filter((r) => r.recoveryStatus === 'Recovered');
  const lost = rows.filter((r) => r.recoveryStatus === 'Lost Permanently');
  const byProduct = new Map();
  for (const r of rows) { const a = byProduct.get(r.itemName) || { name: r.itemName, value: 0, qty: 0 }; a.value += r.shortageValue; a.qty += r.shortageQty; byProduct.set(r.itemName, a); }
  return {
    cards: {
      shortagePendingValue: round2(pending.reduce((a, r) => a + r.shortageValue, 0)),
      shortagePendingCount: pending.length,
      restockedNotFollowedCount: restocked.length,
      recoveredValue: round2(recovered.reduce((a, r) => a + (r.recoveredValue || r.shortageValue), 0)),
      lostRevenue: round2(lost.reduce((a, r) => a + (r.lostValue || r.shortageValue), 0)),
      totalShortageLines: rows.length,
    },
    statusSplit: RECOVERY_STATUSES
      .map((s) => ({ label: s, value: rows.filter((r) => r.recoveryStatus === s).length })),
    topShortageProducts: [...byProduct.values()].sort((a, b) => b.value - a.value).slice(0, 10).map((p) => ({ ...p, value: round2(p.value), qty: round2(p.qty) })),
  };
}

export function listShortages({ firm, status }) {
  let rows = buildShortageRows(firm);
  if (status) rows = rows.filter((r) => r.recoveryStatus === status);
  return { rows };
}

const RECOVERY_STATUSES = ['Shortage Pending', 'Restocked', 'Follow-up Required', 'Recovered', 'Lost Permanently', 'Cancelled By Retailer'];
const MONEY_MAX = 1e9;
/** The first thing wrong with a shortage save, in plain words, or ''. */
export function shortageProblem(patch, line, saved) {
  if (!line && !saved) return 'This item is not on that order. Reload and try again.';
  const empty = (v) => v === undefined || v === null || v === '';
  const p = patch || {};
  if (p.recovery_status !== undefined && !RECOVERY_STATUSES.includes(p.recovery_status)) return `Choose one of: ${RECOVERY_STATUSES.join(', ')}.`;
  for (const [k, word, max] of [['note', 'Note', 500], ['reason_lost', 'Reason', 200], ['assigned_to', 'Assigned to', 160], ['billed_bill_no', 'Bill number', 60]]) {
    if (empty(p[k])) continue;
    if (typeof p[k] !== 'string') return `${word} must be plain text.`;
    if (p[k].trim().length > max) return `${word} is too long. Use ${max} letters or less.`;
  }
  for (const [k, word] of [['follow_up_date', 'follow-up date'], ['expected_restock_date', 'restock date']]) if (!empty(p[k]) && !isRealDay(p[k])) return `Pick a real ${word}.`;
  const short = Math.max(Number(line?.shortageQty) || 0, Number(saved?.recovered_qty) || 0, Number(saved?.lost_qty) || 0);
  for (const k of ['recovered_qty', 'lost_qty', 'recovered_value', 'lost_value']) {
    if (empty(p[k])) continue;
    const n = ['string', 'number'].includes(typeof p[k]) ? plainNumber(p[k]) : NaN;
    if (!Number.isFinite(n) || n < 0) return 'Type a number of 0 or more.';
    if (k.endsWith('_qty') && n > short + 0.001) return `Only ${round2(short)} of this item are short.`;
    if (n > MONEY_MAX) return 'That value is too big. Check the number.';
  }
  if ((plainNumber(p.recovered_qty) || 0) + (plainNumber(p.lost_qty) || 0) > short + 0.001) return `Only ${round2(short)} of this item are short. Recovered and lost together cannot be more.`;
  return '';
}

export function updateShortageStatus({ firm, orderNumber, itemName, patch }) {
  if (!firm || !orderNumber || !itemName) return { ok: false, error: 'firm, orderNumber, itemName required' };
  if (String(orderNumber).startsWith('APP-')) {
    const line = appShortageLines(firm).find((l) => l.orderNumber === orderNumber && l.itemName === itemName);
    const bad = shortageProblem(patch, line, Store.getShortageStatus(firm, orderNumber, itemName));
    if (bad) return { ok: false, badInput: true, error: bad };
    return Store.upsertShortageStatus(firm, orderNumber, itemName, forSave(patch, line, firm, orderNumber, itemName), { retailer: line?.retailer });
  }
  const orders = buildOrderFulfillment(firm);
  const o = orders.get(firm + '::' + orderNumber);
  const line = o ? flattenItems(o).find((it) => it.name === itemName) : null;
  const bad = shortageProblem(patch, line, Store.getShortageStatus(firm, orderNumber, itemName));
  if (bad) return { ok: false, badInput: true, error: bad };
  return Store.upsertShortageStatus(firm, orderNumber, itemName, forSave(patch, line, firm, orderNumber, itemName), { retailer: o?.retailer });
}

const forSave = (patch, line, firm, orderNumber, itemName) => {
  const saved = Store.getShortageStatus(firm, orderNumber, itemName);
  return trimOther(withLineValue(billedPatch(patch, line, saved?.recovery_status || null), line), line, saved);
};
/** All recovered now, saved as lost before (or the other way round): the older count goes down, so one piece is never counted twice. */
export function trimOther(p, line, saved) {
  const short = Number(line?.shortageQty) || 0;
  for (const [a, b] of [['recovered', 'lost'], ['lost', 'recovered']]) {
    const now = Number(p[`${a}_qty`]) || 0; const before = Number(saved?.[`${b}_qty`]) || 0;
    if (!short || !now || `${b}_qty` in p || now + before <= short + 0.001) continue;
    const left = round2(Math.max(0, short - now));
    p[`${b}_qty`] = left; p[`${b}_value`] = round2(((Number(saved[`${b}_value`]) || 0) * left) / before);
  }
  return p;
}

export function withLineValue(patch, line) {
  const out = { ...(patch || {}) };
  for (const k of ['recovered_qty', 'lost_qty', 'recovered_value', 'lost_value']) if (typeof out[k] === 'string') out[k] = plainNumber(out[k]) || 0;
  for (const k of ['recovered_value', 'lost_value']) if (k in out && out[k] == null) out[k] = line?.shortageValue || 0;
  return out;
}

export function getLostRevenue({ firm, keepRows = null }) {
  const rows = (keepRows ? keepRows(buildShortageRows(firm)) : buildShortageRows(firm)).filter((r) => r.recoveryStatus === 'Lost Permanently');
  const topSalesman = topLevelSalesmanIndex(firm);
  const by = (keyFn) => { const m = new Map(); for (const r of rows) { const k = keyFn(r) || '(Unknown)'; const a = m.get(k) || { label: k, value: 0, qty: 0 }; a.value += r.lostValue || r.shortageValue; a.qty += r.lostQty || r.shortageQty; m.set(k, a); } return [...m.values()].map((x) => ({ ...x, value: round2(x.value), qty: round2(x.qty) })).sort((a, b) => b.value - a.value); };
  return {
    rows, total: round2(rows.reduce((a, r) => a + (r.lostValue || r.shortageValue), 0)),
    bySalesman: by((r) => topSalesman(r.firm, r.salesman)), byProduct: by((r) => r.itemName), byRetailer: by((r) => r.retailer),
    byReason: by((r) => r.reasonLost), byFirm: by((r) => r.firm),
  };
}
export function getRecovered({ firm, keepRows = null }) {
  const rows = (keepRows ? keepRows(buildShortageRows(firm)) : buildShortageRows(firm)).filter((r) => r.recoveryStatus === 'Recovered');
  return { rows, total: round2(rows.reduce((a, r) => a + (r.recoveredValue || r.shortageValue), 0)) };
}

function retailerStateIndex(firm) {
  const states = new Map();
  for (const warehouse of resolveWarehouses(firm || '__combined__')) {
    for (const ledger of warehouse.ledgersArr) {
      if (ledger.isCustomer) states.set(ledger.name, ledger.state || '(Unknown State)');
    }
  }
  return states;
}

const BREAKDOWN_KEYS = {
  product: (r) => r.itemName,
  retailer: (r) => r.retailer,
  salesman: (r) => r.salesman,
  firm: (r) => r.firm,
};
export function getShortageBreakdown({ firm, dimension, status, keepRows = null }) {
  let rows = keepRows ? keepRows(buildShortageRows(firm)) : buildShortageRows(firm);
  if (status) rows = rows.filter((r) => r.recoveryStatus === status);
  let keyFn = BREAKDOWN_KEYS[dimension];
  if (dimension === 'market') { const idx = retailerStateIndex(firm); keyFn = (r) => idx.get(r.retailer) || '(Unknown State)'; }
  if (dimension === 'salesman') { const topSalesman = topLevelSalesmanIndex(firm); keyFn = (r) => topSalesman(r.firm, r.salesman); }
  if (!keyFn) return { rows: [], error: `unknown dimension "${dimension}"` };
  const m = new Map();
  for (const r of rows) {
    const key = keyFn(r) || '(Unknown)';
    let a = m.get(key);
    if (!a) { a = { key, lines: 0, shortageQty: 0, shortageValue: 0, pending: 0, restocked: 0, recovered: 0, lost: 0 }; m.set(key, a); }
    a.lines++; a.shortageQty += r.shortageQty; a.shortageValue += r.shortageValue;
    if (['Shortage Pending', 'Follow-up Required'].includes(r.recoveryStatus)) a.pending++;
    else if (r.recoveryStatus === 'Restocked') a.restocked++;
    else if (r.recoveryStatus === 'Recovered') a.recovered++;
    else if (r.recoveryStatus === 'Lost Permanently') a.lost++;
  }
  return { rows: [...m.values()].map((x) => ({ ...x, shortageQty: round2(x.shortageQty), shortageValue: round2(x.shortageValue) })).sort((a, b) => b.shortageValue - a.shortageValue) };
}
