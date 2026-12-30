import type { AnalyticsMeta, AnalyticsViewResponse, MonthlyTrendResponse, CompareResponse, AvatarVsWholesaleResponse } from '../../types/advancedAnalytics';
import { getToken } from './iamRepo';

const BASE = '/api/advanced-analytics';

async function get<T>(path: string, params?: Record<string, any>): Promise<T> {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  const qs = sp.toString();
  const token = getToken();
  const res = await fetch(`${BASE}${path}${qs ? '?' + qs : ''}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw Object.assign(new Error(b.error || `${res.status}`), { status: res.status }); }
  return res.json();
}

export const advancedAnalyticsRepo = {
  meta: (firm: string) => get<AnalyticsMeta>('/meta', { firm }),
  view: (params: { firm: string; dimension: string; mode: string; timeMode: string; customFrom?: string; customTo?: string }) => get<AnalyticsViewResponse>('/view', params),
  monthlyTrend: (firm: string, dimension: string, months?: number, valueMode?: string) => get<MonthlyTrendResponse>('/monthly-trend', { firm, dimension, months, valueMode }),
  compare: (params: { firm: string; dimension: string; valueA: string; valueB: string; timeMode: string }) => get<CompareResponse>('/compare', params),
  avatarVsWholesale: (firm: string, timeMode: string) => get<AvatarVsWholesaleResponse>('/avatar-vs-wholesale', { firm, timeMode }),
};
