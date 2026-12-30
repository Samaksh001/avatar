/** Photos taken without signal stay on the phone (IndexedDB) and go to the office with the other waiting work. */
import { getSession, outbox, uploadPhoto, Offline, SignedOut } from './api';
import { complaintOfChange } from './actions';

export interface BoxPhoto { id: string; user: string; complaintId: number; kind: string; blob: Blob; at: number; error?: string }

const CHANGED = 'avatar-service-photos';
const me = () => getSession()?.user.id || 'none';
/** Used when the browser has no storage (a private window): the photo then lasts only while the app is open. */
const memory = new Map<string, BoxPhoto>();
let storageWorks = true;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('avatar-service', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('photos', { keyPath: 'id' }); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function store<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction('photos', mode);
      const r = work(t.objectStore('photos'));
      t.oncomplete = () => resolve(r.result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  } finally { db.close(); }
}
const tell = () => window.dispatchEvent(new Event(CHANGED));
export const onPhotoBox = (fn: () => void) => { window.addEventListener(CHANGED, fn); return () => window.removeEventListener(CHANGED, fn); };

/** Every photo of this login that has not reached the office yet, oldest first. */
export async function waitingPhotos(complaintId?: number): Promise<BoxPhoto[]> {
  let rows = [...memory.values()];
  try { rows = [...rows, ...await store<BoxPhoto[]>('readonly', (s) => s.getAll())]; } catch { storageWorks = false; }
  return rows.filter((p) => p.user === me() && (complaintId === undefined || p.complaintId === complaintId)).sort((a, b) => a.at - b.at);
}
async function save(p: BoxPhoto) {
  try { await store('readwrite', (s) => s.put(p)); memory.delete(p.id); } catch { storageWorks = false; memory.set(p.id, p); }
}
export async function keepPhoto(complaintId: number, blob: Blob, kind: string): Promise<{ id: string; safe: boolean }> {
  const id = `${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
  await save({ id, user: me(), complaintId, kind, blob, at: Date.now() });
  tell();
  return { id, safe: storageWorks };
}
export async function dropPhoto(id: string) {
  memory.delete(id);
  try { await store('readwrite', (s) => s.delete(id)); } catch { storageWorks = false; }
  tell();
}

let sending: Promise<number> | null = null;
/** A job that is handed back leaves this phone's list, so its photos must reach the office first. */
export async function sendPhotosBeforeHandBack(): Promise<void> {
  const leaving = new Set(outbox().filter((c) => !c.error && c.entityType === 'service_ticket_status' && c.payload.status === 'Rejected').map(complaintOfChange));
  if (!leaving.size || !(await waitingPhotos()).some((p) => !p.error && leaving.has(p.complaintId))) return;
  try { await sendPhotos(); } catch { /* no signal: the change waits too */ }
}

/** Sends what is waiting. A refused photo stays with its reason until the person tries again or removes it. */
export function sendPhotos({ again = false } = {}): Promise<number> {
  if (sending) return sending;
  sending = (async () => {
    let sent = 0;
    for (const p of await waitingPhotos()) {
      if (p.error && !again) continue;
      if (outbox().some((c) => !c.error && c.entityType === 'service_ticket_create' && complaintOfChange(c) === p.complaintId)) continue; // its complaint goes first
      try { await uploadPhoto(p.complaintId, p.blob, p.kind); await dropPhoto(p.id); sent++; }
      catch (e) {
        if (e instanceof Offline || e instanceof SignedOut) throw e;
        await save({ ...p, error: (e as Error).message || 'The server refused this photo.' });
        tell();
      }
    }
    return sent;
  })().finally(() => { sending = null; });
  return sending;
}
