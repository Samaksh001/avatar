import { billBreakup } from './billBreakup.mjs';
import { round2, CLASS_LABELS, normName, pathContainsAnyGroup, sameGroupName, previousPeriod, indiaYmdOf, subtractDaysYMD, OWN_BRAND, isOwnGoods } from './util.mjs';
import { isProjectAccount } from './shopLedger.mjs';
import { listWaitingOrders } from './optionalOrders.mjs';
import { booksLoadingNote } from './periodBooks.mjs';
import { containsTest } from './shopWords.mjs';
import { firmShort, firmTag } from './companyProfileCore.mjs';
import { godownReader } from './godownStock.mjs';
import { NO_SALESMAN } from './hierarchy.mjs';
import { ledgerKind, CASH_BANK_KINDS } from './ledgerKinds.mjs';
import { todayNorm } from './ledgerIdentity.mjs';
import { ownFirmTest, isShopLedger, isSupplierLedger } from './ownParties.mjs';
import { SALES_BASIS, SALES_CLASSES, isSaleLine, saleQty, saleValue } from './salesValue.mjs';
import { factsOf, purchaseFacts, PURCHASE_BASIS } from './purchaseValue.mjs';
import * as Books from './accountsBooks.mjs';
import { COLLECTIONS_BASIS, OTHER_MONEY_LABEL, collectionTotals, receiptShopShares } from './collections.mjs';

