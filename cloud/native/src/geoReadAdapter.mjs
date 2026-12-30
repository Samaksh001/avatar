import * as Geo from '../../../server/lib/geoMarket/engine.mjs';
import * as GeoStore from '../../../server/lib/geoMarket/geoStore.mjs';
import { saveResolutionSnapshot } from '../../../server/lib/geoMarket/geoStore.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { withScopedWarehouse } from '../../../server/lib/warehouseRuntime.mjs';
import { actorSalesmanGroups } from './legacyPermissionBridge.mjs';

const STORE_READ = new Set(['/api/geo-market/overrides', '/api/geo-market/aliases', '/api/geo-distribution/overrides', '/api/geo-distribution/aliases', '/api/geo-distribution/wholesale-category-map', '/api/geo-distribution/product-rollup-map', '/api/geo-distribution/market-meta']);
const STORE_WRITE = new Set(['/api/geo-market/overrides', '/api/geo-market/overrides/delete', '/api/geo-market/aliases', '/api/geo-market/aliases/delete', '/api/geo-market/refresh', '/api/geo-distribution/overrides', '/api/geo-distribution/overrides/delete', '/api/geo-distribution/aliases', '/api/geo-distribution/aliases/delete', '/api/geo-distribution/wholesale-category-map', '/api/geo-distribution/wholesale-category-map/bulk', '/api/geo-distribution/wholesale-category-map/delete', '/api/geo-distribution/product-rollup-map', '/api/geo-distribution/product-rollup-map/bulk', '/api/geo-distribution/product-rollup-map/delete', '/api/geo-distribution/market-notes', '/api/geo-distribution/market-notes/delete', '/api/geo-distribution/market-tags', '/api/geo-distribution/market-tags/delete', '/api/geo-distribution/refresh']);
export const isGeoStoreReadPath = (pathname) => STORE_READ.has(pathname);
export const isGeoStoreWritePath = (pathname) => STORE_WRITE.has(pathname);

export function queryGeoStoreRead({ database, url }) {
  if (!isGeoStoreReadPath(url.pathname)) return undefined;
  return withScopedMetaDb(database, () => {
    if (url.pathname.endsWith('/overrides')) return GeoStore.listOverrides(url.searchParams.get('firm') || '__combined__');
    if (url.pathname.endsWith('/aliases')) return GeoStore.listAliases();
    if (url.pathname.endsWith('/wholesale-category-map')) return GeoStore.listWholesaleCategoryMap();
    if (url.pathname.endsWith('/product-rollup-map')) return GeoStore.listProductRollupMap();
    return GeoStore.listMarketMeta(url.searchParams.get('firm') || '__combined__', url.searchParams.get('market'));
  });
}

export function queryGeoStoreWrite({ database, warehouse, pathname, body, actor }) {
  if (!isGeoStoreWritePath(pathname)) return undefined;
  const author = String(actor?.name || actor?.email || 'cloud-user').slice(0, 160);
  return withScopedMetaDb(database, () => {
    if (pathname === '/api/geo-market/overrides' || pathname === '/api/geo-distribution/overrides') return GeoStore.setOverride(body);
    if (pathname.endsWith('/overrides/delete')) return GeoStore.deleteOverride(body?.firm, body?.ledgerName);
    if (pathname === '/api/geo-market/aliases' || pathname === '/api/geo-distribution/aliases') return GeoStore.addAlias(body);
    if (pathname.endsWith('/aliases/delete')) return GeoStore.deleteAlias(body?.id);
    if (pathname === '/api/geo-distribution/wholesale-category-map') return GeoStore.setWholesaleCategoryMap(body);
    if (pathname === '/api/geo-distribution/wholesale-category-map/bulk') return GeoStore.bulkSetWholesaleCategoryMap(body?.pairs);
    if (pathname === '/api/geo-distribution/wholesale-category-map/delete') return GeoStore.deleteWholesaleCategoryMap(body?.id);
    if (pathname === '/api/geo-distribution/product-rollup-map') return GeoStore.setProductRollupMap({ ...body, author });
    if (pathname === '/api/geo-distribution/product-rollup-map/bulk') return GeoStore.bulkSetProductRollupMap(body?.pairs, author);
    if (pathname === '/api/geo-distribution/product-rollup-map/delete') return GeoStore.deleteProductRollupMap(body?.id);
    if (pathname === '/api/geo-distribution/market-notes') return GeoStore.addMarketNote(body);
    if (pathname === '/api/geo-distribution/market-notes/delete') return GeoStore.deleteMarketNote(body?.id);
    if (pathname === '/api/geo-distribution/market-tags') return GeoStore.addMarketTag(body);
    if (pathname === '/api/geo-distribution/market-tags/delete') return GeoStore.deleteMarketTag(body?.id);
    return withScopedWarehouse(warehouse, () => {
      const snapshot = Geo.buildResolutionSnapshot([warehouse]);
      const results = [];
      for (const [firm, rows] of snapshot) results.push({ firm, ...saveResolutionSnapshot(firm, rows) });
      return { ok: true, results };
    });
  });
}

const MARKET_PATHS = new Set([
  'overview', 'map-data', 'cities', 'districts', 'market/summary', 'market/ledgers',
  'market/products', 'market/avatar-products', 'market/wholesale-products', 'opportunities',
  'range-keeper-presence', 'suggestions', 'diagnostics', 'resolved-retailers'
]);
const DISTRIBUTION_PATHS = new Set([
  'overview', 'map-data', 'territories', 'expansion-frontier', 'cities', 'districts',
  'market/summary', 'market/ledgers', 'market/products', 'market/avatar-products',
  'market/wholesale-products', 'retailer-depth', 'product-distribution', 'product-city-distribution',
  'cross-sell', 'wholesale-to-avatar', 'range-keeper-presence', 'opportunities', 'suggestions',
  'salesperson-territory', 'diagnostics', 'resolved-retailers', 'product-rollup-candidates', 'my-area'
]);

