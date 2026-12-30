import { listFirmDbs } from './sourceDbRuntime.mjs';
import { resolveWarehouses, shopKey, shopNames, todayShop } from './warehouseRuntime.mjs';
import { movedName, todayNorm } from './ledgerIdentity.mjs';
import { copyClosing, notCarried } from './carriedBills.mjs';
import { computeOutstanding, ledgerBalance } from './reports.mjs';
import { round2, normName, classifyType, NON_ACCOUNTING_CLASSES, indiaIsoDate } from './util.mjs';
import * as Store from './creditControlStore.mjs';
import { receivedOn, shareReceipts } from './promiseMoney.mjs';
import * as Iam from './iamDirectory.mjs';
import { openMetaDb } from './metaDbRuntime.mjs';
import { notificationsMuted } from './notificationScope.mjs';
import * as OrderHolds from './orderHolds.mjs';
import { salesmanUserIdsFor } from './partyNotify.mjs';
import { ringBell, rolesWith } from './orderBells.mjs';
import { cancelProblem, dayLabel, promiseCounts, promiseOutcome, rupees, todayIndiaYmd } from './promiseRules.mjs';
import { ownFirmTest, isShopLedger } from './ownParties.mjs';

function todayYmd() { return todayIndiaYmd(); }
function ymdToDate(s) { return s && s.length >= 8 ? new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8)) : null; }
function diffDays(aYmd, bYmd) { const a = ymdToDate(aYmd), b = ymdToDate(bYmd); return a && b ? Math.round((a - b) / 86400000) : null; }
function parseCreditDays(s, def) { const m = String(s || '').match(/(\d+)/); return m ? +m[1] : def; }
function addDays(ymd, n) { const d = ymdToDate(ymd); if (!d) return ymd; d.setDate(d.getDate() + n); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`; }
function cancelFutureCollectionCalls(firm, retailer, note) { try { const d=openMetaDb(); for (const name of shopNames(firm,retailer)) d.prepare("UPDATE collection_call_queue SET status='Cancelled', stop_reason=?, updated_at=? WHERE firm=? AND retailer_ledger_name=? AND status='Scheduled'").run(note,new Date().toISOString(),firm,name); } catch {  } }

function firmDbs(firm) {
  return listFirmDbs(firm);
}

export function partyAgeing(firm = '__combined__', asOf = todayYmd()) { return buildAgeing(firm, Store.getSettings(), asOf || todayYmd()); }

const postingCache = new WeakMap();
function postingClasses(wh) { 
  let m = postingCache.get(wh);
  if (!m) { m = new Map(); for (const v of wh.vouchers || []) if (v.externalKey) m.set(v.externalKey, v.cls); postingCache.set(wh, m); }
  return m;
}
export function billRowPosts(r, wh) {
  const keys = wh ? postingClasses(wh) : null;
  if (keys && keys.size && r.voucher_external_key) {
    const cls = keys.get(r.voucher_external_key);
    return cls !== undefined && !NON_ACCOUNTING_CLASSES.has(cls);
  }
  if (wh?.isPeriodView && r.voucher_date && String(r.voucher_date).replace(/-/g, '').slice(0, 8) > wh.periodTo) return false;
  return !NON_ACCOUNTING_CLASSES.has(wh?.classOf ? wh.classOf(r.voucher_type) : classifyType(r.voucher_type));
}
export const AGE_BUCKETS = ['0-30', '31-60', '61-90', '90+', 'Unknown', 'On account'];
const oldBillRows = new WeakMap(); 
function billRowsOf(db, wh) {
  if (!wh?.isPeriodView) return readBillRows(db);
  const book = wh.ownBook || wh;
  if (!oldBillRows.has(book)) oldBillRows.set(book, readBillRows(db));
  return oldBillRows.get(book);
}
function readBillRows(db) {
  try { return db.prepare('SELECT party_name, voucher_date, bill_name, bill_type, amount, credit_period, voucher_type, voucher_external_key FROM bill_references').all(); } catch {  }
  try { return db.prepare('SELECT party_name, voucher_date, bill_name, bill_type, amount, credit_period, voucher_type FROM bill_references').all(); } catch { return null; }
}
const dueByVoucher = new WeakMap();
/** The day a sales bill falls due: the credit period written on the bill in Tally, else the days set in Credit Control. */
export function billDueDate(wh, voucher) {
  let due = dueByVoucher.get(wh);
  if (!due) {
    due = new Map();
    const db = firmDbs(wh.periodOf || wh.name).find((f) => f.firm === (wh.periodOf || wh.name))?.db;
    for (const r of (db && billRowsOf(db, wh)) || []) {
      const days = parseCreditDays(r.credit_period, null);
      if (r.bill_type === 'New Ref' && r.voucher_external_key && days != null) due.set(r.voucher_external_key, days);
    }
    dueByVoucher.set(wh, due);
  }
  return voucher?.date ? addDays(voucher.date, due.get(voucher.externalKey) ?? (Store.getSettings().default_overdue_days ?? 30)) : '';
}
export function ageingFromBills(sources, whs, settings, asOf, isOwnFirm = () => false) {
  const defDays = settings.default_overdue_days ?? 30;
  const whByName = new Map((whs || []).map((wh) => [wh.name, wh]));
  const bills = new Map(); 
  let latestBillDate = '';
  for (const { firm: f, db } of sources) {
    const wh = whByName.get(f);
    if (whByName.size && !wh) continue;
    const owner = wh?.periodOf || f;
    const rows = billRowsOf(db, wh);
    if (!rows) continue;
    for (const r of rows) {
      if (!r.party_name || !r.bill_name) continue;
      if (!billRowPosts(r, wh)) continue;
      const party = movedName(wh, r.party_name, r.voucher_external_key); 
      const k = f + '::' + normName(party) + '||' + r.bill_name;
      let b = bills.get(k);
      if (!b) { b = { owner, party, billName: r.bill_name, sum: 0, billDate: '', creditPeriod: '', old: !!wh?.isPeriodView, made: false }; bills.set(k, b); }
      if (r.bill_type !== 'Agst Ref') b.made = true;
      b.sum += Number(r.amount) || 0;
      if (r.bill_type === 'New Ref') { b.billDate = r.voucher_date; b.creditPeriod = r.credit_period; }
      else if (!b.billDate && r.voucher_date) b.billDate = r.voucher_date;
      if (r.voucher_date && r.voucher_date > latestBillDate) latestBillDate = r.voucher_date;
    }
  }
  joinBooks(bills, whs || []);
  const open = new Map();
  for (const b of bills.values()) {
    const amt = round2(-b.sum); 
    if (amt <= 0.5) continue;
    const key = b.owner + '::' + normName(b.party);
    const led = whByName.get(b.owner)?.ledgers?.get?.(normName(b.party));
    if (isOwnFirm(b.party) || (led && !isShopLedger(whByName.get(b.owner), led))) continue; 
    if (!open.has(key)) open.set(key, { firm: b.owner, party: b.party, list: [] });
    open.get(key).list.push({ ...b, open: amt });
  }
  for (const wh of whByName.values()) {
    if (wh.isPeriodView) continue;
    for (const l of wh.ledgersArr || []) {
      if (-ledgerBalance(wh, l) > 0.5 && isShopLedger(wh, l) && !isOwnFirm(l.name) && !open.has(wh.name + '::' + l.norm)) open.set(wh.name + '::' + l.norm, { firm: wh.name, party: l.name, list: [] });
    }
  }
  const byParty = new Map(); 
  for (const [key, p] of open) {
    p.list.sort((a, b) => (a.billDate < b.billDate ? -1 : a.billDate > b.billDate ? 1 : 0));
    const ledger = whByName.get(p.firm)?.ledgers?.get?.(normName(p.party));
    const ownerWh = whByName.get(p.firm);
    const owed = ledger ? round2(-ledgerBalance(ownerWh, ledger)) : null; 
    let onAccount = 0;
    if (owed != null) {
      if (owed <= 0.5) continue; 
      let excess = round2(p.list.reduce((a, b) => a + b.open, 0) - owed);
      for (const b of p.list) { if (excess <= 0) break; const take = Math.min(b.open, excess); b.open = round2(b.open - take); excess = round2(excess - take); }
      p.list = p.list.filter((b) => b.open > 0.005);
      onAccount = round2(owed - p.list.reduce((a, b) => a + b.open, 0));
      if (onAccount < 0.5) onAccount = 0;
    }
    const buckets = Object.fromEntries(AGE_BUCKETS.map((b) => [b, 0]));
    const pa = { firm: p.firm, party: p.party, partyNorm: normName(p.party), openTotal: 0, overdueTotal: 0, notDue: 0, onAccount, ledgerBalance: owed, oldestBillDate: '', bills: [], buckets, overdueDaysSum: 0, overdueCount: 0 };
    for (const b of p.list) {
      const creditDays = parseCreditDays(b.creditPeriod, defDays);
      const dueDate = b.billDate ? addDays(b.billDate, creditDays) : '';
      const ageDays = b.billDate ? diffDays(asOf, b.billDate) : null;
      const overdueDays = dueDate ? Math.max(0, diffDays(asOf, dueDate)) : 0;
      const overdue = dueDate && asOf > dueDate ? b.open : 0;
      const bucket = ageDays == null ? 'Unknown' : ageDays <= 30 ? '0-30' : ageDays <= 60 ? '31-60' : ageDays <= 90 ? '61-90' : '90+';
      pa.openTotal += b.open; pa.overdueTotal += overdue; pa.buckets[bucket] += b.open;
      if (!overdue) pa.notDue += b.open;
      if (overdue > 0) { pa.overdueDaysSum += overdueDays; pa.overdueCount++; }
      if (!pa.oldestBillDate || (b.billDate && b.billDate < pa.oldestBillDate)) pa.oldestBillDate = b.billDate;
      pa.bills.push({ billName: b.billName, billDate: b.billDate, dueDate, open: round2(b.open), ageDays, overdueDays, overdue: overdue > 0 });
    }
    pa.buckets['On account'] = onAccount;
    pa.openTotal = round2(pa.openTotal + onAccount); pa.overdueTotal = round2(pa.overdueTotal); pa.notDue = round2(pa.notDue);
    for (const b of AGE_BUCKETS) pa.buckets[b] = round2(pa.buckets[b]);
    pa.avgDelayDays = pa.overdueCount ? Math.round(pa.overdueDaysSum / pa.overdueCount) : 0;
    if (pa.openTotal <= 0.5) continue;
    byParty.set(key, pa);
  }
  byParty.latestBillDate = latestBillDate;
  byParty.hasBills = [...byParty.values()].some((p) => p.bills.length > 0);
  return byParty;
}

function buildAgeing(firm, settings, asOf) {
  let whs = [];
  try { whs = resolveWarehouses(firm || '__combined__'); }
  catch (e) {
    if (e?.code === 'BOOKS_LOADING') throw e;
    whs = [];
  }
  let sources = firmDbs(firm);
  const have = new Set(sources.map((s) => s.firm));
  for (const wh of whs) if (!have.has(wh.name)) { try { sources = sources.concat(firmDbs(wh.name)); have.add(wh.name); } catch {  } }
  return ageingOnce(firm || '__combined__', sources, whs, settings, asOf, ownFirmTest());
}

function joinBooks(bills, whs) {
  const views = whs.filter((w) => w.isPeriodView).sort((a, b) => String(a.periodFrom).localeCompare(String(b.periodFrom)));
  if (!views.length) return;
  const shops = new Map(); 
  const shopOf = (b) => { const k = b.owner + '::' + normName(b.party); let s = shops.get(k); if (!s) shops.set(k, s = { old: new Map(), settledUnknown: 0 }); return s; };
  for (const b of bills.values()) if (b.old && b.made) shopOf(b).old.set(normName(b.billName), b);
  for (const [k, b] of bills) {
    if (b.old || b.made) continue;
    const s = shopOf(b); const was = s.old.get(normName(b.billName));
    if (was) { was.sum += b.sum; was.touched = true; bills.delete(k); } else s.settledUnknown += b.sum;
  }
  for (const wh of whs) {
    if (wh.isPeriodView) continue;
    const view = views.filter((v) => v.periodOf === wh.name).pop();
    const closing = view && copyClosing(view, wh);
    if (!closing) continue;
    for (const l of wh.ledgersArr || []) {
      const s = shops.get(wh.name + '::' + l.norm);
      if (!s || !s.old.size || !closing.has(l.norm)) continue;
      const list = [...s.old.values()].map((b) => ({ b, date: b.billDate, pending: -b.sum, touched: !!b.touched }));
      for (const x of notCarried({ bills: list, closing: closing.get(l.norm), opening: -(Number(l.opening) || 0), settledUnknown: s.settledUnknown })) x.b.sum = 0;
    }
  }
}

const ageingKept = new WeakMap(); 
export function ageingOnce(firm, sources, whs, settings, asOf, isOwnFirm) {
  const make = () => ageingFromBills(sources, whs, settings, asOf, isOwnFirm);
  if (!whs.length) return make();
  let versions;
  try { versions = sources.map((s) => s.db.pragma('data_version', { simple: true })); } catch { return make(); }
  if (versions.some((v) => typeof v !== 'number')) return make();
  const parts = [asOf, JSON.stringify(settings), isOwnFirm, ...sources.flatMap((s, i) => [s.firm, s.db, versions[i]]), ...whs];
  let byFirm = ageingKept.get(whs[0]);
  if (!byFirm) ageingKept.set(whs[0], byFirm = new Map());
  const hit = byFirm.get(firm);
  if (hit && hit.parts.length === parts.length && hit.parts.every((p, i) => p === parts[i])) return hit.made;
  const made = make();
  byFirm.set(firm, { parts, made });
  return made;
}

function salesmanMap(whs) {
  const m = new Map();
  for (const wh of whs) for (const l of wh.ledgersArr) m.set(wh.name + '::' + l.norm, l.salesmen);
  return m;
}
export function receiptTotal(rows, partyNorm, sinceYmd, nameKey = normName) {
  let total = 0;
  for (const r of rows) {
    if (nameKey(r.party_name) !== partyNorm || String(r.voucher_date || '') < sinceYmd) continue;
    const type = String(r.voucher_type || '');
    const amount = Number(String(r.amount ?? '').replace(/,/g, '')) || 0;
    if (/cheque\s*boun/i.test(type)) total -= Math.abs(amount);
    else if (/receipt/i.test(type) && amount > 0) total += amount;
  }
  return round2(Math.max(0, total));
}
function receiptRowsByParty(firm, cache) {
  if (cache?.has(firm)) return cache.get(firm);
  const lists = [];
  const key = shopKey(firm);
  lists.key = key;
  for (const { db } of firmDbs(firm)) {
    let rows = [];
    try { rows = db.prepare("SELECT party_name, voucher_date, voucher_type, amount FROM bill_references WHERE bill_type IN ('Agst Ref','On Account','Advance')").all(); } catch { lists.unread = true; continue; }
    const byParty = new Map();
    for (const r of rows) { const k = key(r.party_name); let list = byParty.get(k); if (!list) byParty.set(k, list = []); list.push(r); }
    lists.push(byParty);
  }
  cache?.set(firm, lists);
  return lists;
}
function shopReceiptRows(firm, retailer, cache) {
  const lists = receiptRowsByParty(firm, cache);
  const k = (lists.key || normName)(retailer);
  return { rows: lists.flatMap((byParty) => byParty.get(k) || []), unread: !!lists.unread };
}
/** The money received that counts for each promise of a company, a rupee for one promise only. */
function promiseReceipts(firm, cache) {
  const key = shopKey(firm), byShop = new Map(), out = new Map();
  for (const p of Store.listPromises(firm)) { const k = key(p.retailer_ledger_name); byShop.set(k, [...(byShop.get(k) || []), p]); }
  for (const [k, list] of byShop) for (const [id, amount] of shareReceipts(shopReceiptRows(firm, k, cache).rows, list)) out.set(id, amount);
  return out;
}
Store.onReceivedAlready((firm, retailer, day) => {
  const { rows, unread } = shopReceiptRows(firm, normName(retailer), null);
  return unread ? null : receivedOn(rows, day);
});

function suggestedAction(out, overdue, settings) {
  if (out >= settings.high_outstanding_threshold && overdue > 0) return 'Admin review';
  if (overdue > 0) return 'Require collection promise';
  if (out >= settings.require_promise_threshold) return 'Require collection promise';
  if (out > 0) return 'Monitor';
  return 'Allow order';
}

export function getOutstandingRisk({ firm }) { return riskOf(firm).risk; }
export function advancesApart(rows) {
  const list = Array.isArray(rows) ? rows : [];
  return { amount: round2(list.reduce((a, r) => a + (Number(r.amount) || 0), 0)), count: list.length };
}
function riskOf(firm) {
  const asOf = todayYmd();
  const settings = Store.getSettings();
  const whs = resolveWarehouses(firm || '__combined__');
  const out = computeOutstanding(whs, { leaveOutProjects: true });
  const sm = salesmanMap(whs);
  const ageing = buildAgeing(firm, settings, asOf);
  const promises = Store.listPromises(firm);
  const holds = Store.listHolds(firm);
  const promiseByParty = new Map(), holdByParty = new Map();
  const books = new Map(whs.map((wh) => [wh.name, wh]));
  for (const p of promises) { const k = p.firm + '::' + todayNorm(books.get(p.firm), p.retailer_ledger_name); (promiseByParty.get(k) || promiseByParty.set(k, []).get(k)).push(p); }
  for (const h of holds) { const k = h.firm + '::' + todayNorm(books.get(h.firm), h.retailer_ledger_name); (holdByParty.get(k) || holdByParty.set(k, []).get(k)).push(h); }

  const rows = out.receivable.map((r) => {
    const key = r.firm + '::' + normName(r.name);
    const ag = ageing.get(key);
    const overdue = ag ? Math.min(ag.overdueTotal, r.amount) : 0;
    const said = promiseCounts(promiseByParty.get(key), asOf);
    const activeHolds = (holdByParty.get(key) || []).filter((h) => h.hold_status === 'Active');
    return {
      retailer: r.name, firm: r.firm, salesman: sm.get(key) || '', mobile: r.mobile, group: r.group,
      outstanding: r.amount, overdue: round2(overdue), oldestBillDate: ag ? ag.oldestBillDate : '',
      avgDelayDays: ag ? ag.avgDelayDays : 0, buckets: ag ? ag.buckets : null,
      openPromises: said.unpaid, brokenPromises: said.broken, activeHolds: activeHolds.length,
      suggestedAction: suggestedAction(r.amount, overdue, settings),
    };
  }).sort((a, b) => b.outstanding - a.outstanding);
  return { risk: { rows, settings, asOf, latestBillDate: ageing.latestBillDate || '', advanceRows: out.advances || [] }, out };
}

export function getOverview({ firm, keepRows = null, scope = null }) {
  const cut = typeof keepRows === 'function' ? keepRows : scope;
  const keep = typeof cut === 'function' ? cut : (x) => x;
  const { risk, out } = riskOf(firm);
  const rows = keep(risk.rows);
  const promises = keep(Store.listPromises(firm));
  const holds = keep(Store.listHolds(firm));
  let totals = { net: out.receivableTotal, gross: out.receivableGross, advances: out.advanceTotal };
  if (typeof cut === 'function') {
    const gross = round2(rows.reduce((a, r) => a + r.outstanding, 0));
    const adv = round2(keep((out.advances || []).map((a) => ({ ...a, retailer: a.name, retailer_ledger_name: a.name }))).reduce((s, a) => s + a.amount, 0));
    totals = { net: round2(gross - adv), gross, advances: adv };
  }
  const asOf = risk.asOf;
  const said = promiseCounts(promises, asOf);
  const dueToday = promises.filter((p) => promiseOutcome(p, asOf) === 'open' && String(p.promise_date || '').replace(/-/g, '') === asOf);
  const broken = promises.filter((p) => promiseOutcome(p, asOf) === 'broken');
  const decided = said.kept + said.broken;
  return {
    cards: {
      totalOutstanding: totals.net,
      grossOutstanding: totals.gross,
      advances: totals.advances,
      overdueAmount: round2(rows.reduce((a, r) => a + r.overdue, 0)),
      retailersWithOutstanding: rows.length,
      riskyRetailers: rows.filter((r) => r.overdue > 0 || r.outstanding >= risk.settings.high_outstanding_threshold).length,
      activeHolds: holds.filter((h) => h.hold_status === 'Active').length,
      openPromises: said.unpaid,
      dueToday: dueToday.length,
      overduePromises: said.late,
      brokenPromises: said.broken,
      fulfilledPromises: said.kept,
      promiseFulfillmentPct: decided ? Math.round((said.kept / decided) * 100) : null,
      failedPromiseValue: round2(broken.reduce((a, p) => a + (p.promise_amount || 0), 0)),
    },
    ageingBuckets: ['0-30', '31-60', '61-90', '90+'].map((b) => ({ label: b, value: round2(rows.reduce((a, r) => a + (r.buckets ? r.buckets[b] : 0), 0)) })),
    ageingOther: round2(rows.reduce((a, r) => a + r.outstanding - (r.buckets ? ['0-30', '31-60', '61-90', '90+'].reduce((s, b) => s + (r.buckets[b] || 0), 0) : 0), 0)),
    latestBillDate: risk.latestBillDate || '',
    promiseStatusSplit: ['Open', 'Fulfilled', 'Partially Fulfilled', 'Failed'].map((s) => ({ label: s, value: promises.filter((p) => p.promise_status === s).length })),
    salesmanPerformance: salesmanPerformance(promises),
    asOf,
  };
}

function salesmanPerformance(promises) {
  const m = new Map();
  for (const p of promises) {
    const how = promiseOutcome(p);
    if (!how) continue; 
    const s = p.salesman || '(Unassigned)';
    let a = m.get(s);
    if (!a) { a = { salesman: s, created: 0, fulfilled: 0, failed: 0, fulfilledValue: 0, failedValue: 0 }; m.set(s, a); }
    a.created++;
    if (how === 'kept') { a.fulfilled++; a.fulfilledValue += p.fulfilled_amount || p.promise_amount || 0; }
    else if (how === 'broken') { a.failed++; a.failedValue += p.promise_amount || 0; }
  }
  return [...m.values()].map((a) => ({ ...a, fulfilledValue: round2(a.fulfilledValue), failedValue: round2(a.failedValue), reliability: (a.fulfilled + a.failed) ? Math.round((a.fulfilled / (a.fulfilled + a.failed)) * 100) : null })).sort((a, b) => b.created - a.created);
}

function shopBalanceNow(firm, retailer) {
  try {
    const whs = resolveWarehouses(firm);
    const key = shopKey(firm)(retailer); 
    if (!whs.length || !whs.some((wh) => wh.ledgerByName?.get?.(key))) return null;
    const row = computeOutstanding(whs).receivable.find((r) => normName(r.name) === key);
    let overdue = 0;
    try { const ag = buildAgeing(firm, Store.getSettings(), todayIndiaYmd()).get(`${row?.firm || firm}::${key}`); overdue = ag ? round2(ag.overdueTotal) : 0; } catch { overdue = 0; }
    return { balance: row ? row.amount : 0, overdue };
  } catch { return null; }
}

/** True only when the company's books are open and have no such ledger; false while they still load. */
function shopUnknown(firm, retailer) {
  try {
    const whs = resolveWarehouses(firm);
    return whs.length > 0 && !whs.some((wh) => wh.ledgerByName?.get?.(shopKey(firm)(retailer)));
  } catch { return false; }
}

function recordedByLabel(p) {
  const by = String(p.requested_by || '').trim();
  if (/^retailer:/i.test(by)) return 'Shop app';
  if (/voice-call/i.test(by)) return 'Call review';
  return by && by !== 'admin' ? by : '';
}

export function noteLimitChange({ firm, retailer, before, after, formula, reason, author }) {
  const f = formula != null && formula !== '' && Number.isFinite(Number(formula)) ? { formula: Math.round(Number(formula)) } : {};
  try {
    Store.audit({ firm, action: 'Credit limit changed', entity: 'retailer', before: { retailer, limit: before ?? 'formula', ...f }, after: { retailer, limit: after ?? 'formula', ...f }, note: reason ? String(reason).slice(0, 300) : null, author: author || 'admin' });
  } catch {  }
}

Store.onPromiseSaved((p) => {
  if (!p) return;
  const roles = rolesWith('manageCreditControl').filter((r) => r !== 'Salesman' && r !== 'Senior Salesman');
  const by = recordedByLabel(p);
  ringBell({ roles, note: { firm: p.firm, title: 'Promise to approve', message: `${p.retailer_ledger_name} will pay ${rupees(p.promise_amount)} by ${dayLabel(p.promise_date)}${by ? ` (taken by ${by})` : ''}${p.over_balance_reason ? `. More than the balance: ${p.over_balance_reason}` : ''}`, module: 'Credit Control', entityType: 'promise', entityId: p.id, priority: 'Normal', party: p.retailer_ledger_name } });
});

export function createPromise(body, opts = {}) {
  const b = { ...(body || {}) };
  const live = b.firm && b.retailerLedgerName ? shopBalanceNow(b.firm, b.retailerLedgerName) : null;
  if (!live && b.retailerLedgerName && shopUnknown(b.firm, b.retailerLedgerName)) return { ok: false, status: 400, error: `${b.retailerLedgerName} is not a ledger in this company's books. Pick the shop from the list.` };
  const same = live ? Store.listPromises(b.firm, 'Open').find((p) => p.approval_status !== 'Rejected' && shopKey(b.firm)(p.retailer_ledger_name) === shopKey(b.firm)(b.retailerLedgerName)
    && p.promise_date === String(b.promiseDate || '').slice(0, 10) && Math.abs(Number(p.promise_amount) - Number(b.promiseAmount)) < 0.01) : null;
  if (same) return { ok: true, id: same.id, alreadySaved: true, message: `This promise is already saved: ${b.retailerLedgerName} will pay ${rupees(b.promiseAmount)} by ${dayLabel(b.promiseDate)}.` };
  if (live) { b.balance = live.balance; b.outstandingAmount = live.balance; b.overdueAmount = live.overdue; }
  const r = Store.createPromise(b, opts);
  if (r && r.ok !== false) {
    return { ...r, message: `Promise saved: ${b.retailerLedgerName} will pay ${rupees(b.promiseAmount)} by ${dayLabel(b.promiseDate)}. It waits for the accountant's approval.` };
  }
  return r;
}

