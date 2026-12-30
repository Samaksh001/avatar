import { getToken } from './iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';

const BASE = '/api/price-levels';

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const token = getToken();
  return { ...(extra || {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() };
}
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

export interface PriceLevelRow { name: string; firm: string }
export interface PriceLevelRate { rate: number; asOfDate: string; level: string }

export const priceLevelsRepo = {
  list: (firm: string, retailer?: string | null) => get<{ rows: PriceLevelRow[]; limited?: boolean }>('', { firm, retailer: retailer || undefined }),
  rates: (firm: string, priceLevel: string, itemNames: string[], retailer?: string | null) =>
    post<{ rates: Record<string, PriceLevelRate | null> }>('/rates', { firm, priceLevel, itemNames, ...(retailer ? { retailer } : {}) }),
};