export function inRange(d, range) {
  if (!range) return true;
  if (range.from && d < range.from) return false;
  if (range.to && d > range.to) return false;
  return true;
}
function fyOf(d) {
  if (!d || d.length < 6) return 'Unknown';
  const y = +d.slice(0, 4), m = +d.slice(4, 6);
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}
function quarterOf(d) {
  if (!d || d.length < 6) return 'Unknown';
  const m = +d.slice(4, 6);
  const q = m >= 4 && m <= 6 ? 'Q1' : m >= 7 && m <= 9 ? 'Q2' : m >= 10 && m <= 12 ? 'Q3' : 'Q4';
  return `${fyOf(d)} ${q}`;
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function monthLabel(d) {
  if (!d || d.length < 6) return 'Unknown';
  return `${MONTHS[+d.slice(4, 6) - 1]} ${d.slice(0, 4)}`;
}
function dateLabel(d) {
  if (!d || d.length < 8) return d || 'Unknown';
  return `${d.slice(6, 8)}-${d.slice(4, 6)}-${d.slice(0, 4)}`;
}
function prevYearRange(range) {
  if (!range || !range.from || !range.to) return null;
  const shiftY = (s) => `${+s.slice(0, 4) - 1}${s.slice(4)}`;
  return { from: shiftY(range.from), to: shiftY(range.to) };
}
function rangeLabel(r) {
  if (!r) return '';
  const fmt = (d) => {
    if (!d || d.length < 8) return d || '';
    return `${d.slice(6, 8)} ${MONTHS[+d.slice(4, 6) - 1]} ${d.slice(2, 4)}`;
  };
  return `${fmt(r.from)} – ${fmt(r.to)}`;
}

export const STOCK_FIELDS = new Set([
  'stockItem', 'stockGroup', 'directStockGroup', 'rootStockGroup', 'parentStockGroup', 'salesmen', 'stockGroupPath', 'stockCategory', 'stockGroupAny',
]);
const UNAVAILABLE_DIMS = { costCenter: 'Cost Center', costCategory: 'Cost Category' };

export const FIELD_LABELS = {
  ledger: 'Ledger', bills: 'Voucher Number', voucherNumber: 'Voucher Number',
  ledgerGroup: 'Direct Ledger Group', directLedgerGroup: 'Direct Ledger Group',
  parentLedgerGroup: 'Parent Ledger Group', salesmen: 'Salesmen', rootLedgerGroup: 'Root Ledger Group', ledgerGroupPath: 'Ledger Group Path',
  ledgerGroupAny: 'Ledger Group (+ sub-groups)', ledgerAddress: 'Area / Address', ledgerState: 'State', priceLevel: 'Tally Price Level',
  voucherType: 'Voucher Type', firm: 'Company / Firm',
  stockItem: 'Stock Item', stockGroup: 'Root Stock Group', rootStockGroup: 'Root Stock Group',
  parentStockGroup: 'Parent Stock Group', stockGroupPath: 'Stock Group Path',
  stockCategory: 'Stock Category', stockGroupAny: 'Stock Group (+ sub-groups)',
  month: 'Month', date: 'Date', quarter: 'Quarter', fy: 'Financial Year',
};

export function fieldValue(field, fact, wh) {
  const party = fact.party || '';
  const date = fact.date || '';
  const type = fact.type || fact.voucherType || '';
  const no = fact.no || fact.voucherNo || '';
  switch (field) {
    case 'ledger': return party || '(No Party)';
    case 'ledgerAddress': return fact.ledgerAddress ?? (wh.ledgers.get(normName(party))?.address || '(No Address)');
    case 'ledgerState': return fact.ledgerState ?? (wh.ledgers.get(normName(party))?.state || '(No State)');
    case 'priceLevel': return fact.priceLevel ?? (wh.ledgers.get(normName(party))?.priceLevel || '(No Price Level)');
    case 'bills': case 'voucherNumber': return no || '(No Number)';
    case 'voucherType': return type || '(Unknown)';
    case 'firm': return wh?.periodOf || fact.firm;
    case 'ledgerGroup': case 'directLedgerGroup': return fact.directLedgerGroup ?? wh.ledgerGroupOf(party).direct;
    case 'parentLedgerGroup': return fact.parentLedgerGroup ?? wh.ledgerGroupOf(party).parent;
    case 'salesmen': return (fact.salesmen ?? wh.ledgerGroupOf(party).salesmen) || NO_SALESMAN;
    case 'rootLedgerGroup': return fact.rootLedgerGroup ?? wh.ledgerGroupOf(party).root;
    case 'ledgerGroupPath': return fact.ledgerGroupPath ?? wh.ledgerGroupOf(party).path;
    case 'stockItem': return fact.name || '(No Item)';
    case 'stockGroup': case 'rootStockGroup': return fact.rootStockGroup || fact.group || '(Ungrouped)';
    case 'directStockGroup': return fact.directStockGroup || fact.group || '(Ungrouped)';
    case 'parentStockGroup': return fact.parentStockGroup || '(Ungrouped)';
    case 'stockGroupPath': return fact.stockGroupPath || '(Ungrouped)';
    case 'stockCategory': return fact.category || '(Uncategorised)';
    case 'month': return monthLabel(date);
    case 'date': return dateLabel(date);
    case 'quarter': return quarterOf(date);
    case 'fy': return fyOf(date);
    default: return '(n/a)';
  }
}
function sortKeyFor(field, fact) {
  const date = fact.date || '';
  if (field === 'month') return date.slice(0, 6);
  if (field === 'date') return date;
  return null;
}

const CLASSES_WITH_ITEMS = new Set([
  'SALES', 'PURCHASE', 'CREDIT_NOTE', 'DEBIT_NOTE',
  'DELIVERY_NOTE', 'RECEIPT_NOTE', 'SALES_ORDER', 'PURCHASE_ORDER', 'OTHER',
]);
export function classesCanHaveItems(classes) {
  if (!classes || !classes.length) return true;
  return classes.some((c) => CLASSES_WITH_ITEMS.has(c));
}
export function isSalesOnly(classes) {
  return !!classes?.length && classes.every((c) => c === 'SALES' || c === 'CREDIT_NOTE');
}
export function readsSaleLines(classes) { return isSalesOnly(classes) && classes.includes('SALES'); }
export function isItemDim(dim) { return STOCK_FIELDS.has(dim); }
export function isStockField(field) { return STOCK_FIELDS.has(field); }

const GROUP_NAME_FIELDS = new Set(['stockGroup', 'rootStockGroup', 'parentStockGroup']);
function normFilters(filters) {
  return (filters || [])
    .filter((f) => f && f.field && Array.isArray(f.values) && f.values.length)
    .map((f) => GROUP_NAME_FIELDS.has(f.field)
      ? { field: f.field, values: f.values, set: new Set(f.values.map(normName)), byGroupName: true, own: f.values.includes(OWN_BRAND) }
      : { field: f.field, values: f.values, set: new Set(f.values) });
}
function passes(nf, fact, wh) {
  for (const f of nf) {
    if (f.field === 'ledgerGroupAny') {
      if (!pathContainsAnyGroup(fieldValue('ledgerGroupPath', fact, wh), f.values)) return false;
      continue;
    }
    if (f.field === 'stockGroupAny') {
      if (!pathContainsAnyGroup(fieldValue('stockGroupPath', fact, wh), f.values)) return false;
      continue;
    }
    const value = fieldValue(f.field, fact, wh);
    if (f.own && isOwnGoods(fact)) continue;
    if (!f.set.has(f.byGroupName ? normName(value) : value)) return false;
  }
  return true;
}
export function factFilter(filters) {
  const nf = normFilters(filters);
  return nf.length ? (fact, wh) => passes(nf, fact, wh) : null;
}
export function filtersUseStock(filters) {
  return (filters || []).some((f) => STOCK_FIELDS.has(f.field) && Array.isArray(f.values) && f.values.length);
}

const voucherKey = (wh, localId) => `${wh?.key || wh?.name || ''}\u0000${localId}`;


/** A report on purchases alone is before GST unless it asks for 'gross', so every page gives the same purchase figure. */
const factsKind = (asked, classes) => asked || (classes?.length && classes.every((c) => c === 'PURCHASE') ? 'purchase' : '');

export function groupedReport(whs, opts) {
  const { classes, groupBy = 'ledger', range, search = '', valueMode = 'amount', filters = [], compareWith = 'prev_period', skipParty = null } = opts;
  const facts = factsKind(opts.facts, classes);
  const warnings = [];
  if (booksLoadingNote(whs)) warnings.push(booksLoadingNote(whs));
  let leftOut = 0; let leftOutVouchers = 0; const leftOutParties = new Map();
  const receiptsOnly = classes.length > 0 && classes.every((c) => c === 'RECEIPT');
  const collectionsOwnFirm = skipParty || ownFirmTest();
  let otherMoney = 0, otherCount = 0, otherOwnFirm = 0;
  if (UNAVAILABLE_DIMS[groupBy]) {
    return {
      columns: [], rows: [], total: { amount: 0 }, chart: [],
      warnings: [`${UNAVAILABLE_DIMS[groupBy]} data was not available in the synced Tally export (cost centres / categories were skipped during sync).`],
      groupByLabel: UNAVAILABLE_DIMS[groupBy], unavailable: true,
    };
  }
  const itemMode = (readsSaleLines(classes) || isItemDim(groupBy) || filtersUseStock(filters)) && classesCanHaveItems(classes);
  const groupLabel = FIELD_LABELS[groupBy] || groupBy;
  const nf = normFilters(filters);
  const prevRange = compareWith === 'none' ? null
    : compareWith === 'prev_year' ? prevYearRange(range)
    : previousPeriod(range);
  const compareLabel = compareWith === 'none' ? '' : rangeLabel(prevRange);
  const isTimeSorted = groupBy === 'month' || groupBy === 'date';
  const alignToCurrent = (() => {
    if (!isTimeSorted || !prevRange || !range?.from) return null;
    if (compareWith === 'prev_year') return (ymd) => String(+ymd.slice(0, 4) + 1) + ymd.slice(4);
    const toDate = (ymd) => new Date(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8));
    if (range.from.endsWith('01') && prevRange.from.endsWith('01')) {
      const months = (+range.from.slice(0, 4) - +prevRange.from.slice(0, 4)) * 12 + (+range.from.slice(4, 6) - +prevRange.from.slice(4, 6));
      return (ymd) => {
        const d = new Date(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1 + months, 1);
        const day = Math.min(+ymd.slice(6, 8) || 1, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate());
        return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(day).padStart(2, '0')}`;
      };
    }
    const offset = Math.round((toDate(range.from) - toDate(prevRange.from)) / 86400000);
    return (ymd) => { const d = toDate(ymd); d.setDate(d.getDate() + offset); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`; };
  })();
  const acc = new Map();
  const s = search.trim().toLowerCase();

  const add = (key, sortKey, amount, qty, isPrev, voucherId) => {
    let r = acc.get(key);
    if (!r) { r = { name: key, amount: 0, qty: 0, prev: 0, vset: new Set(), sortKey }; acc.set(key, r); }
    if (isPrev) { r.prev += amount; return; }
    r.amount += amount; r.qty += qty;
    if (voucherId != null) r.vset.add(voucherId);
  };
  const netting = classes.includes('SALES') && classes.includes('CREDIT_NOTE');
  const signedMag = (fact) => {
    const m = fact.mag;
    return (netting && fact.cls === 'CREDIT_NOTE') ? -m : m;
  };

  for (const wh of whs) {
    const from = factsOf(wh, facts);
    const source = itemMode ? from.items : from.vouchers;
    const split = !itemMode && !facts && classes.includes('RECEIPT');
    for (const whole of source) {
      if (!classes.includes(whole.cls)) continue;
      const shares = split && whole.cls === 'RECEIPT' ? receiptShopShares(wh, whole, collectionsOwnFirm) : null;
      if (shares && receiptsOnly) {
        const rest = whole.mag - shares.reduce((t, x) => t + x.mag, 0);
        if (Math.abs(rest) >= 0.005 && inRange(whole.date, range)) { otherMoney += rest; otherCount++; if (collectionsOwnFirm(whole.party || '')) otherOwnFirm += rest; }
        if (!shares.length) continue;
      }
      const parts = shares && shares.length ? shares : null;
      for (const fact of parts ? parts.map((p) => ({ ...whole, party: p.party, partyNorm: p.partyNorm, mag: p.mag, signed: p.mag })) : [whole]) {
      if (!passes(nf, fact, wh)) continue;
      if (skipParty && skipParty(fact.party)) {
        if (inRange(fact.date, range)) { const m = signedMag(fact); leftOut += m; leftOutVouchers++; leftOutParties.set(fact.party, (leftOutParties.get(fact.party) || 0) + m); }
        continue;
      }
      const inMain = inRange(fact.date, range);
      const inPrev = !inMain && prevRange && inRange(fact.date, prevRange);
      if (!inMain && !inPrev) continue;
      const grouped = inPrev && alignToCurrent && fact.date ? { ...fact, date: alignToCurrent(String(fact.date)) } : fact;
      const key = fieldValue(groupBy, grouped, wh);
      if (inMain && s && !String(key).toLowerCase().includes(s)) continue;
      const isReturn = netting && isSalesOnly(classes) && fact.cls === 'CREDIT_NOTE';
      const qty = !itemMode ? 0 : isReturn || (fact.cls === 'SALES' && fact.qty < 0) ? -Math.abs(fact.qty || 0) : Math.abs(fact.qty || 0);
      add(key, sortKeyFor(groupBy, grouped), signedMag(fact), qty, inPrev, isReturn ? null : voucherKey(wh, itemMode ? fact.voucherId : fact.id));
      }
    }
  }

  let rows = [...acc.values()].map((r) => ({
    name: r.name,
    amount: round2(r.amount),
    qty: round2(r.qty),
    voucherCount: r.vset.size,
    prev: round2(r.prev),
    growth: r.prev > 0 ? round2(((r.amount - r.prev) / r.prev) * 100) : null,
    sortKey: r.sortKey,
  }));
  if (alignToCurrent) {
    const ist = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10).replaceAll('-', '');
    const todayKey = groupBy === 'month' ? ist.slice(0, 6) : ist;
    rows = rows.filter((r) => r.amount !== 0 || r.voucherCount > 0 || String(r.sortKey) <= todayKey);
  }
  const shown = new Set(rows.map((r) => r.name));
  const allBills = new Set();
  for (const r of acc.values()) if (shown.has(r.name)) for (const v of r.vset) allBills.add(v);
  const grand = rows.reduce((a, r) => a + r.amount, 0) || 1;
  rows.forEach((r) => { r.contribution = round2((r.amount / grand) * 100); });

  if (isTimeSorted) rows.sort((a, b) => (a.sortKey > b.sortKey ? 1 : -1));
  else rows.sort((a, b) => (valueMode === 'quantity' ? b.qty - a.qty : b.amount - a.amount));

  const total = {
    amount: round2(rows.reduce((a, r) => a + r.amount, 0)),
    qty: round2(rows.reduce((a, r) => a + r.qty, 0)),
    voucherCount: allBills.size, // different bills: one bill with three brands is in three rows, but it is one bill
  };
  const chart = rows.slice(0, 12).map((r) => ({ name: r.name, value: valueMode === 'quantity' ? r.qty : r.amount }));

  const ownFirms = skipParty ? { amount: round2(leftOut), lines: leftOutVouchers, parties: [...leftOutParties].map(([party, amount]) => ({ party, amount: round2(amount) })).sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)).slice(0, 10) } : null;
  const otherMoneyOut = receiptsOnly ? { amount: round2(otherMoney), count: otherCount, ownFirm: round2(otherOwnFirm), label: OTHER_MONEY_LABEL, basis: COLLECTIONS_BASIS } : undefined;
  const period = range ? { from: range.from, to: range.to, label: rangeLabel(range) } : { from: null, to: null, label: 'All dates in the books (no dates given)' };
  return { groupBy, groupByLabel: groupLabel, itemMode, rows, total, chart, warnings, compareWith, compareLabel, compareRange: prevRange, ownFirms, period, ...(otherMoneyOut ? { otherMoney: otherMoneyOut } : {}) };
}

