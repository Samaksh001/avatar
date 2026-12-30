import { periodBooks, resolveWarehouses, todayShop } from './warehouseRuntime.mjs';
import { groupedReport, inRange } from './reports.mjs';
import { ownFirmTest } from './ownParties.mjs';
import { collectionLines } from './collections.mjs';
import { countsAsSale, isSaleLine, saleValue } from './salesValue.mjs';
import { getCityIntelligence, getGeoResolvedRetailers, getCityBrandSales, ledgerLocationIndex } from './geoMarket/engine.mjs';
const salesmanProfileIndex = () => Iam.salesmanProfileIndex();
import { indiaYmdOf, isAvatarRootGroup, normName, round2 } from './util.mjs';
import { realYmd } from './realDate.mjs';
import { appOrderNumber, packedQtyOf } from './dispatchProgress.mjs';
import * as Iam from './iamDirectory.mjs';
import * as Store from './salesTargetsStore.mjs';
import * as OrderStore from './orderManagementStore.mjs';
import * as DispatchStore from './dispatchShortageStore.mjs';
import * as Events from './salesTargetEvents.mjs';

function pendingAppOrdersAmount(scopeType, scopeValue, range, firm) {
  if (scopeType !== 'salesman') return 0;
  const rows = OrderStore.listOrders(firm && firm !== '__combined__' ? { firm } : {});
  return round2(rows
    .filter((r) => normName(r.salesman || '') === normName(scopeValue)
      && !['Cancelled', 'Rejected'].includes(r.status)
      && r.order_date >= range.from && r.order_date <= range.to)
    .reduce((sum, r) => sum + Number(r.total_amount || 0), 0));
}

export function tallyOrdersAmount(whs, scopeType, scopeValue, range) {
  if (scopeType !== 'salesman') return 0;
  let sum = 0;
  for (const wh of whs) {
    for (const o of wh.salesOrders || []) {
      if (!o.date || o.date < range.from || o.date > range.to) continue;
      if (/Avatar source order:/i.test(o.narration || '')) continue;
      if (normName(wh.ledgerGroupOf(o.party).salesmen || '') !== normName(scopeValue)) continue;
      sum += Number(o.amount) || 0;
    }
  }
  return round2(sum);
}

function townsOf(wh) {
  const towns = new Map();
  if (wh.isPeriodView) {
    const idx = ledgerLocationIndex(wh);
    for (const l of wh.ledgersArr) if (l.isCustomer) towns.set(normName(l.name), idx.get(normName(l.name))?.city || '');
  } else for (const r of getGeoResolvedRetailers([wh]).rows) towns.set(normName(r.retailer), r.overrideCity || r.city);
  return towns;
}

function collectionByCity(whs, range) {
  const byCity = new Map();
  const towns = new Map(whs.map((wh) => [wh, townsOf(wh)]));
  for (const r of receiptLines(whs, range, () => true)) {
    const city = towns.get(r.wh).get(normName(r.shop.name));
    if (city) byCity.set(city, (byCity.get(city) || 0) + r.amount);
  }
  return byCity;
}

const shopOf = (wh, party) => wh.ledgers.get(normName(party));
const ofSalesman = (wh, party, want) => normName(shopOf(wh, party)?.salesmen || '') === want;
export function salesmanBillSales(whs, salesmanName, range) { return salesmanLineSales(whs, salesmanName, range, () => true); }
export function salesmanLineSales(whs, salesmanName, range, counts) {
  const want = normName(salesmanName); let total = 0; const isOwnFirm = ownFirmTest();
  for (const wh of whs) for (const it of wh.items) {
    if (!isSaleLine(it) || !inRange(it.date, range) || !ofSalesman(wh, it.party, want) || !counts(it) || !countsAsSale(it, isOwnFirm)) continue;
    total += saleValue(it);
  }
  return round2(total);
}
function receiptLines(whs, range, keep) {
  return collectionLines(whs, range).filter((r) => keep(r.wh, r, r.shop));
}
export function allSalesmanFigures(whs, range) {
  const out = new Map();
  const row = (name) => { const key = normName(name); let r = out.get(key); if (!r) { r = { name, total: 0, avatar: 0, collection: 0 }; out.set(key, r); } return r; };
  const isOwnFirm = ownFirmTest();
  for (const wh of whs) {
    for (const it of wh.items) {
      if (!isSaleLine(it) || !inRange(it.date, range) || !countsAsSale(it, isOwnFirm)) continue;
      const sm = shopOf(wh, it.party)?.salesmen; if (!sm) continue;
      const amt = saleValue(it);
      row(sm).total += amt;
      if (isAvatarRootGroup(it.rootStockGroup)) row(sm).avatar += amt;
    }
  }
  for (const r of receiptLines(whs, range, () => true)) if (r.shop.salesmen) row(r.shop.salesmen).collection += r.amount;
  return out;
}
function salesmanCollection(whs, salesmanName, range) {
  const want = normName(salesmanName);
  return round2(receiptLines(whs, range, (wh, e, shop) => normName(shop.salesmen || '') === want).reduce((a, r) => a + r.amount, 0));
}

