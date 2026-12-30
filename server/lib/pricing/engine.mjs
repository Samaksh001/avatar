import { periodBooks, resolveWarehouses, listCompanies } from '../warehouseRuntime.mjs';
import { itemKeyOf, loadProductIntel } from '../marketIntelligence.mjs';
import { round2, normName } from '../util.mjs';
import * as Store from './pricingStore.mjs';
import { getActivePriceForItem } from './activePriceLookup.mjs';
import { matchBatch, getIndexForManualMatch, rememberManualMatch, buildMatchIndex } from './matching.mjs';
import { computeRowEconomics, COST_METHOD_LABELS } from './costEngine.mjs';

const ROW_ROUND2_NUMERIC = ['mrp', 'selling_price', 'dealer_price', 'distributor_price', 'gst_rate', 'freight_pct', 'additional_cost', 'packing_cost', 'handling_cost', 'buffer_pct', 'manual_locked_cost', 'target_margin_pct'];

function piLookup() {
  return loadProductIntel();
}

function lowestCompetitorByItem(competitorRows) {
  const map = new Map();
  for (const c of competitorRows) {
    const cur = map.get(c.item_key);
    if (cur == null || c.competitor_price < cur) map.set(c.item_key, c.competitor_price);
  }
  return map;
}

function enrichRow(row, ctx) {
  const { whs, salesBooks, range, piByKey, statusByKey, lowestCompByItem, decision, dupCodes } = ctx;
  const pi = row.matched_item_key ? piByKey.get(row.matched_item_key) : null;
  const statuses = row.matched_item_key ? (statusByKey.get(row.matched_item_key) || []) : [];
  const withPrivate = {
    ...row, _statuses: statuses, _lowestCompetitorPrice: row.matched_item_key ? (lowestCompByItem.get(row.matched_item_key) ?? null) : null,
    _isDuplicateCode: !!(row.product_code && dupCodes?.has(row.product_code.toUpperCase())),
  };
  const econ = computeRowEconomics(withPrivate, { whs, salesBooks, range });

  return {
    id: row.id, versionId: row.version_id, firm: row.firm,
    productCode: row.product_code, importedName: row.imported_name,
    matchedItemKey: row.matched_item_key, matchedTallyName: row.matched_tally_name, matchedFirm: row.matched_firm,
    matchMethod: row.match_method, matchConfidence: row.match_confidence,
    classification: pi?.classification || (row.matched_item_key ? 'Wholesale' : 'Unknown'), statuses,
    extraColumns: row.extra_json ? JSON.parse(row.extra_json) : {},
    category: row.category, unit: row.unit, hsnCode: row.hsn_code, gstRate: row.gst_rate,
    mrp: row.mrp, sellingPrice: row.selling_price, dealerPrice: row.dealer_price, distributorPrice: row.distributor_price,
    previousSellingPrice: row.previous_selling_price, baseCostImported: row.base_cost_imported,
    priceChangePct: row.previous_selling_price ? round2(((row.selling_price - row.previous_selling_price) / row.previous_selling_price) * 100) : null,
    priceChangeValue: row.previous_selling_price != null ? round2(row.selling_price - row.previous_selling_price) : null,
    remarks: row.remarks, adminRemarks: row.admin_remarks, reviewStatus: row.review_status, reviewReason: row.review_reason,
    freightPct: row.freight_pct, additionalCost: row.additional_cost, packingCost: row.packing_cost, handlingCost: row.handling_cost,
    bufferPct: row.buffer_pct, gstPaid: row.gst_paid, discountPct: row.discount_pct, expenseMode: row.expense_mode, costMethod: row.cost_method, costMethodLabel: COST_METHOD_LABELS[row.cost_method] || row.cost_method,
    manualLockedCost: row.manual_locked_cost, isLocked: !!row.is_locked, targetMarginPct: row.target_margin_pct, roundingRule: row.rounding_rule,
    createdAt: row.created_at, updatedAt: row.updated_at,

    latestPurchaseCost: econ.cost.latestPurchaseCost, latestPurchaseDate: econ.cost.latestPurchaseDate, latestSupplier: econ.cost.latestSupplier,
    previousPurchaseCost: econ.cost.previousPurchaseCost, weightedAvgLast3: econ.cost.weightedAvgLast3, weightedAvgLast5: econ.cost.weightedAvgLast5,
    highestRecentCost: econ.cost.highestRecentCost, purchaseEventCount: econ.cost.purchaseEventCount,
    importedCost: econ.cost.importedCost, tallyCost: econ.cost.latestPurchaseCost, costMismatch: !!econ.review.flags.importedCostMismatch,
    selectedCost: econ.cost.selectedCost, costSource: econ.cost.costSource, costUnknown: econ.cost.costUnknown,
    purchaseHistory: econ.purchaseHistory,

    freightAmount: econ.expenses.freightAmt, bufferAmount: econ.expenses.bufferAmt, landedSubtotal: econ.expenses.subtotal, safeCost: econ.expenses.safeCost,

    marginValue: econ.margins.marginValue, marginPct: econ.margins.marginPct, markupPct: econ.margins.markupPct,
    requiredSellingPrice: econ.margins.requiredSellingPrice, priceChangeNeeded: econ.margins.priceChangeNeeded,
    estimatedProfitPerUnit: econ.margins.estimatedProfitPerUnit, salesQty: econ.sales.salesQty, salesValue: econ.sales.salesValue,
    lastSaleDate: econ.sales.lastSaleDate, estimatedTotalProfit: econ.margins.estimatedTotalProfit,

    suggestedPriceRaw: econ.suggestedPriceRaw, suggestedPrice: econ.suggestedPrice, rlp: econ.rlp,
    newMarginAtSuggested: econ.suggestedPrice != null && econ.expenses.safeCost != null && econ.suggestedPrice > 0
      ? round2(((econ.suggestedPrice - econ.expenses.safeCost) / econ.suggestedPrice) * 100) : null,

    riskFlags: econ.review.flags, reviewReasons: econ.review.reasons, riskScore: econ.review.riskScore, costChangePct: econ.review.costChangePct,
    manualReviewRequired: econ.review.flags.manualReviewRequired,
    pushAllowed: econ.restriction?.pushAllowed ?? null, pushSeverity: econ.restriction?.severity ?? null,

    decision: decision?.decision || row.review_status || 'Draft', decisionNote: decision?.admin_note || null, decidedAt: decision?.decided_at || null,
  };
}

