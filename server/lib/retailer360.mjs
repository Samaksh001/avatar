import { isShop, periodBooks, resolveWarehouses, todayShop } from './warehouseRuntime.mjs';
import { round2, normName, ymd, fuzzyIncludes, searchRank, searchWords, previousPeriod } from './util.mjs';
import { inRange, computeOutstanding, ledgerStatement } from './reports.mjs';
import { isSaleLine, saleValue } from './salesValue.mjs';
import { ownFirmTest } from './ownParties.mjs';

const booksFor = (firm, withOldBooks) => (withOldBooks === true ? periodBooks(firm) : resolveWarehouses(firm));

const saleLines = new WeakMap(); 
function saleLinesOf(wh, ledgerNorm) {
  let hit = saleLines.get(wh);
  if (!hit || hit.items !== wh.items) {
    const byParty = new Map(), keys = new Map();
    for (const it of wh.items) {
      if (!isSaleLine(it)) continue;
      let k = keys.get(it.party);
      if (k === undefined) keys.set(it.party, k = normName(it.party));
      const list = byParty.get(k);
      if (list) list.push(it); else byParty.set(k, [it]);
    }
    saleLines.set(wh, hit = { items: wh.items, byParty });
  }
  return hit.byParty.get(ledgerNorm) || [];
}
function partySales(whs, firm, ledgerNorm, range) {
  let total = 0; const byMonth = new Map();
  for (const wh of whs) {
    if ((wh.periodOf || wh.name) !== firm) continue;
    for (const it of saleLinesOf(wh, ledgerNorm)) {
      if (range && !inRange(it.date, range)) continue;
      total += saleValue(it);
      const mk = String(it.date || '').slice(0, 6);
      if (mk.length === 6) byMonth.set(mk, (byMonth.get(mk) || 0) + saleValue(it));
    }
  }
  return { total: round2(total), byMonth: [...byMonth].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([month, value]) => ({ month, value: round2(value) })) };
}
import { loadProductStatuses, itemKeyOf } from './marketIntelligence.mjs';
import * as Store from './retailerStore.mjs';
import { OVERRIDE_FIELD_MAP } from './formulaValidation.mjs';
import { buildOrderFulfillment, flattenItems } from './orderFulfillment.mjs';
import * as DispatchEngine from './dispatchEngine.mjs';
import * as OrderStore from './orderManagementStore.mjs';
import * as Credit from './creditControl.mjs';
import { promiseCounts, promiseOutcome } from './promiseRules.mjs';
import * as FieldForce from './fieldForce.mjs';

import {
  encodeRetailerId,
  decodeRetailerId as decodeId,
  buildRetailerIndex,
  refreshRetailerIndex,
  withRetailerScores,
  publicRetailerRow,
  HIGH_OUTSTANDING,
  inactiveRiskDays,
} from './retailer360FactsCore.mjs';
export { encodeRetailerId };
export function decodeRetailerId(id) {
  const d = decodeId(id);
  return d && { ...d, ledgerName: todayShop(d.firm, d.ledgerName) };
}


const retailerFactsDeps = {
  loadProductIntel: loadProductStatuses, 
  now: () => new Date(),
};
const indexCache = new WeakMap(); 
const INDEX_TTL_MS = 120_000;
const buildIndex = (whs, range) => {
  const head = whs?.[0];
  if (!head || typeof head !== 'object') return buildRetailerIndex(whs, range, retailerFactsDeps);
  const key = `${whs.map((w) => w.name).join('|')}#${range ? `${range.from}-${range.to}` : 'all'}`;
  let byKey = indexCache.get(head);
  if (!byKey) { byKey = new Map(); indexCache.set(head, byKey); }
  const hit = byKey.get(key);
  if (hit && hit.whs.length === whs.length && hit.whs.every((w, i) => w === whs[i])) {
    if (Date.now() - hit.at < INDEX_TTL_MS) return hit.rows;
    if (hit.isOwnFirm === ownFirmTest() && !whs.some((w) => w.historicalFacts || w.coldRecencyBefore)) {
      hit.rows = refreshRetailerIndex(hit.rows, retailerFactsDeps); hit.at = Date.now();
      return hit.rows;
    }
  }
  const isOwnFirm = ownFirmTest();
  const rows = buildRetailerIndex(whs, range, retailerFactsDeps);
  byKey.delete(key);
  byKey.set(key, { at: Date.now(), whs: [...whs], rows, isOwnFirm });
  if (byKey.size > 8) byKey.delete(byKey.keys().next().value);
  return rows;
};
const withScores = (row, weights, override) => withRetailerScores(row, weights, override, Store.defaultScoreWeights);
const publicRow = publicRetailerRow;
const shopId = (r) => r.firm + '::' + r.ledgerName;
/** Every shop with its scores. Risk is about the shop as it stands today, so it always comes from all dates, whatever period is picked. */
function scoredShops(whs, range, weights, overrides) {
  const score = (period) => buildIndex(whs, period).map((r) => withScores(r, weights, overrides.get(shopId(r))));
  const rows = score(range);
  if (!range) return rows;
  const today = new Map(score(null).map((r) => [shopId(r), r]));
  return rows.map((r) => { const t = today.get(shopId(r)); return t ? { ...r, riskScore: t.riskScore, riskScoreComputed: t.riskScoreComputed, riskFactors: t.riskFactors } : r; });
}

