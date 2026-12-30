import { inRange, factFilter } from '../reports.mjs';
import { ownFirmTest } from '../ownParties.mjs';
import { countsAsSale, saleQty, saleValue } from '../salesValue.mjs';
import { normName, round2, pathContainsAnyGroup, isAvatarItem, OWN_BRAND } from '../util.mjs';
import { hasOwnBrand, ownBrandName, profileVersion } from '../companyProfileCore.mjs';
import {
  itemKeyOf, loadProductIntel, productIntelVersion, getProductStatusMarketRestrictions, STRATEGIC_PRIORITY,
  clamp01, prevRangeOf, growthPercent, marketFitScore, riskScore, opportunityScore,
  OPPORTUNITY_FORMULA, RANGE_PRESENCE_FORMULA,
} from '../marketIntelligence.mjs';
import { loadLocationMaster, aliasVersionOf, geoNorm } from './locationMaster.mjs';
import { resolveShopTown } from '../townOfShop.mjs';
import { getProfilesBulk, savedSpotsVersion } from '../retailerStore.mjs';
import { loadOverridesByFirm, loadAliases, loadWholesaleCategoryMap, loadProductRollupMap, productRollupMapVersion } from './geoStore.mjs';

const DIAG_STOP = new Set([
  'road', 'near', 'main', 'market', 'aadhar', 'adhar', 'aadhaar', 'adhaar', 'bazar', 'bazaar',
  'opp', 'opposite', 'behind', 'front', 'infront', 'shop', 'gali', 'mohalla', 'colony', 'nagar',
  'chowk', 'tiraha', 'choraha', 'chauraha', 'mandir', 'hospital', 'college', 'school', 'bank',
  'building', 'complex', 'compleex', 'house', 'floor', 'plot', 'ward', 'park', 'enclave', 'vihar',
  'area', 'stand', 'office', 'katra', 'gate', 'ground', 'industrial', 'bypass', 'mandi', 'sector',
  'station', 'civil', 'line', 'lines', 'pura', 'distt', 'dist', 'district', 'tehsil', 'village',
  'mobile', 'phone', 'contact', 'gandhi', 'nehru', 'rajendra', 'sanjay', 'shastri', 'subhash',
  'avatar', 'electricals', 'electrical', 'electronics', 'traders', 'store', 'agency',
]);


const bookNumbers = new WeakMap(); let lastBook = 0;
const bookNumber = (wh) => bookNumbers.get(wh) || (bookNumbers.set(wh, ++lastBook), lastBook);
const fixesVersion = (overrides) => `${overrides.size}@${[...overrides.values()].reduce((a, o) => (o.updated_at > a ? o.updated_at : a), '')}`;

/** A shop whose address names no town is put in the town nearest to its saved location. */
function townFromSpot(loc, spot, master) {
  if (spot?.gps_latitude == null || spot.gps_longitude == null) return loc;
  const town = master.nearestTown(spot.gps_latitude, spot.gps_longitude);
  return town ? { ...loc, city: town.city, district: town.district, state: town.state, marketLabel: town.city, lat: town.lat, lng: town.lng, source: 'saved_location', confidence: 'Medium', unresolvedReason: '' } : loc;
}

const _resCache = new Map(); 
function resolutionIndex(wh, master, overridesByFirm, aliasVersion) {
  const overrides = overridesByFirm.get(wh.periodOf || wh.firm) || new Map();
  const firm = wh.periodOf || wh.firm;
  const version = `${master.counts.cities}:${fixesVersion(overrides)}:${aliasVersion}:${bookNumber(wh)}:${savedSpotsVersion(firm)}`;
  const cacheKey = wh.isPeriodView ? `${wh.firm}@${wh.periodOf}` : wh.firm;
  const cached = _resCache.get(cacheKey);
  if (cached && cached.version === version) return cached.index;
  const index = new Map();
  let spots = null;
  for (const l of wh.ledgersArr) {
    const ov = overrides.get(normName(l.name));
    let loc = resolveShopTown(l, master, ov);
    if (!loc.city && !loc.district) loc = townFromSpot(loc, (spots ||= getProfilesBulk(firm)).get(firm + '::' + l.name), master);
    index.set(normName(l.name), loc);
  }
  _resCache.set(cacheKey, { version, index });
  return index;
}

export function cityOfParty(wh, party) { return cityReader()(wh, party); }
export function cityReader() {
  let read = null;
  const books = new Map(); 
  return (wh, party) => {
    try {
      read ||= { master: getMaster(), overrides: loadOverridesByFirm(), aliases: aliasVersionOf(loadAliases()) };
      let idx = books.get(wh);
      if (!idx) books.set(wh, idx = resolutionIndex(wh, read.master, read.overrides, read.aliases));
      const loc = idx.get(normName(party));
      return loc?.city || loc?.district || '';
    } catch { return ''; }
  };
}

function getMaster() {
  return loadLocationMaster(loadAliases());
}

function buildGeoFacts(whs, { range, ownFirmToo = false } = {}) {
  const master = getMaster();
  const overridesByFirm = loadOverridesByFirm();
  const aliasVersion = aliasVersionOf(loadAliases());
  const { piByKey, statusByKey } = loadProductIntel(whs.map((wh) => wh.periodOf || wh.firm));
  const rollupMap = loadProductRollupMap();
  const isOwnFirm = ownFirmToo ? null : ownFirmTest();
  const facts = [];
  for (const wh of whs) {
    const idx = resolutionIndex(wh, master, overridesByFirm, aliasVersion);
    for (const it of wh.items) {
      if (range && !inRange(it.date, range)) continue;
      if (!countsAsSale(it, isOwnFirm)) continue;
      const loc = idx.get(normName(it.party)) || { city: '', district: '', state: '', marketLabel: '(Unknown Market)', source: 'unknown', confidence: 'Unknown', lat: null, lng: null };
      const led = wh.ledgerByName.get(normName(it.party));
      const key = itemKeyOf(wh.periodOf || wh.firm, it.name); 
      const pi = piByKey.get(key);
      const statuses = statusByKey.get(key) || [];
      const isAvatar = isAvatarItem(it) || (!wh.isPeriodView && pi?.classification === 'Avatar');
      const classification = pi?.classification || (isAvatar ? 'Avatar' : 'Wholesale');
      let rollupName = it.name, rollupMatchedGroup = '';
      if (rollupMap.has(normName(it.directStockGroup))) { rollupName = rollupMap.get(normName(it.directStockGroup)); rollupMatchedGroup = it.directStockGroup; }
      else if (rollupMap.has(normName(it.parentStockGroup))) { rollupName = rollupMap.get(normName(it.parentStockGroup)); rollupMatchedGroup = it.parentStockGroup; }
      facts.push({
        firm: wh.periodOf || wh.firm, book: wh.firm, voucherId: wh.isPeriodView ? `${wh.firm}:${it.voucherId}` : it.voucherId, date: it.date, party: it.party,
        market: loc.marketLabel, city: loc.city, district: loc.district, state: loc.state,
        lat: loc.lat, lng: loc.lng, source: loc.source, confidence: loc.confidence,
        salesmen: led?.salesmen || '(Unassigned)', ledgerGroupPath: led?.ledgerGroupPath || '',
        product: it.name, rollupName, rollupMatchedGroup, directStockGroup: it.directStockGroup, parentStockGroup: it.parentStockGroup,
        rootStockGroup: it.rootStockGroup, stockGroupPath: it.stockGroupPath, category: it.category,
        catKey: it.parentStockGroup || it.category || '(Uncategorized)',
        classification, isAvatar, statuses, pushPriority: pi?.push_priority || 'Normal',
        qty: saleQty(it), amount: saleValue(it), cls: it.cls,
      });
    }
  }
  return facts;
}

let _factCache = { key: '', facts: null };
export function geoFactsKey(whs, range) {
  return whs.map(bookNumber).join('|') + '::' + (range ? range.from + '-' + range.to : 'all') + '::' + _resCacheVersion();
}
function geoFacts(whs, range) {
  const key = geoFactsKey(whs, range);
  if (_factCache.key === key && _factCache.facts) return _factCache.facts;
  const facts = buildGeoFacts(whs, { range });
  _factCache = { key, facts };
  return facts;
}
export function geoFactsFor(whs, range) { return geoFacts(whs, range); }
export function ledgerLocationIndex(wh) {
  return resolutionIndex(wh, getMaster(), loadOverridesByFirm(), aliasVersionOf(loadAliases()));
}
const PRODUCT_FIELDS = new Set(['stockItem', 'stockGroup', 'directStockGroup', 'rootStockGroup', 'parentStockGroup', 'stockGroupPath', 'stockCategory', 'stockGroupAny']);
const factView = (f) => ({ firm: f.firm, party: f.party, date: f.date, name: f.product, rootStockGroup: f.rootStockGroup, directStockGroup: f.directStockGroup, parentStockGroup: f.parentStockGroup, stockGroupPath: f.stockGroupPath, category: f.category });
export function focusGeoFacts(facts, whs, filters) {
  const list = (filters || []).filter((x) => x && x.field && Array.isArray(x.values) && x.values.length);
  const shopTest = factFilter(list.filter((x) => !PRODUCT_FIELDS.has(x.field)));
  const ownOnly = list.some((x) => x.field === 'rootStockGroup' && x.values.length === 1 && x.values[0] === OWN_BRAND);
  const productTest = factFilter(list.filter((x) => PRODUCT_FIELDS.has(x.field) && !(ownOnly && x.field === 'rootStockGroup')));
  const whByFirm = new Map(whs.map((w) => [w.firm, w]));
  const out = [];
  for (const f of facts) {
    const wh = whByFirm.get(f.book ?? f.firm), view = factView(f);
    if (shopTest && !shopTest(view, wh)) continue;
    const measured = (!ownOnly || !hasOwnBrand() || f.isAvatar) && (productTest ? productTest(view, wh) : true);
    out.push(measured === f.isAvatar ? f : { ...f, isAvatar: measured });
  }
  return out;
}
function _resCacheVersion() {
  return `${[...loadOverridesByFirm().values()].map(fixesVersion)}:${aliasVersionOf(loadAliases())}:${savedSpotsVersion()}:${productRollupMapVersion()}:${productIntelVersion()}:${profileVersion()}`;
}

const levelKeyOf = (level) => (f) => {
  if (level === 'district') return f.district || '(Unknown District)';
  if (level === 'state') return f.state || '(Unknown State)';
  if (level === 'salesmen') return f.salesmen || '(Unassigned)';
  if (level === 'marketLabel') return f.market || '(Unknown Market)';
  return f.city || '(Unknown Market)';
};
function factsForMarket(facts, market, level) {
  const get = level === 'district' ? (f) => f.district
    : level === 'state' ? (f) => f.state
    : level === 'salesmen' ? (f) => f.salesmen
    : (f) => (f.city || f.market);
  return facts.filter((f) => get(f) === market || f.market === market);
}