const STAGE_STATUSES = {
  order_created: null, 
  approved: ['Approved', 'Partially Approved', 'Sent to Dispatch'],
  dispatched: ['Sent to Dispatch'],
};
function ordersForStage(firm, countStage, range) {
  const rows = OrderStore.listOrders({ firm });
  const allowedStatuses = STAGE_STATUSES[countStage];
  return rows.filter((r) => {
    if (['Cancelled', 'Rejected'].includes(r.status)) return false;
    if (allowedStatuses && !allowedStatuses.includes(r.status)) return false;
    return r.order_date >= range.from && r.order_date <= range.to;
  });
}
const ymdOfIso = (iso) => (iso ? indiaYmdOf(iso) : '');
function packingCompletedAmount(target, range) {
  const dispatches = DispatchStore.listDispatches(target.firm)
    .filter((d) => d.packed_at && packedQtyOf(d) > 0 && ymdOfIso(d.packed_at) >= range.from && ymdOfIso(d.packed_at) <= range.to);
  if (!dispatches.length) return { rows: [] };
  const orders = OrderStore.listOrders({ firm: target.firm });
  const orderByNumber = new Map(orders.map((o) => [`${o.firm}::${o.order_number}`, o]));
  const rows = [];
  for (const d of dispatches) {
    const order = orderByNumber.get(`${d.firm}::${appOrderNumber(d.order_number) || d.order_number}`);
    if (!order || ['Cancelled', 'Rejected'].includes(order.status)) continue;
    const packedQty = packedQtyOf(d);
    const share = d.total_qty > 0 ? Math.min(1, packedQty / d.total_qty) : 1;
    rows.push({ order, dispatch: d, packedQty, amount: round2(Number(order.total_amount || 0) * share) });
  }
  return { rows };
}
function creditNoteDeductionRows(target, range) {
  const whs = resolveWarehouses(target.firm || '__combined__');
  const inScope = (party, wh) => (target.scope_type === 'salesman'
    ? normName(wh.ledgers.get(normName(party))?.salesmen || '') === normName(target.scope_value)
    : (() => {
      const cityOfRetailer = new Map();
      for (const w of whs) for (const r of getGeoResolvedRetailers([w]).rows) cityOfRetailer.set(normName(r.retailer), r.overrideCity || r.city);
      return normName(cityOfRetailer.get(normName(party)) || '') === normName(target.scope_value);
    })());
  const rows = [];
  for (const wh of whs) {
    for (const v of wh.vouchers) {
      if (v.cls !== 'CREDIT_NOTE' || !inRange(v.date, range)) continue;
      if (!inScope(v.party, wh)) continue;
      rows.push({ voucherNumber: v.no, party: v.party, date: v.date, amount: round2(v.mag) });
    }
  }
  return rows;
}
function creditNoteDeduction(target, range) {
  return round2(creditNoteDeductionRows(target, range).reduce((a, r) => a + r.amount, 0));
}
function computeAppNativeActual(target, range) {
  if (target.metric !== 'total_sales') return null;
  let gross;
  if (target.count_stage === 'packing_completed') {
    const { rows } = packingCompletedAmount(target, range);
    const scoped = target.scope_type === 'salesman'
      ? rows.filter((r) => normName(r.order.salesman || '') === normName(target.scope_value))
      : (() => {
        const whs = resolveWarehouses(target.firm || '__combined__');
        const cityOfRetailer = new Map();
        for (const wh of whs) for (const r of getGeoResolvedRetailers([wh]).rows) cityOfRetailer.set(normName(r.retailer), r.overrideCity || r.city);
        return rows.filter((r) => normName(cityOfRetailer.get(normName(todayShop(r.order.firm, r.order.retailer_ledger_name))) || '') === normName(target.scope_value));
      })();
    gross = round2(scoped.reduce((a, r) => a + r.amount, 0));
  } else {
    const orders = ordersForStage(target.firm, target.count_stage, range);
    if (target.scope_type === 'salesman') {
      gross = round2(orders.filter((o) => normName(o.salesman || '') === normName(target.scope_value)).reduce((a, o) => a + Number(o.total_amount || 0), 0));
    } else {
      const whs = resolveWarehouses(target.firm || '__combined__');
      const cityOfRetailer = new Map();
      for (const wh of whs) for (const r of getGeoResolvedRetailers([wh]).rows) cityOfRetailer.set(normName(r.retailer), r.overrideCity || r.city);
      gross = round2(orders.filter((o) => normName(cityOfRetailer.get(normName(todayShop(o.firm, o.retailer_ledger_name))) || '') === normName(target.scope_value)).reduce((a, o) => a + Number(o.total_amount || 0), 0));
    }
  }
  return round2(gross - creditNoteDeduction(target, range));
}

