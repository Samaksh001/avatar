import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { syncQueueRepo } from '../../data/repositories/syncQueueRepo';
import { useAuth } from '../../app/useAuth';
import { encryptedKvStorage, hasUnreadSaved } from './db';

export type OutboxStatus = 'pending' | 'syncing' | 'synced' | 'failed' | 'conflict' | 'unauthorized';

const OUTBOX_STORE_NAME = 'avatar-mobile-outbox';

const outboxStorage = {
  getItem: async (name: string): Promise<string | null> => {
    const fromEncrypted = await encryptedKvStorage.getItem(name);
    if (fromEncrypted !== null || hasUnreadSaved(name)) return fromEncrypted;
    try {
      const legacy = localStorage.getItem(name);
      if (legacy) {
        await encryptedKvStorage.setItem(name, legacy);
        localStorage.removeItem(name);
        return legacy;
      }
    } catch {  }
    return null;
  },
  setItem: (name: string, value: string) => {
    const me = currentUserId();
    try {
      const parsed = JSON.parse(value);
      if (me !== null && Array.isArray(parsed?.state?.items)) {
        parsed.state.items = parsed.state.items.filter((i: OutboxItem) => i.ownerUserId == null || i.ownerUserId === me);
        return encryptedKvStorage.setItem(name, JSON.stringify(parsed), me);
      }
    } catch {  }
    return encryptedKvStorage.setItem(name, value, me);
  },
  removeItem: (name: string) => encryptedKvStorage.removeItem(name),
};

export interface OutboxItem {
  key: string;              
  entityType: string;       
  payload: any;
  firm: string;
  label: string;            
  createdAt: string;        
  status: OutboxStatus;
  error?: string;
  syncedAt?: string;
  resultRef?: string;       
  result?: any;
  ownerUserId?: number;     
  ownerName?: string;
  attempts?: number;        
  app?: number;             
}
const APP_FORMAT = 2;

export const AUTO_RETRY_LIMIT = 3;

interface OutboxState {
  clientId: string;
  items: OutboxItem[];
  online: boolean;
  flushing: boolean;
  setOnline: (v: boolean) => void;
  enqueue: (i: { entityType: string; payload: any; firm: string; label: string }) => OutboxItem;
  flush: () => Promise<{ synced: number; failed: number; conflicts: number; pending: number }>;
  removeSynced: () => void;
  retryFailed: () => Promise<void>;
  retryItem: (key: string) => Promise<void>;
  discardItem: (key: string) => void;
  purgeAll: () => void;
  pendingCount: () => number;
  requeueRetriable: () => number;
}

function uid(): string {
  return 'ob_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
}

function currentUserId(): number | null {
  return useAuth.getState().user?.id ?? null;
}

export function itemBelongsToCurrentUser(item: OutboxItem): boolean {
  const userId = currentUserId();
  return userId !== null && item.ownerUserId === userId;
}

