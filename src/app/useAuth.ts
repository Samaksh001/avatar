import { create } from 'zustand';
import { iamRepo } from '../data/repositories/iamRepo';
import { setPageAccessOverrides } from './nav';
import type { AppUser, Permissions } from '../types/iam';
import { authRepo, getToken, setToken } from '../data/repositories/iamRepo';
import { localCombinedEligible } from './firmScopeRules';

interface AuthState {
  user: AppUser | null;
  permissions: Permissions | null;
  booting: boolean;
  isCloud: boolean;
  combinedEligible: boolean;
  pageAccessTick: number;
  mustChangePassword: boolean;
  changePassword: (current: string, next: string) => Promise<void>;
  login: (username: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void>;
  boot: () => Promise<void>;
  hydrateFromCloud: (user: AppUser, permissions: Permissions | null, cloudLogout: () => Promise<void>, combinedEligible: boolean) => void;
}

let cloudLogout: (() => Promise<void>) | null = null;

const AUTH_CACHE_KEY = 'avatar-bi-auth-cache-v1';
type CachedAuth = { user: AppUser; permissions: Permissions | null };

function readCachedAuth(): CachedAuth | null {
  try {
    const raw = localStorage.getItem(AUTH_CACHE_KEY);
    return raw ? JSON.parse(raw) as CachedAuth : null;
  } catch { return null; }
}

function cacheAuth(user: AppUser, permissions: Permissions | null) {
  localStorage.setItem(AUTH_CACHE_KEY, JSON.stringify({ user, permissions } satisfies CachedAuth));
}

async function loadPageAccess() {
  try {
    const rows = await iamRepo.pageAccess();
    setPageAccessOverrides(Object.fromEntries((rows || []).map((row: any) => [row.role, row.paths || {}])));
  } catch { setPageAccessOverrides({}); }
  useAuth.setState((s) => ({ pageAccessTick: s.pageAccessTick + 1 }));
}

function dropSavedScreens(): void {
  void import('../mobile/offline/apiCache').then((m) => m.clearApiCache('staff')).catch(() => {});
}

export const useAuth = create<AuthState>((set) => ({
  user: null,
  permissions: null,
  booting: true,
  isCloud: false,
  combinedEligible: false,
  pageAccessTick: 0,
  mustChangePassword: false,

  changePassword: async (current, next) => {
    const res = await authRepo.changePassword(current, next);
    setToken(res.token);
    window.location.reload(); // everything the first screen could not load is read again
  },

  boot: async () => {
    const token = getToken();
    if (!token) { set({ user: null, permissions: null, booting: false, combinedEligible: false }); return; }
    const cached = readCachedAuth();
    if (typeof navigator !== 'undefined' && !navigator.onLine && cached?.user) {
      set({ user: cached.user, permissions: cached.permissions, booting: false, combinedEligible: localCombinedEligible(cached.user, cached.permissions) });
      return;
    }
    const check = authRepo.me();
    if (cached?.user) {
      const timedOut = Symbol('slow');
      const first = await Promise.race([check.then(() => null, () => null), new Promise<symbol>((r) => setTimeout(() => r(timedOut), 8000))]);
      if (first === timedOut) {
        set({ user: cached.user, permissions: cached.permissions, booting: false, combinedEligible: localCombinedEligible(cached.user, cached.permissions) });
        check.then((res) => {
          if (res.ok && res.user) { cacheAuth(res.user, res.permissions || null); set({ user: res.user, permissions: res.permissions || null, combinedEligible: localCombinedEligible(res.user, res.permissions || null) }); void loadPageAccess(); }
          else { dropSavedScreens(); setToken(null); localStorage.removeItem(AUTH_CACHE_KEY); set({ user: null, permissions: null, combinedEligible: false }); }
        }).catch((error) => {
          const status = (error as Error & { status?: number }).status;
          if (status === 401 || status === 403) { dropSavedScreens(); setToken(null); localStorage.removeItem(AUTH_CACHE_KEY); set({ user: null, permissions: null, combinedEligible: false }); }
        });
        return;
      }
    }
    try {
      const res = await check;
      if (res.ok && res.user) {
        const permissions = res.permissions || null;
        cacheAuth(res.user, permissions);
        set({ user: res.user, permissions, booting: false, mustChangePassword: !!res.mustChangePassword, combinedEligible: localCombinedEligible(res.user, permissions) });
        void loadPageAccess();
      }
      else { dropSavedScreens(); setToken(null); set({ user: null, permissions: null, booting: false, combinedEligible: false }); }
    } catch (error) {
      const status = (error as Error & { status?: number }).status;
      if ((status === 401 || status === 403) || !cached?.user) {
        if (status === 401 || status === 403) {
          dropSavedScreens();
          setToken(null);
          localStorage.removeItem(AUTH_CACHE_KEY);
        }
        set({ user: null, permissions: null, booting: false, combinedEligible: false });
      } else {
        set({ user: cached.user, permissions: cached.permissions, booting: false, combinedEligible: localCombinedEligible(cached.user, cached.permissions) });
      }
    }
  },

  login: async (username, password) => {
    const res = await authRepo.login(username, password);
    if (res.ok && res.token && res.user) {
      setToken(res.token);
      const me = await authRepo.me();
      const permissions = me.permissions || null;
      cacheAuth(res.user, permissions);
      set({ user: res.user, permissions, mustChangePassword: !!(res.mustChangePassword || me.mustChangePassword), combinedEligible: localCombinedEligible(res.user, permissions) });
      void loadPageAccess();
      return { ok: true };
    }
    return { ok: false, error: res.error || 'Login failed' };
  },

  logout: async () => {
    if (cloudLogout) {
      const fn = cloudLogout;
      cloudLogout = null;
      try { await fn(); } catch {  }
      set({ user: null, permissions: null, combinedEligible: false });
      return;
    }
    try { await authRepo.logout(); } catch {  }
    try { (window as unknown as { AvatarNative?: { unregisterNotifications?: () => void } }).AvatarNative?.unregisterNotifications?.(); } catch {  }
    dropSavedScreens();
    setToken(null);
    localStorage.removeItem(AUTH_CACHE_KEY);
    set({ user: null, permissions: null, combinedEligible: false });
  },

  hydrateFromCloud: (user, permissions, cloudLogoutFn, combinedEligible) => {
    cloudLogout = cloudLogoutFn;
    set({ user, permissions, booting: false, isCloud: true, combinedEligible });
  },
}));
