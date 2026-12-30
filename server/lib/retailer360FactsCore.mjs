import { profile } from './companyProfileCore.mjs';
import { round2, normName, isAvatarRootGroup } from './util.mjs';
import { inRange, computeOutstanding } from './reports.mjs';
import { isOverCreditLimit } from './creditLimitRule.mjs';
import { ownFirmTest } from './ownParties.mjs';
import { receiptShopShares } from './collections.mjs';
import { isSaleLine, saleQty, saleValue } from './salesValue.mjs';

export const HIGH_OUTSTANDING = 100000; 
export const inactiveRiskDays = () => profile().money.inactiveDays;
export const DEFAULT_RETAILER_SCORE_WEIGHTS = Object.freeze({
  riskOutstandingMaxPts: 35, riskInactiveMaxPts: 25, riskLowRepeatPts: 12, riskOutstandingOverHalfSalesPts: 15,
  oppWholesaleGapMaxPts: 35, oppLowPenetrationPts: 20, oppActiveBuyerPts: 15, oppBroadBasketPts: 12, oppFrequentBuyerPts: 10,
  creditLimitSalesPct: 15, creditLimitCollectionFloorPct: 20,
  creditLimitDays: 90, creditLimitTopDays: 120, creditLimitTopPayPct: 95,
  creditLimitMonths: 4,
});
export function defaultRetailerScoreWeights() { return { ...DEFAULT_RETAILER_SCORE_WEIGHTS }; }

export function encodeRetailerId(firm, ledgerName) {
  const bytes = new TextEncoder().encode(`${firm}::${ledgerName}`);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}
export function decodeRetailerId(id) {
  try {
    const base64 = String(id).replaceAll('-', '+').replaceAll('_', '/') + '==='.slice((String(id).length + 3) % 4);
    const binary = atob(base64);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    const s = new TextDecoder().decode(bytes);
    const i = s.indexOf('::');
    if (i < 0) return null;
    return { firm: s.slice(0, i), ledgerName: s.slice(i + 2) };
  } catch { return null; }
}
function daysSince(ymdStr, today = new Date()) {
  if (!ymdStr || ymdStr.length < 8) return null;
  const d = new Date(+ymdStr.slice(0, 4), +ymdStr.slice(4, 6) - 1, +ymdStr.slice(6, 8));
  return Math.floor((today - d) / 86400000); 
}

function normOnce() {
  const seen = new Map();
  return (s) => { let k = seen.get(s); if (k === undefined) seen.set(s, k = normName(s)); return k; };
}

function *chain(...iterables) {
  for (const iterable of iterables) yield* iterable;
}

const CREDIT_WINDOW_DAYS = 365;
const creditBasisCache = new WeakMap(); 
function ymdAddDays(ymdStr, days) {
  const d = new Date(Date.UTC(+ymdStr.slice(0, 4), +ymdStr.slice(4, 6) - 1, +ymdStr.slice(6, 8)) + days * 86400000);
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
}
function creditBasis(wh, history) {
  const version = `${history ? 'h' : ''}|${wh.coldRecencyBefore || ''}`;
  const hit = creditBasisCache.get(wh);
  if (hit && hit.version === version) return hit;
  let latest = '';
  for (const v of wh.vouchers) if (v.cls === 'SALES' && v.date > latest) latest = v.date;
  const window = latest ? { from: ymdAddDays(latest, -(CREDIT_WINDOW_DAYS - 1)), to: latest } : null;
  const byParty = new Map(); 
  let receiptVouchersSeen = 0; let dataFrom = '';
  const entry = (party) => { let e = byParty.get(party); if (!e) { e = { itemSales: 0, sawItems: false, voucherSales: 0, received: 0, firstSale: '' }; byParty.set(party, e); } return e; };
  if (window) {
    const normOf = normOnce();
    for (const v of (history ? chain(history.vouchers(wh, window), wh.vouchers) : wh.vouchers)) {
      if (!inRange(v.date, window)) continue;
      if (v.cls === 'SALES') { const e = entry(v.partyNorm); e.voucherSales += v.mag; if (!e.firstSale || v.date < e.firstSale) e.firstSale = v.date; if (!dataFrom || v.date < dataFrom) dataFrom = v.date; }
      else if (v.cls === 'RECEIPT') { receiptVouchersSeen++; for (const sh of receiptShopShares(wh, v)) entry(sh.partyNorm).received += sh.mag; }
    }
    for (const it of (history ? chain(history.items(wh, window), wh.items) : wh.items)) {
      if (it.cls !== 'SALES' || !inRange(it.date, window)) continue;
      const e = entry(normOf(it.party));
      e.itemSales += it.mag; e.sawItems = true;
    }
  }
  const basis = { version, window, byParty, receiptsMeasured: receiptVouchersSeen > 0, dataFrom };
  creditBasisCache.set(wh, basis);
  return basis;
}