export function getOverview({ firm, range, withOldBooks = false, keepRows = null }) {
  const whs = booksFor(firm || '__combined__', withOldBooks);
  const out = computeOutstanding(whs, { leaveOutProjects: true }); 
  const weights = Store.getScoreWeights();
  const overrides = Store.getScoreOverridesBulk(firm);
  const everyShop = scoredShops(whs, range, weights, overrides).filter((r) => !r.ownFirm);
  const list = keepRows ? keepRows(everyShop) : everyShop; // a salesman's cards count his own shops only
  const dataLagDays = everyShop.reduce((min, r) => (r.inactiveDays != null && r.inactiveDays < min ? r.inactiveDays : min), Infinity);
  const lag = Number.isFinite(dataLagDays) ? dataLagDays : 0;
  const lagByFirm = new Map();
  for (const r of everyShop) if (r.inactiveDays != null && r.inactiveDays < (lagByFirm.get(r.firm) ?? Infinity)) lagByFirm.set(r.firm, r.inactiveDays);
  const active = list.filter((r) => r.inactiveDays != null && r.inactiveDays - (lagByFirm.get(r.firm) ?? lag) <= inactiveRiskDays());
  const buyingAvatar = list.filter((r) => r.avatarSales > 0);
  const sum = (f) => round2(list.reduce((a, r) => a + (r[f] || 0), 0));
  const owedByThem = round2(list.reduce((a, r) => a + Math.max(0, r.outstanding || 0), 0));
  const topBy = (f, n = 10) => [...list].sort((a, b) => (b[f] || 0) - (a[f] || 0)).slice(0, n).map(publicRow);

  return {
    cards: {
      totalRetailers: list.length,
      activeRetailers: active.length,
      dataLagDays: lag,
      inactiveRetailers: list.length - active.length,
      buyingAvatar: buyingAvatar.length,
      notBuyingAvatar: list.length - buyingAvatar.length,
      wholesaleHeavy: list.filter((r) => r.wholesaleDependency >= 70).length,
      highOutstanding: list.filter((r) => r.outstanding >= HIGH_OUTSTANDING).length,
      riskyRetailers: list.filter((r) => r.riskScore >= 50).length,
      keyRetailers: list.filter((r) => r.totalSales >= 100000).length,
      opportunityRetailers: list.filter((r) => r.opportunityScore >= 50).length,
      totalSales: sum('totalSales'),
      totalOutstanding: keepRows ? owedByThem : out.receivableTotal,
      grossOutstanding: keepRows ? owedByThem : out.receivableGross,
      advances: keepRows ? round2(list.reduce((a, r) => a + Math.max(0, -(r.outstanding || 0)), 0)) : out.advanceTotal,
      totalAvatarSales: sum('avatarSales'),
    },
    distributions: {
      activitySplit: [
        { label: 'Active', value: active.length },
        { label: 'Inactive', value: list.length - active.length },
      ],
      outstandingRisk: [
        { label: 'No outstanding', value: list.filter((r) => r.outstanding <= 0).length },
        { label: 'Under ₹25k', value: list.filter((r) => r.outstanding > 0 && r.outstanding < 25000).length },
        { label: '₹25k–₹1L', value: list.filter((r) => r.outstanding >= 25000 && r.outstanding < HIGH_OUTSTANDING).length },
        { label: 'Over ₹1L', value: list.filter((r) => r.outstanding >= HIGH_OUTSTANDING).length },
      ],
      penetrationBands: [
        { label: '0% Avatar', value: list.filter((r) => r.avatarPenetration <= 0).length },
        { label: '1–25%', value: list.filter((r) => r.avatarPenetration > 0 && r.avatarPenetration <= 25).length },
        { label: '26–60%', value: list.filter((r) => r.avatarPenetration > 25 && r.avatarPenetration <= 60).length },
        { label: '60%+', value: list.filter((r) => r.avatarPenetration > 60).length },
      ],
    },
    topBySales: topBy('totalSales'),
    topByOutstanding: topBy('outstanding'),
    topByOpportunity: topBy('opportunityScore'),
  };
}

