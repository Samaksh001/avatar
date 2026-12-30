import { useSyncExternalStore } from 'react';
import { booksMissingFrom } from '../../app/booksLoading';
import { INSTANT_READS_EVENT } from '../../app/instantReads';
import { wantsFresh } from '../../app/freshReads';
import { forgetAllShops } from './shopCache';

const DB_NAME = 'avatar-api-cache-2';
const OLD_DB = 'avatar-api-cache';
const BODIES = 'bodies'; const PARTS = 'parts'; const META = 'meta';
const MAX_ENTRIES = 400;
const MAX_BODY = 4 * 1024 * 1024;
const SLOW_MS = 12_000;
const REFRESH_EVERY_MS = 20 * 60_000;
const REFRESH_COUNT = 40;
const REUSE_MS = 30_000;          
const AFTER_WRITE_MS = 20_000;    
const DOWN_MS = 15_000;           
const OLD_NOTE_MS = 60_000;       
const KEEP_MS = 30 * 24 * 3600_000; 
const SKIP = [/^\/api\/auth\//, /^\/api\/sync\//, /^\/api\/shared-files/, /^\/api\/retailer\/(login|logout|scan-sso)/, /^\/api\/native\//, /^\/api\/field-force\/visits\/open/, /^\/api\/offline\/bundle/];
const LOCAL_FIRST = [
  /^\/api\/retailers(\/[^/]+(\/(account|unpaid-bills|complaints))?)?$/, /^\/api\/ledger-statement$/, /^\/api\/orders(\/\d+)?$/,
  /^\/api\/(report|vouchers|sales-order-lines|sales-targets|shortages|notifications|tasks|schemes|schemes\/notices|product-tasks)$/, /^\/api\/voucher\//,
  /^\/api\/tasks\/(types|assignees)$/, /^\/api\/credit-control\/(outstanding-risk|promises|payment-holds)$/, /^\/api\/account-confirmation\/requests/,
  /^\/api\/stock$/, /^\/api\/warehouse\/godowns$/, /^\/api\/points\//, /^\/api\/retailer-prestige\/(tiers|assignments)$/, /^\/api\/offline\/(shop|level)-rates$/,
];
const SAME_DAY = [/^\/api\/field-force\/(attendance\/today|today-shops)$/];

export interface PartInfo { key: string; scope: string; at: number; h: string; tk: string; pin: 0 | 1; g: string; n: number }
interface Body { key: string; iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer; z: 0 | 1 }
interface Scope { name: string; getToken: () => string | null; localFirst?: () => boolean }

let scope: Scope | null = null;
let installed = false;
let realFetch: typeof fetch;
let lastWriteAt = 0;
let downUntil = 0;
// Kept on the phone, so a saved order list from before his own order is not shown even after the page is opened again.
const CHANGES_ORDERS = /^\/api\/(orders|order-drafts|sync\/batch)(\/|$)/;
const ORDER_LIST = /^\/api\/orders(\/|$)/;
const ordersChangedKey = (name: string) => `avatar.apiCache.ordersChangedAt.${name}`;
const ordersChangedAt = (name: string) => { try { return Number(localStorage.getItem(ordersChangedKey(name))) || 0; } catch { return 0; } };

let savedAt: number | null = null;      
let checkingAt: number | null = null;   
const checking = new Map<string, number>();
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());
const listen = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
function setSavedAt(at: number | null) {
  if (at === savedAt) return;
  savedAt = at;
  tell();
}
function setChecking(key: string, at: number | null) {
  if (at === null) checking.delete(key); else checking.set(key, at);
  const next = checking.size ? Math.min(...checking.values()) : null;
  if (next !== checkingAt) { checkingAt = next; tell(); }
}
export function useOfflineSavedAt(): number | null {
  return useSyncExternalStore(listen, () => savedAt, () => null);
}
export function useChecking(): number | null {
  return useSyncExternalStore(listen, () => checkingAt, () => null);
}

