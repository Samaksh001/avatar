import { getToken } from './iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';
const BASE = '/api/ai-training';
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getToken();
  const res = await fetch(`${BASE}${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.ok === false) throw new Error(body.error || `${res.status}`);
  return body;
}
export const aiTrainingRepo = {
  list: (firm: string, q = '') => request<{ ok: boolean; aliases: any[]; notes: any[] }>(`?firm=${encodeURIComponent(firm)}&q=${encodeURIComponent(q)}`),
  addAlias: (body: { firm: string; alias: string; itemName: string; orderLine?: boolean }) => request('/alias', { method: 'POST', body: JSON.stringify(body) }),
  addNote: (body: { firm: string; scope: 'order_parsing'; instruction: string }) => request('/note', { method: 'POST', body: JSON.stringify(body) }),
  remove: (type: 'alias'|'note', id: number) => request(`/${type}/${id}`, { method: 'DELETE' }),
};