export function listRetailers({ firm, range, search, salesman, riskLevel, activity, penetration, minOutstanding, maxOutstanding, sort, limit, offset, withOldBooks = false, shopsOnly = withOldBooks && !search }) {
  const whs = booksFor(firm || '__combined__', withOldBooks);
  const weights = Store.getScoreWeights();
  const overrides = Store.getScoreOverridesBulk(firm);
  let list = scoredShops(whs, range, weights, overrides).filter((r) => !shopsOnly || !r.ownFirm).map(publicRow);
  const profiles = Store.getProfilesBulk(firm);
  list = list.map((r) => {
    const p = profiles.get(r.firm + '::' + r.ledgerName);
    return p ? { ...r, importanceLevel: p.importance_level, creditBehavior: p.credit_behavior, ownerName: p.owner_name } : r;
  });

  if (search) {
    const q = search.toLowerCase();
    const typed = searchWords(search).length > 0;
    list = list.filter((r) => fuzzyIncludes(search, r.ledgerName) || typed && ((r.mobile || '').includes(q) || (r.gstin || '').toLowerCase().includes(q)));
  }
  if (salesman) {
    const want = normName(salesman);
    const underCache = new Map();
    const underGroup = (r) => {
      if (normName(r.salesman) === want) return true;
      if (!r.directLedgerGroup) return false;
      const ck = r.firm + '::' + normName(r.directLedgerGroup);
      if (!underCache.has(ck)) {
        const wh = whs.find((w) => w.key === r.firm || w.name === r.firm);
        let hit = false;
        try { hit = typeof wh?.ledgerHier?.chain === 'function' && wh.ledgerHier.chain(r.directLedgerGroup).some((n) => normName(n) === want); } catch { hit = false; }
        underCache.set(ck, hit);
      }
      return underCache.get(ck);
    };
    list = list.filter(underGroup);
  }
  if (activity === 'active') list = list.filter((r) => r.inactiveDays != null && r.inactiveDays <= inactiveRiskDays());
  else if (activity === 'inactive') list = list.filter((r) => !(r.inactiveDays != null && r.inactiveDays <= inactiveRiskDays()));
  if (riskLevel === 'risky') list = list.filter((r) => r.riskScore >= 50);
  else if (riskLevel === 'opportunity') list = list.filter((r) => r.opportunityScore >= 50);
  if (penetration === 'none') list = list.filter((r) => r.avatarPenetration <= 0);
  else if (penetration === 'low') list = list.filter((r) => r.avatarPenetration > 0 && r.avatarPenetration <= 25);
  else if (penetration === 'mid') list = list.filter((r) => r.avatarPenetration > 25 && r.avatarPenetration <= 60);
  else if (penetration === 'high') list = list.filter((r) => r.avatarPenetration > 60);
  const outstandingCounts = {
    all: list.length,
    open: list.filter((r) => r.outstanding >= 0.01).length,
    settled: list.filter((r) => r.outstanding <= 0).length,
  };
  if (minOutstanding) list = list.filter((r) => r.outstanding >= Number(minOutstanding));
  if (maxOutstanding != null && maxOutstanding !== '') list = list.filter((r) => r.outstanding <= Number(maxOutstanding));

  const sortKey = sort || 'totalSales';
  const rank = search ? new Map(list.map((r) => [r, Math.min(searchRank(search, r.ledgerName), (r.mobile || '').includes(search.trim()) && search.trim().length >= 4 ? 2 : 9, (r.gstin || '').toLowerCase() === search.trim().toLowerCase() ? 0 : 9)])) : null;
  list.sort((a, b) => (rank ? rank.get(a) - rank.get(b) : 0) || (b[sortKey] || 0) - (a[sortKey] || 0) || String(a.ledgerName).localeCompare(b.ledgerName));

  const total = list.length;
  const parsedOff = Math.trunc(Number(offset));
  const off = Number.isFinite(parsedOff) && parsedOff > 0 ? parsedOff : 0;
  const parsedLim = Math.trunc(Number(limit));
  const lim = Number.isFinite(parsedLim) && parsedLim > 0 ? parsedLim : 200;
  return { total, outstandingCounts, rows: list.slice(off, off + lim), salesmen: [...new Set(list.map((r) => r.salesman).filter(Boolean))].sort() };
}

const VISIT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function visitDayLabel(v) {
  const s = ymd(v);
  return s.length === 8 ? `${+s.slice(6, 8)} ${VISIT_MONTHS[+s.slice(4, 6) - 1]} ${s.slice(0, 4)}` : String(v || '');
}

