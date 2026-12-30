import { normName, round2 } from '../util.mjs';
import { getProductStatusMarketRestrictions } from '../marketIntelligence.mjs';
import { inRange } from '../reports.mjs';
import { ownFirmTest } from '../ownParties.mjs';
import { countsAsSale, isSaleLine, saleQty, saleValue } from '../salesValue.mjs';

let _isOwnFirm = null;
function isOwnFirm(supplier) {
  if (!_isOwnFirm) _isOwnFirm = ownFirmTest();
  return _isOwnFirm(supplier);
}

const RECENT_WINDOW = 5;
const COST_CHANGE_REVIEW_THRESHOLD_PCT = 10; 
const MANUAL_LOCK_DRIFT_THRESHOLD_PCT = 15;
const PRICE_CHANGE_REVIEW_THRESHOLD_PCT = 15; 
const RLP_DISCOUNT_PCT_DEFAULT = 39; 

export const COST_METHOD_LABELS = {
  imported: 'Imported Cost (from your Excel)',
  latest: 'Latest Purchase Cost',
  wavg3: 'Weighted Average — last 3 purchases',
  wavg5: 'Weighted Average — last 5 purchases',
  highest: 'Highest Recent Cost',
  manual: 'Manual Locked Cost',
};

const IMPORTED_VS_TALLY_REVIEW_THRESHOLD_PCT = 15;

export const ROUNDING_RULES = {
  none: (v) => v,
  nearest1: (v) => Math.round(v),
  nearest5: (v) => Math.round(v / 5) * 5,
  nearest10: (v) => Math.round(v / 10) * 10,
  nearest50: (v) => Math.round(v / 50) * 50,
};

const lineIndex = new WeakMap();
const firstWord = (s) => s.split(' ', 1)[0];
function linesOf(wh) {
  let ix = lineIndex.get(wh.items);
  if (ix) return ix;
  ix = { sales: new Map(), bought: new Map(), boughtByCode: new Map() };
  const put = (map, key, entry) => { const list = map.get(key); if (list) list.push(entry); else map.set(key, [entry]); };
  const cleaned = new Map();
  const norm = (name) => { let v = cleaned.get(name); if (v === undefined) cleaned.set(name, v = normName(name)); return v; };
  wh.items.forEach((it, at) => {
    if (it.cls === 'SALES') put(ix.sales, norm(it.name), { it, at });
    else if (it.cls === 'PURCHASE') { put(ix.bought, norm(it.name), { it, at }); put(ix.boughtByCode, firstWord(String(it.name).trim().toUpperCase()), { it, at }); }
  });
  lineIndex.set(wh.items, ix);
  return ix;
}

export function getPurchaseHistory(whs, { firm, tallyName, productCode }) {
  const nameNorm = normName(tallyName);
  const codeKey = productCode != null && String(productCode).trim().length >= 3 ? String(productCode).trim().toUpperCase() : null;
  const rows = [];
  const seen = new Set();
  for (const wh of whs) {
    if (firm && firm !== '__combined__' && wh.firm !== firm) continue;
    const ix = linesOf(wh);
    const matched = new Map(); 
    if (nameNorm) for (const e of ix.bought.get(nameNorm) || []) matched.set(e.at, e.it);
    if (codeKey) for (const e of ix.boughtByCode.get(firstWord(codeKey)) || []) if (String(e.it.name).trim().toUpperCase().startsWith(codeKey + ' ')) matched.set(e.at, e.it);
    for (const [, it] of [...matched].sort((a, b) => a[0] - b[0])) {
      if (isOwnFirm(it.party)) continue;
      const qty = Math.abs(it.qty || 0);
      const amount = Math.abs(it.mag || 0);
      const rate = qty > 0 && amount > 0 ? round2(amount / qty) : Math.abs(it.rate || 0);
      if (rate <= 0) continue;
      const dedupe = `${wh.firm}|${it.voucherId ?? it.voucherNo}|${normName(it.name)}|${it.date}|${amount}|${qty}`;
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);
      rows.push({
        date: it.date, qty, amount, rate, ratecardRate: Math.abs(it.rate || 0),
        supplier: it.party || '', voucherNo: it.voucherNo || '', voucherType: it.voucherType || '', firm: wh.firm,
        voucherId: it.voucherId ?? null,
      });
    }
  }
  rows.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return rows;
}