function aggregateMarkets(facts, prevFacts, level) {
  const key = levelKeyOf(level);
  const agg = new Map();
  for (const f of facts) {
    const k = key(f);
    if (!agg.has(k)) agg.set(k, {
      market: k, city: level === 'city' ? k : f.city, district: level === 'district' ? k : f.district, state: f.state,
      lat: f.lat, lng: f.lng, confidence: f.confidence, source: f.source,
      avatarSales: 0, avatarQty: 0, wholesaleSales: 0, wholesaleQty: 0,
      allRetailers: new Set(), avatarRetailers: new Set(),
      avatarProducts: new Set(), avatarCategories: new Set(), wholesaleCategories: new Set(),
      avatarProductSales: new Map(), wholesaleProductSales: new Map(),
      statusesPresent: new Set(), complaintSales: 0, doNotPushSales: 0,
      voucherByRetailer: new Map(), lastSaleDate: '',
      avatarCatByRetailer: new Map(), rkRetailers: new Set(),
    });
    const a = agg.get(k);
    a.allRetailers.add(f.party);
    if (f.date > a.lastSaleDate) a.lastSaleDate = f.date;
    if (!a.lat && f.lat) { a.lat = f.lat; a.lng = f.lng; }
    if (f.isAvatar) {
      a.avatarSales += f.amount; a.avatarQty += f.qty;
      a.avatarRetailers.add(f.party); a.avatarProducts.add(f.rollupName); a.avatarCategories.add(f.catKey);
      a.avatarProductSales.set(f.rollupName, (a.avatarProductSales.get(f.rollupName) || 0) + f.amount);
      if (!a.avatarCatByRetailer.has(f.party)) a.avatarCatByRetailer.set(f.party, new Set());
      a.avatarCatByRetailer.get(f.party).add(f.catKey);
      if (f.statuses.includes('Range Keeper')) a.rkRetailers.add(f.party);
      for (const s of f.statuses) a.statusesPresent.add(s);
      if (f.statuses.includes('Complaint Issue')) a.complaintSales += f.amount;
      if (f.statuses.includes('Do Not Push')) a.doNotPushSales += f.amount;
      if (!a.voucherByRetailer.has(f.party)) a.voucherByRetailer.set(f.party, new Set());
      a.voucherByRetailer.get(f.party).add(f.voucherId);
    } else {
      a.wholesaleSales += f.amount; a.wholesaleQty += f.qty;
      a.wholesaleCategories.add(f.catKey);
      a.wholesaleProductSales.set(f.rollupName, (a.wholesaleProductSales.get(f.rollupName) || 0) + f.amount);
    }
  }
  const prevByKey = new Map();
  for (const f of prevFacts) {
    if (!f.isAvatar) continue;
    const k = key(f);
    prevByKey.set(k, (prevByKey.get(k) || 0) + f.amount);
  }

  const rowsRaw = [...agg.values()].map((a) => {
    const repeatCount = [...a.avatarRetailers].filter((p) => (a.voucherByRetailer.get(p)?.size || 0) > 1).length;
    const repeatRate = a.avatarRetailers.size > 0 ? repeatCount / a.avatarRetailers.size : 0;
    const prev = prevByKey.get(a.market) || 0;
    const growthPct = growthPercent(a.avatarSales, prev);
    const topAvatar = [...a.avatarProductSales.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] || '';
    const topWholesale = [...a.wholesaleProductSales.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] || '';
    const restriction = getProductStatusMarketRestrictions([...a.statusesPresent]);
    const penetration = a.allRetailers.size > 0 ? a.avatarRetailers.size / a.allRetailers.size : 0;
    const catCounts = [...a.avatarCatByRetailer.values()].map((s) => s.size);
    const avgDepth = catCounts.length ? catCounts.reduce((x, y) => x + y, 0) / catCounts.length : 0;
    const depthOnly1 = catCounts.filter((c) => c <= 1).length;
    const depth2to3 = catCounts.filter((c) => c >= 2 && c <= 3).length;
    const depth4plus = catCounts.filter((c) => c >= 4).length;
    const rkPresence = a.avatarRetailers.size > 0 ? a.rkRetailers.size / a.avatarRetailers.size : 0;
    return { ...a, repeatRate, repeatCount, growthPct, topAvatar, topWholesale, restriction, penetration, avgDepth, depthOnly1, depth2to3, depth4plus, rkPresence };
  });

  const maxSales = Math.max(1, ...rowsRaw.map((r) => r.avatarSales));
  const maxRetailers = Math.max(1, ...rowsRaw.map((r) => r.avatarRetailers.size));

  const prelim = rowsRaw.map((r) => {
    const fit = marketFitScore({
      salesValue: r.avatarSales, maxSalesValue: maxSales, retailerCount: r.avatarRetailers.size, maxRetailerCount: maxRetailers,
      repeatRate: r.repeatRate, growthPct: r.growthPct, severity: r.restriction.severity,
    });
    return { r, fitScore: fit.score, fit };
  });
  const sortedScores = prelim.map((p) => p.fitScore).slice().sort((a, b) => a - b);
  const pct = (p) => sortedScores.length ? sortedScores[Math.min(sortedScores.length - 1, Math.floor(sortedScores.length * p))] : 0;
  const strongCut = pct(0.7), weakCut = pct(0.3);

  return prelim.map(({ r, fit }) => {
    const risk = riskScore({ statuses: [...r.statusesPresent], salesValue: r.avatarSales, maxSalesValue: maxSales });
    const opp = opportunityScore({
      eligibleRetailers: r.allRetailers.size, maxEligibleRetailers: Math.max(1, ...rowsRaw.map((x) => x.allRetailers.size)),
      categoryDemand: r.avatarSales + r.wholesaleSales, maxCategoryDemand: Math.max(1, ...rowsRaw.map((x) => x.avatarSales + x.wholesaleSales)),
      underpenetration: 1 - clamp01(r.penetration), growthPct: r.growthPct,
      statuses: [...r.statusesPresent], repeatRate: r.repeatRate, salesmanPerf: clamp01(r.avatarSales / maxSales),
    });
    const trend = r.growthPct == null ? 'New' : r.growthPct > 5 ? 'Rising' : r.growthPct < -5 ? 'Declining' : 'Stable';
    const classification = fit.score >= strongCut && fit.score > 0 ? 'Strong' : fit.score <= weakCut ? 'Weak' : 'Average';
    return {
      market: r.market, city: r.city || '', district: r.district || '', state: r.state || '',
      lat: r.lat ?? null, lng: r.lng ?? null, confidence: r.confidence, source: r.source,
      avatarSales: round2(r.avatarSales), avatarQty: round2(r.avatarQty),
      wholesaleSales: round2(r.wholesaleSales), wholesaleQty: round2(r.wholesaleQty),
      totalRetailers: r.allRetailers.size, retailersBuyingAvatar: r.avatarRetailers.size,
      avatarProductCount: r.avatarProducts.size, avatarCategoryCount: r.avatarCategories.size,
      wholesaleCategoryCount: r.wholesaleCategories.size,
      widthPercent: round2(r.penetration * 100), avgDepth: round2(r.avgDepth),
      depthOnly1: r.depthOnly1, depth2to3: r.depth2to3, depth4plus: r.depth4plus,
      rangeKeeperPresencePercent: round2(r.rkPresence * 100), retailersWithRangeKeeper: r.rkRetailers.size,
      penetrationPercent: round2(r.penetration * 100), repeatRate: round2(r.repeatRate * 100),
      growthPercent: r.growthPct, trend, lastSaleDate: r.lastSaleDate,
      topAvatarProduct: r.topAvatar, topWholesaleProduct: r.topWholesale,
      complaintIssueSales: round2(r.complaintSales), doNotPushSales: round2(r.doNotPushSales),
      penetrationScore: fit.score, opportunityScore: opp.score, riskScore: risk.score,
      marketFitFactors: fit.factors, opportunityFactors: opp.factors, riskFactors: risk.factors,
      classification,
      riskFlag: r.complaintSales > 0 || r.doNotPushSales > 0,
      recommendation: cityRecommendation(classification, r.penetration, r.allRetailers.size, r.avatarRetailers.size, r.restriction.severity),
    };
  }).sort((a, b) => b.avatarSales - a.avatarSales);
}

function cityRecommendation(classification, penetration, totalRet, avatarRet, severity) {
  const missing = totalRet - avatarRet;
  if (classification === 'Strong') return 'Strong market — protect range; introduce Priority-Push & New-Launch items here first.';
  if (penetration < 0.5 && totalRet >= 3) return `Underpenetrated — ${missing} active shop(s) here don't buy Avatar yet; expand Range Keeper coverage.`;
  if (classification === 'Weak') return missing > 0 ? `Weak — ${missing} shop(s) not yet converted; targeted introduction needed.` : 'Weak — low movement; investigate before investing.';
  return 'Average market — maintain and grow penetration.';
}

export function overviewTotals(facts) {
  const cities = new Set(), districts = new Set(), states = new Set();
  const avatarRetailers = new Set(), avatarProducts = new Set(), wholesaleProducts = new Set();
  let avatarSales = 0, avatarQty = 0, unknownSales = 0;
  for (const f of facts) {
    if (f.isAvatar) {
      if (f.city) cities.add(f.city);
      if (f.district) districts.add(f.district);
      if (f.state) states.add(f.state);
      avatarSales += f.amount; avatarQty += f.qty;
      avatarRetailers.add(f.party); avatarProducts.add(f.rollupName);
      if (f.source === 'unknown') unknownSales += f.amount;
    } else wholesaleProducts.add(f.rollupName);
  }
  return { cities, districts, states, avatarRetailers, avatarProducts, wholesaleProducts, avatarSales, avatarQty, unknownSales };
}
export function getGeoOverview(whs, { range, filters } = {}) {
  const facts = focusGeoFacts(geoFacts(whs, range), whs, filters);
  const { cities, districts, states, avatarRetailers, avatarProducts, wholesaleProducts, avatarSales, avatarQty, unknownSales } = overviewTotals(facts);
  const master = getMaster();
  const overridesByFirm = loadOverridesByFirm();
  const aliasVersion = aliasVersionOf(loadAliases());
  let located = 0, unknownLedgers = 0, totalLedgers = 0;
  for (const wh of whs) {
    const idx = resolutionIndex(wh, master, overridesByFirm, aliasVersion);
    for (const l of wh.isPeriodView ? [] : wh.ledgersArr) {
      if (!l.isCustomer) continue;
      totalLedgers++;
      const r = idx.get(normName(l.name));
      if (r && (r.city || r.district)) located++; else unknownLedgers++;
    }
  }
  const cityRows = aggregateMarkets(facts, [], 'city');
  const highOpp = cityRows.filter((r) => r.opportunityScore >= 60 && r.market !== '(Unknown Market)').length;
  const highRisk = cityRows.filter((r) => r.riskScore >= 50).length;

  return {
    totalLocatedLedgers: located, unknownAddressLedgers: unknownLedgers, totalCustomerLedgers: totalLedgers,
    activeCities: cities.size, activeDistricts: districts.size, activeStates: states.size,
    totalAvatarSales: round2(avatarSales), totalAvatarQty: round2(avatarQty),
    retailersBuyingAvatar: avatarRetailers.size,
    avatarProductsSold: avatarProducts.size, wholesaleProductsSold: wholesaleProducts.size,
    highOpportunityMarkets: highOpp, highRiskMarkets: highRisk, unknownMarketSales: round2(unknownSales),
  };
}