function buildMismatches({ scored, dispatchOrders, shortageLines, promises, visits, orders, appOrders = [] }) {
  const flags = [];
  const approvedNotDispatched = dispatchOrders.filter((o) => o.source === 'app' && ['Approved', 'Partially Approved'].includes(o.appOrderStatus || '') && o.status === 'Packing Pending');
  if (approvedNotDispatched.length) {
    flags.push({ issue: 'Order approved but not dispatched', detail: `${approvedNotDispatched.length} app order(s): ${approvedNotDispatched.map((o) => o.orderNumber).join(', ')}`, source: 'Order Management + Dispatch', severity: 'Needs Action' });
  }
  const dispatchedNotDelivered = dispatchOrders.filter((o) => ['Partially Dispatched', 'Dispatched', 'In Transport'].includes(o.status));
  if (dispatchedNotDelivered.length) {
    flags.push({ issue: 'Dispatched but not yet delivered', detail: `${dispatchedNotDelivered.length} order(s) in transit`, source: 'Dispatch & Shortage', severity: 'Pending' });
  }
  if (shortageLines.length) {
    const value = round2(shortageLines.reduce((a, s) => a + s.shortageValue, 0));
    flags.push({ issue: 'Real shortage on this retailer\'s orders', detail: `${shortageLines.length} line(s), ₹${Math.round(value).toLocaleString('en-IN')} shortage value`, source: 'Shortage engine (order-fulfilment)', severity: value > 5000 ? 'Risk' : 'Pending' });
  }
  const overduePromises = promises.filter((p) => promiseOutcome(p) === 'late');
  if (overduePromises.length) {
    flags.push({ issue: 'Overdue collection promise', detail: `${overduePromises.length} promise(s) past due, ₹${Math.round(overduePromises.reduce((a, p) => a + (p.promise_amount || 0), 0)).toLocaleString('en-IN')} promised`, source: 'Credit Control', severity: 'Risk' });
  }
  const brokenPromises = promises.filter((p) => promiseOutcome(p) === 'broken');
  if (brokenPromises.length) {
    flags.push({ issue: 'Broken collection promise', detail: `${brokenPromises.length} promise(s) not kept`, source: 'Credit Control', severity: 'Risk' });
  }
  if (scored.outstanding > HIGH_OUTSTANDING && dispatchOrders.some((o) => ['Packing Pending', 'Packed', 'Partially Dispatched', 'Dispatched', 'In Transport'].includes(o.status))) {
    flags.push({ issue: 'High outstanding with an active order in the pipeline', detail: `₹${Math.round(scored.outstanding).toLocaleString('en-IN')} outstanding`, source: 'Credit Control + Dispatch', severity: 'Risk' });
  }
  if (visits.length && (orders.length || appOrders.length)) {
    const lastVisit = String(visits[0].visit_date || '');
    const orderAfterVisit = orders.some((o) => (o.date || '').replace(/-/g, '') >= lastVisit)
      || appOrders.some((o) => String(o.order_date || o.created_at || '').slice(0, 10).replace(/-/g, '') >= lastVisit);
    if (!orderAfterVisit && !visits[0].order_created) {
      flags.push({ issue: 'Visit happened but no order followed', detail: `Last visit ${visitDayLabel(lastVisit)}, no order placed since`, source: 'Field Force + Orders', severity: 'Pending' });
    }
  }
  return flags;
}

export function getRetailerCredit(firm, ledgerName) {
  if (!firm || !ledgerName || firm === '__combined__') return null;
  const key = normName(ledgerName);
  const base = buildIndex(resolveWarehouses(firm)).find((r) => r.firm === firm && normName(r.ledgerName) === key);
  if (!base) return null;
  const s = withScores(base, Store.getScoreWeights(), Store.getScoreOverride(firm, base.ledgerName));
  return { outstanding: s.outstanding, creditLimit: s.creditLimit, creditLimitManual: !!s.creditLimitManual };
}

export function getRetailerLight({ id, range }) {
  const dec = decodeRetailerId(id);
  if (!dec) return { ok: false, error: 'bad retailer id' };
  const { firm, ledgerName } = dec;
  const whs = resolveWarehouses(firm);
  const base = buildIndex(whs, range).find((r) => r.ledgerName === ledgerName && r.firm === firm);
  if (!base) return { ok: false, error: 'retailer not found' };
  const scored = withScores(base, Store.getScoreWeights(), Store.getScoreOverride(firm, ledgerName));
  const itemAgg = base._itemAgg;
  const products = itemAgg ? [...itemAgg.items.values()].filter((p) => p.count).map((p) => ({ name: p.name, qty: round2(p.qty), value: round2(p.value), lastPurchaseDate: p.lastDate, lastRate: round2(p.lastRate) })) : [];
  const ledgerNorm = normName(ledgerName);
  const salesHistory = [];
  for (const wh of whs) {
    if (wh.name !== firm) continue;
    for (const v of wh.vouchers) {
      if (v.cls !== 'SALES' || v.partyNorm !== ledgerNorm) continue;
      if (range && !inRange(v.date, range)) continue;
      salesHistory.push({ voucherId: v.id, no: v.no, type: v.type, date: v.date, amount: round2(v.mag), narration: v.narration });
    }
  }
  salesHistory.sort((a, b) => (a.date < b.date ? 1 : -1));
  return { ok: true, retailer: publicRow(scored), products, salesHistory };
}

