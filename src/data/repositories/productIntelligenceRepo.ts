import { getToken } from './iamRepo';
import type { PIOverview, PIProductsResponse, PIProductDetail, PIRule, PIWeeklyActionsResponse } from '../../types/productIntelligence';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const token = getToken();
  return { ...(extra || {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() };
}

const BASE = '/api/product-intelligence';

async function get<T>(path: string, params?: Record<string, any>): Promise<T> {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) {
    if (v !== undefined && v !== null && v !== '') sp.set(k, Array.isArray(v) ? JSON.stringify(v) : String(v));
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

export const piRepo = {
  overview: (firm: string, from?: string, to?: string) => get<PIOverview>('/overview', { firm, from, to }),

  avatarDashboard: (firm: string, from?: string, to?: string) => get<{
    categories: { cat: string; count: number; salesValue: number; stockValue: number }[];
    subGroups: { name: string; cat: string; count: number; salesValue: number }[];
    monthlySales: { month: string; value: number }[];
    topProducts: { name: string; cat: string; sub: string; salesValue: number; qty: number }[];
    statusCounts: Record<string, number>;
  }>('/avatar-dashboard', { firm, from, to }),

  products: (params: {
    firm?: string; classification?: string; statuses?: string[]; stockGroup?: string;
    parentStockGroup?: string; rootStockGroup?: string; search?: string; page?: number; limit?: number;
    godown?: string;
  }) => get<PIProductsResponse>('/products', params),

  detail: (firm: string, key: string) =>
    get<PIProductDetail>(`/products/${encodeURIComponent(key)}`, { firm }),

  update: (key: string, payload: any) =>
    post<{ ok: boolean }>(`/products/${encodeURIComponent(key)}/update`, payload),

  bulkUpdate: (payload: { productKeys: string[]; classification?: string; statuses?: string[]; pushPriority?: string }) =>
    post<{ ok: boolean; updated: number }>('/bulk-update', payload),

  rules: () => get<PIRule[]>('/rules'),

  createRule: (payload: any) => post<{ ok: boolean; id: number }>('/rules', payload),

  previewRule: (id: number) => post<{ ok: boolean; count: number; examples: string[] }>(`/rules/${id}/preview`, {}),

  applyRule: (id: number) => post<{ ok: boolean; applied: number }>(`/rules/${id}/apply`, {}),

  statusHistory: (params: any) => get<{ rows: any[] }>('/status-history', params),

  autoClassify: (force = false) => post<{ ok: boolean; avatar: number; wholesale: number }>('/auto-classify', { force }),

  seedBrandRules: () => post<{ ok: boolean; brands: number; rulesCreated: number; classified: number }>('/seed-brand-rules', {}),

  applyAllRules: () => post<{ ok: boolean; rulesRun: number; totalApplied: number }>('/apply-all-rules', {}),

  brandGroups: (firm: string) => get<{
    brand: string; itemCount: number; salesValue: number;
    subGroups: { name: string; itemCount: number; directGroups: { name: string; itemCount: number }[] }[];
  }[]>('/brand-groups', { firm }),

  avatarGroups: (firm: string) => get<{ name: string; itemCount: number; subGroups: { name: string; itemCount: number; directGroups: { name: string; itemCount: number }[] }[] }[]>('/avatar-groups', { firm }),

  weeklyActions: (firm: string, from?: string, to?: string) =>
    get<PIWeeklyActionsResponse>('/weekly-actions', { firm, from, to }),

  setManualReview: (key: string, payload: { firm: string; decision: string; notes?: string; problem?: string; suggestedAction?: string }) =>
    post<{ ok: boolean }>(`/manual-reviews/${encodeURIComponent(key)}`, payload),

  orphanCheck: (firm: string) => get<{
    totalClassified: number; survived: number;
    orphaned: { itemKey: string; firm: string; tallyName: string; classification: string }[];
  }>('/orphan-check', { firm }),
};
