import { resolveWarehouses, todayShop } from './warehouseRuntime.mjs';
import { inRange } from './reports.mjs';
import { normName } from './util.mjs';
import * as Store from './schemeStore.mjs';
import * as Iam from './iamDirectory.mjs';

function matchesProduct(scheme, item) {
  if (scheme.product_filter_type === 'stockGroup') {
    return normName(item.parentStockGroup) === normName(scheme.product_filter_value)
      || normName(item.directStockGroup) === normName(scheme.product_filter_value)
      || normName(item.rootStockGroup) === normName(scheme.product_filter_value);
  }
  return normName(item.name) === normName(scheme.product_filter_value);
}

function matchesSalesman(scheme, salesman) {
  if (!scheme.applicable_salesman) return true;
  let list = [];
  try { list = JSON.parse(scheme.applicable_salesman) || []; } catch { list = []; }
  if (!list.length) return true;
  return list.some((s) => normName(s) === normName(salesman || ''));
}

export function syncSchemeItems(schemeId) {
  const scheme = Store.getScheme(schemeId);
  if (!scheme) return { ok: false, error: 'scheme not found' };
  const whs = resolveWarehouses(scheme.firm);
  let created = 0, refreshed = 0;
  for (const wh of whs) {
    for (const it of wh.items) {
      if (it.cls !== 'SALES') continue;
      if (!inRange(it.date, { from: scheme.start_date, to: scheme.end_date })) continue;
      if (!matchesProduct(scheme, it)) continue;
      const salesman = wh.ledgerGroupOf(it.party)?.salesmen || null;
      if (!matchesSalesman(scheme, salesman)) continue;
      const { created: wasCreated } = Store.upsertSchemeItemFromSale(schemeId, {
        externalKey: it.externalKey, firm: it.firm, voucherNo: it.voucherNo, date: it.date,
        itemName: it.name, party: it.party, salesman, qty: it.qty, amount: it.mag,
      });
      if (wasCreated) created++; else refreshed++;
    }
  }
  if (created) Store.audit({ firm: scheme.firm, action: `Scheme sync: ${created} new item(s) detected`, entity: 'scheme', entityId: schemeId });
  return { ok: true, created, refreshed };
}

export function syncActiveSchemes({ booksReady = () => true } = {}) {
  let synced = 0;
  for (const s of Store.listSchemes({ status: 'Active' })) {
    if (!booksReady(s.firm)) continue;
    try { syncSchemeItems(s.id); synced++; } catch (e) { if (e?.code !== 'BOOKS_LOADING') console.warn(`  Scheme ${s.id} sales check: ${e?.message || e}`); }
  }
  return { synced };
}

export function computeStatus(item) {
  if (item.rejected) return 'Rejected';
  if (item.returned) return 'Returned';
  if (item.salesman_received === 0) return 'Disputed';
  if (!item.accountant_approved) return 'Billed';
  if (!item.accountant_dispatched) return 'Billed but not sent';
  if (item.salesman_received == null) return 'Pending Salesman Verification';
  if (item.salesman_received === 1) return 'Fully Verified';
  return 'Unverified';
}

function recompute(id, author) {
  const item = Store.getSchemeItem(id);
  const status = computeStatus(item);
  if (status !== item.status) Store.updateSchemeItemFields(id, { status });
  return Store.getSchemeItem(id);
}

export function accountantVerify(id, { approved, dispatched, qtyConfirmed, author } = {}) {
  const cur = Store.getSchemeItem(id);
  if (!cur) return { ok: false, error: 'item not found' };
  Store.updateSchemeItemFields(id, {
    accountant_approved: approved ? 1 : 0,
    accountant_dispatched: dispatched ? 1 : 0,
    accountant_qty_confirmed: qtyConfirmed != null ? qtyConfirmed : cur.qty,
    accountant_verified_by: author || null,
    accountant_verified_at: new Date().toISOString(),
  });
  const next = recompute(id, author);
  Store.audit({ firm: cur.firm, action: `Accountant verified (${next.status})`, entity: 'scheme_item', entityId: id, author });
  return { ok: true, item: next };
}