function oldestUnpaidBill(firm, ledgerNorm) {
  try {
    const ag = Credit.partyAgeing(firm).get(`${firm}::${ledgerNorm}`);
    const first = (ag?.bills || []).find((b) => b.billDate);
    return first ? { date: first.billDate, days: first.ageDays } : null;
  } catch { return null; }
}

export function getRetailer({ id, range, withOldBooks = false }) {
  const dec = decodeRetailerId(id);
  if (!dec) return { ok: false, error: 'bad retailer id' };
  const { firm, ledgerName } = dec;
  const whs = booksFor(firm, withOldBooks);
  const base = buildIndex(whs, range).find((r) => r.ledgerName === ledgerName && r.firm === firm);
  if (!base) return { ok: false, error: 'retailer not found' };
  const scored = withScores(base, Store.getScoreWeights(), Store.getScoreOverride(firm, ledgerName));
  const profile = Store.getProfile(firm, ledgerName);
  const notes = Store.listNotes(firm, ledgerName);
  const tags = Store.listTags(firm, ledgerName);
  const manualActivity = Store.listActivity(firm, ledgerName);

  const itemAgg = base._itemAgg;
  const products = itemAgg ? [...itemAgg.items.values()].filter((p) => p.count || withOldBooks).map((p) => {
    const key = itemKeyOf(firm, p.name);
    const statuses = base._statusByKey.get(key) || [];
    return {
      name: p.name, classification: p.isAvatar ? 'Avatar' : 'Wholesale', stockGroup: p.parentStockGroup, category: p.category,
      qty: round2(p.qty), value: round2(p.value), repeatCount: p.count, avgQty: p.count ? round2(p.soldQty / p.count) : 0,
      firstPurchaseDate: p.firstDate, lastPurchaseDate: p.lastDate, lastRate: round2(p.lastRate), statuses,
    };
  }).sort((a, b) => b.value - a.value) : [];

  const ledgerNorm = normName(ledgerName);
  const salesHistory = [];
  for (const wh of whs) {
    if ((wh.periodOf || wh.name) !== firm) continue;
    let left = null; 
    for (const v of wh.vouchers) {
      if (v.cls !== 'SALES') continue;
      if (v.partyNorm !== ledgerNorm) continue;
      if (range && !inRange(v.date, range)) continue;
      left ??= new Map(ledgerStatement([wh], { ledger: ledgerName }).lines.map((l) => [l.voucherId, l.balance]));
      salesHistory.push({ voucherId: v.id, firm: wh.name, no: v.no, type: v.type, date: v.date, dueDate: Credit.billDueDate(wh, v), amount: round2(v.mag), ...(left.has(v.id) ? { balance: left.get(v.id) } : {}), narration: v.narration });
    }
  }
  salesHistory.sort((a, b) => (a.date < b.date ? 1 : -1));

  const orders = base._orderAgg ? [...base._orderAgg.orders] : [];
  const appListed = new Set();
  try {
    const tallyNos = new Set(orders.map((o) => String(o.no || '').trim()));
    const ymdOf = (d) => String(d || '').replace(/-/g, '').slice(0, 8);
    for (const a of OrderStore.listOrders({ firm, retailerLedgerName: ledgerName }).slice(0, 50)) {
      if (a.tally_voucher_number && tallyNos.has(String(a.tally_voucher_number).trim())) continue;
      const date = ymdOf(a.order_date || a.created_at);
      if (range && !inRange(date, range)) continue;
      appListed.add(String(a.order_number));
      orders.push({ no: a.order_number, key: `app:${a.id}`, appOrderId: a.id, date, party: a.retailer_ledger_name, itemCount: OrderStore.getOrderItems(a.id).length, amount: round2(Number(a.total_amount) || 0), status: a.status });
    }
  } catch {  }
  orders.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

  const priorRange = previousPeriod(range);
  const priorBilled = priorRange ? partySales(whs, firm, ledgerNorm, priorRange).total : null;
  const salesByMonth = partySales(whs, firm, ledgerNorm, range).byMonth;

  const timeline = [];
  for (const v of salesHistory) timeline.push({ date: v.date, module: 'Sales', action: `Bill ${v.no}`, amount: v.amount, status: v.type, note: v.narration, voucherId: v.voucherId, firm: v.firm, ref: v.no });
  for (const o of orders) timeline.push(o.appOrderId
    ? { date: o.date, module: 'Order', action: `Order ${o.no}`, amount: o.amount, status: `${o.status} · ${o.itemCount} items`, note: '', orderNumber: o.no, ref: o.no, appOrderId: o.appOrderId }
    : { date: o.date, module: 'Order', action: `Sales order ${o.no}`, amount: o.amount, status: `${o.itemCount} items`, note: '', orderNumber: o.no, ref: o.no, orderKey: o.key || '' });
  for (const a of manualActivity) {
    const made = /^Order (\S+) created$/.exec(String(a.action || ''));
    if (made && a.module === 'Orders' && appListed.has(made[1])) continue;
    timeline.push({ date: a.event_date, module: a.module, action: a.action, amount: a.amount, quantity: a.quantity, status: a.status, note: a.note });
  }
  timeline.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

  const mine = isShop(firm, ledgerName);
  const myOrders = buildOrderFulfillment(firm, { onlyRetailer: mine });
  const dispatchOrders = DispatchEngine.listOrders({ firm, onlyRetailer: mine, orders: myOrders }).rows;
  const shortageLines = [...myOrders.values()]
    .flatMap((o) => flattenItems(o).filter((it) => it.shortageQty > 0.001).map((it) => ({ orderNumber: o.orderNumber, orderVoucherNo: o.orderVoucherNo || '', item: it.name, shortageQty: round2(it.shortageQty), shortageValue: round2(it.shortageValue) })));
  const promises = Credit.getPromises({ firm, onlyRetailer: mine }).rows;
  const said = promiseCounts(promises);
  const oldestUnpaid = oldestUnpaidBill(firm, ledgerNorm);
  const visits = FieldForce.listVisits({ firm, retailer: ledgerName }).sort((a, b) => (a.visit_date < b.visit_date ? 1 : -1));
  const pendingDispatch = dispatchOrders.filter((o) => o.status !== 'Delivered' && o.status !== 'Cancelled');
  const ordersNow = orders.map((o) => {
    const d = dispatchOrders.find((x) => (o.appOrderId ? x.source === 'app' && x.orderNumber === o.no : !!o.key && x.orderNumber === o.key));
    return { ...o, status: o.status || 'Ordered', dispatch: d ? { status: d.status, sentQty: d.dispatchedQty || 0, leftQty: d.pendingQty || 0 } : null };
  });

  return {
    ok: true,
    retailer: {
      ...publicRow(scored),
      orderCount: orders.length,
      ownerName: profile?.owner_name || '', secondaryMobile: profile?.secondary_mobile || '', email: profile?.email || '',
      importanceLevel: profile?.importance_level || 'Normal', creditBehavior: profile?.credit_behavior || 'Unknown',
      birthday: profile?.birthday || '', anniversary: profile?.anniversary || '', shopOpeningDate: profile?.shop_opening_date || '',
      competitorBrands: profile?.competitor_brands || '', gpsLatitude: profile?.gps_latitude ?? null, gpsLongitude: profile?.gps_longitude ?? null,
      profileNotes: profile?.notes || '',
      oldestUnpaidBillDate: oldestUnpaid?.date || null, oldestUnpaidDays: oldestUnpaid?.days ?? null,
    },
    products, salesHistory: salesHistory.slice(0, 500), orders: ordersNow, timeline: timeline.slice(0, 500),
    priorPeriod: priorRange ? { billed: priorBilled, from: priorRange.from, to: priorRange.to } : null,
    salesByMonth,
    notes, tags,
    pending: {
      dispatch: dispatchOrders, shortages: shortageLines, collectionPromises: promises, visits: visits.slice(0, 50),
      pendingDispatchCount: pendingDispatch.length, shortageValue: round2(shortageLines.reduce((a, s) => a + s.shortageValue, 0)),
      openPromiseCount: said.unpaid, brokenPromiseCount: said.broken,
      promisesKept: said.kept, promisesDue: said.due, promisesNotDue: said.open,
      lastVisitDate: visits[0]?.visit_date || null,
    },
    mismatches: buildMismatches({ scored, dispatchOrders, shortageLines, promises, visits, orders, appOrders: appOrdersOf(firm, ledgerName) }),
  };
}

