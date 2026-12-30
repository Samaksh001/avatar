import { clearInstantReads } from './instantReads';
import { create } from 'zustand';
import { nativeAuthRepo, type NativeUser, type NativeEnrichedUser } from '../data/repositories/nativeAuthRepo';


export type CloudAuthPhase =
  | 'checking'
  | 'login'
  | 'mfa-enroll'
  | 'mfa-verify'
  | 'ready'
  | 'authenticated';

interface CloudAuthState {
  phase: CloudAuthPhase;
  companyIdInput: string;
  user: NativeUser | null;
  enrichedUser: NativeEnrichedUser | null;
  csrfToken: string | null;
  mfaEnrollSecret: string | null;
  mfaEnrollOtpauthUrl: string | null;
  availableCompanyIds: string[];
  activeCompanyId: string | null;
  error: string | null;
  busy: boolean;

  restoreSession: () => Promise<void>;
  submitLogin: (companyId: string, email: string, password: string) => Promise<void>;
  submitMfaEnroll: (code: string) => Promise<void>;
  submitMfaVerify: (code: string) => Promise<void>;
  selectCompany: (companyId: string) => Promise<boolean>;
  logout: () => Promise<void>;
  reset: () => void;
}

async function loadEnrichedUser(set: (partial: Partial<CloudAuthState>) => void, companyId: string): Promise<NativeEnrichedUser | null> {
  const result = await nativeAuthRepo.authorize(companyId);
  if (!result.ok) return null;
  const legacy = result.user.legacy;
  const availableCompanyIds = Array.from(new Set([result.companyId, ...(legacy?.openableCompanyIds || legacy?.firmAccess || [])]));
  set({
    enrichedUser: result.user,
    csrfToken: result.csrfToken,
    availableCompanyIds,
    activeCompanyId: result.companyId,
  });
  return result.user;
}

let restoreSessionInFlight: Promise<void> | null = null;

export const useCloudAuth = create<CloudAuthState>((set, get) => ({
  phase: 'checking',
  companyIdInput: '',
  user: null,
  enrichedUser: null,
  csrfToken: null,
  mfaEnrollSecret: null,
  mfaEnrollOtpauthUrl: null,
  availableCompanyIds: [],
  activeCompanyId: null,
  error: null,
  busy: false,

  restoreSession: () => {
    if (restoreSessionInFlight) return restoreSessionInFlight;
    restoreSessionInFlight = (async () => {
      set({ busy: true, error: null });
      try {
        const result = await nativeAuthRepo.session();
        if (!result.ok) { set({ phase: 'login', busy: false }); return; }
        set({ user: result.user, csrfToken: result.csrfToken });
        const enriched = await loadEnrichedUser(set, result.user.companyId);
        set({ phase: enriched ? 'authenticated' : 'login', busy: false });
      } catch {
        set({ phase: 'login', busy: false });
      } finally {
        restoreSessionInFlight = null;
      }
    })();
    return restoreSessionInFlight;
  },

  submitLogin: async (companyId, email, password) => {
    set({ busy: true, error: null, companyIdInput: companyId });
    const result = await nativeAuthRepo.login(companyId.trim(), email.trim(), password);
    if (!result.ok) { set({ busy: false, error: result.error || 'Invalid company, email, or password.' }); return; }
    set({ user: result.user, csrfToken: result.csrfToken, busy: false });
    if (result.mfaEnrollmentRequired) {
      const setup = await nativeAuthRepo.mfaSetup(result.csrfToken);
      if (!setup.ok) { set({ error: setup.error || 'Could not start MFA enrollment.' }); return; }
      set({ phase: 'mfa-enroll', mfaEnrollSecret: setup.secret, mfaEnrollOtpauthUrl: setup.otpauthUrl });
      return;
    }
    if (result.mfaRequired) { set({ phase: 'mfa-verify' }); return; }
    const enriched = await loadEnrichedUser(set, result.user.companyId);
    set({ phase: enriched ? 'authenticated' : 'login', error: enriched ? null : 'Could not load your account.' });
  },

  submitMfaEnroll: async (code) => {
    const { csrfToken, user } = get();
    if (!csrfToken || !user) { set({ error: 'Session expired. Please sign in again.', phase: 'login' }); return; }
    set({ busy: true, error: null });
    const result = await nativeAuthRepo.mfaConfirm(code.trim(), csrfToken);
    if (!result.ok) { set({ busy: false, error: result.error || 'Invalid verification code.' }); return; }
    set({ csrfToken: result.csrfToken, mfaEnrollSecret: null, mfaEnrollOtpauthUrl: null });
    const enriched = await loadEnrichedUser(set, user.companyId);
    set({ busy: false, phase: enriched ? 'authenticated' : 'login', error: enriched ? null : 'Could not load your account after enrollment.' });
  },

  submitMfaVerify: async (code) => {
    const { csrfToken, user } = get();
    if (!csrfToken || !user) { set({ error: 'Session expired. Please sign in again.', phase: 'login' }); return; }
    set({ busy: true, error: null });
    const result = await nativeAuthRepo.mfaVerify(code.trim(), csrfToken);
    if (!result.ok) { set({ busy: false, error: result.error || 'Invalid verification code.' }); return; }
    set({ csrfToken: result.csrfToken });
    const enriched = await loadEnrichedUser(set, user.companyId);
    set({ busy: false, phase: enriched ? 'authenticated' : 'login', error: enriched ? null : 'Could not load your account.' });
  },

  selectCompany: async (companyId) => {
    set({ busy: true, error: null });
    const result = await nativeAuthRepo.authorize(companyId);
    if (!result.ok) { set({ busy: false, error: result.error || 'You are not authorized for that company.' }); return false; }
    set({
      enrichedUser: result.user,
      csrfToken: result.csrfToken,
      activeCompanyId: result.companyId,
      busy: false,
    });
    return true;
  },

  logout: async () => {
    const { csrfToken } = get();
    try { if (csrfToken) await nativeAuthRepo.logout(csrfToken); } catch {  }
    await clearInstantReads();
    set({
      phase: 'login', user: null, enrichedUser: null, csrfToken: null,
      mfaEnrollSecret: null, mfaEnrollOtpauthUrl: null,
      availableCompanyIds: [], activeCompanyId: null, error: null, busy: false,
    });
  },

  reset: () => set({ phase: 'login', error: null, mfaEnrollSecret: null, mfaEnrollOtpauthUrl: null }),
}));