export function getPromises({ firm, status, onlyRetailer = null }) {
  const asOf = todayIndiaYmd();
  const settings = Store.getSettings();
  const receipts = new Map(), shares = new Map();
  let owed = new Map();
  const listed = Store.listPromises(firm, status).filter((p) => !onlyRetailer || onlyRetailer(p.retailer_ledger_name));
  if (!listed.length) return { rows: [], asOf };
  try { owed = new Map(computeOutstanding(resolveWarehouses(firm || '__combined__')).receivable.map((r) => [`${r.firm}::${normName(r.name)}`, r.amount])); } catch { owed = new Map(); }
  const rows = listed.map((p) => {
    const owedKey = `${p.firm}::${shopKey(p.firm)(p.retailer_ledger_name)}`; 
    const balanceNow = owed.has(owedKey) ? owed.get(owedKey) : null;
    const extra = { recordedBy: recordedByLabel(p), balanceNow, overBalance: balanceNow != null && Number(p.promise_amount) > balanceNow + 0.5 };
    let liveStatus = p.promise_status;
    if (p.promise_status === 'Open' && p.promise_date) {
      const pd = p.promise_date.replace(/-/g, '');
      if (pd === asOf) liveStatus = 'Due Today'; else if (pd < asOf) liveStatus = 'Overdue';
    }
    let suggestedFulfilled = false, receiptSince = 0;
    if (settings.auto_detect_fulfillment && ['Open'].includes(p.promise_status)) {
      if (!shares.has(p.firm)) shares.set(p.firm, promiseReceipts(p.firm, receipts));
      receiptSince = shares.get(p.firm).get(p.id) || 0;
      suggestedFulfilled = receiptSince >= (p.promise_amount || 0) && p.promise_amount > 0;
    }
    return { ...p, ...extra, liveStatus, suggestedFulfilled, receiptSince };
  });
  return { rows, asOf };
}

