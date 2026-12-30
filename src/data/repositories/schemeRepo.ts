import type { Scheme, SchemeItem, SchemeOverview, SchemeProgress, SchemeReports, CreateSchemePayload, SchemeNotice, SchemeNoticeAck } from '../../types/scheme';
import { getToken } from './iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';

const BASE = '/api/schemes';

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
async function postForm<T>(path: string, form: FormData): Promise<T> {
  const token = getToken();
  const res = await fetch(`${BASE}${path}`, { method: 'POST', headers: token ? { Authorization: `Bearer ${token}`, ...cloudCsrfHeader() } : cloudCsrfHeader(), body: form });
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw Object.assign(new Error(b.error || `${res.status}`), { status: res.status }); }
  return res.json();
}

export interface RetailerSchemeHistoryRow {
  id: number; schemeId: number; schemeName: string; itemName: string; voucherNo: string; voucherDate: string;
  qty: number; amount: number; status: string; accountantApproved: boolean; dispatched: boolean;
  salesmanReceived: boolean | null; disputeReason: string | null;
}

export const schemeRepo = {
  overview: (firm: string) => get<SchemeOverview>('/overview', { firm }),
  list: (params: { firm?: string; status?: string }) => get<{ rows: Scheme[] }>('', params),
  detail: (id: number) => get<{ ok: boolean; scheme: Scheme }>(`/${id}`),
  progress: (id: number) => get<SchemeProgress>(`/${id}/progress`),
  reports: (id: number) => get<SchemeReports>(`/${id}/reports`),
  items: (id: number, params?: { salesman?: string; status?: string }) => get<{ items: SchemeItem[] }>(`/${id}/items`, params),
  retailerHistory: (firm: string, retailer: string) => get<{ rows: RetailerSchemeHistoryRow[] }>('/retailer-items', { firm, retailer }),
  create: (payload: CreateSchemePayload) => post<Scheme>('', payload),
  update: (id: number, patch: Record<string, any>) => post<Scheme>(`/${id}`, patch),
  sync: (id: number) => post<{ ok: boolean; created: number; refreshed: number }>(`/${id}/sync`, {}),
  accountantVerify: (itemId: number, patch: { approved?: boolean; dispatched?: boolean; qtyConfirmed?: number }) =>
    post<{ ok: boolean; item?: SchemeItem; error?: string }>(`/items/${itemId}/accountant-verify`, patch),
  salesmanVerify: (itemId: number, patch: { received?: boolean; explained?: boolean; accepted?: boolean; followupDone?: boolean; disputeReason?: string }) =>
    post<{ ok: boolean; item?: SchemeItem; error?: string }>(`/items/${itemId}/salesman-verify`, patch),
  markReturned: (itemId: number, reason: string) => post<{ ok: boolean; item?: SchemeItem }>(`/items/${itemId}/return`, { reason }),
  markRejected: (itemId: number, reason: string) => post<{ ok: boolean; item?: SchemeItem }>(`/items/${itemId}/reject`, { reason }),
  auditLog: (limit?: number) => get<{ rows: any[] }>('/audit-log', { limit }),

  notices: (firm: string) => get<{ rows: SchemeNotice[] }>('/notices', { firm }),
  createNotice: (payload: { title: string; description?: string; firm?: string; schemeId?: number; file?: File | null; forUsers?: string[] }) => {
    const form = new FormData();
    form.set('title', payload.title);
    if (payload.description) form.set('description', payload.description);
    if (payload.firm) form.set('firm', payload.firm);
    if (payload.schemeId) form.set('schemeId', String(payload.schemeId));
    if (payload.file) form.set('file', payload.file);
    if (payload.forUsers?.length) form.set('forUsers', JSON.stringify(payload.forUsers));
    return postForm<SchemeNotice>('/notices', form);
  },
  acknowledgeNotice: (id: number) => post<{ ok: boolean }>(`/notices/${id}/ack`, {}),
  noticeAcks: (id: number) => get<{ rows: SchemeNoticeAck[] }>(`/notices/${id}/acks`),
  deleteNotice: (id: number) => post<{ ok: boolean }>(`/notices/${id}/delete`, {}),
  noticeFileUrl: (id: number) => `${BASE}/notices/${id}/file`,
};