const saleLines = new WeakMap(); 
function saleLinesOf(wh) {
  let m = saleLines.get(wh.items);
  if (!m) { m = new Map(); for (const it of wh.items) if (isSaleLine(it)) { const k = normName(it.name); (m.get(k) || m.set(k, []).get(k)).push(it); } saleLines.set(wh.items, m); }
  return m;
}
export function getSalesFacts(whs, { firm, tallyName, range }) {
  let qty = 0, value = 0, lastSaleDate = '';
  for (const wh of whs) {
    if (firm && firm !== '__combined__' && (wh.periodOf || wh.firm) !== firm) continue;
    for (const it of saleLinesOf(wh).get(normName(tallyName)) || []) {
      if (!countsAsSale(it, isOwnFirm)) continue;
      if (range && !inRange(it.date, range)) continue;
      qty += saleQty(it);
      value += saleValue(it);
      if (it.cls === 'SALES' && it.date > lastSaleDate) lastSaleDate = it.date;
    }
  }
  return { salesQty: round2(qty), salesValue: round2(value), lastSaleDate };
}

function weightedAvg(history, n) {
  const slice = history.slice(0, n);
  if (slice.length === 0) return null;
  const sumAmt = slice.reduce((a, r) => a + r.amount, 0);
  const sumQty = slice.reduce((a, r) => a + r.qty, 0);
  return sumQty > 0 ? round2(sumAmt / sumQty) : null;
}
function highestRecent(history, n) {
  const slice = history.slice(0, n);
  if (slice.length === 0) return null;
  return round2(Math.max(...slice.map((r) => r.rate)));
}

export function computeCost(history, { costMethod, manualLockedCost, isLocked, importedCost }) {
  const latest = history[0] || null;
  const previous = history[1] || null;
  const wavg3 = weightedAvg(history, 3);
  const wavg5 = weightedAvg(history, 5);
  const highest = highestRecent(history, RECENT_WINDOW);

  const base = {
    latestPurchaseCost: latest?.rate ?? null, latestPurchaseDate: latest?.date ?? null, latestSupplier: latest?.supplier ?? null,
    previousPurchaseCost: previous?.rate ?? null, previousPurchaseDate: previous?.date ?? null,
    weightedAvgLast3: wavg3, weightedAvgLast5: wavg5, highestRecentCost: highest,
    importedCost: importedCost ?? null,
    manualLockedCost: manualLockedCost ?? null, purchaseEventCount: history.length,
  };

  if (isLocked) {
    const selectedCost = manualLockedCost ?? null;
    return { ...base, selectedCost, costSource: selectedCost != null ? 'Locked (manual cost)' : 'Locked, but no manual cost set', costUnknown: selectedCost == null, costMethodUsed: 'manual' };
  }

  const byMethod = { imported: importedCost ?? null, latest: base.latestPurchaseCost, wavg3, wavg5, highest, manual: manualLockedCost ?? null };
  let selectedCost = byMethod[costMethod] ?? base.latestPurchaseCost;
  let methodUsed = costMethod in byMethod && byMethod[costMethod] != null ? costMethod : 'latest';
  let costSource = methodUsed === 'imported'
    ? COST_METHOD_LABELS.imported
    : `${COST_METHOD_LABELS[methodUsed] || 'Latest Purchase Cost'}${latest ? ` (most recent: ${latest.date} from ${latest.supplier || 'unknown supplier'})` : ''}`;

  if (selectedCost == null) {
    if (importedCost != null) {
      selectedCost = importedCost; methodUsed = 'imported'; costSource = COST_METHOD_LABELS.imported;
    } else if (manualLockedCost != null) {
      selectedCost = manualLockedCost; methodUsed = 'manual'; costSource = 'Manual cost (no usable purchase history for the selected method)';
    } else {
      costSource = 'Cost Unknown — no purchase history and no manual cost set';
    }
  }
  return { ...base, selectedCost: selectedCost ?? null, costSource, costUnknown: selectedCost == null, costMethodUsed: methodUsed };
}

