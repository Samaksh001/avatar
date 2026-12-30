import { getToken } from '../../data/repositories/iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';
import { dispatchRepo } from '../../data/repositories/dispatchShortageRepo';

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const token = getToken();
  const res = await fetch(`/api/dispatch${path}`, {
    method,
    headers: { ...(method === 'POST' ? { 'Content-Type': 'application/json', ...cloudCsrfHeader() } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || out?.ok === false) throw new Error(out?.error || 'That did not save. Try again.');
  return out as T;
}

export async function deliveredKeysFor(firms: string[]): Promise<Set<string>> {
  const parts = await Promise.all(firms.map((f) => call<{ keys: string[] }>('GET', `/bills/delivered?firm=${encodeURIComponent(f)}`).catch(() => ({ keys: [] as string[] }))));
  return new Set(parts.flatMap((p) => p.keys || []));
}

export const markSent = (firm: string, key: string) => dispatchRepo.markBill(firm, { key, sent: true });
export const markDelivered = (firm: string, key: string) => call<{ ok: boolean; key: string; delivered: boolean }>('POST', '/bills/delivered', { firm, key });