const METRIC_FIELD = {
  sales: 'avatarSales', quantity: 'avatarQty', retailers: 'retailersBuyingAvatar',
  products: 'avatarProductCount', penetration: 'penetrationPercent',
  width: 'widthPercent', depth: 'avgDepth', rangeKeeper: 'rangeKeeperPresencePercent',
  opportunity: 'opportunityScore', risk: 'riskScore',
};

const ADDS_UP = new Set(['sales', 'quantity']);
export function splitMapRows(rows, metric) {
  const field = METRIC_FIELD[metric] || 'avatarSales';
  const onMap = [], off = [];
  for (const r of rows) (r.lat != null && r.lng != null ? onMap : off).push(r);
  const value = ADDS_UP.has(metric || 'sales') ? round2(off.reduce((a, r) => a + (Number(r[field]) || 0), 0)) : null;
  return { onMap, notOnMap: { value, places: off.length } };
}
export function getMapData(whs, { range, level = 'city', metric = 'sales', filters } = {}) {
  const facts = focusGeoFacts(geoFacts(whs, range), whs, filters);
  const prevRange = prevRangeOf(range);
  const prev = prevRange ? focusGeoFacts(geoFacts(whs, prevRange), whs, filters) : [];
  const { onMap: rows, notOnMap } = splitMapRows(aggregateMarkets(facts, prev, level), metric);
  const field = METRIC_FIELD[metric] || 'avatarSales';
  const points = rows.map((r) => ({
    key: r.market, city: r.city, district: r.district, state: r.state, lat: r.lat, lng: r.lng,
    metricValue: r[field], avatarSales: r.avatarSales, retailersBuyingAvatar: r.retailersBuyingAvatar,
    penetrationPercent: r.penetrationPercent, opportunityScore: r.opportunityScore, riskScore: r.riskScore,
    classification: r.classification, confidence: r.confidence,
  }));
  return { points, metric, level, max: Math.max(0, ...points.map((p) => p.metricValue || 0)), notOnMap };
}

export function getCityIntelligence(whs, { range, ownFirmToo = false } = {}) {
  if (ownFirmToo) { const own = aggregateMarkets(buildGeoFacts(whs, { range, ownFirmToo }), [], 'city'); return { rows: own, total: totalsOf(own) }; }
  const facts = geoFacts(whs, range);
  const prevRange = prevRangeOf(range);
  const prev = prevRange ? geoFacts(whs, prevRange) : [];
  const rows = aggregateMarkets(facts, prev, 'city');
  return { rows, total: totalsOf(rows) };
}
export function getDistrictIntelligence(whs, { range } = {}) {
  const facts = geoFacts(whs, range);
  const prevRange = prevRangeOf(range);
  const prev = prevRange ? geoFacts(whs, prevRange) : [];
  const rows = aggregateMarkets(facts, prev, 'district');
  return { rows, total: totalsOf(rows) };
}
function totalsOf(rows) {
  return {
    avatarSales: round2(rows.reduce((a, r) => a + r.avatarSales, 0)),
    wholesaleSales: round2(rows.reduce((a, r) => a + r.wholesaleSales, 0)),
    retailers: rows.reduce((a, r) => a + r.retailersBuyingAvatar, 0),
  };
}

export function getMarketSummary(whs, { range, market, level = 'city' } = {}) {
  const all = geoFacts(whs, range);
  const facts = factsForMarket(all, market, level);
  let avatarSales = 0, avatarQty = 0, wholesaleSales = 0, wholesaleQty = 0;
  const allRetailers = new Set(), avatarRetailers = new Set();
  const avatarCats = new Set(), wholesaleCats = new Set();
  const monthly = new Map(); const topProducts = new Map(); const topRetailers = new Map();
  const catSplit = new Map(); const statusSplit = new Map();
  const voucherByRetailer = new Map();
  let lastSaleDate = '';
  for (const f of facts) {
    allRetailers.add(f.party);
    if (f.date > lastSaleDate) lastSaleDate = f.date;
    const mo = f.date.slice(0, 6);
    if (f.isAvatar) {
      avatarSales += f.amount; avatarQty += f.qty;
      avatarRetailers.add(f.party); avatarCats.add(f.catKey);
      monthly.set(mo, (monthly.get(mo) || 0) + f.amount);
      topProducts.set(f.rollupName, (topProducts.get(f.rollupName) || 0) + f.amount);
      topRetailers.set(f.party, (topRetailers.get(f.party) || 0) + f.amount);
      catSplit.set(f.catKey, (catSplit.get(f.catKey) || 0) + f.amount);
      const st = f.statuses.length ? f.statuses[0] : 'Unconfigured';
      statusSplit.set(st, (statusSplit.get(st) || 0) + f.amount);
      if (!voucherByRetailer.has(f.party)) voucherByRetailer.set(f.party, new Set());
      voucherByRetailer.get(f.party).add(f.voucherId);
    } else {
      wholesaleSales += f.amount; wholesaleQty += f.qty; wholesaleCats.add(f.catKey);
    }
  }
  const repeatRetailers = [...avatarRetailers].filter((p) => (voucherByRetailer.get(p)?.size || 0) > 1).length;
  const sortMap = (m, n = 10) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, value]) => ({ name, value: round2(value) }));
  return {
    market, level,
    avatarSales: round2(avatarSales), avatarQty: round2(avatarQty),
    wholesaleSales: round2(wholesaleSales), wholesaleQty: round2(wholesaleQty),
    totalRetailers: allRetailers.size, retailersBuyingAvatar: avatarRetailers.size,
    retailersNotBuyingAvatar: allRetailers.size - avatarRetailers.size,
    avatarCategories: avatarCats.size, wholesaleCategories: wholesaleCats.size,
    repeatBuyingRetailers: repeatRetailers, lastSaleDate,
    monthlyTrend: [...monthly.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([month, value]) => ({ month, value: round2(value) })),
    topProducts: sortMap(topProducts), topRetailers: sortMap(topRetailers),
    categorySplit: sortMap(catSplit), statusSplit: sortMap(statusSplit, 20),
    avatarVsWholesale: [{ name: 'Avatar', value: round2(avatarSales) }, { name: 'Wholesale', value: round2(wholesaleSales) }],
  };
}

export function getMarketLedgers(whs, { range, market, level = 'city' } = {}) {
  const master = getMaster();
  const overridesByFirm = loadOverridesByFirm();
  const aliasVersion = aliasVersionOf(loadAliases());
  const all = geoFacts(whs, range);
  const facts = factsForMarket(all, market, level);
  const byLedger = new Map();
  for (const f of facts) {
    if (!byLedger.has(f.party)) byLedger.set(f.party, { retailer: f.party, firm: f.firm, avatarSales: 0, wholesaleSales: 0, avatarProducts: new Set(), wholesaleProducts: new Set(), lastSaleDate: '' });
    const a = byLedger.get(f.party);
    if (f.isAvatar) { a.avatarSales += f.amount; a.avatarProducts.add(f.rollupName); }
    else { a.wholesaleSales += f.amount; a.wholesaleProducts.add(f.rollupName); }
    if (f.date > a.lastSaleDate) a.lastSaleDate = f.date;
  }
  const ledgerMeta = new Map();
  for (const wh of whs) {
    const idx = resolutionIndex(wh, master, overridesByFirm, aliasVersion);
    for (const l of wh.ledgersArr) ledgerMeta.set(normName(l.name), { l, res: idx.get(normName(l.name)) });
  }
  const rows = [...byLedger.values()].map((a) => {
    const m = ledgerMeta.get(normName(a.retailer));
    const l = m?.l; const res = m?.res || {};
    return {
      retailer: a.retailer, firm: a.firm,
      address: l?.address || '', city: res.city || '', district: res.district || '', state: res.state || '',
      confidence: res.confidence || 'Unknown', source: res.source || 'unknown',
      salesman: l?.salesmen || '', ledgerGroupPath: l?.ledgerGroupPath || '',
      totalSales: round2(a.avatarSales + a.wholesaleSales), avatarSales: round2(a.avatarSales), wholesaleSales: round2(a.wholesaleSales),
      avatarProducts: a.avatarProducts.size, wholesaleProducts: a.wholesaleProducts.size, lastSaleDate: a.lastSaleDate,
    };
  }).sort((a, b) => b.totalSales - a.totalSales);
  return { rows };
}

export function getMarketProducts(whs, { range, market, level = 'city', classification } = {}) {
  const all = geoFacts(whs, range);
  const facts = factsForMarket(all, market, level);
  const agg = new Map();
  for (const f of facts) {
    if (classification === 'avatar' && !f.isAvatar) continue;
    if (classification === 'wholesale' && f.isAvatar) continue;
    if (!agg.has(f.rollupName)) agg.set(f.rollupName, { product: f.rollupName, matchedStockGroup: f.rollupMatchedGroup, classification: f.classification, isAvatar: f.isAvatar, statuses: f.statuses, directStockGroup: f.directStockGroup, parentStockGroup: f.parentStockGroup, rootStockGroup: f.rootStockGroup, sales: 0, qty: 0, retailers: new Set(), repeat: new Map(), lastSaleDate: '', skuCount: new Set() });
    const a = agg.get(f.rollupName);
    a.sales += f.amount; a.qty += f.qty; a.retailers.add(f.party); a.skuCount.add(f.product);
    a.repeat.set(f.party, (a.repeat.get(f.party) || 0) + 1);
    if (f.date > a.lastSaleDate) a.lastSaleDate = f.date;
  }
  const rows = [...agg.values()].map((a) => {
    const restriction = getProductStatusMarketRestrictions(a.statuses);
    const repeatRetailers = [...a.repeat.values()].filter((c) => c > 1).length;
    return {
      product: a.product, isRolledUp: a.skuCount.size > 1, skuCount: a.skuCount.size, matchedStockGroup: a.matchedStockGroup,
      classification: a.classification, isAvatar: a.isAvatar, statuses: a.statuses,
      stockGroupPath: [a.rootStockGroup, a.parentStockGroup, a.directStockGroup].filter(Boolean).join(' / '),
      directStockGroup: a.directStockGroup, sales: round2(a.sales), quantity: round2(a.qty),
      retailerCount: a.retailers.size, repeatRetailerCount: repeatRetailers, lastSaleDate: a.lastSaleDate,
      pushAllowed: restriction.pushAllowed, pushWarning: restriction.warning, recommendation: restriction.recommendation,
    };
  }).sort((a, b) => b.sales - a.sales);
  return { rows, total: { sales: round2(rows.reduce((a, r) => a + r.sales, 0)) } };
}