export function computeExpenses(selectedCost, opts) {
  const { freightPct = 0, additionalCost = 0, packingCost = 0, handlingCost = 0, bufferPct = 0, gstPaid = 0, expenseMode = 'percentage', lastPurchaseQty = 1 } = opts;
  if (selectedCost == null) return { freightAmt: null, bufferAmt: null, subtotal: null, safeCost: null };
  const qty = Math.max(1, lastPurchaseQty || 1);
  let freightAmt;
  if (expenseMode === 'fixedPerUnit') freightAmt = freightPct;
  else if (expenseMode === 'fixedTotalByQty' || expenseMode === 'fixedTotalByValue') freightAmt = qty ? freightPct / qty : 0;
  else freightAmt = selectedCost * (freightPct / 100);

  const subtotal = selectedCost + (gstPaid || 0) + freightAmt + (additionalCost || 0) + (packingCost || 0) + (handlingCost || 0);

  let bufferAmt;
  if (expenseMode === 'percentage') bufferAmt = subtotal * (bufferPct / 100);
  else if (expenseMode === 'fixedPerUnit') bufferAmt = bufferPct;
  else bufferAmt = qty ? bufferPct / qty : 0;

  const safeCost = subtotal + bufferAmt;
  return { freightAmt: round2(freightAmt), bufferAmt: round2(bufferAmt), subtotal: round2(subtotal), safeCost: round2(safeCost) };
}

export function computeRLP(sellingPrice, discountPct = RLP_DISCOUNT_PCT_DEFAULT) {
  if (sellingPrice == null) return null;
  const pct = discountPct == null ? RLP_DISCOUNT_PCT_DEFAULT : discountPct;
  if (pct >= 100) return null;
  return round2(sellingPrice / (1 - pct / 100));
}

export function computeMargins({ sellingPrice, safeCost, targetMarginPct, salesQty }) {
  if (sellingPrice == null || safeCost == null) {
    return { marginValue: null, marginPct: null, markupPct: null, requiredSellingPrice: null, priceChangeNeeded: null, estimatedProfitPerUnit: null, estimatedTotalProfit: null };
  }
  const marginValue = round2(sellingPrice - safeCost);
  const marginPct = sellingPrice > 0 ? round2((marginValue / sellingPrice) * 100) : null;
  const markupPct = safeCost > 0 ? round2((marginValue / safeCost) * 100) : null;
  const tgt = targetMarginPct ?? 25;
  const requiredSellingPrice = safeCost > 0 && tgt < 100 ? round2(safeCost / (1 - tgt / 100)) : null;
  const priceChangeNeeded = requiredSellingPrice != null ? round2(requiredSellingPrice - sellingPrice) : null;
  const estimatedTotalProfit = salesQty != null ? round2(salesQty * marginValue) : null;
  return { marginValue, marginPct, markupPct, requiredSellingPrice, priceChangeNeeded, estimatedProfitPerUnit: marginValue, estimatedTotalProfit };
}

export function roundPrice(value, rule) {
  if (value == null) return null;
  const fn = ROUNDING_RULES[rule] || ROUNDING_RULES.nearest1;
  return round2(fn(value));
}