export function updatePromiseStatus(id, body) {
  const cur = Store.getPromise(Number(id));
  if (!cur) return { ok: false, error: 'promise not found' };
  const patch = { ...(body || {}) };
  if (patch.promise_status === 'Cancelled') {
    const bad = cancelProblem({ promise: cur, reason: patch.cancel_reason });
    if (bad) return bad;
    patch.cancel_reason = String(patch.cancel_reason).trim().slice(0, 300);
    patch.cancelled_by = patch.author || null;
    patch.cancelled_at = new Date().toISOString();
  } else {
    delete patch.cancel_reason; delete patch.cancelled_by; delete patch.cancelled_at;
  }
  const r = Store.updatePromiseStatus(Number(id), patch);
  if (!r || r.ok === false) return r;
  const what = `${cur.retailer_ledger_name}: ${rupees(cur.promise_amount)} by ${dayLabel(cur.promise_date)}`;
  let message = '';
  let tell = null;
  if (patch.promise_status === 'Cancelled') { message = `Promise cancelled (${what}). It does not count as a broken promise.`; tell = { title: 'Promise cancelled', text: `${what} was cancelled by ${patch.author || 'the office'}: ${patch.cancel_reason}` }; }
  else if (patch.approval_status === 'Approved' && cur.approval_status !== 'Approved') { message = `Promise approved (${what}). The salesman has a note on his bell.`; tell = { title: 'Promise approved', text: `${what} was approved by ${patch.author || 'the office'}.` }; }
  else if (patch.promise_status === 'Fulfilled') message = `Marked as kept (${what}).`;
  else if (patch.promise_status === 'Failed') message = `Marked as broken (${what}).`;
  else if (patch.promise_status === 'Open') message = `Promise opened again (${what}).`;
  if (tell) {
    const ids = [];
    if (cur.requested_by_user_id) ids.push(Number(cur.requested_by_user_id));
    try { ids.push(...salesmanUserIdsFor(cur.firm, cur.retailer_ledger_name, cur.salesman)); } catch {  }
    try { ringBell({ userIds: ids, note: { firm: cur.firm, title: tell.title, message: tell.text, module: 'Credit Control', entityType: 'promise', entityId: cur.id, priority: 'Normal', party: cur.retailer_ledger_name } }); } catch {  }
  }
  return { ...r, message };
}
export function getPromise(id) { return Store.getPromise(Number(id)); }