export function computeActual(whs, target) {
  const range = { from: target.period_start, to: target.period_end };
  if (target.count_stage && target.count_stage !== 'tally_sales') {
    const appNative = computeAppNativeActual(target, range);
    if (appNative != null) return appNative;
  }
  const brand = Store.brandOfMetric(target.metric);
  if (brand) {
    if (target.scope_type === 'salesman') return salesmanLineSales(whs, target.scope_value, range, (it) => normName(it.rootStockGroup || '') === normName(brand));
    const byCity = getCityBrandSales(whs, { range, brand });
    for (const [city, amount] of byCity) if (normName(city) === normName(target.scope_value)) return round2(amount);
    return 0;
  }
  if (target.scope_type === 'salesman') {
    if (target.metric === 'collection') return round2(salesmanCollection(whs, target.scope_value, range));
    if (target.metric === 'avatar_sales') return salesmanLineSales(whs, target.scope_value, range, (it) => isAvatarRootGroup(it.rootStockGroup));
    return salesmanBillSales(whs, target.scope_value, range);
  }
  if (target.metric === 'collection') {
    const byCity = collectionByCity(whs, range);
    for (const [city, amount] of byCity) if (normName(city) === normName(target.scope_value)) return round2(amount);
    return 0;
  }
  const { rows } = getCityIntelligence(whs, { range });
  const row = rows.find((r) => normName(r.market) === normName(target.scope_value));
  if (!row) return 0;
  return target.metric === 'avatar_sales' ? round2(row.avatarSales) : round2(row.avatarSales + row.wholesaleSales);
}

