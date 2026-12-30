import { getToken } from '../../data/repositories/iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';

export type QueuedLead = { clientId: string; body: Record<string, any>; at: string; tries: number; error?: string };
export type SendResult = { clientId: string; status: 'saved' | 'duplicate'; electrician: Record<string, any>; sites: Record<string, any>[]; added: number; skipped: number; body: Record<string, any> };

const KEY = 'avatar.meet.leadQueue.v1';
export const QUEUE_EVENT = 'avatar:meet-queue';

export function readQueue(): QueuedLead[] {
  try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
function writeQueue(q: QueuedLead[]) {
  try { localStorage.setItem(KEY, JSON.stringify(q)); } catch {  }
  window.dispatchEvent(new Event(QUEUE_EVENT));
}
export const newClientId = () => {
  try { return crypto.randomUUID(); } catch { return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`; }
};
export function enqueue(body: Record<string, any>): QueuedLead {
  const item: QueuedLead = { clientId: newClientId(), body: { ...body, registeredAt: new Date().toISOString() }, at: new Date().toISOString(), tries: 0 };
  writeQueue([...readQueue(), item]);
  return item;
}
export function discard(clientId: string) { writeQueue(readQueue().filter((q) => q.clientId !== clientId)); }
export function updateBody(clientId: string, body: Record<string, any>) {
  writeQueue(readQueue().map((q) => (q.clientId === clientId ? { ...q, body: { ...q.body, ...body }, error: undefined } : q)));
}

let flushing: Promise<SendResult[]> | null = null;
export function flush(): Promise<SendResult[]> {
  if (flushing) return flushing;
  flushing = (async () => {
    const done: SendResult[] = [];
    for (const item of readQueue()) {
      if (item.error) continue;
      let res: Response;
      try {
        const token = getToken();
        res = await fetch('/api/meet/electricians', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() },
          body: JSON.stringify({ ...item.body, clientId: item.clientId }),
        });
      } catch {
        writeQueue(readQueue().map((q) => (q.clientId === item.clientId ? { ...q, tries: q.tries + 1 } : q)));
        break; 
      }
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.ok !== false) {
        discard(item.clientId);
        done.push({ clientId: item.clientId, status: body.status, electrician: body.electrician || {}, sites: body.sites || [], added: body.added || 0, skipped: body.skipped || 0, body: item.body });
        continue;
      }
      const transient = res.status >= 500 || res.status === 401 || res.status === 408 || res.status === 429;
      writeQueue(readQueue().map((q) => (q.clientId === item.clientId ? { ...q, tries: q.tries + 1, error: transient ? undefined : (body.error || `Refused (${res.status})`) } : q)));
      if (transient) break;
    }
    return done;
  })().finally(() => { flushing = null; });
  return flushing;
}
