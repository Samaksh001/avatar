import { productRowsOf } from './productRows.mjs';
import { resolveWarehouses, listCompanies, shopNames, townsByShop } from './warehouseRuntime.mjs';
import { normName, round2, sameGroupName, previousPeriod, OWN_BRAND, isOwnGoods, isAvatarItem } from './util.mjs';
import { inRange } from './reports.mjs';
import { ownFirmTest } from './ownParties.mjs';
import { countsAsSale, saleQty, saleValue } from './salesValue.mjs';
import { openMetaDb } from './metaDbRuntime.mjs';
import { resolveShopTown } from './townOfShop.mjs';
import { loadLocationMaster } from './geoMarket/locationMaster.mjs';
import { loadAliases as loadGeoAliases, loadOverridesByFirm as loadGeoFixes } from './geoMarket/geoStore.mjs';

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS market_overrides (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ledger_key TEXT NOT NULL,
      firm TEXT NOT NULL,
      ledger_name TEXT NOT NULL,
      city TEXT,
      district TEXT,
      state TEXT,
      market_label TEXT,
      note TEXT,
      updated_by TEXT DEFAULT 'admin',
      updated_at TEXT NOT NULL,
      UNIQUE(ledger_key, firm)
    );
    CREATE INDEX IF NOT EXISTS idx_mo_firm ON market_overrides(firm);
  `);
}
function getDb() {
  const db = openMetaDb();
  ensureSchema(db);
  return db;
}

const UNKNOWN_MARKET = Object.freeze({ city: '', district: '', state: '', marketLabel: '(Unknown Market)', source: 'unknown', confidence: 'Low' });

export function shopTownsFor(wh) {
  let aliases = []; let fixes = null;
  try { aliases = loadGeoAliases(); } catch {  }
  try { fixes = loadGeoFixes().get(wh.periodOf || wh.firm) || null; } catch {  }
  const master = loadLocationMaster(aliases);
  return (ledger) => resolveShopTown(ledger, master, fixes?.get(normName(ledger.name)));
}

export function resolveMarket(ledger, override, townOf) {
  if (override) {
    return {
      city: override.city || '', district: override.district || '', state: override.state || ledger.state || '',
      marketLabel: override.market_label || override.city || override.district || ledger.salesmen || '(Unknown Market)',
      source: 'manual_override', confidence: 'High',
    };
  }
  const loc = (townOf || ((l) => resolveShopTown(l, loadLocationMaster([]), null)))(ledger);
  return {
    city: loc.city || '', district: loc.district || '', state: loc.state || ledger.state || '',
    marketLabel: loc.marketLabel || '(Unknown Market)', source: loc.source || 'unknown', confidence: loc.confidence || 'Low',
  };
}

function loadOverridesByFirm() {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM market_overrides').all();
  db.close();
  return townsByShop(rows);
}

function buildMarketIndex(wh, overridesByFirm) {
  const overrides = overridesByFirm.get(wh.periodOf || wh.firm); 
  const townOf = shopTownsFor(wh);
  const idx = new Map();
  for (const l of wh.ledgersArr) {
    const override = overrides ? overrides.get(normName(l.name)) : undefined;
    idx.set(normName(l.name), resolveMarket(l, override, townOf));
  }
  return idx;
}

export function itemKeyOf(firm, tallyName) {
  return `${firm.toLowerCase().trim()}::${(tallyName || '').toLowerCase().trim()}`;
}

export function loadProductIntel(firms = null) {
  try {
    const db = openMetaDb();
    const piByKey = new Map((firms ? productRowsOf(db, firms) : db.prepare('SELECT * FROM product_intelligence').all()).map((r) => [r.item_key, r]));
    const statusByKey = new Map();
    for (const r of db.prepare('SELECT item_key, status FROM product_statuses').all()) {
      if (!statusByKey.has(r.item_key)) statusByKey.set(r.item_key, []);
      statusByKey.get(r.item_key).push(r.status);
    }
    db.close();
    return { piByKey, statusByKey };
  } catch {
    return { piByKey: new Map(), statusByKey: new Map() };
  }
}

/** Changes when a product is marked, sorted again or gets a status, so figures kept from before are worked out afresh. */
export function productIntelVersion() {
  let db;
  try {
    db = openMetaDb();
    const p = db.prepare('SELECT COUNT(*) n, MAX(updated_at) at FROM product_intelligence').get();
    const s = db.prepare('SELECT COUNT(*) n, MAX(rowid) last FROM product_statuses').get();
    return `${p.n}|${p.at || ''}|${s.n}|${s.last || 0}`;
  } catch { return ''; } finally { try { db?.close(); } catch { /* already closed */ } }
}

export function loadProductStatuses() {
  try {
    const db = openMetaDb();
    db.prepare('SELECT * FROM product_intelligence LIMIT 1').get();
    const statusByKey = new Map();
    for (const r of db.prepare('SELECT item_key, status FROM product_statuses').all()) {
      if (!statusByKey.has(r.item_key)) statusByKey.set(r.item_key, []);
      statusByKey.get(r.item_key).push(r.status);
    }
    db.close();
    return { statusByKey };
  } catch {
    return { statusByKey: new Map() };
  }
}

export function getProductStatusMarketRestrictions(statuses) {
  const has = (s) => statuses && statuses.includes(s);
  if (!statuses || statuses.length === 0) {
    return { pushAllowed: 'Unknown', recommendation: 'Product Intelligence status not configured.', warning: 'Product Intelligence status not configured.', severity: 'warn' };
  }
  if (has('Do Not Push') || has('Complaint Issue')) {
    return { pushAllowed: 'No', recommendation: 'Do not push aggressively due to product status. Service existing demand only.', warning: null, severity: 'block' };
  }
  if (has('Product Issue')) {
    return { pushAllowed: 'Limited', recommendation: 'Controlled push only — review the logged product issue before expanding.', warning: null, severity: 'caution' };
  }
  if (has('Cost Issue')) {
    return { pushAllowed: 'Careful', recommendation: 'Push only where movement already exists; margin is tight at current cost.', warning: null, severity: 'caution' };
  }
  if (has('Dead Stock')) {
    return { pushAllowed: 'Liquidation only', recommendation: 'Liquidate existing stock; do not push for new demand.', warning: null, severity: 'caution' };
  }
  if (has('Range Keeper')) {
    return { pushAllowed: 'Yes', recommendation: 'Increase presence in missing important retailers (range item).', warning: null, severity: 'ok' };
  }
  if (has('High Potential') || has('Priority Push') || has('New Launch') || has('Selling')) {
    return { pushAllowed: 'Yes', recommendation: 'Expand in strong/medium markets.', warning: null, severity: 'ok' };
  }
  return { pushAllowed: 'Yes', recommendation: 'No restrictive status on file — standard push rules apply.', warning: null, severity: 'ok' };
}

export const STRATEGIC_PRIORITY = (statuses) => {
  if (statuses.includes('High Potential') || statuses.includes('Priority Push')) return 1.0;
  if (statuses.includes('New Launch')) return 0.8;
  if (statuses.includes('Range Keeper')) return 0.6;
  if (statuses.includes('Selling')) return 0.5;
  return 0.3;
};

function buildFacts(whs, { range, rootStockGroup = OWN_BRAND } = {}) {
  const overridesByFirm = loadOverridesByFirm();
  const { piByKey, statusByKey } = loadProductIntel(whs.map((wh) => wh.periodOf || wh.firm));
  const isOwnFirm = ownFirmTest();
  const facts = [];
  for (const wh of whs) {
    const marketIdx = buildMarketIndex(wh, overridesByFirm);
    for (const it of wh.items) {
      if (!countsAsSale(it, isOwnFirm)) continue;
      if (rootStockGroup === OWN_BRAND ? !isOwnGoods(it) : rootStockGroup && !sameGroupName(it.rootStockGroup, rootStockGroup)) continue;
      if (range && !inRange(it.date, range)) continue;
      const mk = marketIdx.get(normName(it.party)) || UNKNOWN_MARKET;
      const key = itemKeyOf(wh.periodOf || wh.firm, it.name); 
      const pi = piByKey.get(key);
      const statuses = statusByKey.get(key) || [];
      const classification = pi?.classification || (isAvatarItem(it) ? 'Avatar' : 'Unknown');
      facts.push({
        firm: wh.periodOf || wh.firm, voucherId: wh.isPeriodView ? `${wh.firm}:${it.voucherId}` : it.voucherId, date: it.date, party: it.party,
        market: mk.marketLabel, city: mk.city, district: mk.district, state: mk.state,
        source: mk.source, confidence: mk.confidence,
        product: it.name, directStockGroup: it.directStockGroup, parentStockGroup: it.parentStockGroup,
        rootStockGroup: it.rootStockGroup, category: it.category, salesmenRoute: mk.salesmenRoute || '',
        classification, statuses, pushPriority: pi?.push_priority || 'Normal',
        qty: saleQty(it),
        amount: saleValue(it),
        cls: it.cls,
      });
    }
  }
  return facts;
}

export function eligibleRetailersByMarket(facts) {
  const byMarket = new Map(); 
  for (const f of facts) {
    if (!byMarket.has(f.market)) byMarket.set(f.market, new Set());
    byMarket.get(f.market).add(f.party);
  }
  return byMarket;
}

export const prevRangeOf = previousPeriod;

export function growthPercent(curr, prev) {
  if (prev <= 0) return curr > 0 ? null : 0;
  return round2(((curr - prev) / prev) * 100);
}

export function clamp01(n) { return Math.max(0, Math.min(1, n)); }

export function marketFitScore({ salesValue, maxSalesValue, retailerCount, maxRetailerCount, repeatRate, growthPct, severity }) {
  const salesScore = maxSalesValue > 0 ? clamp01(salesValue / maxSalesValue) * 35 : 0;
  const retailerScore = maxRetailerCount > 0 ? clamp01(retailerCount / maxRetailerCount) * 25 : 0;
  const repeatScore = clamp01(repeatRate) * 20;
  const growthScore = growthPct == null ? 10 : clamp01((growthPct + 50) / 100) * 20;
  const statusPenalty = severity === 'block' ? 40 : severity === 'caution' ? 15 : 0;
  const score = Math.max(0, Math.min(100, Math.round(salesScore + retailerScore + repeatScore + growthScore - statusPenalty)));
  return { score, factors: { salesScore: round2(salesScore), retailerScore: round2(retailerScore), repeatScore: round2(repeatScore), growthScore: round2(growthScore), statusPenalty } };
}

export function riskScore({ statuses, salesValue, maxSalesValue }) {
  let score = 0; const factors = [];
  if (statuses.includes('Complaint Issue')) { score += 35; factors.push('Complaint Issue (+35)'); }
  if (statuses.includes('Product Issue')) { score += 25; factors.push('Product Issue (+25)'); }
  if (statuses.includes('Do Not Push')) { score += 30; factors.push('Do Not Push (+30)'); }
  if (statuses.includes('Cost Issue')) { score += 15; factors.push('Cost Issue (+15)'); }
  if (statuses.includes('Dead Stock')) { score += 10; factors.push('Dead Stock (+10)'); }
  if (score > 0 && maxSalesValue > 0) {
    const amp = clamp01(salesValue / maxSalesValue) * 20;
    score += amp; factors.push(`Sales concentration amplifier (+${round2(amp)})`);
  }
  return { score: Math.max(0, Math.min(100, Math.round(score))), factors };
}

export const OPPORTUNITY_FORMULA =
  'Opportunity Score = 30%×(active retailer base) + 20%×(category demand) + 15%×(Avatar underpenetration) ' +
  '+ 15%×(growth trend) + 10%×(product strategic priority) + 10%×(salesman performance) ' +
  '− penalties for Complaint Issue (−25), Product Issue (−15), Do Not Push (−30), weak repeat purchase (−10).';

export function opportunityScore({ eligibleRetailers, maxEligibleRetailers, categoryDemand, maxCategoryDemand, underpenetration, growthPct, statuses, repeatRate, salesmanPerf }) {
  const retailerBaseScore = maxEligibleRetailers > 0 ? clamp01(eligibleRetailers / maxEligibleRetailers) * 30 : 0;
  const demandScore = maxCategoryDemand > 0 ? clamp01(categoryDemand / maxCategoryDemand) * 20 : 0;
  const underpenScore = clamp01(underpenetration) * 15;
  const growthScore = growthPct == null ? 7.5 : clamp01((growthPct + 50) / 100) * 15;
  const priorityScore = clamp01(STRATEGIC_PRIORITY(statuses)) * 10;
  const salesmanScore = clamp01(salesmanPerf) * 10;
  let raw = retailerBaseScore + demandScore + underpenScore + growthScore + priorityScore + salesmanScore;
  const penalties = [];
  if (statuses.includes('Complaint Issue')) { raw -= 25; penalties.push('Complaint Issue (−25)'); }
  if (statuses.includes('Product Issue')) { raw -= 15; penalties.push('Product Issue (−15)'); }
  if (statuses.includes('Do Not Push')) { raw -= 30; penalties.push('Do Not Push (−30)'); }
  if (repeatRate < 0.2) { raw -= 10; penalties.push('Weak repeat purchase (−10)'); }
  return {
    score: Math.max(0, Math.min(100, Math.round(raw))),
    factors: { retailerBaseScore: round2(retailerBaseScore), demandScore: round2(demandScore), underpenScore: round2(underpenScore), growthScore: round2(growthScore), priorityScore: round2(priorityScore), salesmanScore: round2(salesmanScore), penalties },
  };
}

export function getMarketOverview(whs, { range, rootStockGroup = OWN_BRAND } = {}) {
  const facts = buildFacts(whs, { range, rootStockGroup });
  const markets = new Set(), cities = new Set(), districts = new Set(), retailers = new Set(), products = new Set();
  let totalSales = 0, totalQty = 0, unknownSales = 0, complaintSales = 0, doNotPushSales = 0;
  for (const f of facts) {
    markets.add(f.market);
    if (f.city) cities.add(f.city);
    if (f.district) districts.add(f.district);
    retailers.add(f.party);
    products.add(f.product);
    totalSales += f.amount; totalQty += f.qty;
    if (f.source === 'unknown') unknownSales += f.amount;
    if (f.statuses.includes('Complaint Issue')) complaintSales += f.amount;
    if (f.statuses.includes('Do Not Push')) doNotPushSales += f.amount;
  }
  const perf = getMarketPerformance(whs, { range, rootStockGroup, marketLevel: 'marketLabel' });
  const strong = perf.rows.filter((r) => r.classification === 'Strong').length;
  const weak = perf.rows.filter((r) => r.classification === 'Weak').length;
  const opportunityValue = perf.rows.reduce((a, r) => a + (r.opportunityScore >= 60 ? r.totalSales * 0.25 : 0), 0);
  const rk = getRangeKeeperMarketPresence(whs, { range, rootStockGroup });
  const rkMissingMarkets = new Set(rk.rows.filter((r) => r.presencePercent < 50).map((r) => r.market)).size;
  const highPotentialMarkets = perf.rows.filter((r) => r.opportunityScore >= 70).length;

  return {
    totalSales: round2(totalSales), totalQty: round2(totalQty),
    activeMarkets: markets.size, activeCities: cities.size, activeDistricts: districts.size,
    activeRetailers: retailers.size, activeProducts: products.size,
    strongMarkets: strong, weakMarkets: weak,
    marketOpportunityValue: round2(opportunityValue),
    complaintIssueSales: round2(complaintSales), doNotPushSales: round2(doNotPushSales),
    unknownMarketSales: round2(unknownSales),
    highPotentialMarkets, rangeKeeperMissingMarkets: rkMissingMarkets,
  };
}

export function getMarketPerformance(whs, { range, rootStockGroup = OWN_BRAND, marketLevel = 'marketLabel' } = {}) {
  const facts = buildFacts(whs, { range, rootStockGroup });
  const prevRange = prevRangeOf(range);
  const prevFacts = prevRange ? buildFacts(whs, { range: prevRange, rootStockGroup }) : [];

  const levelKey = (f) => {
    if (marketLevel === 'city') return f.city || '(Unknown Market)';
    if (marketLevel === 'district') return f.district || '(Unknown Market)';
    if (marketLevel === 'salesmenRoute') return f.salesmenRoute || f.market;
    return f.market;
  };

  const agg = new Map(); 
  for (const f of facts) {
    const key = levelKey(f);
    if (!agg.has(key)) agg.set(key, {
      market: key, city: f.city, district: f.district, source: f.source, confidence: f.confidence,
      totalSales: 0, totalQty: 0, retailers: new Set(), products: new Set(), categories: new Set(),
      productSales: new Map(), categorySales: new Map(), statusesPresent: new Set(),
    });
    const a = agg.get(key);
    a.totalSales += f.amount; a.totalQty += f.qty;
    a.retailers.add(f.party); a.products.add(f.product); a.categories.add(f.rootStockGroup);
    a.productSales.set(f.product, (a.productSales.get(f.product) || 0) + f.amount);
    a.categorySales.set(f.category, (a.categorySales.get(f.category) || 0) + f.amount);
    for (const s of f.statuses) a.statusesPresent.add(s);
  }
  const prevByKey = new Map();
  for (const f of prevFacts) {
    const key = levelKey(f);
    prevByKey.set(key, (prevByKey.get(key) || 0) + f.amount);
  }
  const voucherSetByMarketRetailer = new Map();
  for (const f of facts) {
    const key = `${levelKey(f)}::${f.party}`;
    if (!voucherSetByMarketRetailer.has(key)) voucherSetByMarketRetailer.set(key, new Set());
    voucherSetByMarketRetailer.get(key).add(f.voucherId);
  }

  const rowsRaw = [...agg.values()].map((a) => {
    const repeatCount = [...a.retailers].filter((p) => (voucherSetByMarketRetailer.get(`${a.market}::${p}`)?.size || 0) > 1).length;
    const repeatRate = a.retailers.size > 0 ? repeatCount / a.retailers.size : 0;
    const prev = prevByKey.get(a.market) || 0;
    const growthPct = growthPercent(a.totalSales, prev);
    const topProduct = [...a.productSales.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] || '';
    const topCategory = [...a.categorySales.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] || '';
    const restriction = getProductStatusMarketRestrictions([...a.statusesPresent]);
    return { ...a, repeatRate, growthPct, topProduct, topCategory, restriction };
  });

  const maxSales = Math.max(1, ...rowsRaw.map((r) => r.totalSales));
  const maxRetailers = Math.max(1, ...rowsRaw.map((r) => r.retailers.size));

  const prelim = rowsRaw.map((r) => {
    const fit = marketFitScore({
      salesValue: r.totalSales, maxSalesValue: maxSales, retailerCount: r.retailers.size, maxRetailerCount: maxRetailers,
      repeatRate: r.repeatRate, growthPct: r.growthPct, severity: r.restriction.severity,
    });
    return { r, fitScore: fit.score, fit };
  });
  const sortedScores = prelim.map((p) => p.fitScore).slice().sort((a, b) => a - b);
  const pct = (p) => sortedScores[Math.min(sortedScores.length - 1, Math.floor(sortedScores.length * p))];
  const strongCut = pct(0.7), weakCut = pct(0.3);

  const scored = prelim.map(({ r, fit }) => {
    const risk = riskScore({ statuses: [...r.statusesPresent], salesValue: r.totalSales, maxSalesValue: maxSales });
    const opp = opportunityScore({
      eligibleRetailers: r.retailers.size, maxEligibleRetailers: maxRetailers,
      categoryDemand: r.totalSales, maxCategoryDemand: maxSales,
      underpenetration: 1 - clamp01(r.retailers.size / maxRetailers),
      growthPct: r.growthPct, statuses: [...r.statusesPresent], repeatRate: r.repeatRate, salesmanPerf: clamp01(r.totalSales / maxSales),
    });
    const trend = r.growthPct == null ? 'New' : r.growthPct > 5 ? 'Rising' : r.growthPct < -5 ? 'Declining' : 'Stable';
    const classification = fit.score >= strongCut && fit.score > 0 ? 'Strong' : fit.score <= weakCut ? 'Weak' : 'Average';
    return {
      market: r.market, city: r.city, district: r.district, source: r.source, confidence: r.confidence,
      totalSales: round2(r.totalSales), totalQty: round2(r.totalQty),
      retailerCount: r.retailers.size, activeRetailerCount: r.retailers.size,
      avatarProductCount: r.products.size, avatarCategoryCount: r.categories.size,
      topProduct: r.topProduct, topCategory: r.topCategory,
      growthPercent: r.growthPct, trend,
      penetrationScore: fit.score, opportunityScore: opp.score, riskScore: risk.score,
      marketFitFactors: fit.factors, opportunityFactors: opp.factors, riskFactors: risk.factors,
      classification, pushAllowed: r.restriction.pushAllowed, recommendation: r.restriction.recommendation,
    };
  }).sort((a, b) => b.totalSales - a.totalSales);

  return { rows: scored, total: { sales: round2(scored.reduce((a, r) => a + r.totalSales, 0)), qty: round2(scored.reduce((a, r) => a + r.totalQty, 0)) } };
}

export function getProductMarketPerformance(whs, { range, rootStockGroup = OWN_BRAND, product, status, market } = {}) {
  const facts = buildFacts(whs, { range, rootStockGroup });
  const prevRange = prevRangeOf(range);
  const prevFacts = prevRange ? buildFacts(whs, { range: prevRange, rootStockGroup }) : [];

  const agg = new Map(); 
  for (const f of facts) {
    if (product && f.product !== product) continue;
    if (market && f.market !== market) continue;
    if (status && !f.statuses.includes(status)) continue;
    const key = `${f.product}::${f.market}`;
    if (!agg.has(key)) agg.set(key, {
      product: f.product, statuses: f.statuses, market: f.market, city: f.city, district: f.district,
      totalSales: 0, totalQty: 0, retailers: new Map(), lastSaleDate: '',
    });
    const a = agg.get(key);
    a.totalSales += f.amount; a.totalQty += f.qty;
    a.retailers.set(f.party, (a.retailers.get(f.party) || 0) + 1);
    if (f.date > a.lastSaleDate) a.lastSaleDate = f.date;
  }
  const prevByKey = new Map();
  for (const f of prevFacts) {
    const key = `${f.product}::${f.market}`;
    prevByKey.set(key, (prevByKey.get(key) || 0) + f.amount);
  }

  const rowsRaw = [...agg.values()];
  const maxSales = Math.max(1, ...rowsRaw.map((r) => r.totalSales));
  const maxRetailers = Math.max(1, ...rowsRaw.map((r) => r.retailers.size));

  const rows = rowsRaw.map((r) => {
    const repeatRetailers = [...r.retailers.values()].filter((c) => c > 1).length;
    const repeatRate = r.retailers.size > 0 ? repeatRetailers / r.retailers.size : 0;
    const prev = prevByKey.get(`${r.product}::${r.market}`) || 0;
    const growthPct = growthPercent(r.totalSales, prev);
    const restriction = getProductStatusMarketRestrictions(r.statuses);
    const fit = marketFitScore({ salesValue: r.totalSales, maxSalesValue: maxSales, retailerCount: r.retailers.size, maxRetailerCount: maxRetailers, repeatRate, growthPct, severity: restriction.severity });
    return {
      product: r.product, statuses: r.statuses, market: r.market, city: r.city, district: r.district,
      sales: round2(r.totalSales), quantity: round2(r.totalQty),
      retailerCount: r.retailers.size, repeatRetailerCount: repeatRetailers, lastSaleDate: r.lastSaleDate,
      growthPercent: growthPct, marketFitScore: fit.score, marketFitFactors: fit.factors,
      pushAllowed: restriction.pushAllowed, pushWarning: restriction.warning, recommendation: restriction.recommendation,
    };
  }).sort((a, b) => b.sales - a.sales);

  return { rows, total: { sales: round2(rows.reduce((a, r) => a + r.sales, 0)) } };
}

export function getCategoryMarketPerformance(whs, { range, rootStockGroup = OWN_BRAND, level = 'direct', market } = {}) {
  const facts = buildFacts(whs, { range, rootStockGroup });
  const prevRange = prevRangeOf(range);
  const prevFacts = prevRange ? buildFacts(whs, { range: prevRange, rootStockGroup }) : [];
  const catOf = (f) => (level === 'root' ? f.rootStockGroup : level === 'parent' ? f.parentStockGroup : level === 'category' ? f.category : f.directStockGroup);

  const agg = new Map();
  for (const f of facts) {
    if (market && f.market !== market) continue;
    const cat = catOf(f);
    const key = `${cat}::${f.market}`;
    if (!agg.has(key)) agg.set(key, { category: cat, market: f.market, totalSales: 0, totalQty: 0, retailers: new Set(), products: new Set(), avatarProducts: new Set() });
    const a = agg.get(key);
    a.totalSales += f.amount; a.totalQty += f.qty;
    a.retailers.add(f.party); a.products.add(f.product);
    if (f.classification === 'Avatar') a.avatarProducts.add(f.product);
  }
  const prevByKey = new Map();
  for (const f of prevFacts) {
    const key = `${catOf(f)}::${f.market}`;
    prevByKey.set(key, (prevByKey.get(key) || 0) + f.amount);
  }

  const rowsRaw = [...agg.values()];
  const maxSales = Math.max(1, ...rowsRaw.map((r) => r.totalSales));
  const maxRetailers = Math.max(1, ...rowsRaw.map((r) => r.retailers.size));

  const rows = rowsRaw.map((r) => {
    const prev = prevByKey.get(`${r.category}::${r.market}`) || 0;
    const growthPct = growthPercent(r.totalSales, prev);
    const fit = marketFitScore({ salesValue: r.totalSales, maxSalesValue: maxSales, retailerCount: r.retailers.size, maxRetailerCount: maxRetailers, repeatRate: 0.5, growthPct, severity: 'ok' });
    const opp = opportunityScore({
      eligibleRetailers: r.retailers.size, maxEligibleRetailers: maxRetailers, categoryDemand: r.totalSales, maxCategoryDemand: maxSales,
      underpenetration: 1 - clamp01(r.retailers.size / maxRetailers), growthPct, statuses: [], repeatRate: 0.5, salesmanPerf: clamp01(r.totalSales / maxSales),
    });
    return {
      category: r.category, market: r.market, sales: round2(r.totalSales), quantity: round2(r.totalQty),
      retailerCount: r.retailers.size, productCount: r.products.size, avatarProductCount: r.avatarProducts.size,
      growthPercent: growthPct, trend: growthPct == null ? 'New' : growthPct > 5 ? 'Rising' : growthPct < -5 ? 'Declining' : 'Stable',
      weakMarketFlag: fit.score <= 35, opportunityScore: opp.score,
    };
  }).sort((a, b) => b.sales - a.sales);

  return { rows, total: { sales: round2(rows.reduce((a, r) => a + r.sales, 0)) } };
}

export function getStrongMarkets(whs, { range, rootStockGroup = OWN_BRAND } = {}) {
  const perf = getMarketPerformance(whs, { range, rootStockGroup, marketLevel: 'marketLabel' });
  const rows = perf.rows.filter((r) => r.classification === 'Strong').map((r) => ({
    market: r.market, city: r.city, district: r.district, product: r.topProduct, category: r.topCategory,
    sales: r.totalSales, quantity: r.totalQty, retailerCount: r.retailerCount, growthPercent: r.growthPercent,
    reasonStrong: [
      r.penetrationScore >= 65 ? 'high market fit score' : null,
      r.growthPercent != null && r.growthPercent > 5 ? 'growing category' : null,
      r.retailerCount > 1 ? 'multi-retailer demand' : null,
    ].filter(Boolean).join(', ') || 'high sales concentration',
    recommendedAction: 'Maintain presence; protect range from competitors; consider priority-push candidates here first.',
  }));
  return { rows, thresholdInfo: 'Strong = top ~30% of markets by Market Fit Score (sales strength + retailer base + repeat-purchase rate + growth, minus product-risk penalty), not an absolute sales target.' };
}

export function getWeakMarkets(whs, { range, rootStockGroup = OWN_BRAND } = {}) {
  const perf = getMarketPerformance(whs, { range, rootStockGroup, marketLevel: 'marketLabel' });
  const rk = getRangeKeeperMarketPresence(whs, { range, rootStockGroup });
  const missingRkByMarket = new Map();
  for (const r of rk.rows) {
    if (r.presencePercent < 50) missingRkByMarket.set(r.market, (missingRkByMarket.get(r.market) || 0) + 1);
  }
  const rows = perf.rows.filter((r) => r.classification === 'Weak').map((r) => ({
    market: r.market, product: r.topProduct, category: r.topCategory,
    expectedDemandIndicator: r.retailerCount > 0 ? 'retailers present but low movement' : 'no active retailers found',
    currentSales: r.totalSales, missingRetailers: null,
    lowRepeatRate: true,
    weakReason: [
      r.retailerCount <= 1 ? 'low retailer count' : null,
      (missingRkByMarket.get(r.market) || 0) > 0 ? `${missingRkByMarket.get(r.market)} Range Keeper product(s) missing` : null,
      r.pushAllowed === 'No' ? 'product status restricts push' : null,
    ].filter(Boolean).join(', ') || 'low penetration',
    recommendedAction: r.pushAllowed === 'No' ? 'Do not push — product status restricts expansion here.' : 'Investigate retailer coverage; consider a targeted push of Range Keeper items first.',
  }));
  return { rows, thresholdInfo: 'Weak = bottom ~30% of markets by Market Fit Score among markets with at least one active retailer (true empty territory is excluded — there is nothing to diagnose there).' };
}

export function getMarketGapReport(whs, { range, rootStockGroup = OWN_BRAND, scope = 'category', value } = {}) {
  const facts = buildFacts(whs, { range, rootStockGroup });
  const eligibleByMarket = eligibleRetailersByMarket(facts);

  const matchScope = (f) => (scope === 'product' ? f.product === value : (sameGroupName(f.rootStockGroup, value) || f.category === value || sameGroupName(f.directStockGroup, value)));
  const targets = value ? [value] : [...new Set(facts.map((f) => (scope === 'product' ? f.product : f.category)))].slice(0, 30);

  const rows = [];
  for (const target of targets) {
    const byMarket = new Map(); 
    for (const f of facts) {
      const matches = value ? matchScope(f) : (scope === 'product' ? f.product === target : f.category === target);
      if (!matches) continue;
      if (!byMarket.has(f.market)) byMarket.set(f.market, { sales: 0, retailers: new Set() });
      const a = byMarket.get(f.market);
      a.sales += f.amount; a.retailers.add(f.party);
    }
    for (const [market, eligibleSet] of eligibleByMarket) {
      const buying = byMarket.get(market);
      const buyingCount = buying ? buying.retailers.size : 0;
      const eligibleCount = eligibleSet.size;
      const missing = Math.max(0, eligibleCount - buyingCount);
      if (eligibleCount === 0 || missing === 0) continue; 
      const avgPerBuyer = buyingCount > 0 ? buying.sales / buyingCount : 0;
      const estimatedPotential = round2(avgPerBuyer * missing);
      const opportunityScorePct = round2(clamp01(missing / eligibleCount) * 100);
      rows.push({
        market, productOrCategory: target,
        totalActiveRetailers: eligibleCount, retailersBuying: buyingCount, missingRetailers: missing,
        currentSales: round2(buying ? buying.sales : 0),
        estimatedPotential, estimatedPotentialNote: 'Estimate only — average sale per existing buyer × missing retailer count. Not a guaranteed figure.',
        opportunityScore: opportunityScorePct,
        suggestedAction: buyingCount === 0 ? `No retailer in ${market} buys this yet — introduce to top-volume retailers first.` : `${missing} of ${eligibleCount} active Avatar retailers in ${market} don't buy this — targeted introduction opportunity.`,
      });
    }
  }
  rows.sort((a, b) => b.estimatedPotential - a.estimatedPotential);
  return { rows: rows.slice(0, 500) };
}

