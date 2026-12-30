import { getToken } from './iamRepo';
import type {
  MIOverview, MIMarketPerformanceResponse, MIProductMarketResponse, MICategoryMarketResponse,
  MIStrongMarketsResponse, MIWeakMarketsResponse, MIGapResponse, MIOpportunityResponse, MIRiskResponse,
  MIRangeKeeperResponse, MIDiagnostics, MIDrilldownRetailerRow, MIDrilldownProductRow, MIOverrideRow,
  MIResolvedRetailerRow, MarketLevel, MIGoneQuietResponse,
} from '../../types/marketIntelligence';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';
import { OWN_BRAND } from './reportRepo';

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const token = getToken();
  return { ...(extra || {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() };
}

const BASE = '/api/market-intelligence';

async function get<T>(path: string, params?: Record<string, any>): Promise<T> {
  const sp = new URLSearchParams();
  const asked = { ...(params || {}), rootStockGroup: params?.rootStockGroup ?? OWN_BRAND };
  for (const [k, v] of Object.entries(asked)) {
    if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  }
  const qs = sp.toString();
  const res = await fetch(`${BASE}${path}${qs ? '?' + qs : ''}`, { headers: authHeaders() });
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw Object.assign(new Error(b.error || `${res.status}`), { status: res.status }); }
  return res.json();
}

async function post<T>(path: string, body: any): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(body),
  });
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw Object.assign(new Error(b.error || `${res.status}`), { status: res.status }); }
  return res.json();
}

interface BaseParams { firm: string; from?: string; to?: string; rootStockGroup?: string }

export const miRepo = {
  overview: (p: BaseParams) => get<MIOverview>('/overview', p),

  marketPerformance: (p: BaseParams & { marketLevel?: MarketLevel }) => get<MIMarketPerformanceResponse>('/market-performance', p),

  productPerformance: (p: BaseParams & { product?: string; status?: string; market?: string }) => get<MIProductMarketResponse>('/product-performance', p),

  categoryPerformance: (p: BaseParams & { level?: 'root' | 'parent' | 'direct' | 'category'; market?: string }) => get<MICategoryMarketResponse>('/category-performance', p),

  strongMarkets: (p: BaseParams) => get<MIStrongMarketsResponse>('/strong-markets', p),

  weakMarkets: (p: BaseParams) => get<MIWeakMarketsResponse>('/weak-markets', p),

  marketGap: (p: BaseParams & { scope?: 'product' | 'category'; value?: string }) => get<MIGapResponse>('/market-gap', p),

  marketOpportunity: (p: BaseParams) => get<MIOpportunityResponse>('/market-opportunity', p),

  marketRisk: (p: BaseParams) => get<MIRiskResponse>('/market-risk', p),

  rangeKeeperPresence: (p: BaseParams) => get<MIRangeKeeperResponse>('/range-keeper-presence', p),

  diagnostics: (p: BaseParams) => get<MIDiagnostics>('/diagnostics', p),

  drilldownRetailers: (p: BaseParams & { market: string }) =>
    get<{ rows: MIDrilldownRetailerRow[] }>('/drilldown', { ...p, level: 'retailers' }),

  drilldownProducts: (p: BaseParams & { market: string; retailer: string }) =>
    get<{ rows: MIDrilldownProductRow[] }>('/drilldown', { ...p, level: 'products' }),

  resolvedRetailers: (firm: string, search?: string) => get<{ rows: MIResolvedRetailerRow[] }>('/resolved-retailers', { firm, search }),

  goneQuiet: (firm: string) => get<MIGoneQuietResponse>('/gone-quiet', { firm }),

  overrides: (firm: string) => get<MIOverrideRow[]>('/overrides', { firm }),

  setOverride: (payload: { firm: string; ledgerName: string; city?: string; district?: string; state?: string; marketLabel?: string; note?: string }) =>
    post<{ ok: boolean; error?: string }>('/overrides', payload),

  deleteOverride: (firm: string, ledgerName: string) =>
    post<{ ok: boolean }>('/overrides/delete', { firm, ledgerName }),
};