function buildEnrichContext(versionId, firm, range) {
  const whs = resolveWarehouses(firm || '__combined__');
  const { piByKey, statusByKey } = piLookup();
  const competitors = Store.listCompetitors({ firm: firm || '__combined__' });
  const lowestCompByItem = lowestCompetitorByItem(competitors);
  const decisions = versionId ? Store.listDecisions(versionId) : new Map();
  const dupCodes = new Set();
  if (versionId) {
    const counts = new Map();
    for (const r of Store.listRows(versionId)) {
      if (!r.product_code) continue;
      const code = r.product_code.toUpperCase();
      counts.set(code, (counts.get(code) || 0) + 1);
    }
    for (const [code, n] of counts) if (n > 1) dupCodes.add(code);
  }
  return { whs, salesBooks: periodBooks(firm || '__combined__'), range, piByKey, statusByKey, lowestCompByItem, decisions, dupCodes };
}

export function getOverview({ firm }) {
  const versions = Store.listVersions(firm);
  const active = Store.getActiveVersion(firm || '__combined__');
  if (!active) {
    return {
      hasActiveVersion: false, versionCount: versions.length,
      totalProducts: 0, matchedCount: 0, unmatchedCount: 0, reviewCount: 0, lossMakingCount: 0, marginRiskCount: 0,
      lockedCount: 0, totalEstimatedProfit: 0, avgMarginPct: null, versions: versions.slice(0, 5),
    };
  }
  const ctx = buildEnrichContext(active.id, firm, null);
  const rows = Store.listRows(active.id).map((r) => enrichRow(r, { ...ctx, decision: ctx.decisions.get(r.id) }));
  const matched = rows.filter((r) => r.matchedItemKey);
  const totalProfit = rows.reduce((a, r) => a + (r.estimatedTotalProfit || 0), 0);
  const margins = matched.map((r) => r.marginPct).filter((m) => m != null);
  return {
    hasActiveVersion: true, activeVersion: active, versionCount: versions.length,
    totalProducts: rows.length, matchedCount: matched.length, unmatchedCount: rows.length - matched.length,
    reviewCount: rows.filter((r) => r.manualReviewRequired).length,
    lossMakingCount: rows.filter((r) => r.riskFlags.lossMaking).length,
    marginRiskCount: rows.filter((r) => r.riskFlags.marginRisk).length,
    costUnknownCount: rows.filter((r) => r.costUnknown).length,
    lockedCount: rows.filter((r) => r.isLocked).length,
    totalEstimatedProfit: round2(totalProfit),
    avgMarginPct: margins.length ? round2(margins.reduce((a, b) => a + b, 0) / margins.length) : null,
    versions: versions.slice(0, 5),
  };
}


function withPreviousPrice(rows, firm, category) {
  const list = category ? Store.getOrCreatePriceList(firm || '__combined__', category) : Store.getActiveVersion(firm || '__combined__');
  if (!list) return rows;
  const listRows = Store.listRows(list.id);
  const byItemKey = new Map(listRows.filter((r) => r.matched_item_key).map((r) => [r.matched_item_key, r]));
  const byCode = new Map(listRows.filter((r) => r.product_code).map((r) => [r.product_code.toUpperCase(), r]));
  const byName = new Map(listRows.map((r) => [normName(r.imported_name), r]));
  return rows.map((r) => {
    const prior = (r.matchedItemKey && byItemKey.get(r.matchedItemKey))
      || (r.productCode && byCode.get(r.productCode.toUpperCase()))
      || byName.get(normName(r.importedName));
    return prior ? { ...r, previousSellingPrice: prior.selling_price } : r;
  });
}

export function runMatching({ rows, firm, category }) {
  const whs = resolveWarehouses(firm || '__combined__');
  return withPreviousPrice(matchBatch(rows, whs, firm), firm, category);
}

export function manualMatchCandidates({ firm, search }) {
  const whs = resolveWarehouses(firm || '__combined__');
  const idx = getIndexForManualMatch(whs);
  if (!search) return idx.slice(0, 200);
  const q = search.toLowerCase();
  return idx.filter((r) => r.tallyName.toLowerCase().includes(q)).slice(0, 200);
}