export function getMarketOpportunityReport(whs, { range, rootStockGroup = OWN_BRAND } = {}) {
  const facts = buildFacts(whs, { range, rootStockGroup });
  const prevRange = prevRangeOf(range);
  const prevFacts = prevRange ? buildFacts(whs, { range: prevRange, rootStockGroup }) : [];
  const eligibleByMarket = eligibleRetailersByMarket(facts);
  const maxEligible = Math.max(1, ...[...eligibleByMarket.values()].map((s) => s.size));

  const agg = new Map(); 
  for (const f of facts) {
    const key = `${f.market}::${f.product}`;
    if (!agg.has(key)) agg.set(key, { market: f.market, product: f.product, statuses: f.statuses, sales: 0, retailers: new Set() });
    const a = agg.get(key);
    a.sales += f.amount; a.retailers.add(f.party);
  }
  const prevByKey = new Map();
  for (const f of prevFacts) prevByKey.set(`${f.market}::${f.product}`, (prevByKey.get(`${f.market}::${f.product}`) || 0) + f.amount);

  const rowsRaw = [...agg.values()];
  const maxDemand = Math.max(1, ...rowsRaw.map((r) => r.sales));

  const rows = rowsRaw.map((r) => {
    const eligible = eligibleByMarket.get(r.market)?.size || 0;
    const underpenetration = eligible > 0 ? 1 - clamp01(r.retailers.size / eligible) : 0;
    const prev = prevByKey.get(`${r.market}::${r.product}`) || 0;
    const growthPct = growthPercent(r.sales, prev);
    const repeatRate = r.retailers.size > 0 ? clamp01(r.retailers.size / Math.max(1, eligible)) : 0;
    const opp = opportunityScore({
      eligibleRetailers: eligible, maxEligibleRetailers: maxEligible, categoryDemand: r.sales, maxCategoryDemand: maxDemand,
      underpenetration, growthPct, statuses: r.statuses, repeatRate, salesmanPerf: clamp01(r.sales / maxDemand),
    });
    const restriction = getProductStatusMarketRestrictions(r.statuses);
    return {
      market: r.market, productOrCategory: r.product, opportunityScore: opp.score, opportunityFactors: opp.factors,
      estimatedOpportunityValue: round2(r.sales * (opp.score / 100)),
      recommendedProduct: r.product, productStatus: r.statuses, pushAllowed: restriction.pushAllowed, nextAction: restriction.recommendation,
    };
  }).filter((r) => r.pushAllowed !== 'No').sort((a, b) => b.opportunityScore - a.opportunityScore);

  return { rows: rows.slice(0, 300), formula: OPPORTUNITY_FORMULA };
}