export function getMarketAvatarProducts(whs, opts) {
  const { rows, total } = getMarketProducts(whs, { ...opts, classification: 'avatar' });
  const maxSales = Math.max(1, ...rows.map((r) => r.sales));
  const maxRet = Math.max(1, ...rows.map((r) => r.retailerCount));
  const enriched = rows.map((r) => {
    const repeatRate = r.retailerCount > 0 ? r.repeatRetailerCount / r.retailerCount : 0;
    const restriction = getProductStatusMarketRestrictions(r.statuses);
    const fit = marketFitScore({ salesValue: r.sales, maxSalesValue: maxSales, retailerCount: r.retailerCount, maxRetailerCount: maxRet, repeatRate, growthPct: null, severity: restriction.severity });
    return { ...r, marketFitScore: fit.score, marketFitFactors: fit.factors };
  });
  return { rows: enriched, total };
}

export function getMarketWholesaleProducts(whs, opts) {
  const all = geoFacts(whs, opts.range);
  const facts = factsForMarket(all, opts.market, opts.level || 'city');
  const avatarCatsHere = new Set(facts.filter((f) => f.isAvatar).map((f) => catKeyword(f.parentStockGroup || f.category)));
  const agg = new Map();
  for (const f of facts) {
    if (f.isAvatar) continue;
    if (!agg.has(f.rollupName)) agg.set(f.rollupName, { product: f.rollupName, category: f.parentStockGroup || f.category, sales: 0, qty: 0, retailers: new Map() });
    const a = agg.get(f.rollupName);
    a.sales += f.amount; a.qty += f.qty;
    a.retailers.set(f.party, (a.retailers.get(f.party) || 0) + f.amount);
  }
  const rows = [...agg.values()].map((a) => {
    const topRetailers = [...a.retailers.entries()].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([n]) => n);
    const avatarPresent = avatarCatsHere.has(catKeyword(a.category));
    return {
      product: a.product, category: a.category, sales: round2(a.sales), quantity: round2(a.qty),
      retailerCount: a.retailers.size, topRetailers,
      avatarPresentInCategory: avatarPresent,
      possibleAvatarOpportunity: !avatarPresent ? 'No Avatar equivalent sold here — comparison candidate' : 'Avatar active in this category here',
    };
  }).sort((a, b) => b.sales - a.sales);
  return { rows, total: { sales: round2(rows.reduce((a, r) => a + r.sales, 0)) } };
}
export function catKeyword(cat) {
  const own = new Set(geoNorm(ownBrandName()).split(' '));
  return geoNorm(cat).split(' ').filter((w) => w.length > 2 && !own.has(w) && w !== 'not' && w !== 'applicable')[0] || geoNorm(cat);
}

export function getGeoOpportunities(whs, { range } = {}) {
  const facts = geoFacts(whs, range);
  const cityRows = aggregateMarkets(facts, prevRangeOf(range) ? geoFacts(whs, prevRangeOf(range)) : [], 'city');
  const cityByName = new Map(cityRows.map((r) => [r.market, r]));

  const allRetByMarket = new Map(); const avatarProdRetByMarket = new Map(); 
  const wholesaleByMarket = new Map(); 
  for (const f of facts) {
    const m = f.city || f.market;
    if (!allRetByMarket.has(m)) allRetByMarket.set(m, new Set());
    allRetByMarket.get(m).add(f.party);
    if (f.isAvatar) {
      if (!avatarProdRetByMarket.has(m)) avatarProdRetByMarket.set(m, new Map());
      const pm = avatarProdRetByMarket.get(m);
      if (!pm.has(f.rollupName)) pm.set(f.rollupName, { statuses: f.statuses, retailers: new Set(), sales: 0 });
      pm.get(f.rollupName).retailers.add(f.party); pm.get(f.rollupName).sales += f.amount;
    } else {
      wholesaleByMarket.set(m, (wholesaleByMarket.get(m) || 0) + f.amount);
    }
  }
  const maxEligible = Math.max(1, ...[...allRetByMarket.values()].map((s) => s.size));
  const out = [];

  for (const r of cityRows) {
    if (r.market === '(Unknown Market)') continue;
    if (r.totalRetailers >= 3 && r.penetrationPercent < 50) {
      const missing = r.totalRetailers - r.retailersBuyingAvatar;
      const avgPerBuyer = round2(r.avatarSales / Math.max(1, r.retailersBuyingAvatar));
      out.push(mkOpp(r.market, r, 'Low Avatar penetration', `${r.market} (district ${r.district || '—'})`, r.avatarSales, r.wholesaleSales, missing, round2(avgPerBuyer * missing), [], 'Yes', `${missing} of ${r.totalRetailers} active shops here don't buy Avatar — expand Range Keeper coverage.`, r.opportunityScore, r.opportunityFactors, {
        method: 'average-per-buying-shop',
        note: 'What the shops here that already buy Avatar spend on average, extended to the shops that do not buy yet. It assumes a new shop behaves like an existing one, which is the assumption to argue with.',
        totalRetailers: r.totalRetailers,
        retailersBuying: r.retailersBuyingAvatar,
        missingRetailers: missing,
        avgPerBuyingRetailer: avgPerBuyer,
        baseSales: round2(r.avatarSales),
      }));
    }
  }
  for (const [m, wsales] of wholesaleByMarket) {
    const r = cityByName.get(m); if (!r || m === '(Unknown Market)') continue;
    if (wsales > 0 && r.avatarSales < wsales * 0.25 && r.totalRetailers >= 2) {
      out.push(mkOpp(m, r, 'Wholesale strong, Avatar weak', `Wholesale ₹${Math.round(wsales)} vs Avatar ₹${Math.round(r.avatarSales)}`, r.avatarSales, wsales, r.totalRetailers - r.retailersBuyingAvatar, round2(wsales * 0.15), [], 'Yes', 'Wholesale moves well here but Avatar lags — a conversion target for the future Wholesale Comparison Engine.', r.opportunityScore, r.opportunityFactors, {
        method: 'share-of-wholesale',
        note: 'A flat 15% of the wholesale value already moving in this market — the share judged winnable by converting wholesale buyers to Avatar. The 15% is a fixed planning assumption, not a measured conversion rate.',
        wholesaleSales: round2(wsales),
        sharePercent: 15,
        totalRetailers: r.totalRetailers,
        retailersBuying: r.retailersBuyingAvatar,
      }));
    }
  }
  const rk = getGeoRangeKeeperPresence(whs, { range });
  for (const row of rk.rows) {
    if (row.presencePercent < 40 && row.eligibleRetailerCount >= 3) {
      const r = cityByName.get(row.market) || { district: '', opportunityScore: row.opportunityScore || 50, opportunityFactors: {} };
      const rkAvg = round2(row.sales / Math.max(1, row.retailersBuying));
      out.push(mkOpp(row.market, r, 'Range Keeper missing', row.product, row.sales, 0, row.missingRetailers, round2(rkAvg * row.missingRetailers), ['Range Keeper'], 'Yes', `Range Keeper item present in only ${row.presencePercent}% of eligible shops here.`, r.opportunityScore, r.opportunityFactors, {
        method: 'average-per-buying-shop',
        note: 'What this one Range Keeper product earns per shop that already stocks it, extended to the eligible shops here that do not.',
        product: row.product,
        totalRetailers: row.eligibleRetailerCount,
        retailersBuying: row.retailersBuying,
        missingRetailers: row.missingRetailers,
        avgPerBuyingRetailer: rkAvg,
        baseSales: round2(row.sales),
        presencePercent: row.presencePercent,
      }));
    }
  }
  const strongMarkets = new Set(cityRows.filter((r) => r.classification === 'Strong').map((r) => r.market));
  const highPotentialProducts = new Map(); 
  for (const f of facts) if (f.isAvatar && (f.statuses.includes('High Potential') || f.statuses.includes('Priority Push') || f.statuses.includes('New Launch'))) highPotentialProducts.set(f.rollupName, f.statuses);
  for (const m of strongMarkets) {
    const sold = new Set([...(avatarProdRetByMarket.get(m)?.keys() || [])]);
    for (const [product, statuses] of highPotentialProducts) {
      if (!sold.has(product)) {
        const r = cityByName.get(m);
        out.push(mkOpp(m, r, statuses.includes('New Launch') ? 'New Launch untested here' : 'High-Potential product absent', product, 0, 0, r ? r.retailersBuyingAvatar : null, 0, statuses, 'Yes', `${statuses.join('/')} product not yet sold in this strong market — prime introduction target.`, r?.opportunityScore || 60, r?.opportunityFactors || {}, {
          method: 'none',
          note: 'Deliberately no figure. This product has never sold in this market, so there is no per-shop average here to extend and nothing honest to extrapolate from. The case for it is the market being strong, not a number.',
          product,
          totalRetailers: r ? r.totalRetailers : null,
          retailersBuying: r ? r.retailersBuyingAvatar : null,
        }));
      }
    }
  }
  const filtered = out.filter((o) => o.pushAllowed !== 'No');
  filtered.sort((a, b) => b.opportunityScore - a.opportunityScore);
  return { rows: filtered.slice(0, 500), formula: OPPORTUNITY_FORMULA };
}
function mkOpp(market, r, type, productOrCategory, avatarSales, wholesaleSales, missing, estPotential, statuses, pushAllowedDefault, reason, score, factors, basis) {
  const restriction = getProductStatusMarketRestrictions(statuses);
  const negativeBase = Number(estPotential) < 0;
  const potential = negativeBase ? 0 : round2(estPotential || 0);
  return {
    market, city: r?.city || market, district: r?.district || '', opportunityType: type, productOrCategory,
    currentAvatarSales: round2(avatarSales || 0), currentWholesaleSales: round2(wholesaleSales || 0),
    missingRetailers: missing, estimatedPotential: potential,
    productStatus: statuses, pushAllowed: statuses.length ? restriction.pushAllowed : pushAllowedDefault,
    opportunityScore: score, opportunityFactors: factors,
    potentialBasis: negativeBase
      ? {
        ...(basis || {}),
        method: 'none',
        note: 'No estimate. Avatar sales here are net-negative for this period (returns and credit notes exceed billing), so there is no per-shop average to extend to the shops that do not buy yet.',
      }
      : (basis || { method: 'none', note: 'No estimate for this opportunity type.' }),
    reason, suggestedAction: statuses.length && restriction.pushAllowed === 'No' ? 'Do not expand — product status restricts push.' : reason,
  };
}