export function getCoverageGaps({ firm } = {}) {
  const f = firm || '__combined__';
  const excelNotInTally = [];
  const matchedNames = new Set();
  for (const category of PRICE_LIST_CATEGORIES) {
    const wb = getPriceList({ firm: f, category });
    for (const r of wb.rows) {
      if (r.matchedItemKey) matchedNames.add(normName(r.matchedTallyName || ''));
      else excelNotInTally.push({ rowId: r.id, category, productCode: r.productCode || null, importedName: r.importedName });
    }
  }
  const whs = resolveWarehouses(f);
  const seen = new Set();
  const tallyNotInExcel = [];
  for (const wh of whs) {
    for (const s of wh.stockSummary) {
      if (!(s.closingQty > 0)) continue;
      const n = normName(s.name);
      if (matchedNames.has(n) || seen.has(n)) continue;
      seen.add(n);
      tallyNotInExcel.push({ tallyName: s.name, firm: wh.firm, group: s.group, category: s.category, closingQty: s.closingQty, rate: s.rate });
    }
  }
  tallyNotInExcel.sort((a, b) => (b.closingQty * (b.rate || 0)) - (a.closingQty * (a.rate || 0)));
  return {
    excelNotInTally, tallyNotInExcel,
    cards: { excelNotInTallyCount: excelNotInTally.length, tallyNotInExcelCount: tallyNotInExcel.length },
  };
}

export function saveManualMatch({ rowId, firm, productCode, importedName, matchedItemKey, matchedTallyName, updatedBy }) {
  const remembered = rememberManualMatch({ firm, productCode, importedName, matchedItemKey, matchedTallyName, updatedBy });
  if (!remembered.ok) return remembered;
  if (rowId) {
    const r = Store.applyRowEdit(rowId, {
      matched_item_key: matchedItemKey, matched_tally_name: matchedTallyName, matched_firm: firm,
      match_method: 'manual', match_confidence: 'High',
    }, { changedBy: updatedBy || 'admin', changeType: 'edit' });
    if (r.ok) { const row = Store.getRow(rowId); if (row) Store.refreshVersionCounters(row.version_id); }
    return r;
  }
  return { ok: true };
}

export function listVersions(firm) { return Store.listVersions(firm); }
export function getVersionDetail(id) {
  const version = Store.getVersion(id);
  if (!version) return null;
  return { version, rows: Store.listRows(id) };
}
export function createVersionFromImport({ firm, importedBy, effectiveDate, sourceFilename, rows, changeSummary, skippedRowCount }) {
  const result = Store.createVersion({ firm, importedBy, effectiveDate, sourceFilename, rows, changeSummary, skippedRowCount });
  if (result.ok) persistOriginalColumns(result.versionId, rows);
  return result;
}
function persistOriginalColumns(versionId, rows) {
  const seen = new Map();
  for (const r of rows) {
    for (const colKey of Object.keys(r.extraColumns || {})) {
      if (!seen.has(colKey)) seen.set(colKey, seen.size);
    }
  }
  if (seen.size === 0) return;
  Store.setWorkbookColumns(versionId, [...seen.entries()].map(([colKey, position]) => ({ colKey, label: colKey, source: 'original', dataType: 'text', position })));
}
export function activateVersion(id) { return Store.activateVersion(id); }
export function archiveVersion(id) { return Store.archiveVersion(id); }
export function duplicateVersion(id, opts) {
  const result = Store.duplicateVersion(id, opts);
  if (result.ok) {
    const cols = Store.listWorkbookColumns(id);
    if (cols.length) Store.setWorkbookColumns(result.versionId, cols.map((c) => ({ colKey: c.col_key, label: c.label, source: c.source, dataType: c.data_type, position: c.position, editable: !!c.editable })));
  }
  return result;
}
export function compareVersions(oldId, newId) { return Store.compareVersions(oldId, newId); }

export const PRICE_LIST_CATEGORIES = Store.PRICE_LIST_CATEGORIES;
export function listPriceLists(firm) { return Store.listPriceLists(firm || '__combined__'); }
const listNamed = (category) => { if (!Store.PRICE_LIST_CATEGORIES.includes(category)) throw Object.assign(new Error(`Pick a price list: ${Store.PRICE_LIST_CATEGORIES.join(', ')}.`), { status: 400 }); };
export function getPriceList({ firm, category }) {
  listNamed(category);
  const list = Store.getOrCreatePriceList(firm || '__combined__', category);
  return getWorkbook({ firm, versionId: list.id });
}
export function importIntoPriceList({ firm, category, rows, sourceFilename, importedBy }) {
  listNamed(category);
  const list = Store.getOrCreatePriceList(firm || '__combined__', category);
  const result = Store.upsertPriceListRows({ listId: list.id, rows, sourceFilename, importedBy });
  if (result.ok) persistOriginalColumns(list.id, rows);
  return { ...result, category };
}

export function listWorkbookColumns(versionId) { return Store.listWorkbookColumns(versionId); }
export function addWorkbookColumn({ versionId, label, dataType }) {
  const colKey = `custom:${label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'column'}_${Date.now().toString(36)}`;
  return Store.addWorkbookColumn(versionId, { colKey, label: label.trim(), dataType });
}
export function renameWorkbookColumn({ versionId, colKey, label }) { return Store.renameWorkbookColumn(versionId, colKey, label); }
export function deleteWorkbookColumn({ versionId, colKey }) { return Store.deleteWorkbookColumn(versionId, colKey); }
export function reorderWorkbookColumns({ versionId, orderedColKeys }) { return Store.reorderWorkbookColumns(versionId, orderedColKeys); }