export function checkAndProcessPromises({ firm, booksReady = null } = {}) {
  const settings = Store.getSettings();
  const todayYmdIndia = todayIndiaYmd();
  const today = indiaIsoDate(); 
  const daysOverdue = (dateStr) => Math.round((new Date(today) - new Date(String(dateStr).slice(0, 10))) / 86400000);
  const promises = Store.listPromises(firm).filter((p) => ['Open', 'Partially Fulfilled'].includes(p.promise_status));
  const salesmanIndex = Iam.salesmanProfileIndex();
  const receipts = new Map(), shares = new Map();
  let reminded = 0, escalated = 0, waiting = 0;
  for (const p of promises) {
    if (booksReady && !booksReady(p.firm)) { waiting++; continue; }
    if (settings.auto_detect_fulfillment) {
      if (!shares.has(p.firm)) shares.set(p.firm, promiseReceipts(p.firm, receipts));
      const received = shares.get(p.firm).get(p.id) || 0;
      if (receipts.get(p.firm)?.unread) continue;
      if (received >= Number(p.promise_amount || 0) && Number(p.promise_amount || 0) > 0) {
        Store.updatePromiseStatus(p.id, { promise_status: 'Fulfilled', fulfilled_amount: received, fulfilled_date: new Date().toISOString(), author: 'system' });
        cancelFutureCollectionCalls(p.firm, p.retailer_ledger_name, 'Promise #' + p.id + ' fulfilled from Tally receipts.');
        continue;
      }
      if (received > 0 && (p.promise_status === 'Open' || received > Number(p.fulfilled_amount || 0))) Store.updatePromiseStatus(p.id, { promise_status: 'Partially Fulfilled', fulfilled_amount: received, fulfilled_date: new Date().toISOString(), author: 'system' });
    }
    if (daysOverdue(p.promise_date) >= (settings.escalation_days || 3)) {
      Store.updatePromiseStatus(p.id, { promise_status: 'Failed', failure_reason: 'Promise date passed without fulfillment (auto)', escalation_level: (p.escalation_level || 0) + 1, author: 'system' });
      try {
        Iam.notify({ roleTarget: 'Admin', firm: p.firm, title: 'Collection promise failed', message: `${p.salesman || 'Salesman'}: ${p.retailer_ledger_name} — promised ${rupees(p.promise_amount)} by ${p.promise_date}, not fulfilled`, module: 'Credit Control', entityType: 'promise', entityId: p.id, priority: 'High', party: p.retailer_ledger_name });
        Iam.notify({ roleTarget: 'Accountant', firm: p.firm, title: 'Collection promise failed', message: `${p.retailer_ledger_name} — promised ${rupees(p.promise_amount)} by ${p.promise_date}, not fulfilled`, module: 'Credit Control', entityType: 'promise', entityId: p.id, priority: 'High', party: p.retailer_ledger_name });
      } catch {  }
      escalated++;
      continue;
    }
    if (p.last_reminder_at && todayIndiaYmd(new Date(p.last_reminder_at)) === todayYmdIndia) continue; 
    const userId = Number(p.salesman_user_id) || (p.requested_by ? salesmanIndex.get(normName(p.requested_by)) : null) || (p.salesman ? salesmanIndex.get(normName(p.salesman)) : null);
    if (userId) {
      try { Iam.notify({ userId, firm: p.firm, title: 'Collection promise reminder', message: `${p.retailer_ledger_name} promised ${rupees(p.promise_amount)} by ${p.promise_date}`, module: 'Credit Control', entityType: 'promise', entityId: p.id, priority: 'Normal', party: p.retailer_ledger_name }); } catch {  }
    }
    Store.updatePromiseStatus(p.id, { last_reminder_at: new Date().toISOString(), author: 'system' });
    reminded++;
  }
  return { ok: true, reminded, escalated, ...(waiting ? { waiting } : {}) };
}

