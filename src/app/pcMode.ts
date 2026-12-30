const KEY = 'avatar.pcMode';
export const PC_MODE_EVENT = 'avatar:pc-mode';

export function isPcMode(): boolean {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}

export function takePcAddress() {
  try {
    if (window.location.pathname.replace(/\/+$/, '') !== '/pc') return;
    localStorage.setItem(KEY, '1');
    window.history.replaceState(null, '', '/' + window.location.search);
  } catch {  }
}

export function setPcMode(on: boolean) {
  try { if (on) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch {  }
  window.dispatchEvent(new Event(PC_MODE_EVENT));
}