export function addWorkbookRow({ versionId, fields }) {
  const r = Store.addRow(versionId, fields || {});
  if (r.ok) Store.refreshVersionCounters(versionId);
  return r;
}
export function deleteWorkbookRow(rowId) {
  const row = Store.getRow(rowId);
  const r = Store.deleteRow(rowId);
  if (r.ok && row) Store.refreshVersionCounters(row.version_id);
  return r;
}
export function duplicateWorkbookRow(rowId) {
  const row = Store.getRow(rowId);
  const r = Store.duplicateRow(rowId);
  if (r.ok && row) Store.refreshVersionCounters(row.version_id);
  return r;
}

export function bulkApplyExpenses({ rowIds, patch, changedBy }) {
  if (!Array.isArray(rowIds) || rowIds.length === 0) return { ok: false, error: 'rowIds is required' };
  const ALLOWED = ['freight_pct', 'additional_cost', 'packing_cost', 'handling_cost', 'buffer_pct', 'expense_mode', 'cost_method', 'target_margin_pct', 'rounding_rule', 'category'];
  const filtered = Object.fromEntries(Object.entries(patch || {}).filter(([k]) => ALLOWED.includes(k)));
  let count = 0;
  const versionIds = new Set();
  for (const rowId of rowIds) {
    const r = Store.applyRowEdit(rowId, filtered, { changedBy: changedBy || 'admin', changeType: 'edit' });
    if (r.ok) { count++; const row = Store.getRow(rowId); if (row) versionIds.add(row.version_id); }
  }
  for (const vid of versionIds) Store.refreshVersionCounters(vid);
  return { ok: true, count };
}

export function getWorkbook({ firm, versionId, from, to }) {
  const version = versionId ? Store.getVersion(versionId) : Store.getActiveVersion(firm || '__combined__');
  if (!version) return { version: null, rows: [], totals: null };
  const range = from && to ? { from, to } : null;
  const ctx = buildEnrichContext(version.id, firm, range);
  const rows = Store.listRows(version.id).map((r) => enrichRow(r, { ...ctx, decision: ctx.decisions.get(r.id) }));
  const totalProfit = rows.reduce((a, r) => a + (r.estimatedTotalProfit || 0), 0);
  const rowsWithContribution = rows.map((r) => ({ ...r, contributionPct: totalProfit !== 0 && r.estimatedTotalProfit != null ? round2((r.estimatedTotalProfit / totalProfit) * 100) : null }));
  return {
    version, rows: rowsWithContribution,
    totals: {
      totalSellingValue: round2(rows.reduce((a, r) => a + (r.sellingPrice || 0), 0)),
      totalEstimatedProfit: round2(totalProfit),
      totalSalesValue: round2(rows.reduce((a, r) => a + (r.salesValue || 0), 0)),
      avgMarginPct: (() => { const m = rows.map((r) => r.marginPct).filter((x) => x != null); return m.length ? round2(m.reduce((a, b) => a + b, 0) / m.length) : null; })(),
    },
  };
}

export function getPriceForItem({ itemName }) { return getActivePriceForItem(itemName); }

export function saveWorkbookEdits({ edits, changedBy }) {
  const result = Store.bulkApplyRowEdits(edits, { changedBy: changedBy || 'admin' });
  const versionIds = new Set();
  for (const e of edits) { const r = Store.getRow(e.rowId); if (r) versionIds.add(r.version_id); }
  for (const vid of versionIds) Store.refreshVersionCounters(vid);
  return result;
}

export function lockRow(rowId, lockedCost, changedBy) { return Store.lockRow(rowId, lockedCost, changedBy); }
export function unlockRow(rowId, changedBy) { return Store.unlockRow(rowId, changedBy); }
export function listLockedRows(versionId) {
  return Store.listRows(versionId).filter((r) => r.is_locked).map((r) => ({ id: r.id, productCode: r.product_code, importedName: r.imported_name, manualLockedCost: r.manual_locked_cost, updatedAt: r.updated_at }));
}
export function getAuditLog({ versionId, rowId }) { return Store.listAuditLog({ versionId, rowId }); }

export function getCosts({ firm, versionId }) {
  const wb = getWorkbook({ firm, versionId });
  return {
    version: wb.version,
    rows: wb.rows.map((r) => ({
      id: r.id, productCode: r.productCode, importedName: r.importedName, matchedTallyName: r.matchedTallyName,
      costMethod: r.costMethod, costMethodLabel: r.costMethodLabel, costSource: r.costSource, costUnknown: r.costUnknown,
      latestPurchaseCost: r.latestPurchaseCost, latestPurchaseDate: r.latestPurchaseDate, latestSupplier: r.latestSupplier,
      previousPurchaseCost: r.previousPurchaseCost, weightedAvgLast3: r.weightedAvgLast3, weightedAvgLast5: r.weightedAvgLast5,
      highestRecentCost: r.highestRecentCost, manualLockedCost: r.manualLockedCost, isLocked: r.isLocked,
      selectedCost: r.selectedCost, purchaseEventCount: r.purchaseEventCount, purchaseHistory: r.purchaseHistory,
      costChangePct: r.costChangePct,
    })),
  };
}

