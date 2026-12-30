import { getToken } from './iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';
import { encodeFilters } from './reportRepo';
import type { AdvFilter } from '../../types';
import type {
  GeoOverview, GeoMarketTableResponse, GeoMapResponse, GeoMarketSummary, GeoLedgerResponse,
  GeoProductResponse, GeoWholesaleResponse, GeoOpportunityResponse, GeoRangeKeeperResponse,
  GeoSuggestionResponse, GeoDiagnostics, GeoResolvedResponse, GeoOverrideRow, GeoAliasRow,
  GeoLevel, GeoMetric,
} from '../../types/geoMarket';

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const token = getToken();
  return { ...(extra || {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() };
}

const BASE = '/api/geo-market';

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

export const geoRepo = {
  overview: (p: Base & { filters?: AdvFilter[] }) => get<GeoOverview>('/overview', { ...p, filters: encodeFilters(p.filters) }),
  mapData: (p: Base & { level?: GeoLevel; metric?: GeoMetric; filters?: AdvFilter[] }) => get<GeoMapResponse>('/map-data', { ...p, filters: encodeFilters(p.filters) }),
  cities: (p: Base) => get<GeoMarketTableResponse>('/cities', p),
  districts: (p: Base) => get<GeoMarketTableResponse>('/districts', p),
  summary: (p: MarketParams) => get<GeoMarketSummary>('/market/summary', p),
  ledgers: (p: MarketParams) => get<GeoLedgerResponse>('/market/ledgers', p),
  products: (p: MarketParams & { classification?: 'avatar' | 'wholesale' }) => get<GeoProductResponse>('/market/products', p),
  avatarProducts: (p: MarketParams) => get<GeoProductResponse>('/market/avatar-products', p),
  wholesaleProducts: (p: MarketParams) => get<GeoWholesaleResponse>('/market/wholesale-products', p),
  opportunities: (p: Base) => get<GeoOpportunityResponse>('/opportunities', p),
  rangeKeeperPresence: (p: Base & { level?: GeoLevel }) => get<GeoRangeKeeperResponse>('/range-keeper-presence', p),
  suggestions: (p: Base & { market?: string; level?: GeoLevel }) => get<GeoSuggestionResponse>('/suggestions', p),
  diagnostics: (p: Base) => get<GeoDiagnostics>('/diagnostics', p),
  resolvedRetailers: (firm: string, search?: string) => get<GeoResolvedResponse>('/resolved-retailers', { firm, search }),

  overrides: (firm: string) => get<GeoOverrideRow[]>('/overrides', { firm }),
  setOverride: (payload: { firm: string; ledgerName: string; city?: string; district?: string; state?: string; marketLabel?: string; note?: string }) =>
    post<{ ok: boolean; error?: string }>('/overrides', payload),
  deleteOverride: (firm: string, ledgerName: string) => post<{ ok: boolean }>('/overrides/delete', { firm, ledgerName }),

  aliases: () => get<GeoAliasRow[]>('/aliases'),
  addAlias: (payload: { alias: string; city?: string; district?: string; state?: string; note?: string; lat?: string; lng?: string }) =>
    post<{ ok: boolean; error?: string }>('/aliases', payload),
  deleteAlias: (id: number) => post<{ ok: boolean }>('/aliases/delete', { id }),

  refresh: (firm: string) => post<{ ok: boolean; results: any[] }>(`/refresh?firm=${encodeURIComponent(firm)}`, {}),
};