let dbPromise: Promise<IDBDatabase> | null = null;
function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('no IndexedDB')); return; }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore(BODIES, { keyPath: 'key' });
      db.createObjectStore(PARTS, { keyPath: 'key' }).createIndex('byScope', 'scope');
      db.createObjectStore(META, { keyPath: 'key' });
    };
    req.onsuccess = () => {
      req.result.onversionchange = () => { req.result.close(); dbPromise = null; };
      resolve(req.result);
    };
    req.onerror = () => reject(req.error);
  });
  dbPromise.catch(() => { dbPromise = null; });
  return dbPromise;
}
function tx<T>(stores: string[], mode: IDBTransactionMode, run: (store: (name: string) => IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    const req = run((name) => t.objectStore(name));
    t.oncomplete = () => resolve(req ? req.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('not saved'));
  }));
}
const UNSAVED_MAX = 30, UNSAVED_CHARS = 16 * 1024 * 1024;
const unsaved = new Map<string, { body: string; at: number; token: string }>();
function keepUnsaved(key: string, body: string, token: string) {
  unsaved.delete(key);
  if (body.length > UNSAVED_CHARS) return;
  unsaved.set(key, { body, at: Date.now(), token });
  let chars = 0; for (const u of unsaved.values()) chars += u.body.length;
  for (const [k, u] of unsaved) { if (unsaved.size <= UNSAVED_MAX && chars <= UNSAVED_CHARS) break; unsaved.delete(k); chars -= u.body.length; }
}
const drop = (keys: string[]) => (keys.forEach((k) => unsaved.delete(k)), keys.length ? tx([BODIES, PARTS], 'readwrite', (s) => { for (const k of keys) { s(BODIES).delete(k); s(PARTS).delete(k); } }) : Promise.resolve(undefined));

let keyFor: { token: string; key: CryptoKey } | null = null;
async function cryptoKey(token: string): Promise<CryptoKey> {
  if (keyFor?.token === token) return keyFor.key;
  const enc = new TextEncoder();
  const material = await crypto.subtle.importKey('raw', enc.encode(token), 'HKDF', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: enc.encode('avatar-api-cache-v1'), info: enc.encode('responses') },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
  keyFor = { token, key };
  return key;
}
async function hashOf(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return btoa(String.fromCharCode(...sum)).slice(0, 22);
}
let tagFor: { token: string; tag: string } | null = null;
async function tagOf(token: string): Promise<string> {
  if (tagFor?.token !== token) tagFor = { token, tag: (await hashOf(new TextEncoder().encode(`avatar-tag:${token}`))).slice(0, 12) };
  return tagFor.tag;
}

const canZip = typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';
const through = (data: BufferSource, stream: ReadableWritablePair) => new Response(new Blob([data]).stream().pipeThrough(stream)).arrayBuffer();

export interface NewCopy { key: string; body: string; pin?: boolean; g?: string }
let sinceTrim = 0;
export let storageFull = false;
async function saveMany(items: NewCopy[], token: string, name: string): Promise<void> {
  if (!items.length) return;
  const [key, tk] = await Promise.all([cryptoKey(token), tagOf(token)]);
  const at = Date.now();
  const rows = await Promise.all(items.map(async (item) => {
    const plain = new TextEncoder().encode(item.body);
    const z = canZip && plain.length > 600 ? 1 : 0;
    const packed = z ? await through(plain, new CompressionStream('gzip')) : plain;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const [data, h] = await Promise.all([crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, packed), hashOf(plain)]);
    return { body: { key: item.key, iv, data, z } as Body, part: { key: item.key, scope: name, at, h, tk, pin: item.pin ? 1 : 0, g: item.g || '', n: data.byteLength } as PartInfo };
  }));
  const write = () => tx([BODIES, PARTS], 'readwrite', (s) => {
    for (const row of rows) {
      const old = s(PARTS).get(row.part.key);
      old.onsuccess = () => {
        const was = old.result as PartInfo | undefined;
        if (was?.pin && was.tk === tk && !row.part.pin) { row.part.pin = 1; row.part.g = was.g; }
        s(BODIES).put(row.body); s(PARTS).put(row.part);
      };
    }
  });
  try { await write(); storageFull = false; } catch (error) {
    if ((error as DOMException)?.name !== 'QuotaExceededError') throw error;
    await freeSome(name);
    try { await write(); } catch (again) { storageFull = true; throw again; }
  }
  for (const i of items) unsaved.delete(i.key);
  sinceTrim += items.length;
  if (sinceTrim > 20) { sinceTrim = 0; void trim(name); }
}

