import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { fetchState, flush, outbox, queue, dropChange, dropOldFinishes, unmarkRefused, savedState, Offline, SignedOut, type Change, type ServiceState, type ServiceData, type Me } from './api';
import { applyChanges, complaintOfChange } from './actions';
import { dropPhoto, onPhotoBox, sendPhotos, sendPhotosBeforeHandBack, waitingPhotos, type BoxPhoto } from './photoBox';
import { toast } from './kit';

export interface Lookup {
  centre: Map<number, ServiceData['serviceCentres'][number]>;
  product: Map<number, ServiceData['products'][number]>;
  spare: Map<number, ServiceData['spares'][number]>;
  complaint: Map<number, ServiceData['complaints'][number]>;
}

export interface ActResult { ok: boolean; queued?: boolean; error?: string; needsStockConfirm?: boolean }

interface Ctx {
  me: Me;
  data: ServiceData;
  look: Lookup;
  office: boolean;
  admin: boolean;
  myCentre: number | null;
  loading: boolean;
  savedAt: number;
  stale: boolean;
  waiting: Change[];
  refused: Change[];
  photosWaiting: number;
  /** Photos the server did not take, each with its reason. */
  photosRefused: BoxPhoto[];
  forgetPhoto: (id: string) => void;
  waitingOn: Set<number>;
  refusedOn: Map<number, string>;
  reload: () => Promise<void>;
  act: (changes: Change[]) => Promise<ActResult>;
  forget: (key: string) => void;
  retry: () => Promise<void>;
}

const ServiceCtx = createContext<Ctx | null>(null);
export const useService = () => {
  const ctx = useContext(ServiceCtx);
  if (!ctx) throw new Error('useService outside ServiceProvider');
  return ctx;
};

const EMPTY: ServiceData = { users: [], serviceCentres: [], products: [], spares: [], spareStocks: [], complaints: [], complaintSpareUsages: [], spareTransferLogs: [], stockAdjustmentLogs: [], tagRequests: [], ledgerEntries: [], spareRequests: [], complaintCorrectionLogs: [], stockShipments: [], replacementTags: [] };