function appOrdersOf(firm, ledgerName) {
  try { return OrderStore.listOrders({ firm, retailerLedgerName: ledgerName }).filter((o) => !['Rejected', 'Cancelled'].includes(o.status)); } catch { return []; }
}

export function updateProfile(id, patch) {
  const dec = decodeRetailerId(id);
  if (!dec) return { ok: false, error: 'bad retailer id' };
  return Store.upsertProfile(dec.firm, dec.ledgerName, patch);
}
export function addNote(id, note, author) {
  const dec = decodeRetailerId(id);
  if (!dec) return { ok: false, error: 'bad retailer id' };
  return Store.addNote(dec.firm, dec.ledgerName, note, author);
}
export function addTag(id, tag) { const d = decodeRetailerId(id); return d ? Store.addTag(d.firm, d.ledgerName, tag) : { ok: false }; }
export function removeTag(id, tag) { const d = decodeRetailerId(id); return d ? Store.removeTag(d.firm, d.ledgerName, tag) : { ok: false }; }

export function getScoreOverride(id) {
  const d = decodeRetailerId(id);
  return d ? { ok: true, override: Store.getScoreOverride(d.firm, d.ledgerName) } : { ok: false, error: 'bad retailer id' };
}
export function setScoreOverride(id, patch, author) {
  const d = decodeRetailerId(id);
  if (!d) return { ok: false, error: 'bad retailer id' };
  const limitChange = patch && Object.prototype.hasOwnProperty.call(patch, 'credit_limit');
  const before = limitChange ? (Store.getScoreOverride(d.firm, d.ledgerName)?.credit_limit ?? null) : null;
  const r = Store.upsertScoreOverride(d.firm, d.ledgerName, patch, author);
  if (r?.ok && limitChange) Credit.noteLimitChange({ firm: d.firm, retailer: d.ledgerName, before, after: patch.credit_limit ?? null, formula: patch.formula_limit, reason: patch.reason, author });
  return r;
}
export function clearScoreOverride(id, fields, author) {
  const d = decodeRetailerId(id);
  if (!d) return { ok: false, error: 'bad retailer id' };
  return Store.clearScoreOverride(d.firm, d.ledgerName, fields, author);
}
export function bulkSetScoreOverride(ids, patch, author) {
  const items = (ids || []).map((id) => decodeRetailerId(id)).filter(Boolean);
  return Store.bulkUpsertScoreOverride(items, patch, author);
}
export function getScoreWeights() { return { ok: true, weights: Store.getScoreWeights(), defaults: Store.defaultScoreWeights() }; }

