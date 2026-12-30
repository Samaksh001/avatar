import { getToken } from './iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';
import { encodeFilters, ownBrandPick } from './reportRepo';
import type { AdvFilter } from '../../types';
import type {
  DistributionOverview, TerritoryResponse, RetailerDepthResponse, ProductDistResponse,
  ProductCityResponse, CrossSellResponse, WholesaleToAvatarResponse, SalespersonResponse,
  MarketMeta, DistLevel, ExpansionFrontierResponse, WholesaleCategoryMapRow,
  ProductRollupMapRow, ProductRollupCandidatesResponse, AreaResponse, ShopsToVisitResponse,
} from '../../types/geoDistribution';
import type {
  GeoMapResponse, GeoMarketTableResponse, GeoMarketSummary, GeoLedgerResponse, GeoProductResponse,
  GeoWholesaleResponse, GeoOpportunityResponse, GeoRangeKeeperResponse, GeoSuggestionResponse,
  GeoDiagnostics, GeoResolvedResponse, GeoOverrideRow, GeoAliasRow, GeoLevel, GeoMetric,
} from '../../types/geoMarket';

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const token = getToken();
  return { ...(extra || {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() };
}

const BASE = '/api/geo-distribution';

async function get<T>(path: string, params?: Record<string, any>): Promise<T> {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  const qs = sp.toString();
  const res = await fetch(`${BASE}${path}${qs ? '?' + qs : ''}`, { headers: authHeaders() });
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw Object.assign(new Error(b.error || `${res.status}`), { status: res.status }); }
  return res.json();
}
async function post<T>(path: string, body: any): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw Object.assign(new Error(b.error || `${res.status}`), { status: res.status }); }
  return res.json();
}

interface Base { firm: string; from?: string; to?: string }
interface MarketParams extends Base { market: string; level?: GeoLevel }

