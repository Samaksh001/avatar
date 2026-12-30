import {openMetaDb, ensureSchemaOnce} from './metaDbRuntime.mjs';
import { periodBooks, resolveWarehouses } from './warehouseRuntime.mjs';
import { checkSettings } from './settingsCheck.mjs';
import { ownFirmTest } from './ownParties.mjs';
import { countsAsSale, saleValue } from './salesValue.mjs';
import { normName, round2, isAvatarItem } from './util.mjs';
import { piProducts, isOwnProduct } from './productIntelligence.mjs';
import { orderNeeds, mustOrder } from './purchasePlan/orderNow.mjs';
import { getGeoOpportunities, getWholesaleToAvatar } from './geoMarket/engine.mjs';
import { getOverview as getFieldForceOverview } from './fieldForce.mjs';
import * as SchemeStore from './schemeStore.mjs';
import * as TaskEngine from './taskEngine.mjs';
import { listRetailers, encodeRetailerId, getRetailer } from './retailer360.mjs';

const DEFAULT_WEIGHTS = {
  historicalDemand: 0.25, retailerDepth: 0.15, marketOpportunity: 0.15, salesmanExecution: 0.10,
  wholesaleConversion: 0.10, strategicScore: 0.10, schemeImpact: 0.05, seasonalIndex: 0.05, lostOrderRecovery: 0.05,
};
const NEVER_PUSH_STATUSES = new Set(['Complaint Issue', 'Do Not Push']);

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS product_strategy_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      weights_json TEXT NOT NULL,
      updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS product_strategy_overrides (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_key TEXT NOT NULL UNIQUE,
      override_classification TEXT,
      override_note TEXT,
      author TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS product_strategy_audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_key TEXT,
      action TEXT NOT NULL,
      note TEXT,
      author TEXT DEFAULT 'admin',
      created_at TEXT NOT NULL
    );
  `);
  const s = db.prepare('SELECT id FROM product_strategy_settings WHERE id = 1').get();
  if (!s) db.prepare('INSERT INTO product_strategy_settings (id, weights_json, updated_at) VALUES (1, ?, ?)').run(JSON.stringify(DEFAULT_WEIGHTS), new Date().toISOString());
}
let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }
const now = () => new Date().toISOString();

function audit(entry) {
  db().prepare('INSERT INTO product_strategy_audit_log (item_key, action, note, author, created_at) VALUES (?,?,?,?,?)')
    .run(entry.itemKey || null, entry.action, entry.note || null, entry.author || 'admin', now());
}
export function listAudit(limit = 300) { return db().prepare('SELECT * FROM product_strategy_audit_log ORDER BY created_at DESC LIMIT ?').all(limit); }

export function getSettings() {
  const row = db().prepare('SELECT * FROM product_strategy_settings WHERE id = 1').get();
  return { ...JSON.parse(row.weights_json), updatedAt: row.updated_at };
}
const WEIGHT_RULES = Object.fromEntries(Object.keys(DEFAULT_WEIGHTS).map((k) => [k, { label: `${k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase())} weight`, type: 'number', min: 0, max: 1 }]));
export function saveSettings(patch, author) {
  const weights = checkSettings(patch, WEIGHT_RULES);
  const merged = { ...DEFAULT_WEIGHTS, ...JSON.parse(db().prepare('SELECT weights_json FROM product_strategy_settings WHERE id = 1').get().weights_json), ...weights };
  db().prepare('UPDATE product_strategy_settings SET weights_json = ?, updated_at = ? WHERE id = 1').run(JSON.stringify(merged), now());
  audit({ action: 'Formula weights updated', note: JSON.stringify(weights), author });
  return getSettings();
}

export function getOverride(itemKey) { return db().prepare('SELECT * FROM product_strategy_overrides WHERE item_key = ?').get(itemKey) || null; }
export function setOverride(itemKey, { classification, note, author }) {
  const ts = now();
  const existing = getOverride(itemKey);
  if (existing) db().prepare('UPDATE product_strategy_overrides SET override_classification = ?, override_note = ?, author = ?, updated_at = ? WHERE item_key = ?').run(classification || null, note || null, author || null, ts, itemKey);
  else db().prepare('INSERT INTO product_strategy_overrides (item_key, override_classification, override_note, author, created_at, updated_at) VALUES (?,?,?,?,?,?)').run(itemKey, classification || null, note || null, author || null, ts, ts);
  audit({ itemKey, action: `Strategy override set: ${classification}`, note, author });
  return getOverride(itemKey);
}

const clamp = (n) => Math.max(0, Math.min(100, n));
const daysSince = (ymd) => { if (!ymd) return 9999; const d = new Date(`${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`); return Math.round((Date.now() - d) / 86400000); };

function statusRiskAdjustments(statuses) {
  let penalty = 0; const negatives = [];
  if (statuses.includes('Complaint Issue')) { penalty += 40; negatives.push('Complaint Issue'); }
  if (statuses.includes('Product Issue')) { penalty += 25; negatives.push('Product Issue'); }
  if (statuses.includes('Cost Issue')) { penalty += 12; negatives.push('Cost Issue'); }
  if (statuses.includes('Dead Stock')) { penalty += 20; negatives.push('Dead Stock'); }
  if (statuses.includes('Slow Moving')) { penalty += 10; negatives.push('Slow Moving'); }
  if (statuses.includes('Do Not Push')) { penalty += 30; negatives.push('Do Not Push (admin-flagged)'); }
  return { penalty, negatives };
}
function statusBoosts(statuses) {
  let boost = 0; const positives = [];
  if (statuses.includes('Priority Push')) { boost += 15; positives.push('Priority Push (admin-flagged)'); }
  if (statuses.includes('High Potential')) { boost += 12; positives.push('High Potential'); }
  if (statuses.includes('Range Keeper')) { boost += 10; positives.push('Range Keeper'); }
  if (statuses.includes('Selling')) { boost += 8; positives.push('Strong seller'); }
  if (statuses.includes('New Launch')) { boost += 5; positives.push('New Launch (adoption potential)'); }
  return { boost, positives };
}

function buildContext(firm) {
  const whs = resolveWarehouses(firm);
  const products = piProducts(firm, { limit: 100000 })
    .rows.filter((p) => isOwnProduct({ ...p, name: p.tallyName }, p.classification));
  const needOf = orderNeeds();
  for (const p of products) p.need = needOf(p.firm, { ...p, name: p.tallyName });
  const geoOpp = getGeoOpportunities(whs, {});
  const wholesaleToAvatar = getWholesaleToAvatar(whs, {});
  const ffOverview = getFieldForceOverview({ firm });
  const schemeItems = SchemeStore.listSchemeItems({});
  const tasks = TaskEngine.listTasks({ firm });

  const marketOppByProduct = new Map();
  for (const row of (geoOpp.rows || geoOpp.topOpportunities || [])) {
    if (!row.topAvatarProduct) continue;
    const k = normName(row.topAvatarProduct);
    if (!marketOppByProduct.has(k)) marketOppByProduct.set(k, []);
    marketOppByProduct.get(k).push(row.opportunityScore ?? 50);
  }
  const wholesaleByCategory = new Map();
  for (const r of (wholesaleToAvatar.rows || [])) {
    const k = normName(r.missingAvatarCategory || r.wholesaleCategory || '');
    if (!k) continue;
    const cur = wholesaleByCategory.get(k) || { opportunityScore: 0, count: 0 };
    cur.opportunityScore += r.opportunityScore || 0; cur.count++;
    wholesaleByCategory.set(k, cur);
  }
  const schemeByProduct = new Map();
  for (const si of schemeItems) {
    const k = normName(si.item_name);
    if (!schemeByProduct.has(k)) schemeByProduct.set(k, { total: 0, verified: 0 });
    const s = schemeByProduct.get(k); s.total++; if (si.status === 'Fully Verified') s.verified++;
  }
  const avgSalesmanExecution = ffOverview.cards.totalVisits > 0 ? ffOverview.cards.productivePct : 50;
  const taskCompletionRate = tasks.length ? Math.round((tasks.filter((t) => t.status === 'Completed').length / tasks.length) * 100) : 50;

  return { whs, products, marketOppByProduct, wholesaleByCategory, schemeByProduct, avgSalesmanExecution, taskCompletionRate, ffOverview, tasks };
}

function computeStrategicScore(p, ctx) {
  const { negatives, penalty } = statusRiskAdjustments(p.statuses);
  const { positives, boost } = statusBoosts(p.statuses);
  const marketOppList = ctx.marketOppByProduct.get(normName(p.tallyName));
  const marketFit = marketOppList?.length ? Math.round(marketOppList.reduce((a, b) => a + b, 0) / marketOppList.length) : 50;
  const retailerAdoption = clamp(Math.round((p.retailerCount / Math.max(1, ctx.products.reduce((a, x) => Math.max(a, x.retailerCount), 1))) * 100));
  const wholesale = ctx.wholesaleByCategory.get(normName(p.category)) || ctx.wholesaleByCategory.get(normName(p.parentStockGroup));
  const wholesaleConversion = wholesale ? clamp(Math.round(wholesale.opportunityScore / Math.max(1, wholesale.count))) : 30;
  const scheme = ctx.schemeByProduct.get(normName(p.tallyName));
  const schemeImpact = scheme ? clamp(Math.round((scheme.verified / Math.max(1, scheme.total)) * 100)) : 0;
  const historicalSales = clamp(p.salesValue > 0 ? Math.min(100, Math.round(30 + Math.log10(p.salesValue + 1) * 10)) : 0);
  const salesmanConversion = ctx.avgSalesmanExecution;

  const marginContribution = 50;
  const base = round2(
    historicalSales * 0.20 + marketFit * 0.15 + retailerAdoption * 0.15 + salesmanConversion * 0.12 +
    wholesaleConversion * 0.12 + schemeImpact * 0.06 + marginContribution * 0.10 + 50 * 0.10 
  );
  const score = clamp(Math.round(base + boost - penalty));
  return { score, historicalSales, marketFit, retailerAdoption, salesmanConversion, wholesaleConversion, schemeImpact, marginContribution, positives, negatives };
}

export function classifyStrategic(score) {
  if (score >= 90) return 'Aggressive Expansion';
  if (score >= 75) return 'Priority Push';
  if (score >= 60) return 'Growth Focus';
  if (score >= 40) return 'Maintain';
  if (score >= 20) return 'Reduce Focus';
  return 'Do Not Push';
}

function seasonalIndex(p) {
  if (!p.lastSaleDate || p.salesQty === 0) return 50;
  const recency = daysSince(p.lastSaleDate);
  return clamp(recency <= 30 ? 70 : recency <= 90 ? 55 : 35);
}

function computeForecast(p, ctx, weights) {
  const strat = computeStrategicScore(p, ctx);
  const neverPush = p.statuses.some((s) => NEVER_PUSH_STATUSES.has(s));
  const isDeadStock = p.statuses.includes('Dead Stock');
  const isNewLaunch = p.statuses.includes('New Launch');

  const historicalDemand = isNewLaunch ? 40 : strat.historicalSales; 
  const lostOrderRecovery = 50; 
  const forecastScoreRaw =
    weights.historicalDemand * historicalDemand + weights.retailerDepth * strat.retailerAdoption +
    weights.marketOpportunity * strat.marketFit + weights.salesmanExecution * strat.salesmanConversion +
    weights.wholesaleConversion * strat.wholesaleConversion + weights.strategicScore * strat.score +
    weights.schemeImpact * strat.schemeImpact + weights.seasonalIndex * seasonalIndex(p) + weights.lostOrderRecovery * lostOrderRecovery;
  const { penalty } = statusRiskAdjustments(p.statuses);
  const forecastScore = clamp(Math.round(forecastScoreRaw - penalty * 0.5));

  const monthsOfSales = Math.max(1, Number(p.salesWindowDays || 180) / 30);
  const avgMonthlyQty = p.salesQty > 0 ? p.salesQty / monthsOfSales : 0;
  const expectedForecast = Math.round((p.salesQty || 0) * (forecastScore / 100) * (isNewLaunch ? 1.5 : 1));
  const lowerForecast = Math.round(expectedForecast * 0.75);
  const upperForecast = Math.round(expectedForecast * 1.3);
  const avgRate = p.salesQty > 0 ? p.salesValue / p.salesQty : 0;
  const forecastRevenue = Math.round(expectedForecast * avgRate);

  // Buying & safety stock decides what to order and how much. Only a product it does not cover is judged by its days of stock.
  const need = p.need;
  const stockCoverageDays = need?.daysLeft != null ? need.daysLeft : avgMonthlyQty > 0 ? Math.round((Math.max(0, p.currentStock) / avgMonthlyQty) * 30) : (p.currentStock > 0 ? 999 : 0);
  const stockoutRisk = need ? (mustOrder(need) ? 'High' : ['ordered', 'occasional-out'].includes(need.status) ? 'Medium' : 'Low')
    : stockCoverageDays < 15 ? 'High' : stockCoverageDays < 30 ? 'Medium' : 'Low';
  const overstockRisk = stockCoverageDays > 180 ? 'High' : stockCoverageDays > 90 ? 'Medium' : 'Low';
  const recommendedReorder = need ? need.buy : stockCoverageDays < 30 ? Math.max(0, Math.round(avgMonthlyQty * 2 - p.currentStock)) : 0;
  const inDays = (n) => new Date(Date.now() + 5.5 * 3600e3 + Math.max(0, Math.floor(n)) * 86400000).toISOString().slice(0, 10);
  const reorderDate = need ? (need.perDay > 0 && !need.occasional && stockCoverageDays < 45 ? inDays((Math.max(0, need.stock) + need.onOrder - need.min) / need.perDay) : null)
    : stockCoverageDays < 45 && avgMonthlyQty > 0 ? new Date(Date.now() + Math.max(0, stockCoverageDays - 15) * 86400000).toISOString().slice(0, 10) : null;

  let action = 'Maintain Current Stock';
  if (neverPush) action = 'Stop Expansion';
  else if (isDeadStock) action = 'Liquidate Stock';
  else if (need ? mustOrder(need) : stockoutRisk === 'High' && strat.score >= 60) action = 'Reorder Immediately';
  else if (need ? need.status === 'occasional-out' : stockCoverageDays < 45 && strat.score >= 40) action = 'Reorder Soon';
  else if (strat.retailerAdoption < 50 && strat.score >= 60) action = 'Increase Retailer Depth';
  else if (strat.score >= 75) action = 'Push Through Sales Team';
  else if (strat.schemeImpact === 0 && strat.score >= 60) action = 'Launch Scheme';
  else if (overstockRisk === 'High') action = 'Reduce Inventory';

  const override = getOverride(p.itemKey);
  const classification = override?.override_classification || classifyStrategic(strat.score);

  const positiveFactors = [...strat.positives];
  if (strat.marketFit >= 65) positiveFactors.push('Strong market fit');
  if (strat.wholesaleConversion >= 65) positiveFactors.push('High wholesale conversion opportunity');
  if (seasonalIndex(p) >= 65) positiveFactors.push('Recent sales momentum');
  if (strat.schemeImpact >= 50) positiveFactors.push('Scheme verification success');

  const negativeFactors = [...strat.negatives];
  if (strat.marketFit < 40) negativeFactors.push('Weak market performance');
  if (strat.retailerAdoption < 30) negativeFactors.push('Low retailer adoption');
  if (stockoutRisk === 'High') negativeFactors.push('Stockout risk');

  return {
    itemKey: p.itemKey, firm: p.book || p.firm, tallyName: p.tallyName, category: p.category, statuses: p.statuses,
    strategicScore: strat.score, classification,
    forecastMode: isDeadStock ? 'Liquidation' : 'Demand',
    pushRecommendation: !neverPush,
    pushRecommendationReason: neverPush ? `${p.statuses.find((s) => NEVER_PUSH_STATUSES.has(s))} Product` : null,
    forecastScore, lowerForecast, expectedForecast, upperForecast, forecastRevenue,
    confidenceScore: clamp(100 - Math.abs(upperForecast - lowerForecast) / Math.max(1, expectedForecast) * 50),
    stockoutRisk, overstockRisk, recommendedReorder, reorderDate, stockCoverageDays,
    retailerOpportunity: strat.retailerAdoption, marketOpportunity: strat.marketFit, salesmanOpportunity: strat.salesmanConversion,
    topPositiveFactors: positiveFactors.slice(0, 5), topNegativeFactors: negativeFactors.slice(0, 5),
    actionRecommendation: action,
    currentStock: p.currentStock, stockValue: p.stockValue, salesQty: p.salesQty, salesValue: p.salesValue, retailerCount: p.retailerCount,
    orderNow: mustOrder(need), onOrder: need?.onOrder || 0, minStock: need?.min || 0,
    monthlySalesQty: Math.round(avgMonthlyQty), salesWindowDays: Number(p.salesWindowDays || 180), lastSaleDate: p.lastSaleDate || '',
  };
}

function liquidationPlan(p, ctx) {
  const eligibleRetailers = listRetailers({ firm: p.firm, shopsOnly: true, sort: 'totalSales', limit: 20 }).rows || [];
  const monthsToClinch = p.currentStock > 0 && p.salesQty > 0 ? Math.ceil(p.currentStock / Math.max(1, p.salesQty / Math.max(1, Number(p.salesWindowDays || 180) / 30))) : null;
  return {
    itemKey: p.itemKey, tallyName: p.tallyName,
    expectedMonthsToClear: monthsToClinch,
    bestRetailers: eligibleRetailers.slice(0, 10).map((r) => r.ledgerName),
    bestMarkets: [...new Set(eligibleRetailers.map((r) => r.state))].slice(0, 5),
    suggestion: 'Bundle with a scheme or advertisement push to accelerate clearance rather than a standard demand forecast.',
  };
}

export function getProductStrategyReport({ firm } = {}) {
  const weights = getSettings();
  const ctx = buildContext(firm);
  const forecasts = ctx.products.map((p) => computeForecast({ ...p, firm, book: p.firm }, ctx, weights));
  const liquidation = ctx.products.filter((p) => p.statuses.includes('Dead Stock')).map((p) => liquidationPlan({ ...p, firm }, ctx));
  return {
    cards: {
      totalProducts: forecasts.length,
      pushRecommended: forecasts.filter((f) => f.pushRecommendation && f.classification !== 'Do Not Push').length,
      neverPush: forecasts.filter((f) => !f.pushRecommendation).length,
      deadStock: liquidation.length,
      highStockoutRisk: forecasts.filter((f) => f.stockoutRisk === 'High').length,
      reorderNow: forecasts.filter((f) => f.orderNow).length,
    },
    classificationBreakdown: ['Aggressive Expansion', 'Priority Push', 'Growth Focus', 'Maintain', 'Reduce Focus', 'Do Not Push'].map((c) => ({ classification: c, count: forecasts.filter((f) => f.classification === c).length })),
    forecasts, liquidation,
  };
}

export function getStockRiskSummary({ firm } = {}) {
  const weights = getSettings();
  const ctx = buildContext(firm);
  const forecasts = ctx.products.map((p) => computeForecast({ ...p, firm, book: p.firm }, ctx, weights));
  const high = forecasts.filter((f) => f.stockoutRisk === 'High');
  return {
    cards: {
      totalProducts: forecasts.length,
      highStockoutRisk: high.length,
      reorderNow: forecasts.filter((f) => f.orderNow).length,
    },
    topRisk: [...high].sort((a, b) => (b.salesValue || 0) - (a.salesValue || 0)).slice(0, 5).map((f) => f.tallyName),
    combined: !firm || firm === '__combined__',
  };
}

export function getRetailerDepthImpact({ firm } = {}) {
  const whs = periodBooks(firm || '__combined__');
  const isOwnFirm = ownFirmTest();
  const t = new Date(Date.now() + 5.5 * 3600e3);
  const fyStart = `${t.getUTCMonth() >= 3 ? t.getUTCFullYear() : t.getUTCFullYear() - 1}0401`;
  const isAvatar = isAvatarItem;
  const all = new Set(); const shops = new Map();
  for (const wh of whs) {
    for (const it of wh.items || []) {
      if (!countsAsSale(it, isOwnFirm) || it.date < fyStart) continue;
      const shop = shops.get(it.party) || { sales: 0, ranges: new Set() };
      shop.sales += saleValue(it);
      if (it.cls === 'SALES' && isAvatar(it)) { const path = String(it.stockGroupPath || '').split(/\s*[>›/]\s*/).filter(Boolean); const range = (path.length > 1 ? path[1] : null) || it.parentStockGroup || it.directStockGroup || '(Ungrouped)'; shop.ranges.add(range); all.add(range); }
      shops.set(it.party, shop);
    }
  }
  const possible = all.size;
  return [...shops].filter(([party, x]) => x.sales > 0 && /^\s*\d{5}\b/.test(party)).sort((a, b) => b[1].sales - a[1].sales).slice(0, 300).map(([party, x]) => ({
    retailer: party, currentCategories: x.ranges.size, possibleCategories: possible,
    depthPct: possible ? Math.round((x.ranges.size / possible) * 100) : 0,
    missingCategories: Math.max(0, possible - x.ranges.size), totalSales: round2(x.sales),
  })).sort((a, b) => a.depthPct - b.depthPct || b.totalSales - a.totalSales);
}

export function getSalesmanExecution({ firm, from, to } = {}) {
  const ff = getFieldForceOverview({ firm, from, to });
  const tasks = TaskEngine.listTasks({ firm });
  const key = (n) => String(n || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const byName = new Map();
  for (const s of ff.bySalesman) {
    const k = key(s.salesman);
    const cur = byName.get(k);
    if (!cur) { byName.set(k, { ...s, taskCompletion: 0, taskTotal: 0 }); continue; }
    const visits = cur.visits + s.visits; const productive = (cur.productive || 0) + (s.productive || 0);
    byName.set(k, { ...cur, visits, productive, flagged: (cur.flagged || 0) + (s.flagged || 0), productivePct: visits ? Math.round((productive / visits) * 100) : 0 });
  }
  for (const t of tasks) {
    const name = t.assigned_to_name || '(Unassigned)';
    const k = key(name);
    let a = byName.get(k);
    if (!a) { a = { salesman: name, visits: 0, productive: 0, flagged: 0, productivePct: 0, avgMinutes: 0, taskCompletion: 0, taskTotal: 0 }; byName.set(k, a); }
    a.taskTotal++; if (t.status === 'Completed') a.taskCompletion++;
  }
  return [...byName.values()].map((a) => ({ ...a, taskCompletionPct: a.taskTotal ? Math.round((a.taskCompletion / a.taskTotal) * 100) : 0 })).sort((a, b) => b.productivePct - a.productivePct);
}