export function getHolds({ firm, status }) { return { rows: Store.listHolds(firm, status) }; }
export function createHold(body) {
  const res = Store.createHold(body);
  if (!res?.ok || !body?.notifySalesman) return res;
  const salesman = String(body.salesman || '').trim();
  let userIds = [];
  try { userIds = salesmanUserIdsFor(body.firm, body.retailerLedgerName, salesman); } catch { userIds = []; }
  if (!userIds.length && salesman) { const one = Iam.salesmanProfileIndex().get(normName(salesman)); if (one) userIds = [one]; }
  if (!userIds.length) return { ...res, salesmanNotified: false, salesmanMissing: salesman ? `${salesman} has no app login linked` : 'This shop has no salesman' };
  if (notificationsMuted(body.firm)) return { ...res, salesmanNotified: false, salesmanMissing: 'Notes are off for this copy of the books' };
  const order = body.orderRef ? ` (order ${body.orderRef})` : '';
  const told = [];
  for (const userId of userIds) {
    try {
      Iam.notify({ userId, firm: body.firm, title: 'Shop on payment hold', message: `${body.retailerLedgerName}${order} is on hold: ${body.holdReason || 'High outstanding'}. Collect payment before taking a new order.`, module: 'Credit Control', entityType: 'hold', entityId: res.id, priority: 'High', party: body.retailerLedgerName });
      told.push(userId);
    } catch {  }
  }
  if (!told.length) return { ...res, salesmanNotified: false, salesmanMissing: 'The note could not be saved' };
  let names = '';
  try { const byId = new Map(Iam.listUsers().map((u) => [Number(u.id), u.name])); names = told.map((id) => byId.get(Number(id))).filter(Boolean).join(', '); } catch { names = ''; }
  return { ...res, salesmanNotified: true, salesmanTold: names || null };
}
export function releaseHold(id, body) {
  const res = Store.updateHold(Number(id), { ...(body || {}), hold_status: 'Released' });
  if (res?.ok) {
    try {
      const hold = OrderHolds.holdById(Number(id));
      const orders = OrderHolds.releaseOrdersForHold(hold, { author: body?.author, role: body?.role });
      if (orders.length) return { ...res, ordersReleased: orders };
    } catch {  }
  }
  return res;
}
export function updateHold(id, body) { return Store.updateHold(Number(id), body); }