export function comparativeReport(whs, opts) {
  const { classes, groupBy = 'ledger', periods, metric = 'amount', display = 'amount', baseIndex = 0, filters = [], skipParty = null, facts } = opts;
  const vm = metric === 'quantity' ? 'quantity' : 'amount';
  const base = groupedReport(whs, { classes, groupBy, range: null, valueMode: vm, filters, skipParty, facts });
  const byName = new Map(base.rows.map((r) => [r.name, { name: r.name, values: [] }]));
  periods.forEach((p) => {
    const g = groupedReport(whs, { classes, groupBy, range: { from: p.from, to: p.to }, valueMode: vm, filters, skipParty, facts });
    const m = new Map(g.rows.map((r) => [r.name, metric === 'quantity' ? r.qty : r.amount]));
    for (const [name, row] of byName) row.values.push(m.get(name) || 0);
  });
  let rows = [...byName.values()];
  if (display === 'index') {
    rows = rows.map((r) => {
      const b = r.values[baseIndex] || 0;
      return { name: r.name, values: r.values, indexed: r.values.map((v) => (b ? round2((v / b) * 100) : null)) };
    });
  } else if (display === 'percentage') {
    const colTotals = periods.map((_, i) => rows.reduce((a, r) => a + (r.values[i] || 0), 0) || 1);
    rows = rows.map((r) => ({ name: r.name, values: r.values, indexed: r.values.map((v, i) => round2((v / colTotals[i]) * 100)) }));
  }
  rows.sort((a, b) => (b.values[0] || 0) - (a.values[0] || 0));
  return { groupBy, groupByLabel: base.groupByLabel, periods: periods.map((p) => p.label), display, rows };
}

export { SALES_BASIS };
export function salesTotals(whs, range, { isOwnFirm = ownFirmTest() } = {}) {
  let sales = 0, returns = 0, ownFirm = 0;
  const bills = new Set();
  for (const wh of whs) for (const it of wh.items) {
    if (!isSaleLine(it) || !inRange(it.date, range)) continue;
    if (isOwnFirm(it.party)) { ownFirm += saleValue(it); continue; }
    if (it.cls === 'SALES') { sales += it.mag; bills.add(voucherKey(wh, it.voucherId)); } else returns += it.mag;
  }
  return { amount: round2(sales - returns), count: bills.size, sales: round2(sales), returns: round2(returns), ownFirm: round2(ownFirm), basis: SALES_BASIS };
}