export function booksByFirm(whs) {
  const m = new Map();
  for (const wh of whs || []) if (!wh.isPeriodView) m.set(wh.name, [wh]);
  for (const wh of whs || []) if (wh.isPeriodView && m.has(wh.periodOf)) m.get(wh.periodOf).push(wh);
  return m;
}

const newProduct = (it, isAvatar) => ({ name: it.name, isAvatar, parentStockGroup: it.parentStockGroup, category: it.category, qty: 0, soldQty: 0, value: 0, count: 0, firstDate: '', lastDate: '', lastRate: 0 });

export function refreshRetailerIndex(rows, deps) {
  const { statusByKey } = deps.loadProductIntel();
  const now = deps.now();
  return rows.map((r) => ({ ...r, inactiveDays: daysSince(r.lastSaleDate, now), _statusByKey: statusByKey }));
}

export function buildRetailerIndex(whs, range, deps) {
  const out = computeOutstanding(whs);
  const recvMap = new Map(out.receivable.map((r) => [r.name + '|' + r.firm, r.amount]));
  const { statusByKey } = deps.loadProductIntel();
  const retailers = [];
  const isOwnFirm = ownFirmTest();
  const ownOwes = new Map(out.ownFirms.rows.filter((r) => r.side === 'receivable').map((r) => [r.name + '|' + r.firm, r.amount]));

  for (const [firm, books] of booksByFirm(whs)) {
    const wh = books[0];
    const older = books.slice(1);
    const history = deps.historicalFacts || wh.historicalFacts || null;
    const vouchersOf = () => chain(...(history ? [history.vouchers(wh, range)] : []), ...older.map((b) => b.vouchers), wh.vouchers);
    const itemsOf = () => chain(...(history ? [history.items(wh, range)] : []), ...older.map((b) => b.items), wh.items);

    const vAgg = new Map();
    for (const v of vouchersOf()) {
      if (v.cls !== 'SALES') continue;
      if (range && !inRange(v.date, range)) continue;
      let a = vAgg.get(v.partyNorm);
      if (!a) { a = { count: 0, value: 0, firstDate: '', lastDate: '', byMonth: new Map() }; vAgg.set(v.partyNorm, a); }
      a.count++; a.value += v.mag;
      a.byMonth.set(String(v.date).slice(0, 6), (a.byMonth.get(String(v.date).slice(0, 6)) || 0) + v.mag);
      if (!a.firstDate || v.date < a.firstDate) a.firstDate = v.date;
      if (v.date > a.lastDate) a.lastDate = v.date;
    }

    const iAgg = new Map();
    const normOf = normOnce();
    for (const it of itemsOf()) {
      const isReturn = it.cls === 'CREDIT_NOTE';
      if (!isSaleLine(it)) continue;
      if (range && !inRange(it.date, range)) continue;
      const pn = normOf(it.party);
      let a = iAgg.get(pn);
      if (!a) { a = { value: 0, avatarValue: 0, wholesaleValue: 0, returns: 0, qty: 0, items: new Map(), categories: new Set(), avatarCategories: new Set(), stockGroups: new Set(), byMonth: new Map() }; iAgg.set(pn, a); }
      const isAvatar = isAvatarRootGroup(it.rootStockGroup);
      const mk = String(it.date).slice(0, 6);
      if (isReturn) {
        a.value += saleValue(it); a.returns += it.mag; a.qty += saleQty(it);
        a.byMonth.set(mk, (a.byMonth.get(mk) || 0) + saleValue(it));
        if (isAvatar) a.avatarValue += saleValue(it); else a.wholesaleValue += saleValue(it);
        const back = a.items.get(it.name) || newProduct(it, isAvatar);
        back.qty += saleQty(it); back.value += saleValue(it); a.items.set(it.name, back);
        continue;
      }
      a.value += it.mag; a.qty += saleQty(it);
      a.byMonth.set(mk, (a.byMonth.get(mk) || 0) + it.mag);
      if (isAvatar) { a.avatarValue += it.mag; if (it.category) a.avatarCategories.add(it.category); }
      else a.wholesaleValue += it.mag;
      if (it.category) a.categories.add(it.category);
      if (it.parentStockGroup) a.stockGroups.add(it.parentStockGroup);
      let pi = a.items.get(it.name);
      if (!pi) { pi = newProduct(it, isAvatar); a.items.set(it.name, pi); }
      pi.qty += saleQty(it); pi.value += it.mag;
      if (saleQty(it) < 0) continue; 
      pi.soldQty += saleQty(it); pi.count++;
      if (!pi.firstDate || it.date < pi.firstDate) pi.firstDate = it.date;
      if (it.date > pi.lastDate) { const q = Math.abs(it.qty || 0); pi.lastDate = it.date; pi.lastRate = q > 0 && it.mag > 0 ? round2(it.mag / q) : (it.rate || pi.lastRate); }
    }

    const rAgg = new Map();
    let receiptVouchersSeen = 0;
    const receiptBooks = [...(history ? [[wh, history.vouchers(wh, range)]] : []), ...older.map((b) => [b, b.vouchers]), [wh, wh.vouchers]];
    for (const [book, list] of receiptBooks) for (const v of list) {
      if (v.cls !== 'RECEIPT') continue;
      if (range && !inRange(v.date, range)) continue;
      receiptVouchersSeen++;
      for (const sh of receiptShopShares(book, v, isOwnFirm)) rAgg.set(sh.partyNorm, (rAgg.get(sh.partyNorm) || 0) + sh.mag);
    }

    const credit = creditBasis(wh, history);

    const oAgg = new Map();
    for (const o of (wh.salesOrders || [])) {
      if (range && !inRange(o.date, range)) continue;
      const pn = normName(o.party);
      let a = oAgg.get(pn);
      if (!a) { a = { count: 0, value: 0, lastDate: '', orders: [] }; oAgg.set(pn, a); }
      a.count++; a.value += o.amount || 0;
      if (o.date > a.lastDate) a.lastDate = o.date;
      a.orders.push({ no: o.no, key: o.key || '', date: o.date, party: o.party, itemCount: o.itemCount, amount: round2(o.amount || 0) });
    }

    const lastOld = new Map();
    for (const b of older) for (const v of b.vouchers) if (v.cls === 'SALES' && v.date > (lastOld.get(v.partyNorm) || '')) lastOld.set(v.partyNorm, v.date);
    const listed = new Set(wh.ledgersArr.map((l) => l.norm));
    const oldShops = [];
    const oldSeen = new Set();
    for (const b of older) for (const l of b.ledgersArr || []) {
      if (!l.isCustomer || !iAgg.has(l.norm) || oldSeen.has(l.norm) || isOwnFirm(l.name)) continue;
      oldSeen.add(l.norm);
      if (!listed.has(l.norm)) oldShops.push({ ...l, oldBookOnly: true });
    }

    for (const l of [...wh.ledgersArr, ...oldShops]) {
      if (!l.isCustomer && !recvMap.has(l.name + '|' + firm) && !oldSeen.has(l.norm)) continue;
      const ownFirm = isOwnFirm(l.name);
      const lastSaleDate = [l.lastSaleDate || '', lastOld.get(l.norm) || ''].sort()[1];
      const v = vAgg.get(l.norm);
      const it = iAgg.get(l.norm);
      const o = oAgg.get(l.norm);
      const outstanding = (ownFirm ? ownOwes : recvMap).get(l.name + '|' + firm) || 0;
      const sales = it ? it.value : 0;
      const avatar = it ? it.avatarValue : 0;
      const wholesale = it ? it.wholesaleValue : 0;
      const penetration = sales > 0 ? round2((avatar / sales) * 100) : 0;
      const wholesaleDep = sales > 0 ? round2((wholesale / sales) * 100) : 0;
      const inactiveDays = daysSince(lastSaleDate, deps.now());
      const c = credit.byParty.get(l.norm);

      retailers.push({
        id: encodeRetailerId(firm, l.name),
        firm,
        ledgerName: l.name,
        group: l.group,
        directLedgerGroup: l.directLedgerGroup,
        parentLedgerGroup: l.parentLedgerGroup,
        salesman: l.salesmen,
        rootLedgerGroup: l.rootLedgerGroup,
        ...(l.isDeleted ? { deletedInTally: true } : {}),
        gstin: l.gstin || '',
        mobile: l.mobile || '',
        state: l.state || '',
        address: l.address || '',
        totalSales: round2(sales),
        avatarSales: round2(avatar),
        wholesaleSales: round2(wholesale),
        avatarPenetration: penetration,
        wholesaleDependency: wholesaleDep,
        salesCount: v ? v.count : 0,
        orderCount: o ? o.count : 0,
        orderValue: o ? round2(o.value) : 0,
        lastSaleDate,
        ...(l.oldBookOnly ? { oldBookOnly: true } : {}),
        ...(ownFirm ? { ownFirm: true } : {}),
        lastOrderDate: o ? o.lastDate : '',
        outstanding: round2(outstanding),
        collectedInRange: receiptVouchersSeen === 0 ? null : round2(rAgg.get(l.norm) || 0),
        creditWindow: credit.window,
        creditSales: round2(c ? (c.sawItems ? c.itemSales : c.voucherSales) : 0),
        creditFirstSale: c?.firstSale || null, creditDataFrom: credit.dataFrom || null,
        creditCollected: credit.receiptsMeasured ? round2(c?.received || 0) : null,
        inactiveDays,
        activeCategories: it ? it.categories.size : 0,
        avatarCategories: it ? it.avatarCategories.size : 0,
        _itemAgg: it, _orderAgg: o, _statusByKey: statusByKey,
        _salesByMonth: it ? it.byMonth : (v ? v.byMonth : null),
      });
    }
  }
  return retailers;
}