export function getGeoRangeKeeperPresence(whs, { range, level = 'city' } = {}) {
  const facts = geoFacts(whs, range);
  const key = levelKeyOf(level);
  const eligibleByMarket = new Map();
  for (const f of facts) {
    const m = key(f);
    if (!eligibleByMarket.has(m)) eligibleByMarket.set(m, new Set());
    eligibleByMarket.get(m).add(f.party);
  }
  const rkFacts = facts.filter((f) => f.isAvatar && f.statuses.includes('Range Keeper'));
  const agg = new Map();
  for (const f of rkFacts) {
    const m = key(f);
    const k = `${f.rollupName}::${m}`;
    if (!agg.has(k)) agg.set(k, { product: f.rollupName, market: m, district: f.district, sales: 0, qty: 0, retailers: new Set() });
    const a = agg.get(k);
    a.sales += f.amount; a.qty += f.qty; a.retailers.add(f.party);
  }
  const rows = [...agg.values()].map((a) => {
    const eligible = eligibleByMarket.get(a.market)?.size || 0;
    const buying = a.retailers.size;
    const missing = Math.max(0, eligible - buying);
    const presencePercent = eligible > 0 ? round2((buying / eligible) * 100) : 0;
    return {
      product: a.product, market: a.market, district: a.district || '',
      eligibleRetailerCount: eligible, retailersBuying: buying, missingRetailers: missing,
      presencePercent, sales: round2(a.sales), qty: round2(a.qty),
      recommendation: presencePercent >= 80 ? 'Well-ranged — maintain.' : presencePercent >= 50 ? `Increase presence — ${missing} eligible shop(s) missing.` : `Low presence — push to ${missing} eligible shop(s) in this market.`,
    };
  }).sort((a, b) => a.presencePercent - b.presencePercent);
  return { rows, formula: RANGE_PRESENCE_FORMULA };
}

export function getGeoSuggestions(whs, { range, market, level = 'city' } = {}) {
  const all = geoFacts(whs, range);
  const facts = market ? factsForMarket(all, market, level) : all;
  const byProduct = new Map();
  for (const f of facts) {
    if (!f.isAvatar) continue;
    if (!byProduct.has(f.rollupName)) byProduct.set(f.rollupName, { product: f.rollupName, statuses: f.statuses, markets: new Set(), retailers: new Set(), sales: 0 });
    const a = byProduct.get(f.rollupName);
    a.markets.add(f.city || f.market); a.retailers.add(f.party); a.sales += f.amount;
  }
  const rk = getGeoRangeKeeperPresence(whs, { range, level });
  const rkMissing = rk.rows.filter((r) => r.presencePercent < 40 && (!market || r.market === market));

  const suggestions = [];
  for (const a of byProduct.values()) {
    const r = getProductStatusMarketRestrictions(a.statuses);
    const ev = `₹${Math.round(a.sales)} across ${a.retailers.size} retailer(s) in ${a.markets.size} market(s)`;
    if (a.statuses.includes('Complaint Issue')) suggestions.push(mkSug(a.product, a.statuses, market, 'Avoid', 'Complaint Issue product still selling — stop active push, service existing demand only.', ev, 'High'));
    else if (a.statuses.includes('Do Not Push')) suggestions.push(mkSug(a.product, a.statuses, market, 'Avoid', 'Do Not Push product has active sales — review and stop expansion.', ev, 'High'));
    else if (a.statuses.includes('Product Issue')) suggestions.push(mkSug(a.product, a.statuses, market, 'Caution', 'Product Issue logged — controlled push only.', ev, 'Medium'));
    else if (a.statuses.includes('Cost Issue')) suggestions.push(mkSug(a.product, a.statuses, market, 'Caution', 'Cost Issue — push only where margin holds.', ev, 'Medium'));
    else if (a.statuses.includes('Dead Stock')) suggestions.push(mkSug(a.product, a.statuses, market, 'Liquidate', 'Dead Stock still moving — liquidate, do not reorder for push.', ev, 'Medium'));
    else if (a.statuses.includes('High Potential') || a.statuses.includes('Priority Push') || a.statuses.includes('New Launch')) suggestions.push(mkSug(a.product, a.statuses, market, 'Push', `${a.statuses.join('/')} — expand aggressively where markets are healthy.`, ev, 'High'));
    else if (a.statuses.length === 0) suggestions.push(mkSug(a.product, a.statuses, market, 'Configure', 'Product Intelligence status not configured — set a status to get a recommendation.', ev, 'Low'));
  }
  for (const m of rkMissing.slice(0, 200)) {
    suggestions.push(mkSug(m.product, ['Range Keeper'], m.market, 'Push', `Range Keeper missing in ${m.missingRetailers} eligible shop(s) here (${m.presencePercent}% presence).`, `${m.retailersBuying}/${m.eligibleRetailerCount} shops carry it`, 'High'));
  }
  const order = { Avoid: 0, Caution: 1, Liquidate: 2, Push: 3, Configure: 4 };
  suggestions.sort((a, b) => (order[a.action] - order[b.action]) || (b.confidence.localeCompare(a.confidence)));
  return { rows: suggestions.slice(0, 600) };
}
function mkSug(product, statuses, market, action, suggestedAction, evidence, confidence) {
  return { product, status: statuses.join(', ') || 'Not configured', market: market || '(all markets)', action, suggestedAction, evidence, confidence, source: 'Product Intelligence + geo sales' };
}

export function getGeoDiagnostics(whs, { range } = {}) {
  const master = getMaster();
  const overridesByFirm = loadOverridesByFirm();
  const aliasVersion = aliasVersionOf(loadAliases());
  const facts = geoFacts(whs, range);
  const salesByLedger = new Map();
  for (const f of facts) salesByLedger.set(f.party, (salesByLedger.get(f.party) || 0) + (f.isAvatar ? f.amount : 0));

  const conf = { High: 0, Medium: 0, Low: 0, Unknown: 0 };
  const bySource = {};
  let total = 0, withCity = 0, withDistrict = 0, withState = 0, withPincodeNoCity = 0, cityNoDistrict = 0, missingAddress = 0, withOverride = 0;
  const unknownWords = new Map();
  const topUnresolved = [];
  for (const wh of whs) {
    const overrides = overridesByFirm.get(wh.firm) || new Map();
    const idx = resolutionIndex(wh, master, overridesByFirm, aliasVersion);
    for (const l of wh.isPeriodView ? [] : wh.ledgersArr) {
      if (!l.isCustomer) continue;
      const r = idx.get(normName(l.name)); if (!r) continue;
      total++; conf[r.confidence] = (conf[r.confidence] || 0) + 1;
      bySource[r.source] = (bySource[r.source] || 0) + 1;
      if (overrides.has(normName(l.name))) withOverride++;
      if (r.city) withCity++; if (r.district) withDistrict++; if (r.state) withState++;
      if (r.pincode && !r.city) withPincodeNoCity++;
      if (r.city && !r.district) cityNoDistrict++;
      if (!l.address || !l.address.trim()) missingAddress++;
      if (!r.city && !r.district) {
        const sales = salesByLedger.get(l.name) || 0;
        topUnresolved.push({ retailer: l.name, firm: wh.firm, address: l.address || '', sales: round2(sales), state: r.state || '', source: r.source, reason: r.unresolvedReason || '' });
        for (const w of geoNorm(l.address).split(' ')) if (w.length >= 4 && !DIAG_STOP.has(w)) unknownWords.set(w, (unknownWords.get(w) || 0) + 1);
      }
    }
  }
  topUnresolved.sort((a, b) => b.sales - a.sales);
  const commonUnrecognized = [...unknownWords.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([word, count]) => ({ word, count }));
  return {
    totalCustomerLedgers: total,
    highConfidence: conf.High, mediumConfidence: conf.Medium, lowConfidence: conf.Low, unknown: conf.Unknown,
    withCity, withDistrict, withState, withManualOverride: withOverride,
    withPincodeNoCity, withCityNoDistrict: cityNoDistrict, missingAddress,
    bySource,
    masterCounts: master.counts,
    topUnresolvedBySales: topUnresolved.slice(0, 100),
    commonUnrecognizedWords: commonUnrecognized,
  };
}

export function getAddressCheck(whs) {
  const master = getMaster();
  const overridesByFirm = loadOverridesByFirm();
  const aliasVersion = aliasVersionOf(loadAliases());
  const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const rows = [];
  for (const wh of whs) {
    const idx = resolutionIndex(wh, master, overridesByFirm, aliasVersion);
    const bySalesman = new Map();
    for (const l of wh.isPeriodView ? [] : wh.ledgersArr) {
      if (!l.isCustomer || !l.salesmen) continue;
      const r = idx.get(normName(l.name));
      if (!r || r.lat == null || r.lng == null) continue;
      const list = bySalesman.get(l.salesmen) || [];
      list.push({ l, r });
      bySalesman.set(l.salesmen, list);
    }
    for (const [salesman, list] of bySalesman) {
      if (list.length < 5) continue;
      const cLat = median(list.map((x) => x.r.lat)), cLng = median(list.map((x) => x.r.lng));
      const dist = list.map((x) => haversineKm(cLat, cLng, x.r.lat, x.r.lng));
      const spread = median(dist);
      const districts = new Map();
      for (const x of list) if (x.r.district) districts.set(x.r.district, (districts.get(x.r.district) || 0) + 1);
      const usual = [...districts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([d]) => d).join(', ');
      list.forEach((x, i) => {
        if (dist[i] < 120 || dist[i] < 3 * Math.max(spread, 15)) return;
        const addr = normName(`${x.l.address || ''} ${x.l.name}`);
        if ([x.r.city, x.r.district].some((n) => n && n.length >= 4 && addr.includes(normName(n)))) return;
        rows.push({
          firm: wh.firm, retailer: x.l.name, salesman, rawAddress: x.l.address || '',
          placedIn: [x.r.city, x.r.district, x.r.state].filter(Boolean).join(', '), city: x.r.city || '', district: x.r.district || '', state: x.r.state || '',
          usualArea: usual, distanceKm: Math.round(dist[i]), source: x.r.source, confidence: x.r.confidence,
        });
      });
    }
  }
  rows.sort((a, b) => b.distanceKm - a.distanceKm);
  return { rows };
}