export function getMarketRiskReport(whs, { range, rootStockGroup = OWN_BRAND } = {}) {
  const facts = buildFacts(whs, { range, rootStockGroup });
  const RISK_STATUSES = ['Complaint Issue', 'Product Issue', 'Do Not Push', 'Cost Issue', 'Dead Stock'];
  const agg = new Map();
  for (const f of facts) {
    const risky = f.statuses.filter((s) => RISK_STATUSES.includes(s));
    if (!risky.length) continue;
    const key = `${f.market}::${f.product}`;
    if (!agg.has(key)) agg.set(key, { market: f.market, product: f.product, statuses: f.statuses, sales: 0, qty: 0, retailers: new Set() });
    const a = agg.get(key);
    a.sales += f.amount; a.qty += f.qty; a.retailers.add(f.party);
  }
  const rows = [...agg.values()].map((a) => {
    const restriction = getProductStatusMarketRestrictions(a.statuses);
    const risky = a.statuses.filter((s) => RISK_STATUSES.includes(s));
    const action = restriction.severity === 'block' ? 'stop push'
      : a.statuses.includes('Cost Issue') ? 'review product'
      : a.statuses.includes('Dead Stock') ? 'service existing demand only'
      : 'admin approval required';
    return {
      market: a.market, product: a.product, status: risky.join(', '), sales: round2(a.sales), qty: round2(a.qty),
      retailerCount: a.retailers.size,
      riskReason: risky.includes('Complaint Issue') ? 'Complaint Issue product still selling here'
        : risky.includes('Do Not Push') ? 'Do Not Push product has active sales here'
        : risky.includes('Product Issue') ? 'Product Issue item being pushed'
        : risky.includes('Cost Issue') ? 'Cost Issue product movement concentrated here'
        : 'Dead Stock product still moving here',
      action,
    };
  }).sort((a, b) => b.sales - a.sales);
  return { rows };
}