export function getTargetDrilldown(id) {
  const target = Store.getTarget(id);
  if (!target) return { ok: false, error: 'target not found' };
  const range = { from: target.period_start, to: target.period_end };
  const appStage = target.count_stage && target.count_stage !== 'tally_sales' && target.metric === 'total_sales';
  const whs = appStage ? resolveWarehouses(target.firm || '__combined__') : periodBooks(target.firm || '__combined__');
  const cityOfRetailer = new Map();
  for (const wh of whs) for (const [shop, city] of townsOf(wh)) if (!wh.isPeriodView || !cityOfRetailer.has(shop)) cityOfRetailer.set(shop, city);
  const inScope = (partyOrRetailer, wh) => {
    if (target.scope_type === 'salesman') {
      return wh ? normName(wh.ledgers.get(normName(partyOrRetailer))?.salesmen || '') === normName(target.scope_value) : false;
    }
    return normName(cityOfRetailer.get(normName(partyOrRetailer)) || '') === normName(target.scope_value);
  };

  if (appStage) {
    const deductions = creditNoteDeductionRows(target, range);
    const deductionAmount = round2(deductions.reduce((a, r) => a + r.amount, 0));
    const orderInScope = (o) => (target.scope_type === 'salesman'
      ? normName(o.salesman || '') === normName(target.scope_value)
      : normName(cityOfRetailer.get(normName(todayShop(o.firm, o.retailer_ledger_name))) || '') === normName(target.scope_value));
    let rows;
    if (target.count_stage === 'packing_completed') {
      const { rows: packed } = packingCompletedAmount(target, range);
      rows = packed
        .filter((r) => orderInScope(r.order))
        .map((r) => ({
          orderNumber: r.order.order_number, retailer: r.order.retailer_ledger_name,
          city: cityOfRetailer.get(normName(todayShop(r.order.firm, r.order.retailer_ledger_name))) || null,
          date: ymdOfIso(r.dispatch.packed_at), amount: r.amount, status: r.order.status,
          packedQty: r.packedQty, totalQty: r.dispatch.total_qty,
        }));
    } else {
      const orders = ordersForStage(target.firm, target.count_stage, range).filter(orderInScope);
      rows = orders.map((o) => ({ orderNumber: o.order_number, retailer: o.retailer_ledger_name, city: cityOfRetailer.get(normName(todayShop(o.firm, o.retailer_ledger_name))) || null, date: o.order_date, amount: round2(o.total_amount || 0), status: o.status }));
    }
    rows.sort((a, b) => b.date.localeCompare(a.date));
    const grossAmount = round2(rows.reduce((a, r) => a + r.amount, 0));
    return {
      ok: true, kind: 'app_orders', rows, deductions,
      grossAmount, deductionAmount, netAmount: round2(grossAmount - deductionAmount),
    };
  }

  const bills = [];
  const brand = Store.brandOfMetric(target.metric);
  const avatarOnly = !brand && target.metric === 'avatar_sales';
  const allLines = !brand && target.metric === 'total_sales';
  const lineCounts = brand
    ? (it) => normName(it.rootStockGroup || '') === normName(brand)
    : avatarOnly ? (it) => isAvatarRootGroup(it.rootStockGroup) : () => true;
  const fromLines = brand || avatarOnly || allLines;
  if (fromLines) {
    const byBill = new Map();
    const isOwnFirm = ownFirmTest();
    for (const wh of whs) {
      for (const it of wh.items) {
        if (!isSaleLine(it) || !inRange(it.date, range) || !countsAsSale(it, isOwnFirm)) continue;
        if (!lineCounts(it) || !inScope(it.party, wh)) continue;
        const key = `${wh.firm}::${it.voucherId}`;
        const b = byBill.get(key) || { voucherNumber: it.voucherNo, party: it.party, city: cityOfRetailer.get(normName(it.party)) || null, date: it.date, amount: 0, type: it.clsLabel };
        b.amount += saleValue(it);
        byBill.set(key, b);
      }
    }
    for (const b of byBill.values()) bills.push({ ...b, amount: round2(b.amount) });
  }
  if (!fromLines && target.metric === 'collection') {
    const byKey = new Map();
    for (const r of receiptLines(whs, range, (wh, r) => inScope(r.party, wh))) {
      const v = r.voucher;
      const key = `${r.wh.firm}::${r.voucherId}::${r.shop.name}`;
      const b = byKey.get(key) || { voucherNumber: v?.no ?? '', party: r.shop.name, city: cityOfRetailer.get(normName(r.shop.name)) || null, date: r.date, amount: 0, type: v?.clsLabel || 'Receipt' };
      b.amount += r.amount; byKey.set(key, b);
    }
    for (const b of byKey.values()) bills.push({ ...b, amount: round2(b.amount) });
  }
  for (const wh of fromLines || target.metric === 'collection' ? [] : whs) {
    const wantClasses = ['SALES', 'CREDIT_NOTE'];
    for (const v of wh.vouchers) {
      if (!wantClasses.includes(v.cls) || !inRange(v.date, range)) continue;
      if (!inScope(v.party, wh)) continue;
      const amount = v.cls === 'CREDIT_NOTE' ? -v.mag : v.mag;
      bills.push({ voucherNumber: v.no, party: v.party, city: cityOfRetailer.get(normName(v.party)) || null, date: v.date, amount: round2(amount), type: v.clsLabel });
    }
  }
  const byParty = new Map(), byCity = new Map();
  for (const b of bills) {
    const p = byParty.get(b.party) || { party: b.party, city: b.city, amount: 0, bills: 0 };
    p.amount += b.amount; p.bills++; byParty.set(b.party, p);
    const cKey = b.city || '(Unknown)';
    const c = byCity.get(cKey) || { city: cKey, amount: 0, bills: 0 };
    c.amount += b.amount; c.bills++; byCity.set(cKey, c);
  }
  return {
    ok: true, kind: 'tally_bills',
    bills: bills.sort((a, b) => b.date.localeCompare(a.date)),
    byParty: [...byParty.values()].map((p) => ({ ...p, amount: round2(p.amount) })).sort((a, b) => b.amount - a.amount),
    byCity: [...byCity.values()].map((c) => ({ ...c, amount: round2(c.amount) })).sort((a, b) => b.amount - a.amount),
  };
}