export function getGeoResolvedRetailers(whs, { search } = {}) {
  const master = getMaster();
  const overridesByFirm = loadOverridesByFirm();
  const aliasVersion = aliasVersionOf(loadAliases());
  const rows = [];
  for (const wh of whs) {
    const overrides = overridesByFirm.get(wh.firm) || new Map();
    const idx = resolutionIndex(wh, master, overridesByFirm, aliasVersion);
    for (const l of wh.isPeriodView ? [] : wh.ledgersArr) {
      if (!l.isCustomer) continue;
      if (search && !l.name.toLowerCase().includes(search.toLowerCase())) continue;
      const r = idx.get(normName(l.name));
      const ov = overrides.get(normName(l.name));
      rows.push({
        firm: wh.firm, retailer: l.name, rawAddress: l.address || '',
        city: r.city, district: r.district, state: r.state, marketLabel: r.marketLabel,
        confidence: r.confidence, source: r.source, unresolvedReason: r.unresolvedReason || '',
        overrideCity: ov?.override_city || '', overrideDistrict: ov?.override_district || '',
        overrideState: ov?.override_state || '', overrideMarketLabel: ov?.override_market_label || '',
        note: ov?.note || '', updatedAt: ov?.updated_at || '',
      });
    }
  }
  rows.sort((a, b) => (a.city ? 1 : 0) - (b.city ? 1 : 0) || a.retailer.localeCompare(b.retailer));
  return { rows: rows.slice(0, 6000) };
}

export function getProductRollupCandidates(whs) {
  const facts = geoFacts(whs, undefined);
  const rollupMap = loadProductRollupMap();
  const byGroup = new Map();
  for (const f of facts) {
    if (!f.isAvatar) continue; 
    const g = f.directStockGroup || '(Ungrouped)';
    if (!byGroup.has(g)) byGroup.set(g, { stockGroup: g, parentStockGroup: f.parentStockGroup || '', products: new Set(), sales: 0, qty: 0 });
    const a = byGroup.get(g);
    a.products.add(f.product); a.sales += f.amount; a.qty += f.qty;
  }
  const rows = [...byGroup.values()]
    .map((a) => ({
      stockGroup: a.stockGroup, parentStockGroup: a.parentStockGroup,
      skuCount: a.products.size, sampleSkus: [...a.products].sort().slice(0, 8),
      sales: round2(a.sales), qty: round2(a.qty),
      currentRollupName: rollupMap.get(normName(a.stockGroup)) || rollupMap.get(normName(a.parentStockGroup)) || '',
    }))
    .filter((r) => r.skuCount > 1) 
    .sort((a, b) => b.skuCount - a.skuCount || b.sales - a.sales);
  return { rows };
}


export function getDistributionOverview(whs, { range } = {}) {
  const base = getGeoOverview(whs, { range, filters: [{ field: 'rootStockGroup', values: [OWN_BRAND] }] });
  const facts = geoFacts(whs, range);
  const cityRows = aggregateMarkets(facts, [], 'city');
  let wSum = 0, wW = 0, dSum = 0, dW = 0, rk = 0;
  const avatarCats = new Set();
  for (const r of cityRows) {
    if (r.market === '(Unknown Market)') continue;
    wSum += r.widthPercent * r.totalRetailers; wW += r.totalRetailers;
    dSum += r.avgDepth * r.retailersBuyingAvatar; dW += r.retailersBuyingAvatar;
    rk += r.retailersWithRangeKeeper;
  }
  for (const f of facts) if (f.isAvatar) avatarCats.add(f.catKey);
  const byRet = new Map();
  for (const f of facts) {
    if (!byRet.has(f.party)) byRet.set(f.party, { s: 0, w: 0 });
    const a = byRet.get(f.party); if (f.isAvatar) a.s += f.amount; else a.w += f.amount;
  }
  let conversionTargets = 0;
  for (const a of byRet.values()) if (a.w > 0 && a.s <= 0) conversionTargets++;
  return {
    ...base,
    avatarCategoryCount: avatarCats.size,
    avgWidthPercent: wW ? round2(wSum / wW) : 0,
    avgDepth: dW ? round2(dSum / dW) : 0,
    avgWidthNumerator: round2(wSum), avgWidthWeight: wW,
    avgDepthNumerator: round2(dSum), avgDepthWeight: dW,
    retailersWithRangeKeeper: rk,
    conversionTargets,
  };
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1), dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function getExpansionFrontier(whs, { range, level = 'city', radiusKm = 35, filters } = {}) {
  const facts = focusGeoFacts(geoFacts(whs, range), whs, filters);
  const rows = aggregateMarkets(facts, [], level).filter((r) => r.lat != null && r.lng != null && r.market !== '(Unknown Market)' && r.market !== '(Unknown District)');
  const active = rows.filter((r) => r.avatarSales > 0);
  if (!active.length) return { points: [], radiusKm, level };

  const zeroWithRetailers = rows.filter((r) => r.avatarSales === 0 && r.totalRetailers > 0)
    .map((r) => ({ market: r.market, city: r.city, district: r.district, state: r.state, lat: r.lat, lng: r.lng, totalRetailers: r.totalRetailers, hasRetailers: true }));

  const known = new Set(rows.map((r) => geoNorm(r.market)));
  const master = getMaster();
  const masterCandidates = [];
  if (level === 'city') {
    for (const rec of master.cityByName.values()) {
      if (rec.lat == null || rec.lng == null || known.has(geoNorm(rec.city))) continue;
      masterCandidates.push({ market: rec.city, city: rec.city, district: rec.district, state: rec.state, lat: rec.lat, lng: rec.lng, totalRetailers: 0, hasRetailers: false });
    }
  } else if (level === 'district') {
    for (const rec of master.districtByName.values()) {
      if (rec.lat == null || rec.lng == null || known.has(geoNorm(rec.district))) continue;
      masterCandidates.push({ market: rec.district, city: '', district: rec.district, state: rec.state, lat: rec.lat, lng: rec.lng, totalRetailers: 0, hasRetailers: false });
    }
  }

  const points = [];
  for (const c of [...zeroWithRetailers, ...masterCandidates]) {
    let best = null;
    for (const a of active) {
      const d = haversineKm(c.lat, c.lng, a.lat, a.lng);
      if (!best || d < best.distanceKm) best = { distanceKm: d, nearestActiveMarket: a.market, nearestActiveSales: a.avatarSales };
    }
    if (best && best.distanceKm <= radiusKm) {
      points.push({
        key: c.market, city: c.city || '', district: c.district || '', state: c.state || '',
        lat: c.lat, lng: c.lng, totalRetailers: c.totalRetailers, hasRetailers: c.hasRetailers,
        distanceKm: round2(best.distanceKm), nearestActiveMarket: best.nearestActiveMarket, nearestActiveSales: round2(best.nearestActiveSales),
      });
    }
  }
  points.sort((a, b) => a.distanceKm - b.distanceKm);
  return { points, radiusKm, level };
}

export function getTerritories(whs, { range, level = 'district' } = {}) {
  const facts = geoFacts(whs, range);
  const prevRange = prevRangeOf(range);
  const prev = prevRange ? geoFacts(whs, prevRange) : [];
  const rows = aggregateMarkets(facts, prev, level).map((r) => ({
    territory: r.market, level, city: r.city, district: r.district, state: r.state,
    avatarSales: r.avatarSales, avatarQty: r.avatarQty, wholesaleSales: r.wholesaleSales,
    totalRetailers: r.totalRetailers, retailersBuyingAvatar: r.retailersBuyingAvatar,
    widthPercent: r.widthPercent, avgDepth: r.avgDepth, rangeKeeperPresencePercent: r.rangeKeeperPresencePercent,
    avatarProductCount: r.avatarProductCount, avatarCategoryCount: r.avatarCategoryCount,
    wholesaleCategoryCount: r.wholesaleCategoryCount,
    topAvatarProduct: r.topAvatarProduct, topWholesaleProduct: r.topWholesaleProduct,
    growthPercent: r.growthPercent, trend: r.trend, opportunityScore: r.opportunityScore, riskScore: r.riskScore,
    classification: r.classification, confidence: r.confidence,
  }));
  return { rows, level, total: { avatarSales: round2(rows.reduce((a, r) => a + r.avatarSales, 0)), wholesaleSales: round2(rows.reduce((a, r) => a + r.wholesaleSales, 0)) } };
}

