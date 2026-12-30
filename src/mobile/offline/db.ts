
import { forOldApp, joinCopies, joinOldCopy, mayOpenWaiting, whereToSave } from './savedCopies';

const DB_NAME = 'avatar-mobile-offline';
const DB_VERSION = 1;
const KV_STORE = 'kv'; 
const PACK_STORE = 'packs'; 
const META_STORE = 'meta'; 

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB is not available in this browser.')); return; }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = req.result;
      if (event.oldVersion < 1) {
        if (!db.objectStoreNames.contains(KV_STORE)) db.createObjectStore(KV_STORE);
        if (!db.objectStoreNames.contains(PACK_STORE)) {
          const packs = db.createObjectStore(PACK_STORE, { keyPath: 'cacheKey' });
          packs.createIndex('byOwner', 'ownerUserId');
          packs.createIndex('byOwnerAndKind', ['ownerUserId', 'kind']);
        }
        if (!db.objectStoreNames.contains(META_STORE)) db.createObjectStore(META_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open offline database'));
  });
  return dbPromise;
}

let cachedKey: { forToken: string; key: CryptoKey } | null = null;

async function deriveKey(token: string): Promise<CryptoKey> {
  if (cachedKey && cachedKey.forToken === token) return cachedKey.key;
  const enc = new TextEncoder();
  const material = await crypto.subtle.importKey('raw', enc.encode(token), 'HKDF', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: enc.encode('avatar-mobile-offline-v1'), info: enc.encode('outbox-and-packs') },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  cachedKey = { forToken: token, key };
  return key;
}

export function clearEncryptionKey() {
  cachedKey = null;
  userKey = null; noUserKeyFor = null;
  try { localStorage.removeItem(USER_KEY_LS); } catch {  }
}

type Sealed = { iv: number[]; data: number[] };
async function encryptWith(key: CryptoKey, plaintext: string): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(plaintext));
  return { iv: Array.from(iv), data: Array.from(new Uint8Array(cipher)) };
}
async function decryptWith(key: CryptoKey, blob: Sealed): Promise<string> {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(blob.iv) }, key, new Uint8Array(blob.data));
  return new TextDecoder().decode(plain);
}
const encrypt = async (token: string, plaintext: string) => encryptWith(await deriveKey(token), plaintext);
const decrypt = async (token: string, blob: Sealed) => decryptWith(await deriveKey(token), blob);

function currentToken(): string | null {
  try { return localStorage.getItem('avatar-bi-token'); } catch { return null; }
}

const USER_KEY_LS = 'avatar-mobile-offline-ukey-v2';
let userKey: { forToken: string; uid: number; key: CryptoKey } | null = null;
let noUserKeyFor: string | null = null; 

