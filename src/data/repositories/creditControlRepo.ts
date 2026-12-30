import type {
  CreditOverview, OutstandingRiskResponse, HoldsResponse, PromisesResponse, ReliabilityResponse,
  CreditSettings, CreditAuditResponse,
} from '../../types/creditControl';
import { getToken } from './iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';

const BASE = '/api/credit-control';

export interface PromiseSaveResult { ok: boolean; id?: number; error?: string; code?: string; needsConfirm?: boolean; balance?: number | null; message?: string }

async function get<T>(path: string, params?: Record<string, any>): Promise<T> {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  const qs = sp.toString();
  const token = getToken();
  const res = await fetch(`${BASE}${path}${qs ? '?' + qs : ''}`, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() } });
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw Object.assign(new Error(b.error || `${res.status}`), { status: res.status }); }
  return res.json();
}
async function post<T>(path: string, body: any): Promise<T> {
  const token = getToken();
  const res = await fetch(`${BASE}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() }, body: JSON.stringify(body) });
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw Object.assign(new Error(b.error || `${res.status}`), { status: res.status }); }
  return res.json();
}

export const creditControlRepo = {
  overview: (firm: string) => get<CreditOverview>('/overview', { firm }),
  outstandingRisk: (firm: string) => get<OutstandingRiskResponse>('/outstanding-risk', { firm }),
  holds: (firm: string, status?: string) => get<HoldsResponse>('/payment-holds', { firm, status }),
  createHold: (body: Record<string, any>) => post<{ ok: boolean; id?: number; error?: string }>('/payment-holds', body),
  releaseHold: (id: number, firm: string, author?: string) => post<{ ok: boolean }>(`/payment-holds/${id}/release`, { firm, author }),
  promises: (firm: string, status?: string) => get<PromisesResponse>('/promises', { firm, status }),
  createPromise: (body: Record<string, any>) => post<PromiseSaveResult>('/promises', body),
  checkPromises: (firm: string) => post<{ ok: boolean; reminded?: number; escalated?: number; error?: string }>('/promises/check', { firm: firm && firm !== '__combined__' ? firm : undefined }),
  updatePromiseStatus: (id: number, firm: string, patch: Record<string, any>) => post<{ ok: boolean; message?: string; error?: string; code?: string }>(`/promises/${id}/status`, { firm, ...patch }),
  reliability: (firm: string) => get<ReliabilityResponse>('/reliability', { firm }),
  settings: () => get<CreditSettings>('/settings'),
  saveSettings: (patch: Record<string, any>) => post<{ ok: boolean; settings: CreditSettings }>('/settings', patch),
  auditLog: (firm: string) => get<CreditAuditResponse>('/audit-log', { firm }),
  collectionTarget: (firm: string, month: string) => get<{ target: { targetAmount: number; updatedAt: string; setBy: string | null } | null }>('/collection-target', { firm, month }),
  setCollectionTarget: (firm: string, month: string, targetAmount: number) => post<{ ok: boolean; target?: { targetAmount: number }; error?: string }>('/collection-target', { firm, month, targetAmount }),
};