export function dashboard(whs, range, { isOwnFirm = ownFirmTest() } = {}) {
  const k = (classes, mode = 'mag') => {
    let amt = 0, count = 0;
    for (const wh of whs) for (const v of wh.vouchers) {
      if (classes.includes(v.cls) && inRange(v.date, range)) { amt += v.mag; count++; }
    }
    return { amount: round2(amt), count };
  };
  const cashBank = (() => {
    let bal = 0;
    for (const wh of whs) for (const l of wh.ledgersArr) if (wh.isCashBank(l.name)) bal += -l.closing;
    return round2(bal);
  })();
  const buys = (wh) => purchaseFacts(wh).vouchers.filter((v) => inRange(v.date, range) && !isOwnFirm(v.party));
  const purchase = (() => { const all = whs.flatMap(buys); return { amount: round2(all.reduce((a, v) => a + v.mag, 0)), count: all.length, basis: PURCHASE_BASIS }; })();
  const outstanding = computeOutstanding(whs, { isOwnFirm, leaveOutProjects: true });
  const stockVal = round2(whs.reduce((a, wh) => a + wh.stockSummary.reduce((b, s) => b + s.closingVal, 0), 0));
  const sales = salesTotals(whs, range, { isOwnFirm });
  const collections = collectionTotals(whs, range, { isOwnFirm });

  const monthAgg = new Map();
  const monthOf = (date) => {
    const mk = String(date || '').slice(0, 6);
    if (mk.length < 6) return null;
    let m = monthAgg.get(mk);
    if (!m) { m = { key: mk, label: monthLabel(date), sales: 0, purchase: 0, receipt: 0, payment: 0 }; monthAgg.set(mk, m); }
    return m;
  };
  for (const wh of whs) {
    for (const v of buys(wh)) { const m = monthOf(v.date); if (m) m.purchase += v.mag; }
    for (const v of wh.vouchers) {
      if (v.cls !== 'RECEIPT' && v.cls !== 'PAYMENT') continue;
      if (!inRange(v.date, range)) continue;
      const m = monthOf(v.date); if (!m) continue;
      if (v.cls === 'RECEIPT') m.receipt += receiptShopShares(wh, v, isOwnFirm).reduce((a, x) => a + x.mag, 0); 
      else m.payment += v.mag;
    }
    for (const it of wh.items) {
      if (!isSaleLine(it) || !inRange(it.date, range) || isOwnFirm(it.party)) continue;
      const m = monthOf(it.date); if (!m) continue;
      m.sales += saleValue(it);
    }
  }
  const trend = [...monthAgg.values()].sort((a, b) => (a.key > b.key ? 1 : -1))
    .map((m) => ({ name: m.label, sales: round2(m.sales), purchase: round2(m.purchase), receipt: round2(m.receipt), payment: round2(m.payment) }));

  const skip = (party) => isOwnFirm(party);
  const topLedgers = groupedReport(whs, { classes: SALES_CLASSES, groupBy: 'ledger', range, compareWith: 'none', skipParty: skip }).rows.slice(0, 10)
    .map((r) => ({ name: r.name, value: r.amount }));
  const topItems = groupedReport(whs, { classes: SALES_CLASSES, groupBy: 'stockItem', range, compareWith: 'none', skipParty: skip }).rows.slice(0, 10)
    .map((r) => ({ name: r.name, value: r.amount }));
  const topGroups = groupedReport(whs, { classes: SALES_CLASSES, groupBy: 'stockGroup', range, compareWith: 'none', skipParty: skip }).rows.slice(0, 8)
    .map((r) => ({ name: r.name, value: r.amount }));
  const vtypeDist = groupedReport(whs, { classes: Object.keys(CLASS_LABELS), groupBy: 'voucherType', range }).rows.slice(0, 10)
    .map((r) => ({ name: r.name, value: r.amount }));

  return {
    kpis: {
      sales: { amount: sales.amount, count: sales.count, basis: sales.basis, ownFirm: sales.ownFirm, returns: sales.returns },
      salesBills: k(['SALES']),
      purchase, receipt: { amount: collections.amount, count: collections.count, basis: COLLECTIONS_BASIS }, otherReceived: collections.other, payment: k(['PAYMENT']),
      creditNote: k(['CREDIT_NOTE']), debitNote: k(['DEBIT_NOTE']),
      deliveryNote: k(['DELIVERY_NOTE']), receiptNote: k(['RECEIPT_NOTE']),
      salesOrder: (() => {
        let amount = 0, count = 0;
        for (const wh of whs) for (const order of wh.salesOrders) {
          if (!inRange(order.date, range)) continue;
          amount += order.amount; count += 1;
        }
        return { amount: round2(amount), count };
      })(),
      voucherCount: { amount: 0, count: whs.reduce((a, wh) => a + wh.vouchers.filter((v) => inRange(v.date, range)).length, 0) },
      receivable: { amount: outstanding.receivableTotal, count: outstanding.receivableCount, gross: outstanding.receivableGross, advances: outstanding.advanceTotal },
      payable: { amount: outstanding.payableTotal, count: outstanding.payableCount },
      cashBank: { amount: cashBank, count: 0 },
      stockValue: { amount: stockVal, count: whs.reduce((a, wh) => a + wh.stockSummary.length, 0) },
    },
    trend, topLedgers, topItems, topGroups, vtypeDist,
  };
}

const balanceCache = new WeakMap();
export function ledgerBalances(wh) {
  let m = balanceCache.get(wh);
  if (m) return m;
  const sum = new Map();
  for (const e of wh.ledgerEntries || []) {
    if (!e.postsToLedger) continue;
    const k = normName(e.ledger);
    sum.set(k, (sum.get(k) || 0) + (Number(e.amount) || 0));
  }
  m = new Map();
  const partial = !!(wh.historicalFacts || wh.coldRecencyBefore);
  for (const l of wh.ledgersArr || []) m.set(l.norm, !partial && !l.closingOnly && sum.has(l.norm) ? round2((l.isRevenue ? 0 : Number(l.opening) || 0) + sum.get(l.norm)) : Number(l.closing) || 0);
  balanceCache.set(wh, m);
  return m;
}
export function ledgerBalance(wh, l) {
  if (!l) return 0;
  const v = ledgerBalances(wh).get(l.norm || normName(l.name));
  return v === undefined ? Number(l.closing) || 0 : v;
}

export function computeOutstanding(whs, { isOwnFirm = ownFirmTest(), leaveOutProjects = false } = {}) {
  const recv = [], pay = [], advances = [], loans = [], own = [], projects = [], projectAdvances = [];
  for (const wh of whs) for (const l of wh.isPeriodView ? [] : wh.ledgersArr) { 
    const kind = ledgerKind(wh, l);
    if (CASH_BANK_KINDS.has(kind) || wh.isCashBank?.(l.name)) continue;
    const dr = -ledgerBalance(wh, l); 
    if (Math.abs(dr) <= 0.5) continue;
    if (isOwnFirm(l.name)) {
      own.push({ name: l.name, group: l.group, amount: round2(Math.abs(dr)), side: dr > 0 ? 'receivable' : 'payable', firm: wh.name });
      continue;
    }
    const shop = isShopLedger(wh, l);
    const supplier = isSupplierLedger(wh, l);
    if (shop && leaveOutProjects && isProjectAccount(l)) {
      (dr > 0 ? projects : projectAdvances).push({ name: l.name, group: l.group, amount: round2(Math.abs(dr)), firm: wh.name, mobile: l.mobile, gstin: l.gstin, salesman: l.salesmen });
      continue;
    }
    if (shop && dr > 0) recv.push({ name: l.name, group: l.group, amount: round2(dr), firm: wh.name, mobile: l.mobile, gstin: l.gstin, salesman: l.salesmen });
    else if (supplier && dr < 0) pay.push({ name: l.name, group: l.group, amount: round2(-dr), firm: wh.name, mobile: l.mobile, gstin: l.gstin });
    else if (shop) advances.push({ name: l.name, group: l.group, amount: round2(-dr), firm: wh.name, mobile: l.mobile, salesman: l.salesmen });
    else if (kind === 'loan' && dr < 0) loans.push({ name: l.name, group: l.group, amount: round2(-dr), firm: wh.name });
  }
  recv.sort((a, b) => b.amount - a.amount);
  pay.sort((a, b) => b.amount - a.amount);
  advances.sort((a, b) => b.amount - a.amount);
  loans.sort((a, b) => b.amount - a.amount);
  own.sort((a, b) => b.amount - a.amount);
  const sum = (list) => round2(list.reduce((a, r) => a + r.amount, 0));
  const receivableGross = sum(recv), advanceTotal = sum(advances);
  const receivableTotal = round2(receivableGross - advanceTotal);
  const ownFirms = {
    receivable: sum(own.filter((r) => r.side === 'receivable')),
    payable: sum(own.filter((r) => r.side === 'payable')),
    rows: own,
  };
  return {
    receivable: recv, payable: pay,
    receivableTotal, receivableGross, receivableCount: recv.length,
    payableTotal: sum(pay), payableCount: pay.length,
    advances, advanceTotal, advanceCount: advances.length,
    netReceivable: receivableTotal,
    loans, loanTotal: sum(loans), loanCount: loans.length,
    ownFirms,
    ...(leaveOutProjects ? { projects: projects.sort((a, b) => b.amount - a.amount), projectGross: sum(projects), projectAdvances, projectAdvanceTotal: sum(projectAdvances), projectTotal: round2(sum(projects) - sum(projectAdvances)) } : {}),
  };
}