async function importRawKey(b64: string): Promise<CryptoKey> {
  const raw = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function keyAtHand(token: string): Promise<{ uid: number; key: CryptoKey } | null> {
  if (userKey && userKey.forToken === token) return userKey;
  try {
    const kept = JSON.parse(localStorage.getItem(USER_KEY_LS) || 'null');
    if (kept?.iv && kept?.data) {
      const plain = JSON.parse(await decrypt(token, kept));
      if (plain?.uid && plain?.key) { userKey = { forToken: token, uid: Number(plain.uid), key: await importRawKey(plain.key) }; return userKey; }
    }
  } catch {  }
  return null;
}

async function currentUserKey(token: string): Promise<{ uid: number; key: CryptoKey } | null> {
  const here = await keyAtHand(token);
  if (here) return here;
  if (noUserKeyFor === token || (typeof navigator !== 'undefined' && !navigator.onLine)) return null;
  try {
    const res = await fetch('/api/auth/offline-key', { headers: { Authorization: `Bearer ${token}` } });
    const data = res.ok ? await res.json().catch(() => null) : null;
    if (!data?.ok || !data.key || !data.userId) { if (res.status >= 400 && res.status < 500 && ![401, 408, 429].includes(res.status)) noUserKeyFor = token; return null; } 
    try { localStorage.setItem(USER_KEY_LS, JSON.stringify(await encrypt(token, JSON.stringify({ uid: data.userId, key: data.key })))); } catch {  }
    userKey = { forToken: token, uid: Number(data.userId), key: await importRawKey(data.key) };
    return userKey;
  } catch { return null; }
}

async function readRaw(name: string): Promise<any> {
  const db = await openDb();
  return new Promise<any>((resolve, reject) => {
    const tx = db.transaction(KV_STORE, 'readonly');
    const req = tx.objectStore(KV_STORE).get(name);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function writeAll(entries: [string, any | undefined][]): Promise<void> {
  if (!entries.length) return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(KV_STORE, 'readwrite');
    const store = tx.objectStore(KV_STORE);
    for (const [name, value] of entries) { if (value === undefined) store.delete(name); else store.put(value, name); }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
const writeRaw = (name: string, value: any | undefined) => writeAll([[name, value]]);
const ownName = (name: string, uid: number) => `${name}::u${uid}`;
const waitingName = (name: string, uid: number) => `${name}::w${uid}`;

const BY_THIS_APP = 2;
async function oldAppCopy(name: string, token: string, text: string): Promise<[string, any][]> {
  const plain = forOldApp(text);
  return plain ? [[name, { ...(await encrypt(token, plain)), by: BY_THIS_APP }]] : [];
}

let phoneKeyPromise: Promise<CryptoKey> | null = null;
function phoneKey(): Promise<CryptoKey> {
  phoneKeyPromise ??= (async () => {
    const db = await openDb();
    const kept = await new Promise<CryptoKey | undefined>((resolve, reject) => {
      const req = db.transaction(META_STORE, 'readonly').objectStore(META_STORE).get('waiting-key');
      req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
    });
    if (kept) return kept;
    const made = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(META_STORE, 'readwrite');
      tx.objectStore(META_STORE).put(made, 'waiting-key');
      tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
    });
    return made;
  })();
  phoneKeyPromise.catch(() => { phoneKeyPromise = null; });
  return phoneKeyPromise;
}
async function readWaiting(name: string, uid: number, keyOf: number | null): Promise<{ text: string; whole: boolean } | null> {
  const blob = await readRaw(waitingName(name, uid));
  if (!blob || !mayOpenWaiting(blob.uid, keyOf)) return null;
  try { return { text: await decryptWith(await phoneKey(), blob), whole: !!blob.whole }; } catch { return null; }
}

let turn: Promise<unknown> = Promise.resolve();
function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const mine = turn.then(job, job);
  turn = mine.catch(() => {});
  return mine;
}

const unread = new Set<string>();
const openedFor = new Map<string, number | 'nobody'>();
export function hasUnreadSaved(name: string): boolean { return unread.has(name); }

async function openSaved(name: string, token: string, uk: { uid: number; key: CryptoKey } | null): Promise<string | null> {
  openedFor.delete(name);
  try {
    let shared = await readRaw(name);
    if (shared?.v === 2) {
      const own = await readRaw(ownName(name, shared.uid));
      await writeAll(own ? [[name, undefined]] : [[ownName(name, shared.uid), shared], [name, undefined]]);
      shared = null;
    }
    const sharedText: string | null = shared ? await decrypt(token, shared).catch(() => null) : null;
    if (!uk) {
      if (noUserKeyFor === token) unread.delete(name); else unread.add(name);
      openedFor.set(name, 'nobody');
      return sharedText;
    }
    const ownBlob = await readRaw(ownName(name, uk.uid));
    let text: string | null = ownBlob ? await decryptWith(uk.key, ownBlob).catch(() => null) : null;
    let changed = false;
    const writes: [string, any | undefined][] = [];
    if (sharedText !== null && shared?.by !== BY_THIS_APP) {
      const joined = joinOldCopy(text, sharedText, uk.uid);
      text = joined.mine; changed = true;
      for (const [owner, rows] of joined.others) {
        const before = await readWaiting(name, owner, owner);
        const all = before ? joinCopies(before.text, rows, owner, false) : rows;
        if (all) writes.push([waitingName(name, owner), { v: 3, uid: owner, whole: !!before?.whole, ...(await encryptWith(await phoneKey(), all)) }]);
      }
    }
    const waiting = await readWaiting(name, uk.uid, uk.uid);
    if (waiting) { text = joinCopies(text, waiting.text, uk.uid, waiting.whole); changed = true; writes.push([waitingName(name, uk.uid), undefined]); }
    if (text && changed) writes.push([ownName(name, uk.uid), { v: 2, uid: uk.uid, ...(await encryptWith(uk.key, text)) }]);
    if (text) writes.push(...(await oldAppCopy(name, token, text)));
    await writeAll(writes); 
    unread.delete(name);
    openedFor.set(name, uk.uid);
    return text;
  } catch { unread.add(name); return null; } 
}

export const encryptedKvStorage = {
  async getItem(name: string): Promise<string | null> {
    const token = currentToken();
    if (!token) {
      openedFor.delete(name);
      try { if (await readRaw(name)) unread.add(name); } catch { unread.delete(name); }
      return null;
    }
    const uk = await currentUserKey(token); 
    return inTurn(() => openSaved(name, token, uk));
  },
  async setItem(name: string, value: string, owner: number | null = null): Promise<void> {
    const token = currentToken();
    if (!token && owner === null) return;
    const onScreen = openedFor.get(name); 
    return inTurn(async () => {
      const uk = token ? await keyAtHand(token) : null;
      const existing = await readRaw(name).catch(() => null);
      const mainOf = existing?.v === 2 ? Number(existing.uid) : null;
      const go = whereToSave({ owner, keyOf: uk?.uid ?? null, openedFor: onScreen, mainOf, noPersonKeys: !!token && noUserKeyFor === token });
      if (go.to === 'main' && uk && token) {
        const writes: [string, any | undefined][] = [[ownName(name, uk.uid), { v: 2, uid: uk.uid, ...(await encryptWith(uk.key, value)) }], [waitingName(name, uk.uid), undefined]];
        if (mainOf !== null && mainOf !== uk.uid && !(await readRaw(ownName(name, mainOf)))) writes.push([ownName(name, mainOf), existing]); 
        const oldAppSaved = !!existing && !existing.v && existing.by !== BY_THIS_APP && (await decrypt(token, existing).then(() => true, () => false));
        if (oldAppSaved) unread.add(name); else writes.push(...(await oldAppCopy(name, token, value)));
        await writeAll(writes);
      } else if (go.to === 'signin' && token) {
        await writeRaw(name, await encrypt(token, value));
      } else if (go.to === 'waiting') {
        const before = go.whole ? null : await readWaiting(name, go.uid, go.uid);
        const text = before ? joinCopies(before.text, value, go.uid, false) : value;
        await writeRaw(waitingName(name, go.uid), { v: 3, uid: go.uid, whole: go.whole || !!before?.whole, ...(await encryptWith(await phoneKey(), text || value)) });
      }
    });
  },
  async removeItem(name: string): Promise<void> {
    openedFor.delete(name);
    await inTurn(() => writeRaw(name, undefined));
  },
  async removeFor(name: string, uid: number): Promise<void> {
    await inTurn(() => writeAll([[ownName(name, uid), undefined], [waitingName(name, uid), undefined]]));
  },
};

export type PackKind =
  | 'retailers' | 'products' | 'prices' | 'myOrders' | 'myTasks'
  | 'schemeNotices' | 'shortages' | 'promises' | 'notifications'
  | 'pickCatalogue' | 'pickRates'; 

export interface PackEntry<T = any> {
  cacheKey: string; 
  ownerUserId: number;
  firm: string;
  kind: PackKind;
  data: T;
  cachedAt: string; 
  role: string;
}

function packKey(ownerUserId: number, firm: string, kind: PackKind): string {
  return `${ownerUserId}:${firm}:${kind}`;
}

export async function writePack(entry: Omit<PackEntry, 'cacheKey' | 'cachedAt'>): Promise<void> {
  if (!entry.firm || entry.firm === '__combined__') return;
  const db = await openDb();
  const record: PackEntry = { ...entry, cacheKey: packKey(entry.ownerUserId, entry.firm, entry.kind), cachedAt: new Date().toISOString() };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(PACK_STORE, 'readwrite');
    tx.objectStore(PACK_STORE).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  await pruneToRetentionBudget();
}

export async function readPack<T = any>(ownerUserId: number, firm: string, kind: PackKind): Promise<PackEntry<T> | null> {
  if (!firm || firm === '__combined__') return null;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PACK_STORE, 'readonly');
    const req = tx.objectStore(PACK_STORE).get(packKey(ownerUserId, firm, kind));
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

const MAX_PACK_ENTRIES_PER_USER = 40;

async function pruneToRetentionBudget(): Promise<void> {
  const token = currentToken();
  if (!token) return;
  const db = await openDb();
  const all: PackEntry[] = await new Promise((resolve, reject) => {
    const tx = db.transaction(PACK_STORE, 'readonly');
    const req = tx.objectStore(PACK_STORE).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
  const byOwner = new Map<number, PackEntry[]>();
  for (const row of all) { const list = byOwner.get(row.ownerUserId) || []; list.push(row); byOwner.set(row.ownerUserId, list); }
  const toDelete: string[] = [];
  for (const rows of byOwner.values()) {
    if (rows.length <= MAX_PACK_ENTRIES_PER_USER) continue;
    rows.sort((a, b) => a.cachedAt.localeCompare(b.cachedAt));
    toDelete.push(...rows.slice(0, rows.length - MAX_PACK_ENTRIES_PER_USER).map((r) => r.cacheKey));
  }
  if (!toDelete.length) return;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(PACK_STORE, 'readwrite');
    const store = tx.objectStore(PACK_STORE);
    toDelete.forEach((key) => store.delete(key));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearPacksForOtherFirms(ownerUserId: number, keepFirm: string): Promise<void> {
  const db = await openDb();
  const all: PackEntry[] = await new Promise((resolve, reject) => {
    const tx = db.transaction(PACK_STORE, 'readonly');
    const idx = tx.objectStore(PACK_STORE).index('byOwner');
    const req = idx.getAll(ownerUserId);
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
  const stale = all.filter((r) => r.firm !== keepFirm).map((r) => r.cacheKey);
  if (!stale.length) return;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(PACK_STORE, 'readwrite');
    const store = tx.objectStore(PACK_STORE);
    stale.forEach((key) => store.delete(key));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearOfflineDataForUser(ownerUserId: number): Promise<void> {
  clearEncryptionKey();
  try {
    const db = await openDb();
    const all: PackEntry[] = await new Promise((resolve, reject) => {
      const tx = db.transaction(PACK_STORE, 'readonly');
      const idx = tx.objectStore(PACK_STORE).index('byOwner');
      const req = idx.getAll(ownerUserId);
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PACK_STORE, 'readwrite');
      const store = tx.objectStore(PACK_STORE);
      all.forEach((r) => store.delete(r.cacheKey));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {  }
  try { await encryptedKvStorage.removeItem('avatar-mobile-outbox'); } catch {  }
  try { await encryptedKvStorage.removeFor('avatar-mobile-outbox', ownerUserId); } catch {  }
}

export async function offlineDbSizeEstimate(): Promise<{ usageMb: number | null; quotaMb: number | null }> {
  if (!navigator.storage?.estimate) return { usageMb: null, quotaMb: null };
  try {
    const { usage, quota } = await navigator.storage.estimate();
    return { usageMb: usage != null ? Math.round((usage / 1024 / 1024) * 10) / 10 : null, quotaMb: quota != null ? Math.round((quota / 1024 / 1024) * 10) / 10 : null };
  } catch { return { usageMb: null, quotaMb: null }; }
}