function rowsToSnapshots(rows, { trigger, author, reason, batchId }) {
  const weights = Store.getScoreWeights();
  const { updatedAt: formulaVersion } = Store.getScoreWeightsMeta();
  const calculatedAt = new Date().toISOString();
  const snapshots = [];
  for (const r of rows) {
    const inputSnapshot = {
      outstanding: r.outstanding, totalSales: r.totalSales, salesCount: r.salesCount,
      inactiveDays: r.inactiveDays, wholesaleDependency: r.wholesaleDependency,
      avatarPenetration: r.avatarPenetration, activeCategories: r.activeCategories,
    };
    const base = { firm: r.firm, ledgerName: r.ledgerName, calculatedAt, formulaVersion: formulaVersion || 'unversioned', weightsSnapshot: weights, inputSnapshot, triggerType: trigger || 'manual_recalculate', author, reason, batchId };
    snapshots.push({ ...base, field: 'risk', computedValue: r.riskScoreComputed, overrideValue: r.riskScoreManual ? r.riskScore : null, effectiveValue: r.riskScore });
    snapshots.push({ ...base, field: 'opportunity', computedValue: r.opportunityScoreComputed, overrideValue: r.opportunityScoreManual ? r.opportunityScore : null, effectiveValue: r.opportunityScore });
    snapshots.push({ ...base, field: 'credit', computedValue: r.creditLimitComputed, overrideValue: r.creditLimitManual ? r.creditLimit : null, effectiveValue: r.creditLimit });
  }
  return { snapshots, formulaVersion, calculatedAt };
}
export function snapshotAllFormulaValues({ firm, trigger, author, reason, batchId } = {}) {
  const { rows } = listRetailers({ firm: firm || '__combined__', limit: 100000 });
  const { snapshots, formulaVersion, calculatedAt } = rowsToSnapshots(rows, { trigger, author, reason, batchId });
  Store.recordFormulaSnapshotsBulk(snapshots);
  return { ok: true, retailerCount: rows.length, snapshotCount: snapshots.length, formulaVersion, calculatedAt };
}
export function snapshotRetailerItems(items, { trigger, author, reason, batchId } = {}) {
  if (!items || items.length === 0) return { ok: true, retailerCount: 0, snapshotCount: 0 };
  const byFirm = new Map();
  for (const { firm, ledgerName } of items) {
    if (!byFirm.has(firm)) byFirm.set(firm, new Set());
    byFirm.get(firm).add(ledgerName);
  }
  const rows = [];
  for (const [firm, ledgerNames] of byFirm) {
    const { rows: firmRows } = listRetailers({ firm, limit: 100000 });
    for (const r of firmRows) if (ledgerNames.has(r.ledgerName)) rows.push(r);
  }
  const { snapshots, formulaVersion, calculatedAt } = rowsToSnapshots(rows, { trigger, author, reason, batchId });
  Store.recordFormulaSnapshotsBulk(snapshots);
  return { ok: true, retailerCount: rows.length, snapshotCount: snapshots.length, formulaVersion, calculatedAt };
}
export function listFormulaSnapshots(filters) { return { ok: true, rows: Store.listFormulaSnapshots(filters) }; }
export function getFormulaSnapshotAsOf({ firm, ledgerName, field, asOf }) {
  const snapshot = Store.getFormulaSnapshotAsOf({ firm, ledgerName, field, asOf });
  if (snapshot) return { ok: true, snapshot };
  const earliest = Store.earliestFormulaSnapshotDate({ firm, ledgerName, field });
  return {
    ok: true, snapshot: null,
    legacyNote: earliest && asOf < earliest
      ? `Legacy period — complete point-in-time input reconstruction unavailable (calculation snapshots only exist from ${earliest} onward).`
      : 'No calculation snapshot exists at or before this date yet.',
  };
}
export function setScoreWeights(patch, author, note) {
  const result = Store.setScoreWeights(patch, author, note);
  if (result.ok) {
    try { snapshotAllFormulaValues({ trigger: 'weights_changed', author, reason: note || 'Weight values changed' }); }
    catch (err) { console.error('snapshotAllFormulaValues after weight change failed (weights themselves were still saved):', err); }
  }
  return result;
}
export function listScoreWeightsHistory(limit) { return { ok: true, rows: Store.listScoreWeightsHistory(limit) }; }
export function listFormulaHistory(filters) {
  const field = filters?.field && OVERRIDE_FIELD_MAP[filters.field] ? OVERRIDE_FIELD_MAP[filters.field].overrideField : filters?.field;
  return { ok: true, rows: Store.listOverrideHistory({ ...filters, field }) };
}
export function rollbackScoreWeights(versionId, author) {
  const result = Store.rollbackScoreWeights(versionId, author);
  if (result.ok) {
    try { snapshotAllFormulaValues({ trigger: 'rollback', author, reason: `Rolled back score weights to version #${versionId}` }); }
    catch (err) { console.error('snapshotAllFormulaValues after weight rollback failed (rollback itself still succeeded):', err); }
  }
  return result;
}
export function previewScoreWeights({ firm, weights, limit = 20 }) {
  const draft = { ...Store.defaultScoreWeights(), ...Store.getScoreWeights(), ...weights };
  const whs = resolveWarehouses(firm || '__combined__');
  const overrides = Store.getScoreOverridesBulk(firm);
  const before = buildIndex(whs).map((r) => withScores(r, Store.getScoreWeights(), overrides.get(r.firm + '::' + r.ledgerName))).map(publicRow);
  const after = buildIndex(whs).map((r) => withScores(r, draft, overrides.get(r.firm + '::' + r.ledgerName))).map(publicRow);
  const afterByKey = new Map(after.map((r) => [r.firm + '::' + r.ledgerName, r]));
  const rows = before
    .map((b) => {
      const a = afterByKey.get(b.firm + '::' + b.ledgerName);
      return a ? {
        ledgerName: b.ledgerName, firm: b.firm,
        riskBefore: b.riskScore, riskAfter: a.riskScore,
        opportunityBefore: b.opportunityScore, opportunityAfter: a.opportunityScore,
        creditLimitBefore: b.creditLimitComputed, creditLimitAfter: a.creditLimitComputed,
      } : null;
    })
    .filter(Boolean)
    .sort((x, y) => Math.abs(y.riskAfter - y.riskBefore) + Math.abs(y.opportunityAfter - y.opportunityBefore) - (Math.abs(x.riskAfter - x.riskBefore) + Math.abs(x.opportunityAfter - x.opportunityBefore)));
  return { ok: true, rows: rows.slice(0, limit), totalRetailers: rows.length };
}