export function getMargins({ firm, versionId }) {
  const wb = getWorkbook({ firm, versionId });
  return { version: wb.version, rows: wb.rows, totals: wb.totals };
}
export function getProfitability({ firm, versionId, from, to }) {
  const wb = getWorkbook({ firm, versionId, from, to });
  const byCategory = new Map();
  for (const r of wb.rows) {
    const cat = r.category || '(Uncategorised)';
    if (!byCategory.has(cat)) byCategory.set(cat, { category: cat, sellingValue: 0, profit: 0, salesValue: 0, productCount: 0 });
    const a = byCategory.get(cat);
    a.sellingValue += r.sellingPrice || 0; a.profit += r.estimatedTotalProfit || 0; a.salesValue += r.salesValue || 0; a.productCount++;
  }
  return {
    version: wb.version, rows: wb.rows, totals: wb.totals,
    byCategory: [...byCategory.values()].map((c) => ({ ...c, sellingValue: round2(c.sellingValue), profit: round2(c.profit), salesValue: round2(c.salesValue) })).sort((a, b) => b.profit - a.profit),
  };
}

export function getProfitabilityAll({ firm }) {
  const rows = [];
  for (const category of Store.PRICE_LIST_CATEGORIES) {
    const list = Store.getOrCreatePriceList(firm || '__combined__', category);
    const wb = getWorkbook({ firm, versionId: list.id });
    for (const r of wb.rows) rows.push({ ...r, category: r.category || category });
  }
  const totalProfit = round2(rows.reduce((a, r) => a + (r.estimatedTotalProfit || 0), 0));
  const margins = rows.map((r) => r.marginPct).filter((m) => m != null);
  return {
    rows,
    totals: {
      totalSellingValue: round2(rows.reduce((a, r) => a + (r.sellingPrice || 0), 0)),
      totalEstimatedProfit: totalProfit,
      totalSalesValue: round2(rows.reduce((a, r) => a + (r.salesValue || 0), 0)),
      avgMarginPct: margins.length ? round2(margins.reduce((a, b) => a + b, 0) / margins.length) : null,
    },
  };
}

export function simulate({ rowId, overrides = {} }) {
  const row = Store.getRow(rowId);
  if (!row) return { ok: false, error: 'row not found' };
  const whs = resolveWarehouses(row.firm || '__combined__'), salesBooks = periodBooks(row.firm || '__combined__');
  const { piByKey, statusByKey } = piLookup();
  const statuses = row.matched_item_key ? (statusByKey.get(row.matched_item_key) || []) : [];

  const merged = { ...row };
  if (overrides.costMethod) merged.cost_method = overrides.costMethod;
  if (overrides.freightPct != null) merged.freight_pct = overrides.freightPct;
  if (overrides.additionalCost != null) merged.additional_cost = overrides.additionalCost;
  if (overrides.bufferPct != null) merged.buffer_pct = overrides.bufferPct;
  if (overrides.targetMarginPct != null) merged.target_margin_pct = overrides.targetMarginPct;
  if (overrides.roundingRule) merged.rounding_rule = overrides.roundingRule;
  if (overrides.newSellingPrice != null) merged.selling_price = overrides.newSellingPrice;
  if (overrides.costIncreasePct != null && row.matched_tally_name) {
  }
  merged._statuses = statuses;
  merged._lowestCompetitorPrice = overrides.competitorPrice ?? null;

  const baseline = computeRowEconomics({ ...row, _statuses: statuses, _lowestCompetitorPrice: overrides.competitorPrice ?? null }, { whs, salesBooks, range: null });
  let econ = computeRowEconomics(merged, { whs, salesBooks, range: null });

  if ((overrides.costIncreasePct || overrides.costDecreasePct) && econ.cost.selectedCost != null) {
    const pct = (overrides.costIncreasePct || 0) - (overrides.costDecreasePct || 0);
    const shiftedCost = round2(econ.cost.selectedCost * (1 + pct / 100));
    const lockedRow = { ...merged, is_locked: true, manual_locked_cost: shiftedCost };
    econ = computeRowEconomics(lockedRow, { whs, salesBooks, range: null });
  }

  return {
    ok: true,
    baseline: {
      safeCost: baseline.expenses.safeCost, marginPct: baseline.margins.marginPct, sellingPrice: row.selling_price, estimatedProfitPerUnit: baseline.margins.estimatedProfitPerUnit,
      waterfall: {
        selectedCost: baseline.cost.selectedCost, freightAmount: baseline.expenses.freightAmt,
        additionalCost: row.additional_cost || 0, packingCost: row.packing_cost || 0, handlingCost: row.handling_cost || 0,
        bufferAmount: baseline.expenses.bufferAmt, safeCost: baseline.expenses.safeCost,
      },
    },
    simulated: {
      safeCost: econ.expenses.safeCost, currentMargin: baseline.margins.marginPct, newMargin: econ.margins.marginPct,
      markupPct: econ.margins.markupPct, sellingPrice: merged.selling_price,
      estimatedProfitPerUnit: econ.margins.estimatedProfitPerUnit,
      profitChange: baseline.margins.estimatedProfitPerUnit != null && econ.margins.estimatedProfitPerUnit != null ? round2(econ.margins.estimatedProfitPerUnit - baseline.margins.estimatedProfitPerUnit) : null,
      requiredPrice: econ.margins.requiredSellingPrice, suggestedPrice: econ.suggestedPrice,
      salesQty: econ.sales.salesQty, estimatedTotalProfit: econ.margins.estimatedTotalProfit,
      profitTotalChange: baseline.margins.estimatedTotalProfit != null && econ.margins.estimatedTotalProfit != null ? round2(econ.margins.estimatedTotalProfit - baseline.margins.estimatedTotalProfit) : null,
      waterfall: {
        selectedCost: econ.cost.selectedCost, freightAmount: econ.expenses.freightAmt,
        additionalCost: merged.additional_cost || 0, packingCost: merged.packing_cost || 0, handlingCost: merged.handling_cost || 0,
        bufferAmount: econ.expenses.bufferAmt, safeCost: econ.expenses.safeCost,
      },
    },
    warnings: econ.review.reasons, riskFlags: econ.review.flags,
    recommendation: econ.review.flags.lossMaking ? 'Loss-making at this price — raise price or reduce cost before approving.'
      : econ.review.flags.marginRisk ? 'Below target margin — consider moving toward the suggested price.'
      : 'Within acceptable margin range.',
  };
}