const LEDGER_FILTER_FIELDS = new Set(['ledger', 'ledgerGroup', 'directLedgerGroup', 'parentLedgerGroup', 'rootLedgerGroup', 'ledgerGroupPath', 'ledgerGroupAny']);
const VOUCHER_FILTER_FIELDS = new Set(['voucherType', 'voucherNumber', 'bills']);
function pickFilters(filters, allowed) {
  return (filters || []).filter((f) => allowed.has(f.field));
}
function stockFact(wh, row) {
  const h = wh.stockHier.resolve(row.group);
  return {
    name: row.name,
    directStockGroup: row.group || '(Ungrouped)',
    parentStockGroup: h.parent || (row.group || '(Ungrouped)'),
    rootStockGroup: h.root || (row.group || '(Ungrouped)'),
    stockGroupPath: h.path || (row.group || '(Ungrouped)'),
    category: row.category, firm: row.firm,
  };
}

const STOCK_STATUS = {
  in: (q) => q > 0.0001,
  out: (q) => Math.abs(q) <= 0.0001,
  negative: (q) => q < -0.0001,
};
function movementByItem(wh, range) {
  const key = `${range?.from || ''}-${range?.to || ''}`;
  if (!wh._stockMoves) Object.defineProperty(wh, '_stockMoves', { value: new Map(), enumerable: false });
  const cache = wh._stockMoves;
  if (cache.has(key)) return cache.get(key);
  const moves = new Map();
  for (const it of wh.items || []) {
    if (/ORDER/.test(it.cls || '')) continue;
    if (range && (it.date < range.from || it.date > range.to)) continue;
    const mag = Math.abs(it.qty || 0);
    if (!mag) continue;
    const k = normName(it.name);
    let m = moves.get(k);
    if (!m) { m = { inward: 0, outward: 0 }; moves.set(k, m); }
    if (it.signed < 0) m.inward += mag; else m.outward += mag;
  }
  if (cache.size > 8) cache.clear();
  cache.set(key, moves);
  return moves;
}

export function stockReport(whs, { groupBy = 'stockItem', search = '', filters = [], godown = '', limit = 0, range = null }) {
  const acc = new Map();
  const stockAllowed = new Set([...STOCK_FIELDS, 'firm']);
  const nf = normFilters(pickFilters(filters, stockAllowed));
  const statusKey = (filters || []).find((f) => f && f.field === 'stockStatus')?.values?.[0];
  const keepQty = STOCK_STATUS[statusKey] || null;
  const s = search.trim().toLowerCase();
  const found = containsTest(s);
  const godownFilter = (godown || '').trim();
  const inGodown = godownReader(whs, godownFilter);
  const names = new Map(); 
  const stocked = new Map(); 
  const allNames = new Set(); const allStocked = new Set();
  const valueOnly = [];
  for (const wh of whs) for (const row0 of wh.stockSummary) {
    let row = row0;
    if (!row0.inwardQty && !row0.outwardQty) {
      const mv = movementByItem(wh, range).get(normName(row0.name));
      const toToday = range && range.to >= new Date().toISOString().slice(0, 10).replace(/-/g, '');
      if (mv) row = { ...row0, inwardQty: mv.inward, outwardQty: mv.outward, openingQty: toToday ? row0.closingQty - mv.inward + mv.outward : row0.openingQty };
    }
    const sf = stockFact(wh, row);
    if (!passes(nf, sf, wh)) continue;
    const key = fieldValue(groupBy, sf, wh);
    if (s && !found(row.name.toLowerCase()) && !found(String(key).toLowerCase())) continue;
    const itemQty = inGodown ? inGodown(wh, row.name, row.closingQty) : (row.closingQty || 0);
    if (itemQty == null) continue;
    if (keepQty && !keepQty(itemQty)) continue;
    let r = acc.get(key);
    if (!r) { r = { name: key, group: row.group, category: row.category, openingQty: 0, inwardQty: 0, outwardQty: 0, closingQty: 0, closingVal: 0, rate: row.rate, firm: row.firm, items: 0, inStock: 0 }; acc.set(key, r); names.set(key, new Set()); stocked.set(key, new Set()); }
    const itemKey = normName(row.name);
    names.get(key).add(itemKey); allNames.add(itemKey);
    if (itemQty > 0.0001) { stocked.get(key).add(itemKey); allStocked.add(itemKey); }
    if (!godownFilter && Math.abs(row.closingQty || 0) < 0.005 && Math.abs(row.closingVal || 0) >= 1) {
      r.valueOnlyVal = (r.valueOnlyVal || 0) + row.closingVal;
      valueOnly.push({ name: row.name, value: round2(row.closingVal) });
    }
    if (godownFilter) {
      r.closingQty += itemQty;
      r.closingVal += itemQty * (row.rate || 0);
    } else {
      r.openingQty += row.openingQty; r.inwardQty += row.inwardQty; r.outwardQty += row.outwardQty;
      r.closingQty += row.closingQty; r.closingVal += row.closingVal;
    }
  }
  const rows = [...acc.values()].map((r) => ({
    ...r, openingQty: round2(r.openingQty), inwardQty: round2(r.inwardQty), outwardQty: round2(r.outwardQty),
    closingQty: round2(r.closingQty), closingVal: round2(r.closingVal),
    items: names.get(r.name).size, inStock: stocked.get(r.name).size,
    ...(r.valueOnlyVal ? { valueOnlyVal: round2(r.valueOnlyVal), valueOnly: Math.abs(r.closingQty) < 0.005 } : {}),
  })).sort((a, b) => (a.valueOnly ? 1 : 0) - (b.valueOnly ? 1 : 0) || b.closingVal - a.closingVal);
  const total = {
    closingVal: round2(rows.reduce((a, r) => a + r.closingVal, 0)), closingQty: round2(rows.reduce((a, r) => a + r.closingQty, 0)), count: rows.length,
    items: allNames.size, inStock: allStocked.size,
    ...(valueOnly.length ? { valueOnly: {
      value: round2(valueOnly.reduce((a, v) => a + v.value, 0)), items: valueOnly.length,
      names: valueOnly.sort((a, b) => Math.abs(b.value) - Math.abs(a.value)).slice(0, 5),
    } } : {}),
  };
  return { rows: limit > 0 ? rows.slice(0, limit) : rows, total };
}

export function itemMovement(whs, { range, search = '', filters = [], isOwnFirm = ownFirmTest() }) {
  const acc = new Map();
  const nf = normFilters(filters);
  const s = search.trim().toLowerCase();
  for (const wh of whs) for (const it of wh.items) {
    if (!['SALES', 'PURCHASE', 'CREDIT_NOTE', 'DEBIT_NOTE'].includes(it.cls)) continue;
    if (!inRange(it.date, range)) continue;
    if (isSaleLine(it) && isOwnFirm(it.party)) continue;
    if (!passes(nf, it, wh)) continue;
    if (s && !it.name.toLowerCase().includes(s)) continue;
    let r = acc.get(it.name);
    if (!r) { r = { name: it.name, group: it.group, salesQty: 0, purchaseQty: 0, value: 0, firms: new Set() }; acc.set(it.name, r); }
    r.firms.add(it.firm);
    if (isSaleLine(it)) { r.salesQty += saleQty(it); r.value += saleValue(it); }
    else if (it.cls === 'PURCHASE') r.purchaseQty += Math.abs(it.qty);
  }
  const rows = [...acc.values()].map((r) => ({
    name: r.name, group: r.group, salesQty: round2(r.salesQty), purchaseQty: round2(r.purchaseQty),
    netMovement: round2(r.purchaseQty - r.salesQty), value: round2(r.value),
    firm: r.firms.size > 1 ? [...new Set([...r.firms].map((f) => firmShort(firmTag(f))))].join(' + ') : [...r.firms][0], // the quantity is of all these firms
  })).sort((a, b) => b.value - a.value || String(a.name).localeCompare(String(b.name)));
  return { rows, total: { value: round2(rows.reduce((a, r) => a + r.value, 0)) } };
}