export const RANGE_PRESENCE_FORMULA = 'Range Presence % = (retailers buying this Range Keeper product ÷ eligible active Avatar retailers in that market) × 100';

export function getRangeKeeperMarketPresence(whs, { range, rootStockGroup = OWN_BRAND } = {}) {
  const facts = buildFacts(whs, { range, rootStockGroup });
  const eligibleByMarket = eligibleRetailersByMarket(facts);
  const rkFacts = facts.filter((f) => f.statuses.includes('Range Keeper'));

  const agg = new Map();
  for (const f of rkFacts) {
    const key = `${f.product}::${f.market}`;
    if (!agg.has(key)) agg.set(key, { product: f.product, market: f.market, sales: 0, qty: 0, retailers: new Set() });
    const a = agg.get(key);
    a.sales += f.amount; a.qty += f.qty; a.retailers.add(f.party);
  }
  const rows = [...agg.values()].map((a) => {
    const eligible = eligibleByMarket.get(a.market)?.size || 0;
    const buying = a.retailers.size;
    const missing = Math.max(0, eligible - buying);
    const presencePercent = eligible > 0 ? round2((buying / eligible) * 100) : 0;
    return {
      product: a.product, market: a.market, eligibleRetailerCount: eligible, retailersBuying: buying,
      missingRetailers: missing, presencePercent, sales: round2(a.sales), qty: round2(a.qty),
      recommendation: presencePercent >= 80 ? 'Well-ranged — maintain.' : presencePercent >= 50 ? `Increase presence — ${missing} eligible retailer(s) missing.` : `Low range presence — ${missing} eligible retailer(s) missing this range item.`,
    };
  }).sort((a, b) => a.presencePercent - b.presencePercent);
  return { rows, formula: RANGE_PRESENCE_FORMULA };
}