async function load(key: string, token: string): Promise<{ body: string; at: number } | null> {
  const path = key.slice(key.indexOf(':') + 1).split('?')[0];
  const usable = (at: number) => Date.now() - at < KEEP_MS && (!SAME_DAY.some((re) => re.test(path)) || indiaDay(at) === indiaDay(Date.now()));
  const held = unsaved.get(key);
  if (held && held.token === token && usable(held.at)) return { body: held.body, at: held.at };
  try {
    let part: PartInfo | undefined; let row: Body | undefined;
    await tx([BODIES, PARTS], 'readonly', (s) => {
      const p = s(PARTS).get(key); p.onsuccess = () => { part = p.result; };
      const b = s(BODIES).get(key); b.onsuccess = () => { row = b.result; };
    });
    if (part && row) {
      if (!usable(part.at)) return null;
      const packed = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: row.iv }, await cryptoKey(token), row.data);
      return { body: new TextDecoder().decode(row.z ? await through(packed, new DecompressionStream('gzip')) : packed), at: part.at };
    }
  } catch { return null; } 
  return loadOld(key, token, usable);
}

export async function partsFor(name: string): Promise<PartInfo[]> {
  return (await tx<PartInfo[]>([PARTS], 'readonly', (s) => s(PARTS).index('byScope').getAll(name)).catch(() => undefined)) || [];
}

async function trim(name: string) {
  const loose = (await partsFor(name)).filter((r) => !r.pin);
  if (loose.length <= MAX_ENTRIES) return;
  loose.sort((a, b) => a.at - b.at);
  await drop(loose.slice(0, loose.length - MAX_ENTRIES).map((r) => r.key)).catch(() => {});
}
async function freeSome(name: string) {
  const rows = (await partsFor(name)).sort((a, b) => a.at - b.at);
  const loose = rows.filter((r) => !r.pin);
  const bills = rows.filter((r) => r.pin && r.key.includes(':/api/voucher/'));
  await drop([...loose.slice(0, Math.ceil(loose.length / 2)), ...bills.slice(0, Math.ceil(bills.length / 2))].map((r) => r.key)).catch(() => {});
}

let oldPromise: Promise<IDBDatabase | null> | null = null;
function openOld(): Promise<IDBDatabase | null> {
  if (!oldPromise) oldPromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') { resolve(null); return; }
    const req = indexedDB.open(OLD_DB, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore('responses', { keyPath: 'key' }).createIndex('byScope', 'scope'); };
    req.onsuccess = () => { req.result.onversionchange = () => { req.result.close(); oldPromise = null; }; resolve(req.result); };
    req.onerror = () => resolve(null);
  });
  return oldPromise;
}
async function loadOld(key: string, token: string, usable: (at: number) => boolean): Promise<{ body: string; at: number } | null> {
  try {
    const db = await openOld(); if (!db) return null;
    const row = await new Promise<{ at: number; iv: number[]; data: number[] } | undefined>((resolve, reject) => {
      const req = db.transaction('responses', 'readonly').objectStore('responses').get(key);
      req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
    });
    if (!row || !usable(row.at)) return null;
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(row.iv) }, await cryptoKey(token), new Uint8Array(row.data));
    return { body: new TextDecoder().decode(plain), at: row.at };
  } catch { return null; }
}
export async function clearOldCopies(name: string): Promise<void> {
  try {
    const db = await openOld(); if (!db) return;
    await new Promise<void>((resolve, reject) => {
      const t = db.transaction('responses', 'readwrite');
      const req = t.objectStore('responses').index('byScope').openKeyCursor(IDBKeyRange.only(name));
      req.onsuccess = () => { const c = req.result; if (!c) return; t.objectStore('responses').delete(c.primaryKey); c.continue(); };
      t.oncomplete = () => resolve(); t.onerror = () => reject(t.error);
    });
  } catch {  }
}