export function reconcileRetailer(whs, { ledger, rootStockGroup, range }) {
  const rows = [];
  for (const wh of whs) {
    const asked = todayNorm(wh, ledger); 
    for (const it of wh.items) {
      if (normName(it.party) !== asked) continue;
      if (!inRange(it.date, range)) continue;
      const included = !rootStockGroup || sameGroupName(it.rootStockGroup, rootStockGroup);
      const signedAmount = it.cls === 'CREDIT_NOTE' ? -it.mag : it.mag;
      rows.push({
        firm: wh.name, voucherId: it.voucherId, date: it.date, voucherNo: it.voucherNo,
        voucherType: it.voucherType, cls: it.cls, clsLabel: it.clsLabel,
        itemName: it.name, stockGroupPath: it.stockGroupPath, rootStockGroup: it.rootStockGroup, narration: wh.voucherById?.get(it.voucherId)?.narration || '',
        qty: round2(Math.abs(it.qty || 0)), rate: round2(it.rate),
        amount: round2(it.mag), allocatedTax: round2(it.allocatedTax), allocatedRoundoff: round2(it.allocatedRoundoff),
        grossAmount: round2(it.mag), signedAmount: round2(signedAmount), grossAllocationRatio: round2(it.grossAllocationRatio),
        qtyRateCheck: round2(Math.abs((it.qty || 0) * (it.rate || 0))),
        included,
        reason: !included
          ? `Stock group is "${it.rootStockGroup}", not "${rootStockGroup}" — excluded from totals`
          : it.cls === 'SALES' ? 'Sales line — counted in Gross Sales (pre-tax, matches Tally Stock Group Analysis)'
          : it.cls === 'CREDIT_NOTE' ? 'Credit Note line — counted in Returns (pre-tax), subtracted from Net Movement'
          : `${it.clsLabel} line — in scope but neither Sales nor Credit Note; shown for reference, not counted in either total`,
      });
    }
  }
  rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.voucherNo < b.voucherNo ? -1 : 1));

  const inScope = rows.filter((r) => r.included);
  const grossSales = round2(inScope.filter((r) => r.cls === 'SALES').reduce((a, r) => a + r.grossAmount, 0));
  const returns = round2(inScope.filter((r) => r.cls === 'CREDIT_NOTE').reduce((a, r) => a + r.grossAmount, 0));
  const netMovement = round2(grossSales - returns);
  const otherClassAmount = round2(inScope.filter((r) => r.cls !== 'SALES' && r.cls !== 'CREDIT_NOTE').reduce((a, r) => a + r.grossAmount, 0));
  const classBreakdown = {};
  for (const r of inScope) classBreakdown[r.clsLabel] = round2((classBreakdown[r.clsLabel] || 0) + r.grossAmount);

  return {
    ledger, rootStockGroup: rootStockGroup || '(All stock groups)', range,
    totals: {
      grossSales, returns, netMovement, otherClassAmount,
      voucherCount: new Set(inScope.map((r) => `${r.firm || ''}\u0000${r.voucherId}`)).size,
      lineCount: inScope.length, excludedLineCount: rows.length - inScope.length,
    },
    classBreakdown, rows,
  };
}

const linesByParty = new WeakMap(); 
function partyLines(list, nameOf, norm) {
  if (!list) return [];
  let kept = linesByParty.get(list);
  if (!kept || kept.size !== list.length) {
    const byName = new Map(), keys = new Map();
    for (const line of list) {
      const name = nameOf(line);
      let k = keys.get(name);
      if (k === undefined) keys.set(name, k = normName(name));
      const mine = byName.get(k);
      if (mine) mine.push(line); else byName.set(k, [line]);
    }
    linesByParty.set(list, kept = { size: list.length, byName });
  }
  return kept.byName.get(norm) || [];
}
/** The statement for the ledger page: an unknown name is refused, so a renamed ledger never looks like one with no dues. */
export function ledgerStatementPage(whs, opts) {
  const name = String(opts.ledger || '').trim();
  if (!name) throw Object.assign(new Error('Pick a ledger.'), { status: 400 });
  const out = ledgerStatement(whs, { ...opts, ledger: name });
  const found = whs.map((wh) => [wh, wh.ledgerByName?.get(todayNorm(wh, name))]).filter(([, led]) => led);
  if (!found.length && !out.lines.length && !out.opening && !booksLoadingNote(whs)) throw Object.assign(new Error(`"${name}" is not a ledger in ${whs.length === 1 ? `the books of ${whs[0].name}` : 'these books'}. It may have been renamed in Tally. Search for it again.`), { status: 404 });
  return { ...out, isParty: found.some(([wh, led]) => isShopLedger(wh, led) || isSupplierLedger(wh, led)) };
}

export function ledgerStatement(whs, { ledger, range, filters = [], notes = false }) {
  const allLines = []; const productChoices = new Set(); const brandChoices = new Set(); const voucherTypeChoices = new Set();
  let opening = 0;
  const active = (filters || []).filter((filter) => filter?.values?.length && ['stockItem', 'rootStockGroup', 'voucherType'].includes(filter.field));
  for (const wh of whs) {
    if (wh.isPeriodView) continue;
    const ledgerNorm = todayNorm(wh, ledger); 
    const led = wh.ledgerByName.get(ledgerNorm); if (led && !led.isRevenue) opening += led.opening;
    const itemsByVoucher = new Map();
    for (const item of partyLines(wh.items, (x) => x.party, ledgerNorm)) { const rows = itemsByVoucher.get(item.voucherId) || []; rows.push(item); itemsByVoucher.set(item.voucherId, rows); }
    for (const entry of partyLines(wh.ledgerEntries, (x) => x.ledger, ledgerNorm)) {
      if (!entry.postsToLedger) continue;
      if (range?.from && entry.date < range.from) { opening += entry.amount; continue; }
      if (!inRange(entry.date, range)) continue;
      const voucher = wh.voucherById.get(entry.voucherId); const items = itemsByVoucher.get(entry.voucherId) || [];
      for (const item of items) { if (item.name) productChoices.add(item.name); if (item.rootStockGroup || item.group) brandChoices.add(item.rootStockGroup || item.group); }
      if (voucher?.type) voucherTypeChoices.add(voucher.type);
      const passesFilters = active.every((filter) => {
        if (filter.field === 'voucherType') return filter.values.includes(voucher?.type || '');
        if (filter.field === 'stockItem') return items.some((item) => filter.values.includes(item.name));
        return items.some((item) => filter.values.some((value) => sameGroupName(value, item.rootStockGroup || item.group || '')));
      });
      allLines.push({ date: entry.date, voucherNo: voucher?.no || '', voucherType: voucher?.type || '', cls: entry.cls, debit: entry.amount < 0 ? round2(-entry.amount) : 0, credit: entry.amount > 0 ? round2(entry.amount) : 0, amount: round2(entry.amount), firm: wh.name, voucherId: entry.voucherId, ...(notes ? { narration: voucher?.narration || '' } : {}), products: items.map((item) => item.name).filter(Boolean), brands: [...new Set(items.map((item) => item.rootStockGroup || item.group).filter(Boolean))], visible: passesFilters });
    }
  }
  allLines.sort((a, b) => a.date.localeCompare(b.date) || String(a.firm).localeCompare(String(b.firm)) || String(a.voucherNo).localeCompare(String(b.voucherNo)) || Number(a.voucherId) - Number(b.voucherId));
  let running = opening; for (const line of allLines) { running += line.amount; line.balance = round2(running); }
  const lines = allLines.filter((line) => line.visible);
  const totalDebit = round2(allLines.reduce((sum, line) => sum + line.debit, 0)); const totalCredit = round2(allLines.reduce((sum, line) => sum + line.credit, 0));
  const filteredDebit = round2(lines.reduce((sum, line) => sum + line.debit, 0)); const filteredCredit = round2(lines.reduce((sum, line) => sum + line.credit, 0));
  return { ledger, opening: round2(opening), closing: round2(running), totalDebit, totalCredit, filtered: active.length > 0, filteredDebit, filteredCredit, lines, filterChoices: { products: [...productChoices].sort(), brands: [...brandChoices].sort(), voucherTypes: [...voucherTypeChoices].sort() } };
}