export function isGeoReadPath(pathname) {
  const market = pathname.replace('/api/geo-market/', '');
  if (pathname.startsWith('/api/geo-market/')) return MARKET_PATHS.has(market);
  const distribution = pathname.replace('/api/geo-distribution/', '');
  return pathname.startsWith('/api/geo-distribution/') && DISTRIBUTION_PATHS.has(distribution);
}

const range = (url) => {
  const from = url.searchParams.get('from'); const to = url.searchParams.get('to');
  return (!from && !to) ? null : { from: from || '00000000', to: to || '99999999' };
};
const geoLevel = (url) => ['district', 'state'].includes(url.searchParams.get('level')) ? url.searchParams.get('level') : 'city';
const distributionLevel = (url) => ['city', 'district', 'state', 'salesmen', 'marketLabel'].includes(url.searchParams.get('level')) ? url.searchParams.get('level') : 'city';
const value = (url, name) => url.searchParams.get(name) || undefined;

export function queryGeoRead({ database, warehouse, url, actor }) {
  if (!isGeoReadPath(url.pathname)) return undefined;
  const firm = String(url.searchParams.get('firm') || '').trim();
  if (!firm || firm === '__combined__') throw new Error('A single firm is required.');
  const options = { range: range(url) };
  return withScopedWarehouse(warehouse, () => withScopedMetaDb(database, () => {
    const key = url.pathname.replace(/^\/api\/geo-(?:market|distribution)\//, '');
    if (key === 'overview') return url.pathname.startsWith('/api/geo-market/') ? Geo.getGeoOverview([warehouse], options) : Geo.getDistributionOverview([warehouse], options);
    if (key === 'map-data') return Geo.getMapData([warehouse], { ...options, level: geoLevel(url), metric: url.searchParams.get('metric') || 'sales' });
    if (key === 'cities') return Geo.getCityIntelligence([warehouse], options);
    if (key === 'districts') return Geo.getDistrictIntelligence([warehouse], options);
    if (key === 'market/summary') return Geo.getMarketSummary([warehouse], { ...options, market: value(url, 'market'), level: geoLevel(url) });
    if (key === 'market/ledgers') return Geo.getMarketLedgers([warehouse], { ...options, market: value(url, 'market'), level: geoLevel(url) });
    if (key === 'market/products') return Geo.getMarketProducts([warehouse], { ...options, market: value(url, 'market'), level: geoLevel(url), classification: value(url, 'classification') });
    if (key === 'market/avatar-products') return Geo.getMarketAvatarProducts([warehouse], { ...options, market: value(url, 'market'), level: geoLevel(url) });
    if (key === 'market/wholesale-products') return Geo.getMarketWholesaleProducts([warehouse], { ...options, market: value(url, 'market'), level: geoLevel(url) });
    if (key === 'opportunities') return Geo.getGeoOpportunities([warehouse], options);
    if (key === 'range-keeper-presence') return Geo.getGeoRangeKeeperPresence([warehouse], { ...options, level: geoLevel(url) });
    if (key === 'suggestions') return Geo.getGeoSuggestions([warehouse], { ...options, market: value(url, 'market'), level: geoLevel(url) });
    if (key === 'diagnostics') return Geo.getGeoDiagnostics([warehouse], options);
    if (key === 'resolved-retailers') return Geo.getGeoResolvedRetailers([warehouse], { search: url.searchParams.get('search') || '' });
    if (key === 'territories') return Geo.getTerritories([warehouse], { ...options, level: distributionLevel(url) });
    if (key === 'expansion-frontier') return Geo.getExpansionFrontier([warehouse], { ...options, level: geoLevel(url), radiusKm: url.searchParams.has('radiusKm') ? Number(url.searchParams.get('radiusKm')) : 35 });
    if (key === 'retailer-depth') return Geo.getRetailerDepth([warehouse], { ...options, market: value(url, 'market'), level: geoLevel(url) });
    if (key === 'product-distribution') return Geo.getProductDistribution([warehouse], { ...options, status: value(url, 'status'), search: value(url, 'search'), ledgerGroups: url.searchParams.has('ledgerGroups') ? JSON.parse(url.searchParams.get('ledgerGroups')) : undefined });
    if (key === 'product-city-distribution') return Geo.getProductCityDistribution([warehouse], { ...options, product: value(url, 'product') });
    if (key === 'cross-sell') return Geo.getCrossSell([warehouse], { ...options, xType: value(url, 'xType'), x: value(url, 'x'), yType: value(url, 'yType'), y: value(url, 'y'), market: value(url, 'market'), level: geoLevel(url) });
    if (key === 'wholesale-to-avatar') return Geo.getWholesaleToAvatar([warehouse], options);
    if (key === 'salesperson-territory') return Geo.getSalespersonTerritory([warehouse], options);
    if (key === 'my-area') {
      const own = actor ? actorSalesmanGroups(actor) : null;
      const asked = value(url, 'salesman');
      return Geo.getSalesmanArea([warehouse], { ...options, salesmen: own !== null ? own : asked ? [asked] : null, brand: value(url, 'brand') || 'AVATAR' });
    }
    return Geo.getProductRollupCandidates([warehouse]);
  }));
}