export async function clearApiCache(name: string): Promise<void> {
  keyFor = null; tagFor = null; lastWriteAt = 0; downUntil = 0;
  checking.clear(); checkingAt = null; savedAt = null; tell();
  unsaved.clear();
  forgetAllShops();
  try {
    localStorage.removeItem(`avatar.offlineBundle.on.${name}`);
    localStorage.removeItem(ordersChangedKey(name));
    if (name === 'staff') for (const k of Object.keys(localStorage)) if (k.startsWith('avatar.fullSync.')) localStorage.removeItem(k);
  } catch {  }
  const keys = (await partsFor(name)).map((r) => r.key);
  await tx([BODIES, PARTS, META], 'readwrite', (s) => {
    for (const k of keys) { s(BODIES).delete(k); s(PARTS).delete(k); }
    s(META).delete(IDBKeyRange.bound(`${name}:`, `${name}:\uffff`));
  }).catch(() => {});
  await clearOldCopies(name);
}

export const savedKey = (path: string) => cacheKey(scope?.name || 'staff', new URL(path, window.location.href));
export async function keepDownloaded(items: { path: string; body: string; g: string }[], token: string): Promise<void> {
  if (!scope || scope.getToken() !== token) return;
  await saveMany(items.map((i) => ({ key: savedKey(i.path), body: i.body, pin: true, g: i.g })), token, scope.name);
}
export async function stillRight(items: { path: string; g: string }[]): Promise<void> {
  const at = Date.now();
  await tx([PARTS], 'readwrite', (s) => {
    for (const i of items) {
      const req = s(PARTS).get(savedKey(i.path));
      req.onsuccess = () => { if (req.result) s(PARTS).put({ ...req.result, at, pin: 1, g: i.g }); };
    }
  });
}
export async function dropCopies(keys: string[]): Promise<void> { await drop(keys).catch(() => {}); }
export async function readSaved<T>(path: string): Promise<{ data: T; at: number } | null> {
  const token = scope?.getToken(); if (!token) return null;
  const got = await load(savedKey(path), token);
  if (!got) return null;
  try { return { data: JSON.parse(got.body) as T, at: got.at }; } catch { return null; }
}
export async function currentTag(): Promise<string | null> { const token = scope?.getToken(); return token ? tagOf(token) : null; }
export async function readMeta<T>(name: string): Promise<T | null> {
  const row = await tx<{ value: T; tk: string }>([META], 'readonly', (s) => s(META).get(`${scope?.name || 'staff'}:${name}`)).catch(() => undefined);
  return row && row.tk === await currentTag() ? row.value : null;
}
export async function writeMeta(name: string, value: unknown): Promise<void> {
  const tk = await currentTag(); if (!tk) return;
  await tx([META], 'readwrite', (s) => { s(META).put({ key: `${scope?.name || 'staff'}:${name}`, tk, value }); }).catch(() => {});
}
export const bundleFetch: typeof fetch = (input, init) => (realFetch || window.fetch.bind(window))(input, init);
export function setBundleCovers(on: boolean): void {
  try { if (scope) { if (on) localStorage.setItem(`avatar.offlineBundle.on.${scope.name}`, '1'); else localStorage.removeItem(`avatar.offlineBundle.on.${scope.name}`); } } catch {  }
}
const bundleCovers = (name: string) => { try { return localStorage.getItem(`avatar.offlineBundle.on.${name}`) === '1'; } catch { return false; } };

let collecting: string[] | null = null;
export function addressesOf(runs: (() => Promise<unknown>)[]): string[] {
  const got: string[] = [];
  collecting = got;
  try { for (const run of runs) { try { run().catch(() => {}); } catch {  } } } finally { collecting = null; }
  return [...new Set(got)];
}

