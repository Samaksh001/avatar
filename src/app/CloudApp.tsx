import React, { useEffect, useState } from 'react';
import { iamRepo } from '../data/repositories/iamRepo';
import { setPageAccessOverrides } from './nav';
import { useLocation } from 'react-router-dom';
import { useApp } from './store';
import { useAuth } from './useAuth';
import { useCloudAuth } from './useCloudAuth';
import { installCloudFirmHeader } from './cloudFirmHeader';
import { installInstantReads } from './instantReads';
import { useIsMobile } from '../mobile/useIsMobile';
import { Loading } from '../components/common/States';
import { CloudLoginPage } from '../pages/CloudLoginPage';
import { CloudCompanySelect } from '../pages/CloudCompanySelect';
import { permissionsForNativeRole, legacyRoleForNativeRole, permissionsForLegacyRole } from './cloudPermissions';
import type { AppUser } from '../types/iam';
import type { Company } from '../types';

const MobileApp = React.lazy(() => import('../mobile/MobileApp'));
const DesktopApp = React.lazy(() => import('./DesktopApp'));

installCloudFirmHeader();
installInstantReads({ owner: () => useCloudAuth.getState().user?.email, firm: () => useApp.getState().firm });

const LAST_COMPANY_KEY = 'avatar.cloud.lastCompanyByUser';
function readLastCompany(email: string | undefined): string | null {
  if (!email) return null;
  try { return (JSON.parse(localStorage.getItem(LAST_COMPANY_KEY) || '{}') as Record<string, string>)[email.toLowerCase()] || null; }
  catch { return null; }
}
function rememberCompany(email: string | undefined, companyId: string | null | undefined) {
  if (!email || !companyId) return;
  try {
    const all = JSON.parse(localStorage.getItem(LAST_COMPANY_KEY) || '{}') as Record<string, string>;
    all[email.toLowerCase()] = companyId;
    localStorage.setItem(LAST_COMPANY_KEY, JSON.stringify(all));
  } catch {  }
}

function companiesFor(ids: string[], names: Record<string, string> = {}, newerBooks: Record<string, string> = {}): Company[] {
  return ids.map((key) => ({ key, name: key === '__combined__' ? 'Combined' : names[key] || key, oldBooks: !!newerBooks[key], dbPath: '', sizeBytes: 0, mtime: 0 }));
}

function numericIdFromUuid(uuid: string): number {
  let h = 0;
  for (let i = 0; i < uuid.length; i++) h = (h * 31 + uuid.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export default function CloudApp() {
  const phase = useCloudAuth((s) => s.phase);
  const enrichedUser = useCloudAuth((s) => s.enrichedUser);
  const availableCompanyIds = useCloudAuth((s) => s.availableCompanyIds);
  const activeCompanyId = useCloudAuth((s) => s.activeCompanyId);
  const cloudLogout = useCloudAuth((s) => s.logout);
  const restoreSession = useCloudAuth((s) => s.restoreSession);
  const selectCompany = useCloudAuth((s) => s.selectCompany);

  const { setCompanies, setFirm, theme, firm } = useApp();
  const { user, hydrateFromCloud } = useAuth();
  const isMobile = useIsMobile();
  const location = useLocation();
  const [companyConfirmed, setCompanyConfirmed] = useState(false);
  const [reopenTried, setReopenTried] = useState(false);
  const [reopening, setReopening] = useState<string | null>(null);

  useEffect(() => { document.documentElement.classList.toggle('dark', theme === 'dark'); }, []); // eslint-disable-line
  useEffect(() => { restoreSession(); }, []); // eslint-disable-line
  useEffect(() => { if (phase !== 'authenticated') { setCompanyConfirmed(false); setReopenTried(false); } }, [phase]);

  const combinedEligible = !!enrichedUser?.legacy?.combinedEligible;
  const multiCompany = availableCompanyIds.length > 1;

  useEffect(() => {
    if (phase !== 'authenticated' || !multiCompany || companyConfirmed || reopenTried || !enrichedUser) return;
    setReopenTried(true);
    const last = readLastCompany(enrichedUser.email);
    const allowed = !!last && (availableCompanyIds.includes(last) || (last === '__combined__' && combinedEligible));
    if (!allowed) return;
    setReopening(last);
    void selectCompany(last!).then((ok) => { if (ok) setCompanyConfirmed(true); }).finally(() => setReopening(null));
  }, [phase, multiCompany, companyConfirmed, reopenTried, enrichedUser, availableCompanyIds, combinedEligible, selectCompany]);
  useEffect(() => {
    if (phase === 'authenticated' && companyConfirmed && firm) rememberCompany(enrichedUser?.email, firm);
  }, [phase, companyConfirmed, firm, enrichedUser?.email]);

  useEffect(() => {
    if (phase !== 'authenticated' || !enrichedUser || !activeCompanyId) return;
    if (multiCompany && !companyConfirmed) return;
    const staff = enrichedUser.legacy;
    const legacyRole = staff?.legacyRole || legacyRoleForNativeRole(enrichedUser.role);
    const permissions = staff?.legacyRole
      ? permissionsForLegacyRole(staff.legacyRole, staff.capabilities as any)
      : permissionsForNativeRole(enrichedUser.role);
    const appUser: AppUser = {
      id: staff?.legacyId || numericIdFromUuid(enrichedUser.id),
      name: staff?.legacyName || enrichedUser.name || enrichedUser.email,
      email: enrichedUser.email,
      mobile: '',
      username: enrichedUser.email,
      role: legacyRole,
      active: enrichedUser.status === 'active',
      seniorSalesmanId: null,
      firmAccess: (() => {
        const own = staff?.firmAccess || [activeCompanyId];
        return [...new Set([...own, ...own.map((id) => staff?.newerBooks?.[id]).filter((id): id is string => !!id)])];
      })(),
      createdAt: enrichedUser.createdAt,
      updatedAt: enrichedUser.createdAt,
      lastLoginAt: enrichedUser.lastLoginAt,
    };
    hydrateFromCloud(appUser, permissions, cloudLogout, combinedEligible);
    iamRepo.pageAccess()
      .then((rows) => setPageAccessOverrides(Object.fromEntries((rows || []).map((row: any) => [row.role, row.paths || {}]))))
      .catch(() => setPageAccessOverrides({}));
    const ids = combinedEligible ? [...availableCompanyIds, '__combined__'] : availableCompanyIds;
    setCompanies(companiesFor(ids, enrichedUser?.legacy?.companyNames, enrichedUser?.legacy?.newerBooks), 'cloud', true);
    setFirm(activeCompanyId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, enrichedUser, activeCompanyId, companyConfirmed]);

  if (phase !== 'authenticated') return <CloudLoginPage />;
  if (multiCompany && !companyConfirmed) {
    if (reopening || !reopenTried) {
      return <div className="grid h-screen place-items-center"><Loading label={reopening ? `Opening ${reopening === '__combined__' ? 'Combined' : reopening}…` : 'Opening your workspace…'} /></div>;
    }
    return <CloudCompanySelect onSelected={(companyId) => { rememberCompany(enrichedUser?.email, companyId); setCompanyConfirmed(true); }} />;
  }
  if (!user) {
    return <div className="grid h-screen place-items-center"><Loading label="Preparing workspace…" /></div>;
  }

  const mobileRoute = location.pathname === '/m' || location.pathname.startsWith('/m/');
  return (
    <React.Suspense fallback={<div className="grid h-screen place-items-center"><Loading label="Opening workspace…" /></div>}>
      {isMobile || mobileRoute ? <MobileApp /> : <DesktopApp />}
    </React.Suspense>
  );
}
