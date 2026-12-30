
import { booksMissingFrom } from './booksLoading';

export const INSTANT_READS_EVENT = 'avatar:instant-reads-updated';

const STORE = 'avatar-instant-reads-v1';
const REUSE_MS = 15_000;              
const KEEP_MS = 3 * 24 * 3600 * 1000; 
const AFTER_WRITE_MS = 20_000;        
const MAX_BODY_CHARS = 3_000_000;

type Entry = { body: string; type: string; at: number };
const memory = new Map<string, Entry>();
const inflight = new Map<string, Promise<void>>();
let lastWriteAt = 0;
let announceTimer: ReturnType<typeof setTimeout> | null = null;
let installed = false;

const keyUrl = (key: string) => `https://instant-reads.avatar/${encodeURIComponent(key)}`;

function eligible(url: URL): boolean {
  if (url.origin !== window.location.origin || !url.pathname.startsWith('/api/')) return false;
  if (url.pathname.startsWith('/api/native/')) return false;
  if (/\/(pdf|download|downloads|export|attachments|evidence|photo|photos|files?)(\/|$)/i.test(url.pathname)) return false;
  return !/[?&]format=(csv|xlsx|pdf)/i.test(url.search);
}

async function readPersisted(key: string): Promise<Entry | null> {
  try {
    const cache = await caches.open(STORE);
    const hit = await cache.match(keyUrl(key));
    if (!hit) return null;
    const entry: Entry = { body: await hit.text(), type: hit.headers.get('content-type') || 'application/json', at: Number(hit.headers.get('x-saved-at')) || 0 };
    memory.set(key, entry);
    return entry;
  } catch { return null; }
}

function keep(key: string, entry: Entry): void {
  if (entry.body.length > MAX_BODY_CHARS) return;
  memory.set(key, entry);
  caches.open(STORE)
    .then((cache) => cache.put(keyUrl(key), new Response(entry.body, { headers: { 'content-type': entry.type, 'x-saved-at': String(entry.at) } })))
    .catch(() => {  });
}

function forget(key: string): void {
  memory.delete(key);
  caches.open(STORE).then((cache) => cache.delete(keyUrl(key))).catch(() => {});
}

function announce(): void {
  if (announceTimer) clearTimeout(announceTimer);
  announceTimer = setTimeout(() => { announceTimer = null; window.dispatchEvent(new CustomEvent(INSTANT_READS_EVENT)); }, 300);
}

const isJson = (res: Response) => /json/i.test(res.headers.get('content-type') || '') && !booksMissingFrom(res);

async function fetchAndKeep(base: typeof fetch, key: string, input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const res = await base(input, init);
  if (res.ok && isJson(res)) {
    res.clone().text().then((body) => keep(key, { body, type: res.headers.get('content-type') || 'application/json', at: Date.now() })).catch(() => {});
  }
  return res;
}

function revalidate(base: typeof fetch, key: string, input: RequestInfo | URL, init: RequestInit | undefined, shown: string): void {
  if (inflight.has(key)) return;
  const job = (async () => {
    try {
      const res = await base(input, init);
      if (res.status === 401 || res.status === 403 || res.status === 404) { forget(key); return; }
      if (!res.ok || !isJson(res)) return;
      const body = await res.text();
      keep(key, { body, type: res.headers.get('content-type') || 'application/json', at: Date.now() });
      if (body !== shown) announce();
    } catch {  }
  })().finally(() => inflight.delete(key));
  inflight.set(key, job);
}

export function installInstantReads(scope: { owner: () => string | null | undefined; firm: () => string | null | undefined }): void {
  if (installed || typeof window === 'undefined' || typeof window.fetch !== 'function' || typeof caches === 'undefined') return;
  installed = true;
  const base = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    let url: URL;
    try { url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, window.location.href); } catch { return base(input, init); }
    const method = String(init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
    if (method !== 'GET') {
      if (url.origin === window.location.origin && url.pathname.startsWith('/api/') && !url.pathname.startsWith('/api/native/')) lastWriteAt = Date.now();
      return base(input, init);
    }
    const owner = scope.owner();
    if (!owner || !eligible(url)) return base(input, init);
    const key = `${owner}|${scope.firm() || ''}|${url.pathname}${url.search}`;
    if (Date.now() - lastWriteAt < AFTER_WRITE_MS) return fetchAndKeep(base, key, input, init);
    const hit = memory.get(key) || await readPersisted(key);
    if (hit && Date.now() - hit.at < KEEP_MS) {
      if (Date.now() - hit.at > REUSE_MS) revalidate(base, key, input, init, hit.body);
      return new Response(hit.body, { status: 200, headers: { 'content-type': hit.type, 'x-avatar-instant': 'kept' } });
    }
    return fetchAndKeep(base, key, input, init);
  };
}

export async function clearInstantReads(): Promise<void> {
  memory.clear();
  try { await caches.delete(STORE); } catch {  }
}
