import type { AdRequest, AdOverview, AdDecisionContext, AdReports, CreateAdRequestPayload } from '../../types/advertisement';
import { getToken } from './iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';

const BASE = '/api/advertisement';

async function get<T>(path: string, params?: Record<string, any>): Promise<T> {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  const qs = sp.toString();
  const token = getToken();
  const res = await fetch(`${BASE}${path}${qs ? '?' + qs : ''}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw Object.assign(new Error(b.error || `${res.status}`), { status: res.status }); }
  return res.json();
}
async function post<T>(path: string, body: any): Promise<T> {
  const token = getToken();
  const res = await fetch(`${BASE}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() }, body: JSON.stringify(body) });
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw Object.assign(new Error(b.error || `${res.status}`), { status: res.status }); }
  return res.json();
}

export const advertisementRepo = {
  overview: (firm: string) => get<AdOverview>('/overview', { firm }),
  itemTypes: () => get<{ rows: { id: number; name: string }[] }>('/item-types'),
  addItemType: (name: string) => post<{ rows: any[] }>('/item-types', { name }),
  list: (params: { firm?: string; status?: string; salesman?: string; retailer?: string }) => get<{ rows: AdRequest[] }>('/requests', params),
  reports: (firm: string) => get<AdReports>('/reports', { firm }),
  detail: (id: number) => get<{ ok: boolean; request: AdRequest }>(`/requests/${id}`),
  decisionContext: (id: number, firm: string) => get<AdDecisionContext>(`/requests/${id}/context`, { firm }),
  create: (payload: CreateAdRequestPayload) => post<AdRequest>('/requests', payload),
  decide: (id: number, firm: string, status: 'Approved' | 'Rejected' | 'Hold', note?: string, cost?: number, shopMessage?: string) => post<{ ok: boolean; request?: AdRequest; error?: string }>(`/requests/${id}/decide`, { firm, status, note, cost, shopMessage }),
  markIssued: (id: number, firm: string, cost?: number, dateIssued?: string) => post<{ ok: boolean; request?: AdRequest; error?: string }>(`/requests/${id}/issue`, { firm, cost, dateIssued }),
  markCompleted: (id: number, firm: string) => post<{ ok: boolean; request?: AdRequest; error?: string }>(`/requests/${id}/complete`, { firm }),
  auditLog: (firm: string, limit?: number) => get<{ rows: any[] }>('/audit-log', { firm, limit }),
};