function scoreRisk(r, weights, defaultScoreWeights) {
  const w = weights || defaultScoreWeights();
  const factors = [];
  let score = 0;
  if (r.outstanding > 0) {
    const pts = Math.min(w.riskOutstandingMaxPts, Math.round((r.outstanding / HIGH_OUTSTANDING) * w.riskOutstandingMaxPts));
    if (pts > 0) { score += pts; factors.push(`Outstanding of ₹${r.outstanding.toLocaleString('en-IN')} (+${pts})`); }
  }
  if (r.inactiveDays != null && r.inactiveDays > inactiveRiskDays()) {
    const pts = Math.min(w.riskInactiveMaxPts, Math.round(((r.inactiveDays - inactiveRiskDays()) / 180) * w.riskInactiveMaxPts) + 8);
    score += pts; factors.push(`No sale in ${r.inactiveDays} days (+${pts})`);
  }
  if (r.salesCount > 0 && r.salesCount < 3) { score += w.riskLowRepeatPts; factors.push(`Only ${r.salesCount} bill(s) — low repeat (+${w.riskLowRepeatPts})`); }
  if (r.outstanding > 0 && r.totalSales > 0 && r.outstanding > r.totalSales * 0.5) { score += w.riskOutstandingOverHalfSalesPts; factors.push(`Outstanding is over half of total sales (+${w.riskOutstandingOverHalfSalesPts})`); }
  return { score: Math.min(100, score), factors };
}
function scoreOpportunity(r, weights, defaultScoreWeights) {
  const w = weights || defaultScoreWeights();
  const factors = [];
  let score = 0;
  if (r.wholesaleDependency >= 60 && r.avatarPenetration < 40) {
    const pts = Math.min(w.oppWholesaleGapMaxPts, Math.round((r.wholesaleDependency - 40) / 2));
    score += pts; factors.push(`Buys ${r.wholesaleDependency}% wholesale but only ${r.avatarPenetration}% Avatar — cross-sell headroom (+${pts})`);
  }
  if (r.avatarPenetration < 25 && r.totalSales > 10000) { score += w.oppLowPenetrationPts; factors.push(`Low Avatar penetration (${r.avatarPenetration}%) on a ₹${r.totalSales.toLocaleString('en-IN')} buyer (+${w.oppLowPenetrationPts})`); }
  if (r.inactiveDays != null && r.inactiveDays <= 45) { score += w.oppActiveBuyerPts; factors.push(`Actively buying (sale within 45 days) (+${w.oppActiveBuyerPts})`); }
  if (r.activeCategories >= 5) { score += w.oppBroadBasketPts; factors.push(`Broad basket — ${r.activeCategories} categories (+${w.oppBroadBasketPts})`); }
  if (r.salesCount >= 6) { score += w.oppFrequentBuyerPts; factors.push(`Frequent buyer — ${r.salesCount} bills (+${w.oppFrequentBuyerPts})`); }
  return { score: Math.min(100, score), factors };
}