export function getSuggestions({ firm, versionId }) {
  const wb = getWorkbook({ firm, versionId });
  const rows = wb.rows
    .filter((r) => r.matchedItemKey && r.suggestedPrice != null)
    .map((r) => {
      const priceGapPct = r.sellingPrice ? round2(((r.suggestedPrice - r.sellingPrice) / r.sellingPrice) * 100) : null;
      let action = 'Monitor cost';
      if (r.riskFlags.lossMaking || r.riskFlags.marginRisk) action = priceGapPct != null && priceGapPct > 0 ? 'Increase price' : 'Review manually';
      else if (r.costUnknown) action = 'Add purchase cost';
      else if (r.riskFlags.costIncreased) action = 'Increase price';
      else if (r.isLocked) action = 'Lock respected — no change suggested';
      else if (r.pushSeverity === 'block') action = 'Ignore due to Product Intelligence status (Do Not Push / Complaint Issue)';
      else if (Math.abs(priceGapPct || 0) < 1) action = 'Update price list — already at target';
      const confidence = r.purchaseEventCount >= 3 && r.matchConfidence === 'High' ? 'High' : r.purchaseEventCount >= 1 && r.matchConfidence !== 'None' ? 'Medium' : 'Low';
      return {
        id: r.id, productCode: r.productCode, importedName: r.importedName, matchedTallyName: r.matchedTallyName,
        currentPrice: r.sellingPrice, safeCost: r.safeCost, currentMargin: r.marginPct, targetMargin: r.targetMarginPct,
        suggestedPrice: r.suggestedPrice, newMargin: r.newMarginAtSuggested, priceGapPct,
        reason: r.reviewReasons[0] || (r.riskFlags.marginRisk ? 'Below target margin.' : 'Price aligned with target margin.'),
        action, confidence, statuses: r.statuses, pushAllowed: r.pushAllowed, riskFlags: r.riskFlags,
        decision: r.decision, decisionNote: r.decisionNote, isLocked: r.isLocked,
      };
    })
    .sort((a, b) => Math.abs(b.priceGapPct || 0) - Math.abs(a.priceGapPct || 0));
  return { version: wb.version, rows };
}

export function createSuggestion({ versionId, rowId, note, decidedBy }) {
  return Store.setDecision({ versionId, rowId, decision: 'Suggested', note, decidedBy });
}

export function getApprovalQueue({ firm, versionId, status }) {
  const wb = getWorkbook({ firm, versionId });
  let rows = wb.rows.filter((r) => r.manualReviewRequired || ['Needs Review', 'Suggested', 'Approved', 'Rejected', 'Ignored', 'Locked'].includes(r.decision));
  if (status) rows = rows.filter((r) => r.decision === status);
  return {
    version: wb.version,
    rows: rows.map((r) => ({
      id: r.id, productCode: r.productCode, importedName: r.importedName, currentPrice: r.sellingPrice, suggestedPrice: r.suggestedPrice,
      currentMargin: r.marginPct, suggestedMargin: r.newMarginAtSuggested, reason: r.reviewReasons.join(' '), riskFlags: r.riskFlags,
      riskScore: r.riskScore, createdDate: r.createdAt, status: r.decision, adminNote: r.decisionNote, isLocked: r.isLocked,
    })),
  };
}
export function decide({ versionId, rowId, decision, note, decidedBy }) {
  const ALLOWED = ['Draft', 'Needs Review', 'Suggested', 'Approved', 'Rejected', 'Ignored', 'Locked'];
  if (!ALLOWED.includes(decision)) return { ok: false, error: `decision must be one of ${ALLOWED.join(', ')}` };
  const r = Store.setDecision({ versionId, rowId, decision, note, decidedBy });
  if (decision === 'Locked') Store.lockRow(rowId, null, decidedBy);
  return r;
}

export function listCompetitors(params) { return Store.listCompetitors(params); }
export function addCompetitor(payload) { return Store.addCompetitor(payload); }
export function deleteCompetitor(id) { return Store.deleteCompetitor(id); }
export function getCompetitorComparison({ firm, versionId }) {
  const wb = getWorkbook({ firm, versionId });
  const competitors = Store.listCompetitors({ firm: firm || '__combined__' });
  const byItem = new Map();
  for (const c of competitors) { if (!byItem.has(c.item_key)) byItem.set(c.item_key, []); byItem.get(c.item_key).push(c); }
  const rows = [];
  for (const r of wb.rows) {
    const comps = r.matchedItemKey ? (byItem.get(r.matchedItemKey) || []) : [];
    for (const c of comps) {
      const diff = round2(r.sellingPrice - c.competitor_price);
      const diffPct = c.competitor_price ? round2((diff / c.competitor_price) * 100) : null;
      let action = 'Competitive';
      if (diffPct != null) {
        if (diffPct > 15) action = r.marginPct != null && r.marginPct > r.targetMarginPct + 10 ? 'Margin allows adjustment' : 'Review price';
        else if (diffPct > 5) action = 'Monitor';
        else if (diffPct < -10) action = 'Avoid price war';
        else action = 'Competitive';
        if (c.competitor_price < (r.safeCost || 0)) action = 'Competitor too low — likely unsustainable for them, hold price';
      }
      rows.push({
        productCode: r.productCode, importedName: r.importedName, avatarPrice: r.sellingPrice,
        competitorBrand: c.competitor_brand, competitorProduct: c.competitor_product, competitorPrice: c.competitor_price,
        source: c.source, market: c.market, date: c.created_at, note: c.note,
        difference: diff, differencePct: diffPct, marginRoom: r.marginPct != null ? round2(r.marginPct - r.targetMarginPct) : null,
        suggestedAction: action, id: c.id,
      });
    }
  }
  return { version: wb.version, rows };
}

