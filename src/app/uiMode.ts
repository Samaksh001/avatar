import { create } from 'zustand';
import { getToken } from '../data/repositories/iamRepo';
import { cloudCsrfHeader } from '../lib/cloudCsrfHeader';
import { prefsFirm } from '../data/repositories/preferencesRepo';

export type UiMode = 'simple' | 'advanced';
const KEY = 'avatar.uiMode';

function applyToDom(mode: UiMode) {
  try { document.documentElement.dataset.uiMode = mode; } catch {  }
}

interface UiModeState {
  mode: UiMode;
  ready: boolean;
  setMode: (m: UiMode) => void;
  init: (role?: string) => void;
}

export const useUiMode = create<UiModeState>((set, get) => ({
  mode: 'advanced',
  ready: false,
  setMode: (m) => {
    set({ mode: m });
    applyToDom(m);
    try { localStorage.setItem(KEY, m); } catch {  }
    const token = getToken();
    fetch('/api/me/preferences', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() },
      body: JSON.stringify({ uiMode: m, ...(prefsFirm() ? { firm: prefsFirm() } : {}) }),
    }).catch(() => {  });
  },
  init: (role) => {
    let initial: UiMode = role === 'Admin' ? 'advanced' : 'simple';
    try { const s = localStorage.getItem(KEY); if (s === 'simple' || s === 'advanced') initial = s; } catch {  }
    set({ mode: initial });
    applyToDom(initial);
    const token = getToken();
    const firm = prefsFirm();
    fetch(`/api/me/preferences${firm ? `?firm=${encodeURIComponent(firm)}` : ''}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const m = d?.preferences?.uiMode;
        if (m === 'simple' || m === 'advanced') { set({ mode: m, ready: true }); applyToDom(m); try { localStorage.setItem(KEY, m); } catch {  } }
        else set({ ready: true });
      })
      .catch(() => set({ ready: true }));
  },
}));
