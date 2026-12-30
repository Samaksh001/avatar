import type { SyncReports, SyncQueueItem, SyncNeedsAction } from '../../types/syncQueue';
import { getToken } from './iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';

const BASE = '/api/sync';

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

export interface SyncBatchItem { idempotencyKey: string; entityType: string; payload: any; clientCreatedAt?: string; app?: number }
export interface SyncBatchItemResult { ok: boolean; status: 'Synced' | 'Failed' | 'Conflict' | 'Unauthorized' | 'Pending'; id?: number; result?: any; error?: string; duplicate?: boolean }
export interface SyncBatchResponse { ok: boolean; total: number; synced: number; failed: number; conflicts: number; unauthorized: number; results: SyncBatchItemResult[] }

export const syncQueueRepo = {
  reports: (firm: string) => get<SyncReports>('/reports', { firm }),
  batch: (clientId: string, firm: string, items: SyncBatchItem[]) => post<SyncBatchResponse>('/batch', { clientId, firm, items }),
  retry: (id: number) => post<{ ok: boolean; status?: string; error?: string; row?: SyncQueueItem }>(`/queue/${id}/retry`, {}),
  discard: (id: number, note?: string) => post<{ ok: boolean; error?: string; row?: SyncQueueItem }>(`/queue/${id}/discard`, { note: note || null }),
  needsAction: (firm: string) => get<SyncNeedsAction>('/needs-action', { firm }),
};