export function getDiagnostics({ firm, versionId }) {
  const wb = getWorkbook({ firm, versionId });
  const unmatched = wb.rows.filter((r) => !r.matchedItemKey && r.matchMethod !== 'multiple_matches');
  const multipleMatches = wb.rows.filter((r) => r.matchMethod === 'multiple_matches');
  const lowConfidence = wb.rows.filter((r) => r.matchedItemKey && r.matchConfidence === 'Low');
  const noCost = wb.rows.filter((r) => r.matchedItemKey && r.costUnknown);
  const noPurchaseHistory = wb.rows.filter((r) => r.matchedItemKey && r.purchaseEventCount === 0 && !r.isLocked);
  const missingSellingPrice = wb.rows.filter((r) => r.sellingPrice == null || r.sellingPrice <= 0);
  const marginRisk = wb.rows.filter((r) => r.riskFlags.marginRisk);
  const lossMaking = wb.rows.filter((r) => r.riskFlags.lossMaking);
  const manualLocked = wb.rows.filter((r) => r.isLocked);
  const needingReview = wb.rows.filter((r) => r.manualReviewRequired);
  const codeCounts = new Map();
  for (const r of wb.rows) if (r.productCode) codeCounts.set(r.productCode.toUpperCase(), (codeCounts.get(r.productCode.toUpperCase()) || 0) + 1);
  const duplicateCodes = [...codeCounts.entries()].filter(([, n]) => n > 1);

  const whs = resolveWarehouses(firm || '__combined__');
  const index = buildMatchIndex(whs);
  const matchedKeys = new Set(wb.rows.filter((r) => r.matchedItemKey).map((r) => r.matchedItemKey));
  const avatarNotInPriceList = index.filter((rec) => rec.classification === 'Avatar' && !matchedKeys.has(rec.itemKey));

  return {
    version: wb.version,
    summary: {
      totalRows: wb.rows.length, skippedRowCount: wb.version?.skipped_row_count || 0,
      unmatchedCount: unmatched.length, multipleMatchesCount: multipleMatches.length, lowConfidenceCount: lowConfidence.length,
      noCostCount: noCost.length, noPurchaseHistoryCount: noPurchaseHistory.length, missingSellingPriceCount: missingSellingPrice.length,
      marginRiskCount: marginRisk.length, lossMakingCount: lossMaking.length, manualLockedCount: manualLocked.length,
      needingReviewCount: needingReview.length, duplicateCodeCount: duplicateCodes.length,
      avatarNotInPriceListCount: avatarNotInPriceList.length,
    },
    unmatched: unmatched.map((r) => ({ id: r.id, productCode: r.productCode, importedName: r.importedName, sellingPrice: r.sellingPrice })),
    multipleMatches: multipleMatches.map((r) => ({ id: r.id, productCode: r.productCode, importedName: r.importedName, sellingPrice: r.sellingPrice })),
    lowConfidence: lowConfidence.map((r) => ({ id: r.id, productCode: r.productCode, importedName: r.importedName, matchedTallyName: r.matchedTallyName, matchMethod: r.matchMethod })),
    noCost: noCost.map((r) => ({ id: r.id, productCode: r.productCode, importedName: r.importedName, matchedTallyName: r.matchedTallyName, isLocked: r.isLocked })),
    missingSellingPrice: missingSellingPrice.map((r) => ({ id: r.id, productCode: r.productCode, importedName: r.importedName, sellingPrice: r.sellingPrice })),
    duplicateCodes: duplicateCodes.map(([code, count]) => ({ productCode: code, count })),
    avatarNotInPriceList: avatarNotInPriceList.map((rec) => ({ itemKey: rec.itemKey, tallyName: rec.tallyName, firm: rec.firm })),
  };
}

export function getFirms() { return listCompanies().companies.map((c) => ({ key: c.key, name: c.name })); }

export function updateCostSettings({ rowId, patch, changedBy }) {
  const ALLOWED = ['freight_pct', 'additional_cost', 'packing_cost', 'handling_cost', 'buffer_pct', 'expense_mode', 'cost_method', 'manual_locked_cost', 'target_margin_pct', 'rounding_rule'];
  const filtered = Object.fromEntries(Object.entries(patch || {}).filter(([k]) => ALLOWED.includes(k)));
  const r = Store.applyRowEdit(rowId, filtered, { changedBy: changedBy || 'admin', changeType: 'edit' });
  if (r.ok) { const row = Store.getRow(rowId); if (row) Store.refreshVersionCounters(row.version_id); }
  return r;
}