export function salesmanVerify(id, { received, explained, accepted, followupDone, disputeReason, author } = {}) {
  const cur = Store.getSchemeItem(id);
  if (!cur) return { ok: false, error: 'item not found' };
  Store.updateSchemeItemFields(id, {
    salesman_received: received === true ? 1 : received === false ? 0 : null,
    salesman_explained: explained ? 1 : 0,
    salesman_accepted: accepted ? 1 : 0,
    salesman_followup_done: followupDone ? 1 : 0,
    salesman_verified_by: author || null,
    salesman_verified_at: new Date().toISOString(),
    dispute_reason: received === false ? (disputeReason || 'Retailer did not receive product') : null,
  });
  const next = recompute(id, author);
  Store.audit({ firm: cur.firm, action: `Salesman verified (${next.status})`, entity: 'scheme_item', entityId: id, author });
  if (next.status === 'Disputed') {
    try {
      Iam.notify({ roleTarget: 'Admin', firm: cur.firm, title: 'Scheme item disputed', message: `${author || cur.salesman || '?'}: ${cur.item_name} @ ${cur.retailer_ledger_name} — ${next.dispute_reason || 'not received'}`, module: 'Scheme', entityType: 'scheme_item', entityId: id, priority: 'High' });
    } catch {  }
  }
  return { ok: true, item: next };
}

export function markReturned(id, { reason, author } = {}) {
  const cur = Store.getSchemeItem(id);
  if (!cur) return { ok: false, error: 'item not found' };
  Store.updateSchemeItemFields(id, { returned: 1, returned_reason: reason || null });
  const next = recompute(id, author);
  Store.audit({ firm: cur.firm, action: 'Marked Returned', entity: 'scheme_item', entityId: id, note: reason, author });
  return { ok: true, item: next };
}
export function markRejected(id, { reason, author } = {}) {
  const cur = Store.getSchemeItem(id);
  if (!cur) return { ok: false, error: 'item not found' };
  Store.updateSchemeItemFields(id, { rejected: 1, rejected_reason: reason || null });
  const next = recompute(id, author);
  Store.audit({ firm: cur.firm, action: 'Marked Rejected', entity: 'scheme_item', entityId: id, note: reason, author });
  return { ok: true, item: next };
}

export function getSchemeProgress(schemeId, { refresh = false } = {}) {
  const scheme = Store.getScheme(schemeId);
  if (!scheme) return null;
  if (refresh) syncSchemeItems(schemeId);
  const items = Store.listSchemeItems({ schemeId });
  const bySalesman = new Map();
  for (const it of items) {
    const k = it.salesman || '(Unassigned)';
    let a = bySalesman.get(k);
    if (!a) { a = { salesman: k, qtySold: 0, amount: 0, itemCount: 0, fullyVerified: 0, disputed: 0 }; bySalesman.set(k, a); }
    a.qtySold += it.qty; a.amount += it.amount; a.itemCount++;
    if (it.status === 'Fully Verified') a.fullyVerified++;
    if (it.status === 'Disputed') a.disputed++;
  }
  let ranks = [];
  try { ranks = JSON.parse(scheme.rank_multiplier || '[]'); } catch { ranks = []; }
  const rows = [...bySalesman.values()].sort((a, b) => b.qtySold - a.qtySold).map((a, idx) => {
    const rank = idx + 1;
    const completionPct = scheme.quantity_target > 0 ? Math.min(100, Math.round((a.qtySold / scheme.quantity_target) * 1000) / 10) : 0;
    const multiplier = (ranks.find((r) => r.rank === rank) || {}).multiplier ?? 1;
    const incentiveEarned = Math.round(scheme.incentive_amount * (completionPct / 100) * multiplier * 100) / 100;
    return { ...a, rank, completionPct, multiplier, incentiveEarned, qtyRemaining: Math.max(0, scheme.quantity_target - a.qtySold) };
  });
  const totalQty = rows.reduce((s, r) => s + r.qtySold, 0);
  const overallCompletionPct = scheme.quantity_target > 0 ? Math.min(100, Math.round((totalQty / scheme.quantity_target) * 1000) / 10) : 0;
  const daysLeft = Math.ceil((new Date(`${scheme.end_date.slice(0, 4)}-${scheme.end_date.slice(4, 6)}-${scheme.end_date.slice(6, 8)}`) - new Date()) / 86400000);
  let derivedStatus = scheme.status;
  if (scheme.status === 'Active') {
    if (overallCompletionPct >= 100) derivedStatus = 'Completed';
    else if (daysLeft < 0) derivedStatus = 'Failed';
  }
  return { scheme: { ...scheme, derivedStatus, daysLeft, overallCompletionPct, totalQty }, bySalesman: rows, itemCount: items.length };
}

