import { create } from 'zustand';

interface OnlineState {
  online: boolean;
  setOnline: (v: boolean) => void;
}

export const useOnlineStatus = create<OnlineState>((set) => ({
  online: typeof navigator !== 'undefined' ? navigator.onLine : true,
  setOnline: (v) => set({ online: v }),
}));

let wired = false;
export function wireOnlineStatus() {
  if (wired || typeof window === 'undefined') return;
  wired = true;
  window.addEventListener('online', () => useOnlineStatus.getState().setOnline(true));
  window.addEventListener('offline', () => useOnlineStatus.getState().setOnline(false));
}