function depthClassification({ avatarSales, wholesaleSales, cats, rkBought, rkUniverse }) {
  if (avatarSales <= 0) return wholesaleSales > 0 ? 'Conversion Opportunity' : 'No Avatar';
  const dep = (avatarSales + wholesaleSales) > 0 ? wholesaleSales / (avatarSales + wholesaleSales) : 0;
  if (rkUniverse > 0 && rkBought >= rkUniverse) return 'Range Keeper Complete';
  if (dep > 0.7) return 'Wholesale Heavy';
  if (cats >= 4) return 'High Depth';
  if (cats >= 2) return 'Medium Depth';
  return 'Low Depth';
}
export function getRetailerDepth(whs, { range, market, level = 'city' } = {}) {
  const all = geoFacts(whs, range);
  const facts = market ? factsForMarket(all, market, level) : all;
  const rkUniverseSet = new Set(all.filter((f) => f.isAvatar && f.statuses.includes('Range Keeper')).map((f) => f.rollupName));
  const rkUniverse = rkUniverseSet.size;
  const byRet = new Map();
  for (const f of facts) {
    if (!byRet.has(f.party)) byRet.set(f.party, {
      retailer: f.party, firm: f.firm, city: f.city, district: f.district, salesmen: f.salesmen,
      totalSales: 0, avatarSales: 0, wholesaleSales: 0,
      cats: new Set(), products: new Set(), rk: new Set(), vouchers: new Set(), lastAvatar: '',
    });
    const a = byRet.get(f.party);
    a.totalSales += f.amount;
    if (f.isAvatar) {
      a.avatarSales += f.amount; a.cats.add(f.catKey); a.products.add(f.rollupName); a.vouchers.add(f.voucherId);
      if (f.statuses.includes('Range Keeper')) a.rk.add(f.rollupName);
      if (f.date > a.lastAvatar) a.lastAvatar = f.date;
    } else a.wholesaleSales += f.amount;
  }
  const rows = [...byRet.values()].map((a) => {
    const cats = a.cats.size, products = a.products.size, rkBought = a.rk.size;
    const repeatRate = clamp01(a.vouchers.size / 3);
    const avatarShare = a.totalSales > 0 ? clamp01(a.avatarSales / a.totalSales) : 0;
    const depthScore = Math.round(clamp01(cats / 5) * 35 + clamp01(products / 8) * 15 + repeatRate * 15 + clamp01(rkBought / Math.max(1, Math.min(4, rkUniverse))) * 20 + avatarShare * 15);
    const wholesaleDependency = a.totalSales > 0 ? Math.round((a.wholesaleSales / a.totalSales) * 100) : 0;
    const classification = depthClassification({ avatarSales: a.avatarSales, wholesaleSales: a.wholesaleSales, cats, rkBought, rkUniverse });
    const opp = (classification === 'Conversion Opportunity' || classification === 'Wholesale Heavy' || classification === 'Low Depth') && a.wholesaleSales > 0;
    const recommendation = classification === 'Conversion Opportunity' ? 'Wholesale buyer with zero Avatar — prime conversion target.'
      : classification === 'Wholesale Heavy' ? 'Heavy on wholesale — introduce Range Keeper Avatar items.'
      : classification === 'Low Depth' ? 'Only 1 Avatar category — cross-sell adjacent categories.'
      : classification === 'High Depth' ? 'Deep Avatar buyer — protect & upsell high-potential items.'
      : classification === 'Range Keeper Complete' ? 'Carries the full Range Keeper range — maintain.'
      : 'Grow category depth.';
    return {
      retailer: a.retailer, firm: a.firm, city: a.city, district: a.district, salesman: a.salesmen,
      totalSales: round2(a.totalSales), avatarSales: round2(a.avatarSales), wholesaleSales: round2(a.wholesaleSales),
      avatarCategoryCount: cats, avatarProductCount: products,
      rangeKeeperBought: rkBought, rangeKeeperMissing: Math.max(0, rkUniverse - rkBought),
      depthScore, wholesaleDependencyScore: wholesaleDependency, opportunityFlag: opp,
      lastAvatarPurchase: a.lastAvatar, classification, recommendation,
    };
  }).sort((a, b) => b.totalSales - a.totalSales);
  return { rows, rkUniverse };
}

export function getProductDistribution(whs, { range, status, search, ledgerGroups } = {}) {
  let facts = geoFacts(whs, range).filter((f) => f.isAvatar);
  if (Array.isArray(ledgerGroups) && ledgerGroups.length) {
    facts = facts.filter((f) => pathContainsAnyGroup(f.ledgerGroupPath, ledgerGroups));
  }
  const citySales = new Map();
  for (const f of facts) if (f.city) citySales.set(f.city, (citySales.get(f.city) || 0) + f.amount);
  const topCities = [...citySales.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);

  const agg = new Map();
  for (const f of facts) {
    if (!agg.has(f.rollupName)) agg.set(f.rollupName, { product: f.rollupName, matchedStockGroup: f.rollupMatchedGroup, classification: f.classification, statuses: f.statuses, cities: new Map(), districts: new Set(), retailers: new Set(), sales: 0, qty: 0, skuCount: new Set() });
    const a = agg.get(f.rollupName);
    a.sales += f.amount; a.qty += f.qty; a.retailers.add(f.party); a.skuCount.add(f.product);
    if (f.city) a.cities.set(f.city, (a.cities.get(f.city) || 0) + f.amount);
    if (f.district) a.districts.add(f.district);
  }
  let rows = [...agg.values()].map((a) => {
    const sortedCities = [...a.cities.entries()].sort((x, y) => y[1] - x[1]);
    const soldCities = new Set(a.cities.keys());
    const restriction = getProductStatusMarketRestrictions(a.statuses);
    const isExpandable = restriction.pushAllowed !== 'No';
    const absent = isExpandable ? topCities.filter((c) => !soldCities.has(c)).slice(0, 5) : [];
    return {
      product: a.product, isRolledUp: a.skuCount.size > 1, skuCount: a.skuCount.size, matchedStockGroup: a.matchedStockGroup,
      classification: a.classification, statuses: a.statuses,
      citiesSoldIn: a.cities.size, districtsSoldIn: a.districts.size, retailersBuying: a.retailers.size,
      totalSales: round2(a.sales), totalQuantity: round2(a.qty),
      strongestCity: sortedCities[0]?.[0] || '', weakestCity: sortedCities.length ? sortedCities[sortedCities.length - 1][0] : '',
      absentHighValueCities: absent,
      pushAllowed: restriction.pushAllowed, recommendation: restriction.recommendation,
    };
  });
  if (status) rows = rows.filter((r) => r.statuses.includes(status));
  if (search) { const q = search.toLowerCase(); rows = rows.filter((r) => r.product.toLowerCase().includes(q)); }
  rows.sort((a, b) => b.totalSales - a.totalSales);
  return { rows };
}

export function getProductCityDistribution(whs, { range, product } = {}) {
  const facts = geoFacts(whs, range).filter((f) => f.isAvatar && f.rollupName === product);
  const byCity = new Map();
  for (const f of facts) {
    const c = f.city || '(Unknown Market)';
    if (!byCity.has(c)) byCity.set(c, { city: c, district: f.district, retailers: new Set(), sales: 0, qty: 0, lastSale: '' });
    const a = byCity.get(c);
    a.retailers.add(f.party); a.sales += f.amount; a.qty += f.qty;
    if (f.date > a.lastSale) a.lastSale = f.date;
  }
  const rows = [...byCity.values()].map((a) => ({ city: a.city, district: a.district, retailersBuying: a.retailers.size, sales: round2(a.sales), qty: round2(a.qty), lastSaleDate: a.lastSale }))
    .sort((a, b) => b.sales - a.sales);
  return { rows };
}

export function getCrossSell(whs, { range, xType = 'category', x, yType = 'category', y, market, level = 'city' } = {}) {
  const all = geoFacts(whs, range);
  const facts = market ? factsForMarket(all, market, level) : all;
  const dimOf = (f, t) => (t === 'product' ? f.rollupName : f.catKey);
  const products = [...new Set(all.filter((f) => f.isAvatar).map((f) => f.rollupName))].sort().slice(0, 1500);
  const categories = [...new Set(all.filter((f) => f.isAvatar).map((f) => f.catKey))].sort();
  if (!x || !y) return { rows: [], options: { products, categories }, needsInput: true };

  const yStatuses = new Set();
  for (const f of all) if (f.isAvatar && dimOf(f, yType) === y) for (const s of f.statuses) yStatuses.add(s);
  const yRestriction = getProductStatusMarketRestrictions([...yStatuses]);

  const byRet = new Map();
  for (const f of facts) {
    if (!byRet.has(f.party)) byRet.set(f.party, { retailer: f.party, city: f.city, district: f.district, salesmen: f.salesmen, boughtX: 0, qtyX: 0, lastX: '', boughtY: false, avatarSales: 0 });
    const a = byRet.get(f.party);
    if (f.isAvatar) a.avatarSales += f.amount;
    if (f.isAvatar && dimOf(f, xType) === x) { a.boughtX += f.amount; a.qtyX += f.qty; if (f.date > a.lastX) a.lastX = f.date; }
    if (f.isAvatar && dimOf(f, yType) === y) a.boughtY = true;
  }
  const maxX = Math.max(1, ...[...byRet.values()].map((a) => a.boughtX));
  const rows = [...byRet.values()].filter((a) => a.boughtX > 0 && !a.boughtY).map((a) => {
    const opp = {
      score: Math.round(clamp01(a.boughtX / maxX) * 50 + clamp01(STRATEGIC_PRIORITY([...yStatuses])) * 30 + 20),
    };
    return {
      retailer: a.retailer, city: a.city, district: a.district, salesman: a.salesmen,
      boughtXAmount: round2(a.boughtX), boughtXQty: round2(a.qtyX), lastPurchaseDate: a.lastX,
      suggested: y, suggestedType: yType, productStatus: [...yStatuses], pushAllowed: yRestriction.pushAllowed,
      opportunityScore: opp.score,
      reason: `Buys ${x} but not ${y}.`,
    };
  });
  const blocked = yRestriction.pushAllowed === 'No';
  const finalRows = blocked ? [] : rows.sort((a, b) => b.opportunityScore - a.opportunityScore).slice(0, 1000);
  return {
    rows: finalRows, options: { products, categories },
    target: { x, xType, y, yType, yStatuses: [...yStatuses], pushAllowed: yRestriction.pushAllowed },
    blockedReason: blocked ? `${y} is ${[...yStatuses].join('/')} — Product Intelligence forbids recommending it for cross-sell.` : '',
  };
}

export function getWholesaleToAvatar(whs, { range } = {}) {
  const facts = geoFacts(whs, range);
  const avatarCatByKeyword = new Map();
  const avatarCategorySet = new Set();
  for (const f of facts) if (f.isAvatar) {
    const kw = catKeyword(f.catKey);
    if (!avatarCatByKeyword.has(kw)) avatarCatByKeyword.set(kw, new Set());
    avatarCatByKeyword.get(kw).add(f.catKey);
    avatarCategorySet.add(f.catKey);
  }
  const manualMap = loadWholesaleCategoryMap();
  const equivalentsFor = (wcat) => {
    const manual = manualMap.get(normName(wcat));
    if (manual) return [manual];
    return [...(avatarCatByKeyword.get(catKeyword(wcat)) || [])];
  };

  const byRet = new Map();
  const wholesaleCatTotals = new Map(); 
  for (const f of facts) {
    if (!byRet.has(f.party)) byRet.set(f.party, { retailer: f.party, city: f.city, district: f.district, salesmen: f.salesmen, avatarCats: new Set(), avatarSales: 0, wholesale: new Map() });
    const a = byRet.get(f.party);
    if (f.isAvatar) { a.avatarCats.add(f.catKey); a.avatarSales += f.amount; }
    else {
      const c = f.parentStockGroup || f.category;
      if (!a.wholesale.has(c)) a.wholesale.set(c, { sales: 0, qty: 0 }); const w = a.wholesale.get(c); w.sales += f.amount; w.qty += f.qty;
      if (!wholesaleCatTotals.has(c)) wholesaleCatTotals.set(c, { category: c, sales: 0, qty: 0, retailers: new Set() });
      const t = wholesaleCatTotals.get(c); t.sales += f.amount; t.qty += f.qty; t.retailers.add(f.party);
    }
  }
  const maxW = Math.max(1, ...[...byRet.values()].flatMap((a) => [...a.wholesale.values()].map((w) => w.sales)));
  const rows = [];
  for (const a of byRet.values()) {
    for (const [wcat, w] of a.wholesale) {
      if (w.sales < 1000) continue;
      const equivalents = equivalentsFor(wcat);
      const buyerHasEquivalent = equivalents.some((c) => a.avatarCats.has(c));
      if (buyerHasEquivalent) continue; 
      rows.push({
        retailer: a.retailer, city: a.city, district: a.district, salesman: a.salesmen,
        wholesaleCategory: wcat, wholesaleSales: round2(w.sales), wholesaleQty: round2(w.qty),
        equivalentAvatarCategory: equivalents[0] || '(no mapped Avatar equivalent)',
        currentAvatarSales: round2(a.avatarSales),
        missingAvatarCategory: equivalents[0] || wcat,
        opportunityScore: Math.round(clamp01(w.sales / maxW) * 60 + (a.avatarSales > 0 ? 20 : 40)),
        suggestedAction: equivalents.length ? `Introduce Avatar ${equivalents[0]} to this wholesale ${wcat} buyer.` : `Wholesale ${wcat} buyer — map a Avatar equivalent category and introduce it.`,
      });
    }
  }
  rows.sort((a, b) => b.opportunityScore - a.opportunityScore);

  const unmappedCategories = [...wholesaleCatTotals.values()]
    .filter((t) => equivalentsFor(t.category).length === 0)
    .map((t) => ({ category: t.category, sales: round2(t.sales), qty: round2(t.qty), retailerCount: t.retailers.size }))
    .sort((a, b) => b.sales - a.sales);

  return {
    rows: rows.slice(0, 1000),
    unmappedCategories, avatarCategoryOptions: [...avatarCategorySet].sort(),
    mappingNote: 'Equivalent Avatar category: an admin-registered mapping (Wholesale → Avatar tab) wins when one exists; otherwise inferred by shared stock-group keyword, which only catches categories that happen to share their first significant word.',
  };
}