export function syncTallyLedgerEvents({ firm, range } = {}) {
  const whs = resolveWarehouses(firm || '__combined__');
  let salesRecorded = 0, creditNotesRecorded = 0, skippedNoExternalKey = 0, skippedNoItemLines = 0, alreadyRecorded = 0;
  for (const wh of whs) {
    const itemValue = new Map();
    for (const it of wh.items) {
      if (!isSaleLine(it)) continue;
      if (range && !inRange(it.date, range)) continue;
      itemValue.set(it.voucherId, (itemValue.get(it.voucherId) || 0) + it.mag);
    }
    const cityOfRetailer = new Map();
    for (const r of getGeoResolvedRetailers([wh]).rows) cityOfRetailer.set(normName(r.retailer), r.overrideCity || r.city);
    for (const v of wh.vouchers) {
      if (v.cls !== 'SALES' && v.cls !== 'CREDIT_NOTE') continue;
      if (range && !inRange(v.date, range)) continue;

      if (!v.externalKey) { skippedNoExternalKey++; continue; }
      if (!itemValue.has(v.id)) { skippedNoItemLines++; continue; }
      const amount = round2(itemValue.get(v.id));
      const ledger = wh.ledgers.get(v.partyNorm);
      const salesman = ledger?.salesmen || null;
      const city = cityOfRetailer.get(v.partyNorm) || null;
      const r = v.cls === 'SALES'
        ? Events.recordTallySale({ firm: wh.firm, externalKey: v.externalKey, voucherNumber: v.no, voucherDate: v.date, party: v.party, salesman, city, amount })
        : Events.recordCreditNote({ firm: wh.firm, externalKey: v.externalKey, voucherNumber: v.no, party: v.party, salesman, city, date: v.date, amount });
      if (!r.ok) continue;
      if (r.duplicate) { alreadyRecorded++; continue; }
      if (v.cls === 'SALES') salesRecorded++; else creditNotesRecorded++;
    }
  }
  return { ok: true, salesRecorded, creditNotesRecorded, alreadyRecorded, skippedNoExternalKey, skippedNoItemLines };
}

const STAGE_TO_EVENT_TYPES = {
  order_created: ['order_created', 'order_edited', 'order_cancelled'],
  packing_completed: ['packing_completed'],
  dispatched: ['dispatched'],
  tally_sales: ['tally_sale'],
};

function catchUpTallyLedger(target, range) {
  if ((target.count_stage || 'tally_sales') !== 'tally_sales') return null;
  try { return syncTallyLedgerEvents({ firm: target.firm || '__combined__', range }); }
  catch (e) { return { ok: false, error: String(e?.message || e) }; }
}

function ledgerRuleTotal(target, range) {
  const whs = resolveWarehouses(target.firm || '__combined__');
  if (target.scope_type === 'salesman') {
    const want = normName(target.scope_value); let total = 0;
    for (const wh of whs) for (const it of wh.items) if (isSaleLine(it) && inRange(it.date, range) && ofSalesman(wh, it.party, want)) total += saleValue(it);
    return round2(total);
  }
  const row = getCityIntelligence(whs, { range, ownFirmToo: true }).rows.find((r) => normName(r.market) === normName(target.scope_value));
  return row ? round2(row.avatarSales + row.wholesaleSales) : 0;
}

