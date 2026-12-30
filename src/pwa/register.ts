import { create } from 'zustand';

interface PwaState {
  updateAvailable: boolean;
  offlineReady: boolean;
  applyUpdate: () => void;
}

let waitingWorker: ServiceWorker | null = null;
let reloadOnce = false;

export const usePwa = create<PwaState>((set) => ({
  updateAvailable: false,
  offlineReady: false,
  applyUpdate: () => {
    if (!waitingWorker) return;
    waitingWorker.postMessage('SKIP_WAITING');
  },
}));

function watchRegistration(registration: ServiceWorkerRegistration) {
  if (registration.waiting && navigator.serviceWorker.controller) {
    waitingWorker = registration.waiting;
    usePwa.setState({ updateAvailable: true });
  }

  registration.addEventListener('updatefound', () => {
    const installing = registration.installing;
    if (!installing) return;
    installing.addEventListener('statechange', () => {
      if (installing.state !== 'installed') return;
      if (navigator.serviceWorker.controller) {
        waitingWorker = installing;
        usePwa.setState({ updateAvailable: true });
      } else {
        usePwa.setState({ offlineReady: true });
      }
    });
  });
}

function watchForNewBuild() {
  const running = (document.querySelector('script[type="module"][src*="/assets/index-"]') as HTMLScriptElement | null)?.getAttribute('src');
  if (!running) return;
  let newer = false;
  const look = async () => {
    try {
      const html = await (await fetch('/index.html', { cache: 'no-store' })).text();
      const live = html.match(/\/assets\/index-[^"']+\.js/)?.[0];
      if (live && !running.endsWith(live)) newer = true;
    } catch {  }
  };
  window.setInterval(() => { void look(); }, 10 * 60_000);
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'hidden') { void look(); return; }
    if (!newer) await look();
    if (newer && !reloadOnce) { reloadOnce = true; window.location.reload(); }
  });
}

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;

  const hadControllerBeforeRegistering = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadControllerBeforeRegistering) return; 
    if (reloadOnce) return;
    reloadOnce = true;
    window.location.reload();
  });

  window.addEventListener('load', () => {
    const idle = (fn: () => void) => {
      const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
      if (ric) ric(fn, { timeout: 4000 }); else fn();
    };
    window.setTimeout(() => idle(() => { void registerNow(); }), 6000);
  });

  async function registerNow() {
    try {
      const registration = await navigator.serviceWorker.register('/sw.js');
      watchRegistration(registration);
      navigator.serviceWorker.ready.then((ready) => ready.active?.postMessage('PRECACHE')).catch(() => {});

      const check = () => registration.update().catch(() => {});
      window.setInterval(check, 5 * 60_000);
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
      watchForNewBuild();
    } catch (error) {
      console.warn('Avatar service worker registration failed:', error);
    }
  }
}