export function computeReviewFlags({ cost, expenses, margins, sellingPrice, previousSellingPrice, targetMarginPct, matchConfidence, matchMethod, statuses, purchaseHistoryLength, isLocked, manualLockedCost, lowestCompetitorPrice, isDuplicateCode, invalidPrice, importedCost, costMethodUsed }) {
  const reasons = [];
  const flags = {
    costIncreased: false, costDecreased: false, marginRisk: false, lossMaking: false,
    underpriced: false, overpricingRisk: false, costUnknown: !!cost.costUnknown,
    priceUpdateRequired: false, manualReviewRequired: false, locked: !!isLocked, unmatched: matchConfidence === 'None',
    multipleMatches: matchMethod === 'multiple_matches', duplicateCode: !!isDuplicateCode, invalidPrice: !!invalidPrice,
    bigPriceChange: false, importedCostMismatch: false,
  };

  if (costMethodUsed === 'imported' && importedCost != null && importedCost > 0 && cost.latestPurchaseCost != null && cost.latestPurchaseCost > 0) {
    const driftPct = round2(((cost.latestPurchaseCost - importedCost) / importedCost) * 100);
    if (Math.abs(driftPct) >= IMPORTED_VS_TALLY_REVIEW_THRESHOLD_PCT) {
      flags.importedCostMismatch = true;
      reasons.push(`Your Excel cost (₹${importedCost}) differs from the latest Tally purchase (₹${cost.latestPurchaseCost}) by ${driftPct > 0 ? '+' : ''}${driftPct}% — check which is right.`);
    }
  }

  let costChangePct = null;
  if (cost.latestPurchaseCost != null && cost.previousPurchaseCost != null && cost.previousPurchaseCost > 0) {
    costChangePct = round2(((cost.latestPurchaseCost - cost.previousPurchaseCost) / cost.previousPurchaseCost) * 100);
    if (costChangePct >= COST_CHANGE_REVIEW_THRESHOLD_PCT) { flags.costIncreased = true; reasons.push(`Purchase cost increased ${costChangePct}% since the previous purchase.`); }
    else if (costChangePct <= -COST_CHANGE_REVIEW_THRESHOLD_PCT) { flags.costDecreased = true; reasons.push(`Purchase cost decreased ${costChangePct}% since the previous purchase.`); }
  }

  if (flags.costUnknown) reasons.push('No usable purchase history and no manual cost set — cost is unknown.');
  else if (purchaseHistoryLength === 0 && cost.costMethodUsed === 'manual') reasons.push('No purchase history at all — relying entirely on the manual locked cost.');

  if (margins.marginPct != null && targetMarginPct != null && margins.marginPct < targetMarginPct) {
    flags.marginRisk = true; reasons.push(`Margin ${margins.marginPct}% is below the ${targetMarginPct}% target.`);
  }
  if (expenses.safeCost != null && sellingPrice != null && expenses.safeCost > sellingPrice) {
    flags.lossMaking = true; reasons.push(`Safe cost (₹${expenses.safeCost}) exceeds the selling price (₹${sellingPrice}) — this product is sold at a loss.`);
  }
  if (expenses.safeCost != null && sellingPrice != null && sellingPrice > expenses.safeCost && sellingPrice < expenses.safeCost * 1.05) {
    flags.underpriced = true; reasons.push('Selling price is within 5% of safe cost — razor-thin margin.');
  }
  if (margins.requiredSellingPrice != null && sellingPrice != null && sellingPrice > margins.requiredSellingPrice * 1.3) {
    flags.overpricingRisk = true; reasons.push('Selling price is more than 30% above what\'s needed for the target margin — check competitiveness.');
  }
  let priceChangePct = null;
  if (previousSellingPrice != null && sellingPrice != null && previousSellingPrice > 0 && previousSellingPrice !== sellingPrice) {
    priceChangePct = round2(((sellingPrice - previousSellingPrice) / previousSellingPrice) * 100);
    if (Math.abs(priceChangePct) >= PRICE_CHANGE_REVIEW_THRESHOLD_PCT) {
      flags.bigPriceChange = true;
      reasons.push(`Selling price changed ${priceChangePct > 0 ? '+' : ''}${priceChangePct}% (₹${previousSellingPrice} → ₹${sellingPrice}) since the last update.`);
    }
  }
  if (flags.multipleMatches) reasons.push('Several Tally stock items are equally plausible matches — pick the right one in Product Matching.');
  else if (matchConfidence === 'Low' || matchConfidence === 'None') {
    reasons.push(matchConfidence === 'None' ? 'No Tally product matched — cannot calculate real cost or margin.' : 'Low-confidence product match — verify this is the right Tally item.');
  }
  if ((statuses || []).includes('Cost Issue')) reasons.push('Product is flagged Cost Issue in Product Intelligence.');
  if ((statuses || []).includes('Complaint Issue')) reasons.push('Product is flagged Complaint Issue in Product Intelligence.');
  if ((statuses || []).includes('Product Issue')) reasons.push('Product is flagged Product Issue in Product Intelligence.');
  if ((statuses || []).includes('Do Not Push')) reasons.push('Product Intelligence marks this Do Not Push — confirm before approving any price change.');
  if (isDuplicateCode) reasons.push('This product code appears on more than one row in this version.');
  if (invalidPrice) reasons.push('Selling price is missing, zero, or not a valid number.');
  if (isLocked && manualLockedCost != null && cost.latestPurchaseCost != null && cost.latestPurchaseCost > 0) {
    const drift = Math.abs((manualLockedCost - cost.latestPurchaseCost) / cost.latestPurchaseCost) * 100;
    if (drift >= MANUAL_LOCK_DRIFT_THRESHOLD_PCT) reasons.push(`Locked cost (₹${manualLockedCost}) differs from the latest purchase cost (₹${cost.latestPurchaseCost}) by ${round2(drift)}% — re-check the lock.`);
  }
  if (lowestCompetitorPrice != null && sellingPrice != null && lowestCompetitorPrice < sellingPrice * 0.9) {
    reasons.push(`A competitor price (₹${lowestCompetitorPrice}) is more than 10% below our selling price.`);
  }
  if (flags.costIncreased || flags.costDecreased || flags.marginRisk) flags.priceUpdateRequired = true;

  flags.manualReviewRequired = reasons.length > 0 && !isLocked;

  let riskScore = 0;
  if (flags.lossMaking) riskScore += 40;
  if (flags.marginRisk) riskScore += 20;
  if (flags.costIncreased) riskScore += 15;
  if (flags.costUnknown) riskScore += 15;
  if (matchConfidence === 'Low') riskScore += 10;
  if (matchConfidence === 'None') riskScore += 25;
  if (flags.multipleMatches) riskScore += 15;
  if (flags.duplicateCode) riskScore += 10;
  if (flags.bigPriceChange) riskScore += 15;
  if (flags.importedCostMismatch) riskScore += 10;
  if (flags.invalidPrice) riskScore += 20;
  if (flags.overpricingRisk) riskScore += 5;
  riskScore = Math.min(100, riskScore);

  return { flags, reasons, riskScore, costChangePct };
}

