import { useEffect } from 'react';
import { create } from 'zustand';

export type GpsStatus = 'idle' | 'finding' | 'ok' | 'slow' | 'off' | 'denied' | 'unsupported';
export interface GpsFix { lat: number; lng: number; accuracy: number | null; at: number }

interface GpsStore { status: GpsStatus; fix: GpsFix | null; since: number }
export const useGpsStore = create<GpsStore>(() => ({ status: 'idle', fix: null, since: 0 }));
const set = (patch: Partial<GpsStore>) => useGpsStore.setState(patch);
const get = () => useGpsStore.getState();

const FRESH_MS = 2 * 60_000;
const isFresh = (fix: GpsFix | null) => !!fix && Date.now() - fix.at < FRESH_MS;

interface NativeBridge { locationEnabled?: () => boolean; openLocationSettings?: () => void }
const native = (): NativeBridge | undefined => (window as unknown as { AvatarNative?: NativeBridge }).AvatarNative;

function locationSwitchedOff(): boolean {
  try { const n = native(); return !!n?.locationEnabled && n.locationEnabled() === false; } catch { return false; }
}

function accept(p: GeolocationPosition) {
  const fix: GpsFix = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Number.isFinite(p.coords.accuracy) ? p.coords.accuracy : null, at: Date.now() };
  const cur = get().fix;
  const keep = cur && isFresh(cur) && cur.accuracy != null && fix.accuracy != null && cur.accuracy < fix.accuracy && Date.now() - cur.at < 30_000 ? cur : fix;
  set({ status: 'ok', fix: keep });
}

function fail(e: GeolocationPositionError) {
  if (e.code === 1) { set({ status: locationSwitchedOff() ? 'off' : 'denied' }); return; }
  if (e.code === 2) { set({ status: 'off' }); return; }
  if (!isFresh(get().fix)) set({ status: 'slow' });
}

let watchId: number | null = null;
let users = 0;

export function startGps() {
  if (!('geolocation' in navigator)) { set({ status: 'unsupported' }); return; }
  if (locationSwitchedOff()) { set({ status: 'off' }); }
  else if (!isFresh(get().fix)) set({ status: 'finding', since: Date.now() });
  navigator.geolocation.getCurrentPosition(accept, fail, { enableHighAccuracy: false, maximumAge: FRESH_MS, timeout: 8000 });
  if (watchId == null) watchId = navigator.geolocation.watchPosition(accept, fail, { enableHighAccuracy: true, maximumAge: 15_000, timeout: 25_000 });
}

function stopGps() {
  if (watchId != null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
}

export function useGps(): GpsStore {
  useEffect(() => {
    users += 1;
    startGps();
    const onVisible = () => { if (document.visibilityState === 'visible') startGps(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      users -= 1;
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      if (users <= 0) { users = 0; stopGps(); }
    };
  }, []);
  return useGpsStore();
}

export function currentFix(maxWaitMs = 6000): Promise<GpsFix | null> {
  if (isFresh(get().fix)) return Promise.resolve(get().fix);
  startGps();
  const started = Date.now();
  return new Promise((resolve) => {
    const tick = () => {
      const s = get();
      if (isFresh(s.fix)) return resolve(s.fix);
      if (s.status === 'off' || s.status === 'denied' || s.status === 'unsupported') return resolve(null);
      if (Date.now() - started >= maxWaitMs) return resolve(null);
      window.setTimeout(tick, 150);
    };
    tick();
  });
}

export function openLocationSettings(): boolean {
  try { const n = native(); if (n?.openLocationSettings) { n.openLocationSettings(); return true; } } catch {  }
  return false;
}