export function getMarketDiagnostics(whs, { range, rootStockGroup = OWN_BRAND } = {}) {
  const facts = buildFacts(whs, { range, rootStockGroup });
  const bySource = { ledger_city: 0, ledger_district: 0, parsed_address: 0, ledger_group_route: 0, salesman_route: 0, manual_override: 0, unknown: 0 };
  const retailerSource = new Map(); 
  const retailerSales = new Map();
  for (const f of facts) {
    if (!retailerSource.has(f.party)) retailerSource.set(f.party, f.source);
    retailerSales.set(f.party, (retailerSales.get(f.party) || 0) + f.amount);
  }
  for (const source of retailerSource.values()) bySource[source] = (bySource[source] || 0) + 1;

  const unknownSales = [...retailerSales.entries()].filter(([p]) => retailerSource.get(p) === 'unknown');
  const totalUnknownSales = round2(unknownSales.reduce((a, [, s]) => a + s, 0));

  const LOW_CONF_SOURCES = new Set(['unknown', 'ledger_group_route', 'salesman_route']);
  const lowConfidence = [...retailerSales.entries()].filter(([p]) => LOW_CONF_SOURCES.has(retailerSource.get(p)));
  const topUnresolved = lowConfidence.sort((a, b) => b[1] - a[1]).slice(0, 20)
    .map(([party, sales]) => ({ retailer: party, sales: round2(sales), source: retailerSource.get(party) }));

  return {
    totalRetailers: retailerSource.size,
    withCity: bySource.ledger_city + bySource.parsed_address,
    withDistrict: bySource.ledger_district,
    withAddressParsing: bySource.parsed_address,
    withRouteFallback: bySource.ledger_group_route + bySource.salesman_route,
    withManualOverride: bySource.manual_override,
    unknownRetailers: bySource.unknown,
    unknownMarketSales: totalUnknownSales,
    bySource,
    topUnresolvedBySales: topUnresolved,
  };
}