export function getSchemeOverview({ firm } = {}) {
  const schemes = Store.listSchemes({ firm });
  const rows = schemes.map((s) => {
    const p = getSchemeProgress(s.id);
    return { id: s.id, name: s.name, firm: s.firm, startDate: s.start_date, endDate: s.end_date, status: p.scheme.derivedStatus,
      daysLeft: p.scheme.daysLeft, overallCompletionPct: p.scheme.overallCompletionPct, itemCount: p.itemCount,
      disputedCount: p.bySalesman.reduce((sum, r) => sum + r.disputed, 0),
      pendingVerification: Store.listSchemeItems({ schemeId: s.id, status: 'Pending Salesman Verification' }).length };
  });
  return {
    cards: {
      activeSchemes: rows.filter((r) => r.status === 'Active').length,
      completedSchemes: rows.filter((r) => r.status === 'Completed').length,
      failedSchemes: rows.filter((r) => r.status === 'Failed').length,
      totalDisputed: rows.reduce((s, r) => s + r.disputedCount, 0),
      totalPendingVerification: rows.reduce((s, r) => s + r.pendingVerification, 0),
    },
    schemes: rows,
  };
}

export function getRetailerSchemeHistory({ firm, retailer }) {
  if (!retailer) return { rows: [] };
  const items = Store.listSchemeItems({ firm, retailer });
  const schemeNames = new Map();
  const nameFor = (schemeId) => {
    if (!schemeNames.has(schemeId)) { const s = Store.getScheme(schemeId); schemeNames.set(schemeId, s?.name || `Scheme #${schemeId}`); }
    return schemeNames.get(schemeId);
  };
  const rows = items
    .map((it) => ({
      id: it.id, schemeId: it.scheme_id, schemeName: nameFor(it.scheme_id), itemName: it.item_name,
      voucherNo: it.voucher_no, voucherDate: it.voucher_date, qty: it.qty, amount: it.amount,
      status: computeStatus(it), accountantApproved: !!it.accountant_approved, dispatched: !!it.accountant_dispatched,
      salesmanReceived: it.salesman_received == null ? null : !!it.salesman_received,
      disputeReason: it.dispute_reason || null,
    }))
    .sort((a, b) => (b.voucherDate || '').localeCompare(a.voucherDate || ''));
  return { rows };
}

export function getSchemeReports(schemeId) {
  const progress = getSchemeProgress(schemeId);
  if (!progress) return null;
  const items = Store.listSchemeItems({ schemeId });
  const byStatus = (status) => items.filter((i) => i.status === status);
  const byProduct = new Map();
  for (const it of items) {
    let p = byProduct.get(it.item_name);
    if (!p) { p = { product: it.item_name, qty: 0, amount: 0, items: 0 }; byProduct.set(it.item_name, p); }
    p.qty += it.qty; p.amount += it.amount; p.items++;
  }
  const byRetailer = new Map();
  for (const it of items) {
    const shop = todayShop(it.firm, it.retailer_ledger_name);
    let r = byRetailer.get(shop);
    if (!r) { r = { retailer: shop, qty: 0, amount: 0, items: 0 }; byRetailer.set(shop, r); }
    r.qty += it.qty; r.amount += it.amount; r.items++;
  }
  return {
    scheme: progress.scheme,
    liveProgress: progress.bySalesman,
    rankWise: [...progress.bySalesman].sort((a, b) => a.rank - b.rank),
    incentivePayable: progress.bySalesman.map((r) => ({ salesman: r.salesman, rank: r.rank, incentiveEarned: r.incentiveEarned })),
    ratioCondition: { text: progress.scheme.ratio_condition, overallCompletionPct: progress.scheme.overallCompletionPct },
    salesmanWise: progress.bySalesman,
    productWise: [...byProduct.values()].sort((a, b) => b.qty - a.qty),
    retailerWiseAdoption: [...byRetailer.values()].sort((a, b) => b.qty - a.qty),
    billedNotVerified: byStatus('Billed'),
    accountantVerifiedSalesmanPending: byStatus('Pending Salesman Verification'),
    fullyVerified: byStatus('Fully Verified'),
    disputed: byStatus('Disputed'),
    returned: items.filter((i) => i.returned),
    billedButNotSent: byStatus('Billed but not sent'),
    schemeLeakage: items.filter((i) => i.status === 'Disputed' || i.status === 'Returned' || i.status === 'Rejected'),
  };
}