export function getReliability({ firm, keepRows = null, scope = null }) {
  const cut = typeof keepRows === 'function' ? keepRows : scope;
  const all = Store.listPromises(firm).filter((p) => promiseOutcome(p));
  const promises = typeof cut === 'function' ? cut(all) : all;
  const m = new Map();
  for (const p of promises) {
    const shop = todayShop(p.firm, p.retailer_ledger_name), k = p.firm + '::' + shop;
    let a = m.get(k);
    if (!a) { a = { retailer: shop, firm: p.firm, salesman: p.salesman, made: 0, kept: 0, broken: 0, fulfilledValue: 0, failedValue: 0, delaySum: 0, delayN: 0 }; m.set(k, a); }
    a.made++;
    const how = promiseOutcome(p);
    if (how === 'kept') {
      a.kept++; a.fulfilledValue += p.fulfilled_amount || p.promise_amount || 0;
      if (p.fulfilled_date && p.promise_date) { const d = diffDays(p.fulfilled_date.slice(0, 10).replace(/-/g, ''), p.promise_date.replace(/-/g, '')); if (d != null) { a.delaySum += Math.max(0, d); a.delayN++; } }
    } else if (how === 'broken') { a.broken++; a.failedValue += p.promise_amount || 0; }
  }
  const rows = [...m.values()].map((a) => ({
    retailer: a.retailer, firm: a.firm, salesman: a.salesman, made: a.made, kept: a.kept, broken: a.broken,
    fulfilledValue: round2(a.fulfilledValue), failedValue: round2(a.failedValue), avgDelay: a.delayN ? Math.round(a.delaySum / a.delayN) : 0,
    reliability: (a.kept + a.broken) ? Math.round((a.kept / (a.kept + a.broken)) * 100) : null,
  })).sort((a, b) => b.made - a.made);
  return { rows, salesmanPerformance: salesmanPerformance(promises) };
}

export function getSettings() { return Store.getSettings(); }
export function saveSettings(body) { return Store.saveSettings(body); }
export function getAudit() { return { rows: Store.listAudit(300) }; }

export function getCollectionTarget({ firm, yearMonth }) { return Store.getCollectionTarget({ firm, yearMonth }); }
export function setCollectionTarget({ firm, yearMonth, targetAmount, author }) { return Store.setCollectionTarget({ firm, yearMonth, targetAmount, author }); }