export function getMarketDrilldown(whs, { range, rootStockGroup = OWN_BRAND, level, market, retailer } = {}) {
  const facts = buildFacts(whs, { range, rootStockGroup });
  if (level === 'retailers') {
    const agg = new Map();
    for (const f of facts) {
      if (f.market !== market) continue;
      if (!agg.has(f.party)) agg.set(f.party, { retailer: f.party, sales: 0, qty: 0, vouchers: new Set(), lastSaleDate: '' });
      const a = agg.get(f.party);
      a.sales += f.amount; a.qty += f.qty; a.vouchers.add(f.voucherId);
      if (f.date > a.lastSaleDate) a.lastSaleDate = f.date;
    }
    const rows = [...agg.values()].map((a) => ({ retailer: a.retailer, sales: round2(a.sales), qty: round2(a.qty), voucherCount: a.vouchers.size, lastSaleDate: a.lastSaleDate }))
      .sort((a, b) => b.sales - a.sales);
    return { rows };
  }
  if (level === 'products') {
    const agg = new Map();
    for (const f of facts) {
      if (f.market !== market || f.party !== retailer) continue;
      if (!agg.has(f.product)) agg.set(f.product, { product: f.product, statuses: f.statuses, sales: 0, qty: 0, lastSaleDate: '' });
      const a = agg.get(f.product);
      a.sales += f.amount; a.qty += f.qty;
      if (f.date > a.lastSaleDate) a.lastSaleDate = f.date;
    }
    const rows = [...agg.values()].map((a) => ({ ...a, sales: round2(a.sales), qty: round2(a.qty) })).sort((a, b) => b.sales - a.sales);
    return { rows };
  }
  return { rows: [] };
}

