import { create } from 'zustand';
import { useEffect } from 'react';

interface PullToRefreshState {
  handler: (() => void) | null;
  setHandler: (fn: (() => void) | null) => void;
}

export const usePullToRefreshStore = create<PullToRefreshState>((set) => ({
  handler: null,
  setHandler: (fn) => set({ handler: fn }),
}));

export function useRegisterRefresh(onRefresh: () => void) {
  useEffect(() => {
    usePullToRefreshStore.getState().setHandler(onRefresh);
    return () => {
      if (usePullToRefreshStore.getState().handler === onRefresh) {
        usePullToRefreshStore.getState().setHandler(null);
      }
    };
  });
}