export function reconcileTargetLedger(id, { author, apply } = {}) {
  const target = Store.getTarget(id);
  if (!target) return { ok: false, error: 'target not found' };
  const eventTypesForStage = STAGE_TO_EVENT_TYPES[target.count_stage || 'tally_sales'];
  if (!eventTypesForStage) return { ok: false, error: `Ledger reconciliation is not available for count stage "${target.count_stage}".` };
  if (target.metric !== 'total_sales') return { ok: false, error: 'Ledger reconciliation currently covers total_sales targets (the only metric app-native stages support today).' };
  const range = { from: target.period_start, to: target.period_end };
  catchUpTallyLedger(target, range);

  const ledger = Events.sumEvents({ firm: target.firm, scopeType: target.scope_type, scopeValue: target.scope_value, periodStart: range.from, periodEnd: range.to, eventTypes: [...eventTypesForStage, 'credit_note', 'manual_reconciliation'] });
  const live = (target.count_stage && target.count_stage !== 'tally_sales')
    ? (computeAppNativeActual(target, range) || 0)
    : ledgerRuleTotal(target, range);
  const diff = round2(live - ledger.net);
  const matches = Math.abs(diff) < 0.005;
  const periodClosed = Events.isPeriodClosed({ firm: target.firm, scopeType: target.scope_type, scopeValue: target.scope_value, periodStart: range.from, periodEnd: range.to });

  if (!apply) {
    return { ok: true, applied: false, ledgerGross: ledger.gross, ledgerDeductions: ledger.deductions, ledgerNet: ledger.net, liveTotal: round2(live), diff, matches, periodClosed, eventCount: ledger.eventCount };
  }
  if (periodClosed) return { ok: false, error: 'This period is closed for this scope. Reopen it first if a correction is genuinely needed (reopening is itself audited).' };
  if (matches) return { ok: true, applied: false, message: 'The ledger already matches the live computation exactly — nothing to apply.', ledgerNet: ledger.net, liveTotal: round2(live), diff: 0 };
  const rec = Events.recordEvent({
    eventType: 'manual_reconciliation', sourceType: 'target_reconciliation', sourceId: `${id}:${range.from}-${range.to}:${Date.now()}`,
    firm: target.firm, salesman: target.scope_type === 'salesman' ? target.scope_value : null, city: target.scope_type === 'city' ? target.scope_value : null,
    eventDate: range.to, amountImpact: diff, direction: 'credit', author,
    reason: `Reconciliation for target #${id}: ledger net (₹${ledger.net}) corrected to match live computation (₹${round2(live)})`,
  });
  return { ok: true, applied: true, diff, event: rec.event, ledgerNetBefore: ledger.net, ledgerNetAfter: round2(ledger.net + diff), liveTotal: round2(live) };
}

export function linkReplacementReference(eventId, { replacementReference, author } = {}) {
  return Events.linkReplacementReference(eventId, { replacementReference, author });
}
export function closeTargetPeriod({ firm, scopeType, scopeValue, periodStart, periodEnd, closedBy, reason }) {
  if (!realYmd(periodStart) || !realYmd(periodEnd)) return { ok: false, error: 'This date is not on the calendar. Pick it again.' };
  return Events.closePeriod({ firm, scopeType, scopeValue, periodStart, periodEnd, closedBy, reason });
}
export function reopenTargetPeriod({ firm, scopeType, scopeValue, periodStart, periodEnd }) {
  return Events.reopenPeriod({ firm, scopeType, scopeValue, periodStart, periodEnd });
}
export function listClosedPeriods(firm) { return { ok: true, rows: Events.listClosedPeriods(firm) }; }

export function getTargetLedgerDrilldown(id, { eventType: eventTypeFilter, dateFrom, dateTo, party, product, city, salesman } = {}) {
  const target = Store.getTarget(id);
  if (!target) return { ok: false, error: 'target not found' };
  const eventTypesForStage = STAGE_TO_EVENT_TYPES[target.count_stage || 'tally_sales'];
  if (!eventTypesForStage) return { ok: false, error: `No ledger exists for count stage "${target.count_stage || 'tally_sales'}".` };
  if (target.metric !== 'total_sales') return { ok: false, unsupported: true, error: 'The ledger record covers Total sales targets only.' };
  const range = { from: target.period_start, to: target.period_end };
  const caughtUp = catchUpTallyLedger(target, range);
  let eventTypes = [...eventTypesForStage, 'credit_note', 'manual_reconciliation'];
  if (eventTypeFilter) eventTypes = eventTypes.filter((t) => t === eventTypeFilter);
  const result = Events.sumEvents({
    firm: target.firm, scopeType: target.scope_type, scopeValue: target.scope_value,
    periodStart: dateFrom || range.from, periodEnd: dateTo || range.to, eventTypes,
  });
  let events = result.events;
  const filtered = !!(party || city || salesman || product);
  if (party) events = events.filter((e) => normName(e.retailer_ledger_name || '').includes(normName(party)));
  if (city) events = events.filter((e) => normName(e.city || '') === normName(city));
  if (salesman) events = events.filter((e) => normName(e.salesman || '') === normName(salesman));
  if (product) events = events.filter((e) => { try { const m = JSON.parse(e.metadata_json || '{}'); return normName(JSON.stringify(m)).includes(normName(product)); } catch { return false; } });
  const gross = filtered ? round2(events.filter((e) => e.amount_impact > 0).reduce((a, e) => a + e.amount_impact, 0)) : result.gross;
  const deductions = filtered ? round2(-events.filter((e) => e.amount_impact < 0).reduce((a, e) => a + e.amount_impact, 0)) : result.deductions;
  const net = round2(gross - deductions);
  return {
    ok: true, gross, deductions, net, eventCount: events.length, events,
    caughtUp: caughtUp ? { salesRecorded: caughtUp.salesRecorded || 0, creditNotesRecorded: caughtUp.creditNotesRecorded || 0, skippedNoExternalKey: caughtUp.skippedNoExternalKey || 0, error: caughtUp.ok === false ? caughtUp.error : undefined } : null,
  };
}