export const geoDistRepo = {
  overview: (p: Base) => get<DistributionOverview>('/overview', p),
  mapData: (p: Base & { level?: GeoLevel; metric?: GeoMetric }) => get<GeoMapResponse>('/map-data', p),
  territories: (p: Base & { level?: DistLevel }) => get<TerritoryResponse>('/territories', p),
  expansionFrontier: (p: Base & { level?: GeoLevel; radiusKm?: number; filters?: AdvFilter[] }) => get<ExpansionFrontierResponse>('/expansion-frontier', { ...p, filters: encodeFilters(p.filters ?? ownBrandPick()) }),
  addressCheck: (p: Base) => get<{ rows: { firm: string; retailer: string; salesman: string; rawAddress: string; placedIn: string; usualArea: string; distanceKm: number }[] }>('/address-check', p),
  cities: (p: Base) => get<GeoMarketTableResponse>('/cities', p),
  districts: (p: Base) => get<GeoMarketTableResponse>('/districts', p),

  summary: (p: MarketParams) => get<GeoMarketSummary>('/market/summary', p),
  ledgers: (p: MarketParams) => get<GeoLedgerResponse>('/market/ledgers', p),
  products: (p: MarketParams & { classification?: 'avatar' | 'wholesale' }) => get<GeoProductResponse>('/market/products', p),
  avatarProducts: (p: MarketParams) => get<GeoProductResponse>('/market/avatar-products', p),
  wholesaleProducts: (p: MarketParams) => get<GeoWholesaleResponse>('/market/wholesale-products', p),

  retailerDepth: (p: Base & { market?: string; level?: GeoLevel }) => get<RetailerDepthResponse>('/retailer-depth', p),
  productDistribution: (p: Base & { status?: string; search?: string; ledgerGroups?: string[] }) => {
    const { ledgerGroups, ...rest } = p;
    return get<ProductDistResponse>('/product-distribution', { ...rest, ledgerGroups: ledgerGroups?.length ? JSON.stringify(ledgerGroups) : undefined });
  },
  productCityDistribution: (p: Base & { product: string }) => get<ProductCityResponse>('/product-city-distribution', p),
  crossSell: (p: Base & { xType?: string; x?: string; yType?: string; y?: string; market?: string }) => get<CrossSellResponse>('/cross-sell', p),
  wholesaleToAvatar: (p: Base) => get<WholesaleToAvatarResponse>('/wholesale-to-avatar', p),
  rangeKeeperPresence: (p: Base & { level?: GeoLevel }) => get<GeoRangeKeeperResponse>('/range-keeper-presence', p),
  opportunities: (p: Base) => get<GeoOpportunityResponse>('/opportunities', p),
  suggestions: (p: Base & { market?: string; level?: GeoLevel }) => get<GeoSuggestionResponse>('/suggestions', p),
  salespersonTerritory: (p: Base) => get<SalespersonResponse>('/salesperson-territory', p),
  shopsToVisit: (p: Base) => get<ShopsToVisitResponse>('/shops-to-visit', p),
  myArea: (p: Base & { brand?: string; salesman?: string }) => get<AreaResponse>('/my-area', p),
  diagnostics: (p: Base) => get<GeoDiagnostics>('/diagnostics', p),
  resolvedRetailers: (firm: string, search?: string) => get<GeoResolvedResponse>('/resolved-retailers', { firm, search }),

  overrides: (firm: string) => get<GeoOverrideRow[]>('/overrides', { firm }),
  setOverride: (payload: { firm: string; ledgerName: string; city?: string; district?: string; state?: string; marketLabel?: string; note?: string }) =>
    post<{ ok: boolean; error?: string }>('/overrides', payload),
  deleteOverride: (firm: string, ledgerName: string) => post<{ ok: boolean }>('/overrides/delete', { firm, ledgerName }),
  aliases: () => get<GeoAliasRow[]>('/aliases'),
  addAlias: (payload: { alias: string; city?: string; district?: string; state?: string; note?: string; lat?: string; lng?: string }) => post<{ ok: boolean; error?: string }>('/aliases', payload),
  deleteAlias: (id: number) => post<{ ok: boolean }>('/aliases/delete', { id }),

  wholesaleCategoryMap: () => get<WholesaleCategoryMapRow[]>('/wholesale-category-map'),
  setWholesaleCategoryMap: (payload: { wholesaleCategory: string; avatarCategory: string; note?: string }) =>
    post<{ ok: boolean; error?: string }>('/wholesale-category-map', payload),
  bulkSetWholesaleCategoryMap: (pairs: { wholesaleCategory: string; avatarCategory: string; note?: string }[]) =>
    post<{ ok: boolean; count?: number; error?: string }>('/wholesale-category-map/bulk', { pairs }),
  deleteWholesaleCategoryMap: (id: number) => post<{ ok: boolean }>('/wholesale-category-map/delete', { id }),

  productRollupMap: () => get<ProductRollupMapRow[]>('/product-rollup-map'),
  productRollupCandidates: (p: Base) => get<ProductRollupCandidatesResponse>('/product-rollup-candidates', p),
  setProductRollupMap: (payload: { stockGroup: string; rollupName: string; note?: string }) =>
    post<{ ok: boolean; error?: string }>('/product-rollup-map', payload),
  bulkSetProductRollupMap: (pairs: { stockGroup: string; rollupName: string; note?: string }[]) =>
    post<{ ok: boolean; count?: number; error?: string }>('/product-rollup-map/bulk', { pairs }),
  deleteProductRollupMap: (id: number) => post<{ ok: boolean }>('/product-rollup-map/delete', { id }),

  marketMeta: (firm: string, market: string) => get<MarketMeta>('/market-meta', { firm, market }),
  addNote: (payload: { firm: string; market: string; level?: string; note: string }) => post<{ ok: boolean }>('/market-notes', payload),
  deleteNote: (id: number) => post<{ ok: boolean }>('/market-notes/delete', { id }),
  addTag: (payload: { firm: string; market: string; level?: string; tag: string }) => post<{ ok: boolean }>('/market-tags', payload),
  deleteTag: (id: number) => post<{ ok: boolean }>('/market-tags/delete', { id }),

  refresh: (firm: string) => post<{ ok: boolean; results: any[] }>(`/refresh?firm=${encodeURIComponent(firm)}`, {}),
};