export const useOutbox = create<OutboxState>()(
  persist(
    (set, get) => ({
      clientId: uid(),
      items: [],
      online: typeof navigator !== 'undefined' ? navigator.onLine : true,
      flushing: false,

      setOnline: (online) => { set({ online }); if (online) get().flush(); },

      enqueue: ({ entityType, payload, firm, label }) => {
        const user = useAuth.getState().user;
        const item: OutboxItem = {
          key: uid(), entityType, payload, firm, label,
          createdAt: new Date().toISOString(), status: 'pending',
          ownerUserId: user?.id, ownerName: user?.name, app: APP_FORMAT,
        };
        set({ items: [item, ...get().items] });
        return item;
      },

      flush: async () => {
        const st = get();
        if (st.flushing) { flushAgain = true; return { synced: 0, failed: 0, conflicts: 0, pending: st.pendingCount() }; }
        const ownerUserId = currentUserId();
        if (ownerUserId === null) return { synced: 0, failed: 0, conflicts: 0, pending: 0 };
        const pending = st.items
          .filter((i) => i.status === 'pending' && i.ownerUserId === ownerUserId)
          .slice()
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        if (pending.length === 0 || !navigator.onLine) return { synced: 0, failed: 0, conflicts: 0, pending: pending.length };
        set({ flushing: true, items: get().items.map((x) => pending.some((p) => p.key === x.key) ? { ...x, status: 'syncing' as OutboxStatus } : x) });
        let synced = 0, failed = 0, conflicts = 0;
        try {
          const groupOf = (i: OutboxItem) => `${FIRM_OPTIONAL_ENTITIES.has(i.entityType) ? 'person' : 'firm'}:${i.firm}`;
          const groups = Array.from(new Set(pending.map(groupOf)));
          for (const key of groups) {
            const group = pending.filter((i) => groupOf(i) === key);
            const firm = group[0].firm;
            const res = await syncQueueRepo.batch(st.clientId, firm, group.map((i) => ({ idempotencyKey: i.key, entityType: i.entityType, payload: i.payload, clientCreatedAt: i.createdAt, app: i.app })));
            res.results.forEach((r, idx) => {
              const it = group[idx];
              if (!it) return;
              const status: OutboxStatus = r.status === 'Synced' ? 'synced' : r.status === 'Conflict' ? 'conflict' : r.status === 'Unauthorized' ? 'unauthorized' : r.status === 'Failed' ? 'failed' : 'pending';
              if (status === 'synced') synced++; else if (status === 'failed') failed++; else if (status === 'conflict') conflicts++;
              const resultRef = r.result?.orderNumber || r.result?.order_number || (r.result?.id ? String(r.result.id) : undefined);
              set({ items: get().items.map((x) => x.key === it.key ? { ...x, status, error: r.error, result: r.result, resultRef, syncedAt: status === 'synced' ? new Date().toISOString() : x.syncedAt, attempts: status === 'failed' ? (x.attempts || 0) + 1 : x.attempts } : x) });
            });
          }
        } catch (e: any) {
          const signedOut = (e as { status?: number })?.status === 401;
          set({ items: get().items.map((x) => x.ownerUserId === ownerUserId && x.status === 'syncing' ? { ...x, status: 'pending' as OutboxStatus, error: signedOut ? SIGNED_OUT_NOTE : String(e?.message || e) } : x) });
        } finally {
          set({ flushing: false });
        }
        if (flushAgain) { flushAgain = false; if (get().pendingCount() > 0) void get().flush(); }
        return { synced, failed, conflicts, pending: get().pendingCount() };
      },

      removeSynced: () => {
        const ownerUserId = currentUserId();
        set({ items: get().items.filter((i) => i.ownerUserId !== ownerUserId || (i.status !== 'synced' && i.status !== 'conflict')) });
      },
      retryFailed: async () => {
        const ownerUserId = currentUserId();
        set({ items: get().items.map((i) => i.ownerUserId === ownerUserId && i.status === 'failed' ? { ...i, status: 'pending', error: undefined } : i) });
        await get().flush();
      },
      retryItem: async (key) => {
        const ownerUserId = currentUserId();
        set({ items: get().items.map((i) => i.key === key && i.ownerUserId === ownerUserId ? { ...i, status: 'pending', error: undefined } : i) });
        await get().flush();
      },
      discardItem: (key) => {
        const ownerUserId = currentUserId();
        set({ items: get().items.filter((i) => !(i.key === key && i.ownerUserId === ownerUserId)) });
      },
      purgeAll: () => set({ items: [] }),
      requeueRetriable: () => {
        const ownerUserId = currentUserId();
        let n = 0;
        set({ items: get().items.map((i) => {
          if (i.ownerUserId !== ownerUserId || i.status !== 'failed' || (i.attempts || 0) >= AUTO_RETRY_LIMIT) return i;
          n++;
          return { ...i, status: 'pending' as OutboxStatus };
        }) });
        return n;
      },
      pendingCount: () => {
        const ownerUserId = currentUserId();
        return get().items.filter((i) => i.ownerUserId === ownerUserId && i.status === 'pending').length;
      },
    }),
    {
      name: OUTBOX_STORE_NAME,
      version: 2,
      storage: createJSONStorage(() => outboxStorage),
      migrate: (persisted: any) => persisted,
      partialize: (s) => ({ clientId: s.clientId, items: s.items }),
      merge: (persisted: any, current) => {
        const saved: OutboxItem[] = Array.isArray(persisted?.items) ? persisted.items : [];
        const have = new Set(current.items.map((i) => i.key));
        const back = saved.filter((i) => i?.key && !have.has(i.key)).map((i) => (i.status === 'syncing' ? { ...i, status: 'pending' as OutboxStatus } : i));
        const items = [...current.items, ...back].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        return { ...current, clientId: persisted?.clientId || current.clientId, items };
      },
    },
  ),
);