const ymdDate = (ymd) => new Date(Number(ymd.slice(0, 4)), Number(ymd.slice(4, 6)) - 1, Number(ymd.slice(6, 8)));
function localTodayYmd() {
  const d = new Date(Date.now() + 330 * 60_000); 
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
}
export function expectedPctByToday(periodStart, periodEnd, today = localTodayYmd()) {
  if (!/^\d{8}$/.test(String(periodStart)) || !/^\d{8}$/.test(String(periodEnd))) return 100;
  if (today < periodStart) return 0;
  if (today >= periodEnd) return 100;
  const totalDays = Math.round((ymdDate(periodEnd) - ymdDate(periodStart)) / 864e5) + 1;
  const daysGone = Math.round((ymdDate(today) - ymdDate(periodStart)) / 864e5) + 1;
  return round2(Math.min(100, (daysGone / totalDays) * 100));
}

export function statusOf(pct, expected = 100, ended = false) {
  if (pct >= 100) return 'Achieved';
  if (ended) return 'Missed';
  if (!(expected > 0)) return 'Not started';
  const pace = pct / expected;
  if (pace >= 0.95) return 'On Track';
  if (pace >= 0.75) return 'Behind';
  return 'At Risk';
}

const scopeFields = (t) => ({ firm: t.firm, salesman: t.scope_type === 'salesman' ? t.scope_value : undefined });
export function targetScopeRow(id) { const t = Store.getTarget(id); return t ? scopeFields(t) : null; }

export function listWithProgress({ firm, scopeType, metric } = {}) {
  // Each target counts only its own company, also when all companies are shown together.
  const books = new Map();
  const booksOf = (own) => {
    const key = own || '__combined__';
    if (!books.has(key)) {
      try { books.set(key, { whs: periodBooks(key), current: resolveWarehouses(key) }); }
      catch (e) { if (e?.code !== 'UNKNOWN_COMPANY') throw e; books.set(key, { whs: [], current: [] }); }
    }
    return books.get(key);
  };
  const targets = Store.listTargets({ firm, scopeType, metric });
  const rows = targets.map((t) => {
    const range = { from: t.period_start, to: t.period_end };
    const { whs, current } = booksOf(t.firm);
    const actual = computeActual(whs, t);
    const pct = t.target_amount > 0 ? round2((actual / t.target_amount) * 100) : 0;
    const today = localTodayYmd();
    const expectedPct = expectedPctByToday(t.period_start, t.period_end, today);
    return {
      id: t.id, firm: t.firm, scopeType: t.scope_type, scopeValue: t.scope_value, metric: t.metric,
      periodStart: t.period_start, periodEnd: t.period_end, targetAmount: t.target_amount, countStage: t.count_stage || 'tally_sales', note: t.note,
      setBy: t.set_by, createdAt: t.created_at, updatedAt: t.updated_at,
      actual, remaining: round2(Math.max(0, t.target_amount - actual)), pct,
      expectedPct, expectedByToday: round2((t.target_amount * expectedPct) / 100),
      brand: Store.brandOfMetric(t.metric),
      status: statusOf(pct, expectedPct, today > t.period_end),
      salesman: scopeFields(t).salesman,
      pendingAppOrders: pendingAppOrdersAmount(t.scope_type, t.scope_value, range, t.firm),
      tallyOrders: tallyOrdersAmount(current, t.scope_type, t.scope_value, range),
    };
  });
  return { rows };
}