function cacheable(input: RequestInfo | URL, init?: RequestInit): URL | null {
  const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
  if (method !== 'GET') return null;
  const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
  if (url.origin !== window.location.origin || !url.pathname.startsWith('/api/')) return null;
  if (SKIP.some((re) => re.test(url.pathname))) return null;
  return url;
}
const ONLY_READS = /^\/api\/(orders\/price-lookup-batch|offline\/|auth\/|native\/)/;
function isWrite(input: RequestInfo | URL, init?: RequestInit): boolean {
  const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
  if (method === 'GET' || method === 'HEAD') return false;
  const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
  return url.origin === window.location.origin && url.pathname.startsWith('/api/') && !ONLY_READS.test(url.pathname);
}

const indiaDay = (at: number) => new Date(at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

const yearAgo = () => indiaDay(Date.now() - 365 * 24 * 60 * 60_000).replace(/-/g, '');
function cacheKey(name: string, url: URL): string {
  const india = indiaDay(Date.now());
  const query = url.search.split(india.replace(/-/g, '')).join('TODAY').split(india).join('TODAY').split(yearAgo()).join('YEARAGO');
  return `${name}:${url.pathname}${query}`;
}

function answer(body: string, at: number): Response {
  return new Response(body, { status: 200, headers: { 'Content-Type': 'application/json', 'X-Avatar-Saved-At': new Date(at).toISOString() } });
}
function savedResponse(body: string, at: number): Response {
  setSavedAt(savedAt == null ? at : Math.min(savedAt, at));
  return answer(body, at);
}

let announceTimer: number | undefined;
export function announceFresh(): void {
  window.clearTimeout(announceTimer);
  announceTimer = window.setTimeout(() => { forgetAllShops(); window.dispatchEvent(new CustomEvent(INSTANT_READS_EVENT)); }, 600);
}

const refused = (status: number) => status === 403 || status === 404;

async function keep(res: Response, key: string, token: string, name: string): Promise<string | null> {
  if (!res.ok || !(res.headers.get('content-type') || '').includes('json') || booksMissingFrom(res)) return null; 
  const body = await res.text();
  if (scope?.getToken() === token) {
    const saved = body.length <= MAX_BODY && await saveMany([{ key, body }], token, name).then(() => true, () => false);
    if (!saved && scope?.getToken() === token) keepUnsaved(key, body, token);
  }
  return body;
}

const running = new Map<string, Promise<void>>();
function check(input: RequestInfo | URL, init: RequestInit | undefined, key: string, token: string, name: string, shown: { body: string; at: number }): void {
  if (running.has(key)) return;
  if (Date.now() - shown.at > OLD_NOTE_MS) setChecking(key, shown.at);
  const { signal: _signal, ...rest } = init || {};
  const job = (async () => {
    try {
      const res = await realFetch(input, rest);
      if (res.status >= 500) throw new Error(String(res.status));
      if (refused(res.status)) { await dropCopies([key]); announceFresh(); return; }
      if (res.status === 401) { announceSignedOut(); return; }
      setSavedAt(null);
      const body = await keep(res, key, token, name);
      if (body !== null && body !== shown.body) announceFresh();
    } catch {
      downUntil = Date.now() + DOWN_MS;
      setSavedAt(savedAt == null ? shown.at : Math.min(savedAt, shown.at));
    } finally { running.delete(key); setChecking(key, null); }
  })();
  running.set(key, job);
}
export const SIGNED_OUT_EVENT = 'avatar:signed-out';
function announceSignedOut() { window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT)); }