const monthNames = new Map();
function monthLabel(ymdStr) {
  const key = ymdStr.slice(0, 6);
  if (!monthNames.has(key)) monthNames.set(key, new Date(+key.slice(0, 4), +key.slice(4, 6) - 1, 1).toLocaleString('en-IN', { month: 'short', year: 'numeric' }));
  return monthNames.get(key);
}
function scoreCreditLimit(row, weights, defaultScoreWeights) {
  const w = weights || defaultScoreWeights();
  const fixed = row.creditWindow !== undefined;
  const r = fixed ? { ...row, totalSales: row.creditSales, collectedInRange: row.creditCollected } : row;
  const period = fixed && row.creditWindow ? `in the last 12 months (${monthLabel(row.creditWindow.from)} – ${monthLabel(row.creditWindow.to)})` : 'this period';
  if (!(r.totalSales > 5000)) return { limit: null, factors: [`Not enough sales ${fixed ? 'in the last 12 months' : 'history this period'} to suggest a limit`] };
  const inr = (n) => `₹${Math.round(n).toLocaleString('en-IN')}`;
  const factors = [];

  const months = Number(w.creditLimitMonths) > 0 ? Number(w.creditLimitMonths) : 4;
  const to = fixed && row.creditWindow ? row.creditWindow.to : null;
  const dayNo = (d) => Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8)) / 86400000;
  let span = 12;
  if (to && row.creditFirstSale) {
    const from = row.creditDataFrom && dayNo(row.creditFirstSale) - dayNo(row.creditDataFrom) < 31 ? row.creditDataFrom : row.creditFirstSale;
    span = Math.max(1, Math.min(12, Math.round(10 * (dayNo(to) - dayNo(from) + 1) / 30.44) / 10));
  }
  const monthly = r.totalSales / span;
  let limit = monthly * months;
  factors.push(`${inr(r.totalSales)} billed ${period}${span < 12 ? ` (over ${span} months)` : ''} = ${inr(monthly)} a month on average`);
  factors.push(`${months} × the average monthly sale = ${inr(limit)}`);
  const rateOf = (value) => Math.max(0, Math.min(1, r.totalSales > 0 ? value : 0));
  const paid = [];
  if (r.collectedInRange != null) paid.push({ rate: rateOf(r.collectedInRange / r.totalSales), why: (pct) => `Received ${inr(r.collectedInRange)} against ${inr(r.totalSales)} billed (${pct}%)` });
  if (typeof r.outstanding === 'number') paid.push({ rate: rateOf(1 - r.outstanding / r.totalSales), why: (pct) => `${inr(r.outstanding)} still outstanding (${pct}% settled)` });
  const best = paid.sort((a, b) => b.rate - a.rate)[0];
  if (best) factors.push(best.why(Math.round(best.rate * 100)));

  limit = Math.max(0, Math.round(limit / 1000) * 1000);
  return { limit, factors };
}