export const FIRM_OPTIONAL_ENTITIES = new Set(['attendance_check_in', 'attendance_check_out']);
export function writeNeedsFirm(entityType: string): boolean { return !FIRM_OPTIONAL_ENTITIES.has(entityType); }

export async function submitWrite(input: { entityType: string; payload: any; firm: string; label: string; waitMs?: number }): Promise<{ queued: boolean; status: OutboxStatus; key?: string; resultRef?: string; result?: any; error?: string }> {
  if (!useAuth.getState().user) return { queued: false, status: 'failed', error: 'Sign in before saving.' };
  if (writeNeedsFirm(input.entityType) && (!input.firm || input.firm === '__combined__')) {
    return { queued: false, status: 'failed', error: 'Select a specific firm before saving.' };
  }
  const { waitMs = SUBMIT_WAIT_MS, ...entry } = input;
  const item = useOutbox.getState().enqueue(entry);
  if (!navigator.onLine) return { queued: true, status: 'pending', key: item.key };
  const sending = useOutbox.getState().flush();
  await Promise.race([sending, new Promise((done) => setTimeout(done, waitMs))]);
  const after = useOutbox.getState().items.find((i) => i.key === item.key);
  const settled = after && after.status !== 'pending' && after.status !== 'syncing';
  if (!settled) return { queued: true, status: 'pending', key: item.key };
  return { queued: false, status: after.status, key: item.key, resultRef: after.resultRef, result: after.result, error: after.error };
}
const SUBMIT_WAIT_MS = 2500;

export function dropRefused(r: { queued: boolean; status: OutboxStatus; key?: string; result?: any }): boolean {
  const refused = !!r.key && !r.queued && (r.status === 'unauthorized' || (r.status === 'failed' && r.result?.ok === false));
  if (refused) useOutbox.getState().discardItem(r.key!);
  return refused;
}
let flushAgain = false;
export const SIGNED_OUT_NOTE = 'Your login ran out. Sign in again and it sends by itself.';

async function readSavedAgain() {
  try { await useOutbox.persist.rehydrate(); } catch {  }
}

const AUTO_SYNC_BASE_MS = 30_000;
const AUTO_SYNC_MAX_MS = 5 * 60_000;
let wired = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let delay = AUTO_SYNC_BASE_MS;

async function autoSync() {
  if (timer) { clearTimeout(timer); timer = null; }
  const store = useOutbox.getState();
  try {
    if (navigator.onLine && currentUserId() !== null) {
      if (hasUnreadSaved(OUTBOX_STORE_NAME)) await readSavedAgain();
      store.requeueRetriable();
      if (store.pendingCount() > 0) {
        const before = store.pendingCount();
        const result = await store.flush();
        delay = result.pending > 0 && result.pending >= before ? Math.min(delay * 2, AUTO_SYNC_MAX_MS) : AUTO_SYNC_BASE_MS;
      } else {
        delay = AUTO_SYNC_BASE_MS;
      }
    }
  } finally {
    if (typeof window !== 'undefined') timer = setTimeout(autoSync, delay);
  }
}

export function syncSoon() {
  delay = AUTO_SYNC_BASE_MS;
  void autoSync();
}

export function wireConnectivity() {
  if (wired || typeof window === 'undefined') return;
  wired = true;
  window.addEventListener('online', () => { useOutbox.getState().setOnline(true); syncSoon(); });
  window.addEventListener('offline', () => useOutbox.getState().setOnline(false));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncSoon(); });
  window.addEventListener('focus', () => syncSoon());
  useAuth.subscribe((state, previous) => { if (state.user?.id && state.user.id !== previous.user?.id) void readSavedAgain().then(syncSoon); });
  if (useOutbox.persist.hasHydrated()) syncSoon();
  else useOutbox.persist.onFinishHydration(() => syncSoon());
}