async function cachingFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = scope ? cacheable(input, init) : null;
  if (collecting) {
    if (url) collecting.push(`${url.pathname}${url.search}`);
    throw new Error('only its address');
  }
  if (scope && isWrite(input, init)) {
    lastWriteAt = Date.now();
    const { name } = scope, { pathname } = new URL(input instanceof Request ? input.url : String(input), window.location.href);
    try { return await realFetch(input, init); } finally {
      lastWriteAt = Date.now();
      if (CHANGES_ORDERS.test(pathname)) try { localStorage.setItem(ordersChangedKey(name), String(lastWriteAt)); } catch {  }
    }
  }
  const token = scope?.getToken() || null;
  if (!url || !token || !scope) return realFetch(input, init);
  const name = scope.name;
  const key = cacheKey(name, url);

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const saved = await load(key, token);
    if (saved) return savedResponse(saved.body, saved.at);
  }

  const askServer = wantsFresh() || Date.now() - lastWriteAt < AFTER_WRITE_MS;
  if (!askServer && Date.now() < downUntil) {
    const saved = await load(key, token);
    if (saved) return savedResponse(saved.body, saved.at);
  }
  if (!askServer && scope.localFirst?.() && LOCAL_FIRST.some((re) => re.test(url.pathname))) {
    const saved = await load(key, token);
    if (saved && !(ORDER_LIST.test(url.pathname) && saved.at <= ordersChangedAt(name))) {
      if (Date.now() - saved.at > REUSE_MS) check(input, init, key, token, name, saved);
      return answer(saved.body, saved.at);
    }
  }

  const network = realFetch(input, init).then((res) => {
    if (refused(res.status)) void dropCopies([key]);
    else if (res.ok) {
      void keep(res.clone(), key, token, name).catch(() => {});
      if ((res.headers.get('content-type') || '').includes('json')) { setSavedAt(null); downUntil = 0; }
    }
    return res;
  });

  let slow: number | undefined;
  const timedOut = new Promise<'slow'>((resolve) => { slow = window.setTimeout(() => resolve('slow'), SLOW_MS); });
  try {
    const first = await Promise.race([network, timedOut]);
    if (first !== 'slow') {
      if (first.status >= 502 && first.status <= 504) {
        const saved = await load(key, token);
        if (saved) return savedResponse(saved.body, saved.at);
      }
      return first;
    }
    const saved = await load(key, token);
    if (saved) { network.catch(() => {}); downUntil = Date.now() + DOWN_MS; return savedResponse(saved.body, saved.at); }
    return await network;
  } catch (error) {
    if ((error as DOMException)?.name === 'AbortError') throw error;
    downUntil = Date.now() + DOWN_MS;
    const saved = await load(key, token);
    if (saved) return savedResponse(saved.body, saved.at);
    throw error;
  } finally { window.clearTimeout(slow); }
}

let refreshing = false;
export async function refreshSaved(force = false): Promise<void> {
  if (!scope || refreshing || bundleCovers(scope.name) || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
  const name = scope.name;
  const token = scope.getToken();
  if (!token) return;
  const stampKey = `avatar.apiCache.refreshed.${name}`;
  try { if (!force && Date.now() - Number(localStorage.getItem(stampKey) || 0) < REFRESH_EVERY_MS) return; } catch {  }
  refreshing = true;
  try {
    try { localStorage.setItem(stampKey, String(Date.now())); } catch {  }
    const rows = (await partsFor(name)).sort((a, b) => b.at - a.at).slice(0, REFRESH_COUNT);
    for (const row of rows) {
      if (scope?.getToken() !== token || navigator.onLine === false) break;
      const path = row.key.slice(name.length + 1).split('TODAY').join(indiaDay(Date.now()).replace(/-/g, '')).split('YEARAGO').join(yearAgo());
      try {
        const res = await realFetch(path, { headers: { Authorization: `Bearer ${token}` } });
        if (refused(res.status)) await dropCopies([row.key]);
        else await keep(res, row.key, token, name);
      } catch { break; }
    }
  } finally { refreshing = false; }
}

export function installApiCache(next: Scope): void {
  scope = next;
  if (installed || typeof window === 'undefined' || !window.fetch || !window.crypto?.subtle) return;
  installed = true;
  realFetch = window.fetch.bind(window);
  window.fetch = cachingFetch as typeof fetch;
  const kick = () => { window.setTimeout(() => { void refreshSaved(); }, 4000); };
  window.addEventListener('online', () => { downUntil = 0; setSavedAt(null); announceFresh(); kick(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') kick(); });
  kick();
}