export function computeRowEconomics(row, { whs, salesBooks = whs, range }) {
  const matchFirm = row.matched_firm || row.firm;
  const history = (row.matched_tally_name || row.product_code) ? getPurchaseHistory(whs, { firm: '__combined__', tallyName: row.matched_tally_name, productCode: row.product_code }) : [];
  const sales = row.matched_tally_name ? getSalesFacts(salesBooks, { firm: matchFirm, tallyName: row.matched_tally_name, range }) : { salesQty: 0, salesValue: 0, lastSaleDate: '' };
  const cost = computeCost(history, { costMethod: row.cost_method, manualLockedCost: row.manual_locked_cost, isLocked: !!row.is_locked, importedCost: row.base_cost_imported });
  const expenses = computeExpenses(cost.selectedCost, {
    freightPct: row.freight_pct, additionalCost: row.additional_cost, packingCost: row.packing_cost, handlingCost: row.handling_cost,
    bufferPct: row.buffer_pct, gstPaid: row.gst_paid, expenseMode: row.expense_mode, lastPurchaseQty: history[0]?.qty || 1,
  });
  const margins = computeMargins({ sellingPrice: row.selling_price, safeCost: expenses.safeCost, targetMarginPct: row.target_margin_pct, salesQty: sales.salesQty });
  const suggestedPriceRaw = margins.requiredSellingPrice;
  const suggestedPrice = roundPrice(suggestedPriceRaw, row.rounding_rule);
  const rlp = computeRLP(row.selling_price, row.discount_pct);
  const review = computeReviewFlags({
    cost, expenses, margins, sellingPrice: row.selling_price, previousSellingPrice: row.previous_selling_price,
    targetMarginPct: row.target_margin_pct, matchConfidence: row.match_confidence, matchMethod: row.match_method, statuses: row._statuses || [],
    purchaseHistoryLength: history.length, isLocked: !!row.is_locked, manualLockedCost: row.manual_locked_cost,
    lowestCompetitorPrice: row._lowestCompetitorPrice ?? null,
    isDuplicateCode: !!row._isDuplicateCode, invalidPrice: row.selling_price == null || Number.isNaN(row.selling_price) || row.selling_price <= 0,
    importedCost: row.base_cost_imported, costMethodUsed: cost.costMethodUsed,
  });
  const restriction = (row._statuses || []).length ? getProductStatusMarketRestrictions(row._statuses) : null;

  return {
    cost, expenses, margins, sales, suggestedPriceRaw, suggestedPrice, rlp, review, restriction,
    purchaseHistory: history.slice(0, 10),
  };
}
