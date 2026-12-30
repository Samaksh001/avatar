import { getToken } from './iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';

const BASE = '/api/chat';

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
async function postForm<T>(path: string, form: FormData): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { method: 'POST', headers: authHeaders(), body: form });
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw Object.assign(new Error(b.error || `${res.status}`), { status: res.status }); }
  return res.json();
}

const blobCache = new Map<string, Promise<string>>();
export function authImageUrl(url: string): Promise<string> {
  if (!url.startsWith('/api/')) return Promise.resolve(url);
  let p = blobCache.get(url);
  if (!p) {
    p = fetch(url, { headers: authHeaders() }).then(async (res) => {
      if (!res.ok) throw Object.assign(new Error(`${res.status}`), { status: res.status });
      return URL.createObjectURL(await res.blob());
    });
    p.catch(() => blobCache.delete(url));
    blobCache.set(url, p);
  }
  return p;
}

export interface ChatPerson { id: number; name: string; role: string; hint?: string; lookAlike?: boolean; firms?: string[] }
export interface ChatConversation {
  id: number; kind: 'direct' | 'group'; title: string; unread: number;
  lastKind: string | null; lastBody: string; lastAt: string;
  members: ChatPerson[]; canDelete: boolean;
}
export interface ChatPayment {
  messageId: number; firm: string | null; retailer: string | null; amount: number | null;
  mode: string | null; reference: string | null; collectedOn: string | null;
  status: 'reported' | 'acknowledged' | 'recorded' | 'disputed'; statusNote: string | null; statusAt: string | null;
}
export interface ChatMessage {
  id: number; kind: 'text' | 'image' | 'payment' | 'system'; body: string | null; deleted: boolean;
  senderId: number; senderName: string; senderRole: string; mine: boolean; at: string; replyToId: number | null;
  attachment: { url: string; name: string; mime: string; size: number } | null;
  payment: ChatPayment | null;
}
export interface PaymentInboxRow extends ChatPayment {
  conversationId: number; note: string | null; reportedBy: string; reportedByRole: string;
  reportedAt: string; hasPhoto: boolean; attachmentUrl: string | null;
}

export const chatRepo = {
  people: () => get<{ rows: ChatPerson[] }>('/people'),
  conversations: () => get<{ rows: ChatConversation[] }>('/conversations'),
  unread: () => get<{ unread: number }>('/unread'),
  openDirect: (userId: number) => post<{ ok: boolean; conversation: { id: number } }>('/direct', { userId }),
  createGroup: (title: string, memberIds: number[]) => post<{ ok: boolean; conversation: { id: number } }>('/groups', { title, memberIds }),
  addToGroup: (id: number, userIds: number[]) => post<{ ok: boolean; added: number }>(`/groups/${id}/members`, { userIds }),
  leaveGroup: (id: number) => post<{ ok: boolean }>(`/groups/${id}/leave`, {}),
  deleteGroup: (id: number) => post<{ ok: boolean }>(`/groups/${id}/delete`, {}),
  messages: (id: number, beforeId?: number) => get<{ rows: ChatMessage[] }>(`/conversations/${id}/messages`, { beforeId }),
  send: (id: number, body: string, photo?: File | null) => {
    if (photo) {
      const f = new FormData(); f.append('body', body || ''); f.append('photo', photo);
      return postForm<{ ok: boolean }>(`/conversations/${id}/messages`, f);
    }
    return post<{ ok: boolean }>(`/conversations/${id}/messages`, { body });
  },
  reportPayment: (id: number, fields: { body?: string; firm?: string; retailer?: string; amount?: number | string; mode?: string; reference?: string; collectedOn?: string }, photo?: File | null) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== null && v !== '') f.append(k, String(v));
    if (photo) f.append('photo', photo);
    return postForm<{ ok: boolean; retailerResolved: boolean; retailerText: string | null }>(`/conversations/${id}/payment`, f);
  },
  paymentInbox: (status?: string, firm?: string) => get<{ rows: PaymentInboxRow[]; totals: Record<string, { count: number; total: number }>; disclaimer: string }>('/payments', { status, firm }),
  settlePayment: (messageId: number, status: string, note?: string) => post<{ ok: boolean; payment: ChatPayment }>(`/payments/${messageId}/status`, { status, note }),
};