export function getSalespersonTerritory(whs, { range } = {}) {
  const facts = geoFacts(whs, range);
  const prevRange = prevRangeOf(range);
  const base = aggregateMarkets(facts, prevRange ? geoFacts(whs, prevRange) : [], 'salesmen');
  const baseByName = new Map(base.map((r) => [r.market, r]));
  const cov = new Map();
  for (const f of facts) {
    const s = f.salesmen || '(Unassigned)';
    if (!cov.has(s)) cov.set(s, { cities: new Set(), districts: new Set(), riskProducts: new Set(), topProd: new Map(), weakProd: new Map(), cats: new Set() });
    const a = cov.get(s);
    if (f.city) a.cities.add(f.city);
    if (f.district) a.districts.add(f.district);
    if (f.isAvatar) {
      a.cats.add(f.catKey);
      a.topProd.set(f.rollupName, (a.topProd.get(f.rollupName) || 0) + f.amount);
      if (f.statuses.includes('Complaint Issue') || f.statuses.includes('Do Not Push')) a.riskProducts.add(f.rollupName);
    }
  }
  const rows = base.map((r) => {
    const c = cov.get(r.market) || { cities: new Set(), districts: new Set(), riskProducts: new Set(), topProd: new Map(), cats: new Set() };
    const top = [...c.topProd.entries()].sort((x, y) => y[1] - x[1]);
    return {
      salesman: r.market, avatarSales: r.avatarSales, wholesaleSales: r.wholesaleSales,
      cityCoverage: c.cities.size, districtCoverage: c.districts.size,
      totalRetailers: r.totalRetailers, retailersBuyingAvatar: r.retailersBuyingAvatar,
      widthPercent: r.widthPercent, avgDepth: r.avgDepth, rangeKeeperPresencePercent: r.rangeKeeperPresencePercent,
      avatarCategoryCount: r.avatarCategoryCount, opportunityScore: r.opportunityScore, riskScore: r.riskScore,
      riskProductCount: c.riskProducts.size,
      topProducts: top.slice(0, 3).map(([p]) => p), weakProducts: top.slice(-3).reverse().map(([p]) => p),
      growthPercent: r.growthPercent,
      recommendation: r.widthPercent < 40 ? 'Low Avatar width — push coverage across the retailer base.'
        : r.avgDepth < 2 ? 'Shallow depth — cross-sell more Avatar categories per shop.'
        : r.rangeKeeperPresencePercent < 50 ? 'Range Keeper gaps — ensure core range in every shop.'
        : 'Healthy territory — protect and upsell high-potential items.',
    };
  }).sort((a, b) => b.avatarSales - a.avatarSales);
  return { rows };
}

export function getCityBrandSales(whs, { range, brand } = {}) {
  const want = normName(brand || '');
  const byCity = new Map();
  for (const f of geoFacts(whs, range)) {
    if (!f.city || normName(f.rootStockGroup || '') !== want) continue;
    byCity.set(f.city, (byCity.get(f.city) || 0) + f.amount);
  }
  return byCity;
}

export function getSalesmanArea(whs, { range, salesmen = null, brand = OWN_BRAND, ledgers = null } = {}) {
  const wantLedgers = Array.isArray(ledgers) ? new Set(ledgers.map((s) => normName(s))) : null;
  const master = getMaster();
  const overridesByFirm = loadOverridesByFirm();
  const aliasVersion = aliasVersionOf(loadAliases());
  const wantSalesmen = Array.isArray(salesmen) ? new Set(salesmen.map((s) => normName(s))) : null;
  const wantOwn = !brand || brand === OWN_BRAND, wantBrand = normName(brand || '');
  const isWanted = (f, b) => (wantOwn ? !hasOwnBrand() || f.isAvatar : normName(b) === wantBrand);
  const towns = new Map();
  const unplaced = { retailers: 0, buyers: new Set(), brandBuyers: new Set(), totalSales: 0, brandSales: 0, parties: new Map() };
  const partyTown = new Map();
  const oldShops = new Map(); 

  const town = (loc) => {
    const key = `${loc.city}|${loc.district}|${loc.state}`;
    let t = towns.get(key);
    if (!t) { t = { city: loc.city, district: loc.district, state: loc.state, lat: loc.lat, lng: loc.lng, retailers: 0, buyers: new Set(), brandBuyers: new Set(), totalSales: 0, brandSales: 0, parties: new Map() }; towns.set(key, t); }
    return t;
  };
  for (const wh of whs) {
    const idx = resolutionIndex(wh, master, overridesByFirm, aliasVersion);
    for (const l of wh.ledgersArr) {
      if (!l.isCustomer) continue;
      if (wantLedgers) { if (!wantLedgers.has(normName(l.name))) continue; } else if (wantSalesmen && !wantSalesmen.has(normName(l.salesmen || ''))) continue;
      if (wh.isPeriodView && partyTown.has(`${wh.periodOf}::${normName(l.name)}`)) continue;
      const loc = idx.get(normName(l.name));
      if (wh.isPeriodView) { oldShops.set(`${wh.periodOf}::${normName(l.name)}`, loc); continue; }
      const place = loc && loc.city && loc.lat != null && loc.lng != null ? town(loc) : unplaced;
      place.retailers += 1;
      place.parties.set(`${wh.firm}::${normName(l.name)}`, { name: l.name, totalSales: 0, brandSales: 0 });
      partyTown.set(`${wh.firm}::${normName(l.name)}`, place);
    }
  }
  const brands = new Map();
  for (const f of geoFacts(whs, range)) {
    const shopKey = `${f.firm}::${normName(f.party)}`;
    if (!partyTown.has(shopKey) && oldShops.has(shopKey)) {
      const loc = oldShops.get(shopKey);
      const t = loc && loc.city && loc.lat != null && loc.lng != null ? town(loc) : unplaced;
      t.retailers += 1; t.parties.set(shopKey, { name: f.party, totalSales: 0, brandSales: 0 }); partyTown.set(shopKey, t);
    }
    const place = partyTown.get(shopKey);
    if (!place) continue;
    place.totalSales += f.amount;
    const party = place.parties.get(shopKey);
    if (party) party.totalSales += f.amount;
    if (f.amount > 0) place.buyers.add(f.party);
    const b = f.rootStockGroup || '(Ungrouped)';
    brands.set(b, (brands.get(b) || 0) + f.amount);
    if (isWanted(f, b)) {
      place.brandSales += f.amount;
      if (party) party.brandSales += f.amount;
      if (f.amount > 0) place.brandBuyers.add(f.party);
    }
  }
  const shape = (t) => ({
    retailers: t.retailers, buyers: t.buyers.size, brandBuyers: t.brandBuyers.size,
    totalSales: round2(t.totalSales), brandSales: round2(t.brandSales),
    sharePct: t.totalSales > 0 ? round2((t.brandSales / t.totalSales) * 100) : 0,
    reachPct: t.buyers.size > 0 ? round2((t.brandBuyers.size / t.buyers.size) * 100) : 0,
    parties: t.parties ? [...t.parties.values()].map((x) => ({ name: x.name, totalSales: round2(x.totalSales), brandSales: round2(x.brandSales) })).sort((a, b) => b.totalSales - a.totalSales || a.name.localeCompare(b.name)) : undefined,
  });
  const cities = [...towns.values()].map((t) => ({ city: t.city, district: t.district, state: t.state, lat: t.lat, lng: t.lng, ...shape(t) }))
    .sort((a, b) => b.totalSales - a.totalSales || b.retailers - a.retailers);
  const all = { retailers: 0, buyers: new Set(), brandBuyers: new Set(), totalSales: 0, brandSales: 0, parties: null };
  for (const t of [...towns.values(), unplaced]) {
    all.retailers += t.retailers; all.totalSales += t.totalSales; all.brandSales += t.brandSales;
    for (const x of t.buyers) all.buyers.add(x);
    for (const x of t.brandBuyers) all.brandBuyers.add(x);
  }
  return {
    brand: wantOwn ? OWN_BRAND : brand, cities, unplaced: shape(unplaced), total: shape(all),
    brands: [...brands.entries()].filter(([name, amount]) => amount > 0 && name !== '(Ungrouped)').sort((a, b) => b[1] - a[1]).map(([name, amount]) => ({ name, amount: round2(amount) })),
  };
}

export function buildResolutionSnapshot(whs) {
  const master = getMaster();
  const overridesByFirm = loadOverridesByFirm();
  const aliasVersion = aliasVersionOf(loadAliases());
  const byFirm = new Map();
  for (const wh of whs) {
    const idx = resolutionIndex(wh, master, overridesByFirm, aliasVersion);
    const rows = [];
    for (const l of wh.isPeriodView ? [] : wh.ledgersArr) {
      if (!l.isCustomer) continue;
      const r = idx.get(normName(l.name));
      rows.push({ ledgerKey: normName(l.name), ledgerName: l.name, rawAddress: l.address || '', ...r });
    }
    byFirm.set(wh.firm, rows);
  }
  return byFirm;
}