export function ServiceProvider({ initial, onSignedOut, children }: { initial: ServiceState; onSignedOut: (why: string) => void; children: React.ReactNode }) {
  const [state, setState] = useState<ServiceState>(initial);
  const [loading, setLoading] = useState(false);
  const [stale, setStale] = useState(false);
  const [box, setBox] = useState<Change[]>(outbox());
  const [sent, setSent] = useState<{ change: Change; at: number }[]>([]);
  const signedOut = useRef(onSignedOut);
  signedOut.current = onSignedOut;

  const reload = useCallback(async () => {
    setLoading(true);
    const started = Date.now();
    try {
      const next = await fetchState();
      const closed = new Set(next.data.complaints.filter((c) => c.status === 'Closed').map((c) => c.id));
      dropOldFinishes((id) => closed.has(id));
      setBox(outbox());
      setState(next);
      setSent((list) => (list.length ? list.filter((x) => x.at > started) : list));
      setStale(false);
    } catch (e) {
      if (e instanceof SignedOut) signedOut.current(e.message);
      else setStale(true);
    } finally {
      setLoading(false);
    }
  }, []);

  const send = useCallback(async (quiet?: Set<string>) => {
    const before = outbox();
    try {
      await sendPhotosBeforeHandBack();
      const r = await flush();
      const left = new Set(outbox().map((c) => c.idempotencyKey));
      const gone = before.filter((c) => !c.error && !left.has(c.idempotencyKey));
      const finished = new Set(gone.filter((c) => c.entityType === 'service_complaint_complete').map((c) => Number(c.payload.localId)));
      dropOldFinishes((id) => finished.has(id));
      const after = outbox();
      if (gone.length) { const at = Date.now(); setSent((list) => [...list, ...gone.map((change) => ({ change, at }))]); }
      const wasRefused = new Set(before.filter((c) => c.error).map((c) => c.idempotencyKey));
      const fresh = after.filter((c) => c.error && !wasRefused.has(c.idempotencyKey) && !quiet?.has(c.idempotencyKey));
      if (fresh.length) toast(fresh.length === 1 ? `Not accepted: ${fresh[0].label}. ${fresh[0].error || ''} It was undone here.` : `${fresh.length} changes were not accepted and were undone here. Tap "See why" on top.`, 'bad');
      setBox(after);
      return r;
    } catch (e) {
      setBox(outbox());
      if (e instanceof SignedOut) signedOut.current(e.message);
      throw e;
    }
  }, []);

  const act = useCallback(async (changes: Change[]): Promise<ActResult> => {
    if (!changes.length) return { ok: true };
    queue(changes);
    setBox(outbox());
    const mine = new Set(changes.map((c) => c.idempotencyKey));
    try {
      await send(mine);
    } catch (e) {
      if (e instanceof SignedOut) return { ok: false, error: e.message };
      return { ok: true, queued: true };
    }
    const refused = outbox().filter((c) => mine.has(c.idempotencyKey) && c.error);
    if (refused.length) {
      refused.forEach((c) => dropChange(c.idempotencyKey));
      changes.forEach((c) => dropChange(c.idempotencyKey));
      setBox(outbox());
      await reload();
      return { ok: false, error: refused[0].error, needsStockConfirm: refused[0].needsStockConfirm };
    }
    const stillWaiting = outbox().some((c) => mine.has(c.idempotencyKey));
    await reload();
    return stillWaiting ? { ok: true, queued: true } : { ok: true };
  }, [send, reload]);

  const [photos, setPhotos] = useState<BoxPhoto[]>([]);
  useEffect(() => {
    let live = true;
    const count = () => { void waitingPhotos().then((rows) => { if (live) setPhotos(rows); }); };
    count();
    const off = onPhotoBox(count);
    return () => { live = false; off(); };
  }, []);

  useEffect(() => {
    const go = () => {
      const work = outbox().some((c) => !c.error) ? send().then(() => reload()) : Promise.resolve();
      work.then(() => sendPhotos()).catch(() => undefined);
    };
    window.addEventListener('online', go);
    const onVisible = () => { if (document.visibilityState === 'visible') { go(); reload(); } };
    document.addEventListener('visibilitychange', onVisible);
    const t = window.setInterval(go, 30_000);
    const poll = window.setInterval(() => { if (document.visibilityState === 'visible') reload(); }, 90_000);
    go();
    return () => { window.removeEventListener('online', go); document.removeEventListener('visibilitychange', onVisible); window.clearInterval(t); window.clearInterval(poll); };
  }, [send, reload]);

  const value = useMemo<Ctx>(() => {
    const server = { ...EMPTY, ...(state.data || {}) };
    const waiting = box.filter((c) => !c.error);
    const refused = box.filter((c) => c.error);
    const data = applyChanges(server, [...sent.map((x) => x.change), ...waiting], state.me || null);
    const look: Lookup = {
      centre: new Map(data.serviceCentres.map((r) => [r.id, r])),
      product: new Map(data.products.map((r) => [r.id, r])),
      spare: new Map(data.spares.map((r) => [r.id, r])),
      complaint: new Map(data.complaints.map((r) => [r.id, r])),
    };
    const waitingOn = new Set<number>();
    for (const c of waiting) { const id = complaintOfChange(c); if (id != null) waitingOn.add(id); }
    const refusedOn = new Map<number, string>();
    for (const c of refused) { const id = complaintOfChange(c); if (id != null) refusedOn.set(id, `${c.label}: ${c.error}`); }
    const role = state.me?.role;
    return {
      me: state.me,
      data,
      look,
      office: role === 'ADMIN' || role === 'REGISTRAR',
      admin: role === 'ADMIN',
      myCentre: role === 'SERVICE_CENTRE' ? state.me.serviceCentreId : null,
      loading,
      savedAt: state.savedAt || state.serverTime || 0,
      stale,
      waiting,
      refused,
      photosWaiting: photos.filter((p) => !p.error).length,
      photosRefused: photos.filter((p) => p.error),
      forgetPhoto: (id: string) => { void dropPhoto(id); },
      waitingOn,
      refusedOn,
      reload,
      act,
      forget: (k: string) => { dropChange(k); setBox(outbox()); },
      retry: async () => { unmarkRefused(); setBox(outbox()); try { await send(); await sendPhotos({ again: true }); } catch {  } await reload(); },
    };
  }, [state, loading, stale, box, sent, photos, reload, act, send]);

  return <ServiceCtx.Provider value={value}>{children}</ServiceCtx.Provider>;
}

export { savedState };