export function withRetailerScores(r, weights, override, defaultScoreWeights) {
  const risk = scoreRisk(r, weights, defaultScoreWeights);
  const opp = scoreOpportunity(r, weights, defaultScoreWeights);
  const credit = scoreCreditLimit(r, weights, defaultScoreWeights);
  const riskManual = override?.risk_score_override != null;
  const oppManual = override?.opportunity_score_override != null;
  const creditManual = override?.credit_limit != null;
  const creditLimit = creditManual ? Number(override.credit_limit) : credit.limit;
  return {
    ...r,
    riskScore: riskManual ? Number(override.risk_score_override) : risk.score,
    riskScoreComputed: risk.score, riskScoreManual: riskManual, riskFactors: risk.factors,
    opportunityScore: oppManual ? Number(override.opportunity_score_override) : opp.score,
    opportunityScoreComputed: opp.score, opportunityScoreManual: oppManual, opportunityFactors: opp.factors,
    creditLimit, creditLimitComputed: credit.limit, creditLimitManual: creditManual, creditLimitFactors: credit.factors,
    overCreditLimit: isOverCreditLimit(r.outstanding, creditLimit),
    scoreOverrideNote: override?.note || null,
  };
}

export function publicRetailerRow(r) {
  const { _itemAgg, _orderAgg, _statusByKey, _salesByMonth, ...rest } = r;
  return rest;
}