export function getHelp() {
  return {
    sections: [
      {
        id: 'import', title: '1. Importing a Price List',
        body: 'Go to Import Workbook and upload your file as either .xlsx or .csv — both work, you do not need to convert Excel to CSV anymore. If your file has more than one sheet (for example separate LED / Wire / Accessories / Appliances tabs), pick the sheet you want to import; import each sheet separately if you need more than one as its own version. The header row is auto-detected and shown in a preview — if it picked the wrong row (for example because there are title rows above the real headers), type the correct row number and click Re-parse. Every row in the sheet is imported, not just a sample, and a new version is created each time so nothing existing is ever overwritten.',
      },
      {
        id: 'mapping', title: '2. Mapping Columns',
        body: 'Match each column from your file to a pricing field (Product Code, Product Name, Selling Price, MRP, etc.). Only Product Name and Selling Price are required — everything else is optional. Any column you leave as "Ignore" is not thrown away: it is kept as the product\'s original Excel data and shown in the Editable Workbook and in that product\'s Excel Row Data tab, it is just not used in cost or margin calculations.',
      },
      {
        id: 'matching', title: '3. Product Matching',
        body: 'Every imported row is matched to a real Tally stock item so its cost and sales history can be pulled in. Matching tries, in order: a previously remembered match, exact product code, code found inside the Tally item name, exact product name, a known alias, then a fuzzy name match, and finally category/stock-group as a last resort. "Multiple Matches" means more than one Tally item looked equally likely with no code to tell them apart — pick the right one by hand. Any manual pick you make is remembered automatically, so the same product auto-matches correctly on every future import without you repeating the work.',
      },
      {
        id: 'workbook', title: '4. The Editable Workbook',
        body: 'This is the main screen — every product as one row, fully editable like a spreadsheet. Click any cell to edit it (copy a block from Excel and paste it in to fill many cells at once), use "+ Row" / "+ Column" to add new ones, and the Columns menu to rename, delete, reorder, show or hide columns. Select rows with the checkboxes to bulk-apply a cost method or expense setting to all of them at once. Nothing is saved to the database until you click "Save Changes" — Discard Changes throws away unsaved edits, and the browser will warn you if you try to leave the page with unsaved cells.',
      },
      {
        id: 'detail-drawer', title: '5. The Product Detail Drawer', body: 'Click a product\'s name, or use a row\'s "View" button, to open its full detail: Overview, Excel Row Data (everything from the original file), Tally Match, Purchase History (every purchase voucher, with a link to view the source voucher), Cost Build-up, Margin Analysis, Price History, Manual Review, Product Intelligence, and Audit Log. Use a row\'s "Simulate" button to try out a different cost method, freight %, buffer %, or selling price for that one product without saving anything — it shows you the resulting margin and profit change side by side with the current numbers.',
      },
      {
        id: 'cost-settings', title: '6. Tally Purchase Cost & Safe Cost',
        body: 'The default cost method is Latest Purchase Bill Rate — the most recent real Tally purchase voucher for the matched item. Weighted average (last 3 or last 5 purchases) and highest recent cost are available as alternatives per row if a single latest bill looks like an outlier. Freight %, Additional Cost, Packing Cost, Handling Cost and Buffer % then build the Safe Cost: Safe Cost = selected cost + freight + additional + packing + handling + buffer, where buffer is applied on top of everything else (a true contingency, not a flat % of raw cost). A Locked row ignores all of this and uses its Manual Locked Cost directly until unlocked.',
      },
      {
        id: 'formulas', title: '7. Margin & Profit Formulas',
        body: 'Margin % = (Selling Price − Safe Cost) ÷ Selling Price × 100. Markup % = (Selling Price − Safe Cost) ÷ Safe Cost × 100. Required Selling Price (for your target margin) = Safe Cost ÷ (1 − Target Margin %). Estimated Profit = Sales Quantity × (Selling Price − Safe Cost). If a product has no usable cost yet, margin is never guessed or shown as zero — you will see "Cost Missing" instead. Every figure recalculates live from real purchase/sales data every time you load the workbook — none of it is stored, so it can never go stale.',
      },
      {
        id: 'review', title: '8. Manual Review Queue',
        body: 'A row needs manual review when: it is unmatched or has multiple possible matches, purchase cost moved past the threshold since the last purchase (either direction), margin falls below target or the product is loss-making, safe cost exceeds the selling price, the selling price changed from the previous version or differs from the currently active price, a manual locked cost exists, the product is flagged Cost/Complaint/Product Issue or Do Not Push in Product Intelligence, there is no purchase history, the product code is duplicated, or the price itself is invalid (zero or missing). Nothing is ever auto-approved — every flagged row sits in the queue until you Approve, Reject, Ignore or Lock it.',
      },
      {
        id: 'versions', title: '9. Version History',
        body: 'Every import creates a new Draft version; activating one makes it the live price list for that firm without deleting any earlier version. Use Compare Two Versions to see exactly which products are new, removed, or changed price between any two versions. Duplicate copies a version (including its custom columns) as a fresh Draft you can edit further before activating — useful for "start from the current price list" without touching what is already live.',
      },
      {
        id: 'diagnostics', title: '10. Diagnostics',
        body: 'Unmatched / Multiple Matches: fix in Product Matching. Low-confidence matches: double-check the suggested Tally item is actually correct — fuzzy name matches can pick the wrong variant of a similar product. No purchase cost: either Tally has no purchase voucher for that item yet, or it is genuinely new — set a Manual Locked Cost so margin math has something real to work from. "Tally Items Not In This Price List" shows real Tally stock items you sell that have no row in this version at all — products you may be forgetting to price.',
      },
    ],
  };
}