function nextOccurrence(mmdd, today) {
  const [, , m, d] = mmdd.match(/^(\d{4})-(\d{2})-(\d{2})$/) || [];
  if (!m) return null;
  const y = Number(today.slice(0, 4));
  let occ = `${y}${m}${d}`;
  if (occ < today) occ = `${y + 1}${m}${d}`;
  return occ;
}
export function getUpcomingCelebrations({ firm, withinDays = 30 } = {}) {
  const profiles = Store.getProfilesBulk(firm);
  const today = ymd(new Date().toISOString());
  const cutoff = withinDays ? new Date(Date.now() + withinDays * 86400000).toISOString().slice(0, 10).replace(/-/g, '') : null;
  const rows = [];
  for (const p of profiles.values()) {
    for (const [field, label] of [['birthday', 'Birthday'], ['anniversary', 'Anniversary']]) {
      if (!p[field]) continue;
      const occ = nextOccurrence(p[field], today);
      if (occ && occ >= today && (!cutoff || occ <= cutoff)) {
        rows.push({ firm: p.firm, retailerLedgerName: p.ledger_name, type: label, date: p[field], nextOccurrence: occ, daysAway: Math.round((new Date(`${occ.slice(0, 4)}-${occ.slice(4, 6)}-${occ.slice(6, 8)}`) - new Date(`${today.slice(0, 4)}-${today.slice(4, 6)}-${today.slice(6, 8)}`)) / 86400000) });
      }
    }
  }
  return rows.sort((a, b) => a.daysAway - b.daysAway);
}