export function dayBook(whs, { range, voucherType = '', search = '' }) {
  const rows = [];
  const s = search.trim().toLowerCase();
  const types = new Set(whs.flatMap((wh) => wh.vouchers.map((v) => normName(v.type))));
  const want = normName(voucherType); // the full name of a type means that type only; part of a name finds every type with it
  for (const wh of whs) for (const v of wh.vouchers) {
    if (!inRange(v.date, range)) continue;
    if (want && (types.has(want) ? normName(v.type) !== want : !normName(v.type).includes(want))) continue;
    if (s && !v.party.toLowerCase().includes(s) && !v.no.toLowerCase().includes(s) && !v.narration.toLowerCase().includes(s)) continue;
    rows.push({ date: v.date, voucherType: v.type, cls: v.clsLabel, voucherNo: v.no, party: v.party, amount: v.mag, narration: v.narration, firm: v.firm, voucherId: v.id });
  }
  rows.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return { rows, total: { amount: round2(rows.reduce((a, r) => a + r.amount, 0)), count: rows.length }, byKind: totalsByKind(rows) };
}

/** Sales, receipts and payments cannot be added together, so a mixed list gets one total for each kind of voucher. */
export function totalsByKind(rows) {
  const kinds = new Map();
  for (const r of rows) {
    const k = kinds.get(r.cls) || { kind: r.cls || 'Other', count: 0, amount: 0 };
    k.count += 1; k.amount += r.amount; kinds.set(r.cls, k);
  }
  return [...kinds.values()].map((k) => ({ ...k, amount: round2(k.amount) })).sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
}

export function topReport(whs, { range, limit = 10, filters = [], isOwnFirm = ownFirmTest() }) {
  const slice = (g) => g.rows.slice(0, limit).map((r) => ({ name: r.name, amount: r.amount, qty: r.qty, contribution: r.contribution }));
  const out = computeOutstanding(whs, { isOwnFirm, leaveOutProjects: true });
  const sales = (groupBy) => groupedReport(whs, { classes: SALES_CLASSES, groupBy, range, filters, compareWith: 'none', skipParty: (p) => isOwnFirm(p) });
  return {
    topLedgers: slice(sales('ledger')),
    topItems: slice(sales('stockItem')),
    topGroups: slice(sales('parentStockGroup')),
    topLedgerGroups: slice(sales('parentLedgerGroup')),
    topVoucherTypes: slice(groupedReport(whs, { classes: Object.keys(CLASS_LABELS), groupBy: 'voucherType', range, filters })),
    topMonths: sales('month').rows.map((r) => ({ name: r.name, amount: r.amount })),
    topReceivables: out.receivable.slice(0, limit),
    topPayables: out.payable.slice(0, limit),
    salesBasis: SALES_BASIS,
  };
}

/** Whole days from one YYYYMMDD day to another. */
export const daysBetween = (from, to) => Math.round((Date.UTC(+to.slice(0, 4), +to.slice(4, 6) - 1, +to.slice(6, 8)) - Date.UTC(+from.slice(0, 4), +from.slice(4, 6) - 1, +from.slice(6, 8))) / 86400000);
/** What each party bought in this book: before GST, less returns, the same rule as the Sales report. */
export function salesByParty(wh) {
  const out = new Map();
  for (const it of wh.items || []) if (isSaleLine(it)) { const k = normName(it.party); out.set(k, (out.get(k) || 0) + saleValue(it)); }
  return out;
}
export function inactiveCustomers(whs, { sinceDays = 90, asOf, filters = [] }) {
  const today = indiaYmdOf(asOf || new Date());
  const cutYmd = subtractDaysYMD(today, sinceDays);
  const out = computeOutstanding(whs);
  const recvMap = new Map(out.receivable.map((r) => [r.name + '|' + r.firm, r.amount]));
  const nf = normFilters(pickFilters(filters, new Set([...LEDGER_FILTER_FIELDS, 'firm'])));
  const rows = [];
  const bought = new Map(whs.map((wh) => [wh, salesByParty(wh)]));
  for (const wh of whs) for (const l of wh.isPeriodView ? [] : wh.ledgersArr) {
    if (!l.isCustomer) continue;
    if (!passes(nf, { party: l.name, firm: wh.name, date: '' }, wh)) continue;
    if (l.lastSaleDate && l.lastSaleDate >= cutYmd) continue;
    const inactiveDays = l.lastSaleDate ? daysBetween(l.lastSaleDate, today) : null;
    rows.push({
      name: l.name, group: l.group, lastSaleDate: l.lastSaleDate || '', lastSaleAmt: round2(l.lastSaleAmt),
      totalSales: round2(bought.get(wh).get(normName(l.name)) || 0), outstanding: round2(recvMap.get(l.name + '|' + wh.name) || 0),
      inactiveDays, firm: wh.name,
      salesman: l.salesmen || '',
    });
  }
  rows.sort((a, b) => (b.inactiveDays || 99999) - (a.inactiveDays || 99999));
  return { rows, total: { count: rows.length } };
}

export function inactiveItems(whs, { sinceDays = 90, asOf, filters = [] }) {
  const today = indiaYmdOf(asOf || new Date());
  const cutYmd = subtractDaysYMD(today, sinceDays);
  const nf = normFilters(pickFilters(filters, new Set([...STOCK_FIELDS, 'firm'])));
  const rows = [];
  for (const wh of whs) for (const [, im] of wh.itemMeta) {
    const lastSale = im.lastSaleDate || '';
    const itemFact = { name: im.name, parentStockGroup: im.parentStockGroup, rootStockGroup: im.rootStockGroup, stockGroupPath: im.stockGroupPath, category: im.category, firm: wh.name };
    if (!passes(nf, itemFact, wh)) continue;
    if (lastSale && lastSale >= cutYmd) continue;
    const inactiveDays = lastSale ? daysBetween(lastSale, today) : null;
    rows.push({
      name: im.name, group: im.group, category: im.category, lastSaleDate: lastSale,
      lastQty: round2(im.lastSaleQty || 0), inactiveDays, firm: wh.name,
    });
  }
  rows.sort((a, b) => (b.inactiveDays || 99999) - (a.inactiveDays || 99999));
  return { rows: rows.slice(0, 5000), total: { count: rows.length } };
}

export function pendingSalesOrders(whs, { range, search = '', asOf, waitingDays = null } = {}) {
  const waiting = listWaitingOrders(whs, { asOf, search, days: waitingDays });
  const salesOrders = [];
  const s = search.trim().toLowerCase();
  for (const wh of whs) for (const o of wh.salesOrders) {
    if (range && !inRange(o.date, range)) continue;
    if (s && !o.party.toLowerCase().includes(s) && !o.no.toLowerCase().includes(s)) continue;
    salesOrders.push({
      no: o.no, key: o.key || '', date: o.date, party: o.party, itemCount: o.itemCount, amount: o.amount, firm: wh.name, type: 'Sales Order',
    });
  }
  salesOrders.sort((a, b) => (a.date < b.date ? 1 : -1));
  return {
    ...waiting,
    salesOrders,
    salesOrderTotal: { amount: round2(salesOrders.reduce((a, r) => a + r.amount, 0)), count: salesOrders.length },
  };
}

