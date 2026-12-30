import { getToken } from './iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';

const BASE = '/api/shop-chat';
async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const token = getToken();
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(method === 'POST' ? cloudCsrfHeader() : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.ok === false) throw Object.assign(new Error(data?.error || `${res.status}`), { status: res.status });
  return data as T;
}

export interface ShopThread { accountId: number; firm: string; company: string; shop: string; salesman: string; last: string; lastSide: 'shop' | 'staff'; at: string; unread: number }
export interface ShopChatShop { accountId: number; shop: string; firm: string; company: string; town: string; salesman: string }
export interface ShopChatMessage { id: number; side: 'shop' | 'staff'; author: string; body: string; adRequestId: number | null; at: string }
export interface ShopThreadDetail { accountId: number; firm: string; company: string; shop: string; salesman: string; rows: ShopChatMessage[] }

export const shopChatRepo = {
  threads: (firm?: string) => call<{ rows: ShopThread[] }>('GET', `/threads${firm ? `?firm=${encodeURIComponent(firm)}` : ''}`),
  shops: () => call<{ rows: ShopChatShop[] }>('GET', '/shops'),
  thread: (accountId: number) => call<ShopThreadDetail>('GET', `/threads/${accountId}`),
  reply: (accountId: number, body: string) => call<ShopThreadDetail>('POST', `/threads/${accountId}`, { body }),
};