export function listSalesmen(firm) { return [...new Set(resolveWarehouses(firm || '__combined__').flatMap((warehouse) => warehouse.ledgersArr.filter((ledger) => ledger.isCustomer && ledger.salesmen).map((ledger) => ledger.salesmen)))].sort(); }
export function listSalesmanPeople(firm, groups = listSalesmen(firm)) {
  const known = new Map(groups.map((g) => [normName(g), g]));
  const profiles = new Map(Iam.listSalesmanProfiles().map((p) => [p.userId, p]));
  const out = [];
  for (const u of Iam.listUsers()) {
    if (!u.active || !['Salesman', 'Senior Salesman'].includes(u.role)) continue;
    const linked = profiles.get(u.id)?.linkedLedgerGroup || null;
    const group = linked ? (known.get(normName(linked)) || linked) : null;
    out.push({ userId: u.id, name: u.name, role: u.role, group, inFirm: !!(group && known.has(normName(group))) });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
export function listBrands(firm) {
  const whs = resolveWarehouses(firm || '__combined__');
  const to = localTodayYmd();
  const from = String(Number(to.slice(0, 4)) - 1) + to.slice(4);
  const rep = groupedReport(whs, { classes: ['SALES'], groupBy: 'rootStockGroup', range: { from, to }, compareWith: 'none' });
  return (rep.rows || []).filter((r) => r.amount > 0 && r.name && r.name !== '(Ungrouped)').sort((x, y) => y.amount - x.amount).map((r) => r.name);
}
export function listCities(firm) {
  const whs = resolveWarehouses(firm || '__combined__');
  const { rows } = getCityIntelligence(whs, { ownFirmToo: true });
  return [...new Set(rows.map((r) => r.market).filter(Boolean))].sort();
}

const namesInBooks = (firm, scopeType) => (scopeType === 'salesman' ? listSalesmen(firm).concat(listSalesmanPeople(firm).map((p) => p.group).filter(Boolean)) : scopeType === 'city' ? listCities(firm) : []);
/** The name as the books write it, so "DAUSA" and "Dausa" are one target and not two. */
const bookName = (firm, scopeType, scopeValue) => {
  try { return namesInBooks(firm, scopeType).find((n) => normName(n) === normName(String(scopeValue || ''))) || scopeValue; }
  catch { return scopeValue; } // the company is no longer in the books: the name stays as it was typed
};
/** A target must be for one company, and for a salesman or a town that is in its books. */
export function targetNameProblem({ firm, scopeType, scopeValue }) {
  if (typeof firm !== 'string' || !firm.trim() || firm === '__combined__') return 'Pick the company this target is for.';
  const want = normName(String(scopeValue || '').trim());
  if (!want) return null;
  const names = namesInBooks(firm, scopeType);
  if (!names.length || names.some((n) => normName(n) === want)) return null;
  return scopeType === 'salesman' ? `There is no salesman "${String(scopeValue).slice(0, 80)}" in the books. Pick one from the list.` : `There is no shop in "${String(scopeValue).slice(0, 80)}". Pick a town from the list.`;
}

function notifyOnTarget(target, title) {
  if (target.scope_type !== 'salesman') return; 
  try {
    const userId = salesmanProfileIndex().get(normName(target.scope_value));
    if (userId != null) {
      Iam.notify({
        userId, firm: target.firm, title, module: 'Sales Targets', entityType: 'sales_target', entityId: target.id,
        message: `${Store.brandOfMetric(target.metric) ? `${Store.brandOfMetric(target.metric)} sales` : target.metric.replace('_', ' ')}: ₹${Number(target.target_amount).toLocaleString('en-IN')} by ${target.period_end}`,
        priority: 'Normal',
      });
    }
  } catch {  }
}

export function createTarget(input) {
  const res = Store.createTarget({ ...input, scopeValue: bookName(input.firm, input.scopeType, input.scopeValue) });
  if (res.ok) notifyOnTarget(res.target, 'New sales target set for you');
  return res;
}
/** The same name check for an edit: only when the person or the town is changed, so a target of someone who left can still be corrected. */
export function targetEditProblem(id, patch = {}) {
  const cur = Store.getTarget(id);
  if (!cur) return null;
  const scopeType = patch.scopeType ?? cur.scope_type; const scopeValue = patch.scopeValue ?? cur.scope_value;
  if (scopeType === cur.scope_type && normName(String(scopeValue)) === normName(cur.scope_value)) return null;
  return targetNameProblem({ firm: cur.firm, scopeType, scopeValue });
}
export function updateTarget(id, patch) {
  const cur = Store.getTarget(id);
  const named = cur && patch.scopeValue != null ? { ...patch, scopeValue: bookName(cur.firm, patch.scopeType ?? cur.scope_type, patch.scopeValue) } : patch;
  const res = Store.updateTarget(id, named);
  if (res.ok) notifyOnTarget(res.target, 'Your sales target was updated');
  return res;
}
export function deleteTarget(id, opts) { return Store.deleteTarget(id, opts); }