export function trialBalance(whs) {
  const rows = [];
  for (const wh of whs) for (const t of wh.trialBalance) {
    if (!t.ledger) continue;
    rows.push({ ledger: t.ledger, group: t.group, debit: t.debit, credit: t.credit, closing: t.closing, firm: wh.name });
  }
  const totalDebit = round2(rows.reduce((a, r) => a + r.debit, 0));
  const totalCredit = round2(rows.reduce((a, r) => a + r.credit, 0));
  const populated = rows.filter((r) => r.debit || r.credit || r.closing).length;
  return {
    rows, totalDebit, totalCredit,
    warnings: populated < rows.length
      ? [`Trial Balance from the synced export contains ${rows.length} lines but only ${populated} carry amounts (the rest are group headers). Figures shown are as-synced and should be audited against Tally.`]
      : [],
  };
}

/** Profit & Loss of all the companies asked for, from the same figures as the Profit & Loss page. */
export function profitAndLoss(whs, range) {
  const { companies, total: t } = Books.profitAndLossAll(whs, { range, isOwn: ownFirmTest() });
  return {
    income: [
      { label: 'Sales Accounts', amount: t.sales, strong: true },
      { label: 'Indirect Incomes', amount: t.indirectIncomes },
    ],
    expenses: [
      { label: 'Opening Stock', amount: t.openingStock },
      { label: 'Purchase Accounts', amount: t.purchases },
      { label: 'Less: Closing Stock', amount: t.closingStock === null ? null : round2(-t.closingStock) },
      { label: 'Net Cost of Goods', amount: t.costOfGoods, strong: true },
      { label: 'Indirect Expenses', amount: t.indirectExpenses },
    ],
    grossProfit: t.gross, netProfit: t.net, companies,
    warnings: companies.every((c) => c.stockKnown) ? [] : t.stockMixed ? [`Tally's stock value for these dates is not known for ${companies.filter((c) => !c.stockKnown).map((c) => c.firm).join(', ')}, so there is no profit for all companies together.`] : ['Opening and closing stock are known only for the full period of the books, so profit for these dates is before the change in stock.'],
  };
}

export function balanceSheet(whs) {
  let receivable = 0, payable = 0;
  for (const wh of whs) for (const l of wh.ledgersArr) {
    if (wh.isCashBank(l.name)) continue;
    if (l.isCustomer && -l.closing > 0.5) receivable += round2(-l.closing);
    else if (l.isSupplier && l.closing > 0.5) payable += round2(l.closing);
  }
  let cashBank = 0;
  for (const wh of whs) for (const l of wh.ledgersArr) if (wh.isCashBank(l.name)) cashBank += -l.closing;
  const stockClose = round2(whs.reduce((a, wh) => a + wh.stockSummary.reduce((b, s) => b + s.closingVal, 0), 0));
  return {
    assets: [
      { label: 'Sundry Debtors (Receivable)', amount: round2(receivable) },
      { label: 'Closing Stock', amount: stockClose },
      { label: 'Cash & Bank Balances', amount: round2(cashBank) },
    ],
    liabilities: [
      { label: 'Sundry Creditors (Payable)', amount: round2(payable) },
    ],
    warnings: [
      'This is a PARTIAL Balance Sheet. Capital, loans, duties & taxes and other ledger-group balances are not yet folded in.',
      'Assets and liabilities will NOT balance — figures are indicative, derived from receivable/payable, stock and cash/bank ledgers only. Audit against Tally before use.',
    ],
  };
}

export function listVouchers(whs, { classes, range, dim, value, search = '', filters = [], skipParty = null, facts: asked, limit = 1000 }) {
  const facts = factsKind(asked, classes);
  const s = search.trim().toLowerCase();
  const drillIsStock = dim && isStockField(dim);
  const itemMode = drillIsStock || filtersUseStock(filters) || readsSaleLines(classes);
  const nf = normFilters(filters);
  const byVoucher = new Map(); 
  const matchesDrill = (fact, wh) => (!dim || value == null) ? true : normName(fieldValue(dim, fact, wh)) === normName(value);
  const netting = classes && classes.includes('SALES') && classes.includes('CREDIT_NOTE');
  const signedMag = (fact) => {
    const m = fact.mag;
    return (netting && fact.cls === 'CREDIT_NOTE') ? -m : m;
  };

  for (const wh of whs) {
    const from = factsOf(wh, facts);
    const source = itemMode ? from.items : from.vouchers;
    for (const fact of source) {
      if (classes && !classes.includes(fact.cls)) continue;
      if (!inRange(fact.date, range)) continue;
      if (skipParty && skipParty(fact.party)) continue;
      if (!passes(nf, fact, wh)) continue;
      if (!matchesDrill(fact, wh)) continue;
      const party = fact.party || '';
      const no = fact.no || fact.voucherNo || '';
      if (s && !party.toLowerCase().includes(s) && !no.toLowerCase().includes(s)) continue;
      const localVid = itemMode ? fact.voucherId : fact.id;
      const vid = voucherKey(wh, localVid);
      const existing = byVoucher.get(vid);
      if (existing) { existing.amount = round2(existing.amount + signedMag(fact)); continue; }
      if (itemMode) {
        const v = wh.voucherById?.get?.(localVid);
        byVoucher.set(vid, { voucherId: localVid, date: fact.date, voucherNo: no, voucherType: fact.voucherType, cls: v?.clsLabel || fact.clsLabel || '', party, amount: round2(signedMag(fact)), narration: v?.narration || fact.narration || '', firm: fact.firm });
      } else {
        byVoucher.set(vid, { voucherId: localVid, date: fact.date, voucherNo: no, voucherType: fact.type, cls: fact.clsLabel, party, amount: round2(signedMag(fact)), narration: fact.narration, firm: fact.firm });
      }
    }
  }
  const rows = [...byVoucher.values()].sort((a, b) => (a.date < b.date ? 1 : -1));
  return { rows: rows.slice(0, limit), total: { amount: round2(rows.reduce((a, r) => a + r.amount, 0)), count: rows.length }, byKind: totalsByKind(rows) };
}

export function voucherDetail(wh, voucherId, filters = []) {
  const v = wh.voucherById.get(Number(voucherId));
  if (!v) return null;
  const nf = normFilters(filters);
  const items = wh.items.filter((i) => i.voucherId === v.id && passes(nf, i, wh))
    .map((i) => ({ name: i.name, group: i.group, qty: round2(i.qty), unit: i.unit, rate: round2(i.rate), amount: round2(i.signed) }));
  const ledgerEntries = wh.ledgerEntries.filter((e) => e.voucherId === v.id)
    .map((e) => ({ ledger: e.ledger, amount: round2(e.amount), type: e.amount < 0 ? 'Dr' : 'Cr' }));
  const filteredAmount = items.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
  return {
    voucher: { no: v.no, type: v.type, cls: v.clsLabel, date: v.date, party: v.party, amount: filteredAmount || round2(v.signed), mag: v.mag, narration: v.narration, ref: v.ref, firm: v.firm },
    items, ledgerEntries, filteredByReport: filters.length > 0,
    ...(filters.length ? {} : { bill: billBreakup(wh, v) }),
  };
}

export { CLASS_LABELS };