export function miListOverrides(firm) {
  const db = getDb();
  const rows = firm && firm !== '__combined__'
    ? db.prepare('SELECT * FROM market_overrides WHERE firm = ? ORDER BY updated_at DESC').all(firm)
    : db.prepare('SELECT * FROM market_overrides ORDER BY updated_at DESC').all();
  db.close();
  return rows;
}

export function miSetOverride(payload) {
  const { firm, ledgerName, city, district, state, marketLabel, note } = payload;
  if (!firm || !ledgerName) return { ok: false, error: 'firm and ledgerName are required' };
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO market_overrides (ledger_key, firm, ledger_name, city, district, state, market_label, note, updated_by, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'admin', ?)
    ON CONFLICT(ledger_key, firm) DO UPDATE SET
      ledger_name = excluded.ledger_name, city = excluded.city, district = excluded.district,
      state = excluded.state, market_label = excluded.market_label, note = excluded.note,
      updated_by = 'admin', updated_at = excluded.updated_at
  `).run(normName(ledgerName), firm, ledgerName, city || null, district || null, state || null, marketLabel || null, note || null, now);
  db.close();
  return { ok: true };
}

export function miDeleteOverride(firm, ledgerName) {
  const db = getDb();
  db.prepare('DELETE FROM market_overrides WHERE ledger_key IN (SELECT value FROM json_each(?)) AND firm = ?').run(JSON.stringify(shopNames(firm, ledgerName).map(normName)), firm);
  db.close();
  return { ok: true };
}

export function getResolvedRetailers(whs, { search } = {}) {
  const overridesByFirm = loadOverridesByFirm();
  const rows = [];
  for (const wh of whs) {
    const overrides = overridesByFirm.get(wh.firm);
    const townOf = shopTownsFor(wh);
    for (const l of wh.isPeriodView ? [] : wh.ledgersArr) {
      if (!l.isCustomer) continue;
      if (search && !l.name.toLowerCase().includes(search.toLowerCase())) continue;
      const override = overrides ? overrides.get(normName(l.name)) : undefined;
      const resolved = resolveMarket(l, override, townOf);
      rows.push({
        firm: wh.firm, retailer: l.name, ...resolved,
        overrideCity: override?.city || '', overrideDistrict: override?.district || '',
        overrideMarketLabel: override?.market_label || '', note: override?.note || '',
        updatedBy: override?.updated_by || '', updatedAt: override?.updated_at || '',
      });
    }
  }
  return { rows: rows.slice(0, 5000) };
}
