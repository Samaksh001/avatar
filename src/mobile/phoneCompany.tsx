import React, { useEffect } from 'react';
import { useApp } from '../app/store';
import { useAuth } from '../app/useAuth';
import { useAsync } from '../app/useAsync';
import { useFirmOptions } from '../app/firmScope';
import { fieldForceRepo, type MyCompany } from '../data/repositories/fieldForceRepo';
import { getPreferences, patchPreferences } from '../data/repositories/preferencesRepo';
import { BigButton, EmptyState } from './ui';

const FIELD_ROLES = new Set(['Salesman', 'Senior Salesman']);
const SAVED_KEY = (userId: number) => `avatar.phoneCompany.${userId}`;
const CHECKED_KEY = (userId: number) => `avatar.phoneCompanyChecked.${userId}`;

export const isFieldRole = (role?: string | null) => FIELD_ROLES.has(String(role || ''));

function readSaved(userId: number): string {
  try { return localStorage.getItem(SAVED_KEY(userId)) || ''; } catch { return ''; }
}

export function rememberPhoneCompany(userId: number | undefined, firm: string): void {
  if (!userId || !firm) return;
  try { localStorage.setItem(SAVED_KEY(userId), firm); } catch {  }
  void patchPreferences({ phoneCompany: firm });
}

export function choosePhoneCompany(current: string, allowed: string[], firms: MyCompany[], saved?: string): string | null {
  const ok = new Set(allowed);
  const withShops = firms.filter((f) => ok.has(f.firm) && (f.shops || 0) > 0);
  if (saved && ok.has(saved) && (withShops.some((f) => f.firm === saved) || withShops.length === 0)) return saved === current ? null : saved;
  if (withShops.some((f) => f.firm === current)) return null;
  if (firms.some((f) => f.firm === current && f.shops == null)) return null;
  if (!withShops.length) return null;
  const best = [...withShops].sort((a, b) => Number(a.oldBooks) - Number(b.oldBooks) || (b.shops || 0) - (a.shops || 0))[0];
  return best.firm === current ? null : best.firm;
}

export function usePhoneCompany(): void {
  const user = useAuth((s) => s.user);
  const options = useFirmOptions();
  const keys = options.map((o) => o.key).join('|');
  useEffect(() => {
    if (!user?.id || !isFieldRole(user.role) || !options.length) return;
    try { if (sessionStorage.getItem(CHECKED_KEY(user.id)) === '1') return; } catch {  }
    let cancelled = false;
    (async () => {
      let saved = readSaved(user.id);
      if (!saved) {
        const prefs = await getPreferences().catch(() => ({} as Record<string, unknown>));
        if (typeof prefs.phoneCompany === 'string') saved = prefs.phoneCompany;
      }
      const res = await fieldForceRepo.myCompanies().catch(() => null);
      if (cancelled || !res || res.everyone) return;
      const loading = res.firms.some((f) => f.shops == null);
      const { firm, setFirm } = useApp.getState();
      const next = choosePhoneCompany(firm, options.map((o) => o.key), res.firms, saved || undefined);
      if (next) setFirm(next);
      if (!loading) { try { sessionStorage.setItem(CHECKED_KEY(user.id), '1'); } catch {  } }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.role, keys]);
}

export function ShopsInOtherCompany({ fallback }: { fallback: React.ReactNode }) {
  const user = useAuth((s) => s.user);
  const firm = useApp((s) => s.firm);
  const setFirm = useApp((s) => s.setFirm);
  const options = useFirmOptions();
  const field = isFieldRole(user?.role);
  const mine = useAsync(() => (field ? fieldForceRepo.myCompanies() : Promise.resolve(null)), [field, firm]);
  const allowed = new Set(options.map((o) => o.key));
  const elsewhere = (mine.data?.firms || []).filter((f) => f.firm !== firm && allowed.has(f.firm) && (f.shops || 0) > 0)
    .sort((a, b) => Number(a.oldBooks) - Number(b.oldBooks) || (b.shops || 0) - (a.shops || 0));
  if (!elsewhere.length) return <>{fallback}</>;
  const top = elsewhere[0];
  return (
    <EmptyState icon="search" title="Your shops are in another company"
      sub={`${top.name} has ${top.shops} of your shops.${elsewhere.length > 1 ? ` ${elsewhere.slice(1).map((f) => `${f.name}: ${f.shops}`).join(', ')}.` : ''}`}
      action={<BigButton onClick={() => { setFirm(top.firm); rememberPhoneCompany(user?.id, top.firm); }}>Switch to {top.name}</BigButton>} />
  );
}
