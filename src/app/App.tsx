import { loadCompany, loadPublicBrand, useCompany } from './company';
import React, { useEffect, useMemo, useState } from 'react';
import { lazyRetry } from './lazyRetry';
import { useLocation } from 'react-router-dom';
import { useApp } from './store';
import { useAuth } from './useAuth';
import { FirstPasswordPage } from '../pages/FirstPasswordPage';
import { useIsMobile } from '../mobile/useIsMobile';
import { companyRepo } from '../data/repositories/companyRepo';
import { isMock } from '../config/dataSource';
import { Loading } from '../components/common/States';
import { SetupScreen } from '../pages/SetupScreen';
import { SetupWizardPage } from '../pages/setup/SetupWizardPage';
import { LoginPage } from '../pages/LoginPage';
import { useUiMode } from './uiMode';
import { UpdateBanner } from '../pwa/UpdateBanner';
import { systemRepo } from '../data/repositories/systemRepo';
import { wireOnlineStatus } from './useOnlineStatus';
import { isCloudNative } from './cloudCapability';
import { installFirmScopeSync } from './firmScopeSync';
import { allFirmsScope } from './firmScope';
import { syncBadge, type SyncCompanyRow } from './syncAge';

/** Pages the owner needs to set the app up. They open before the first books are here. */
const WITHOUT_BOOKS = /^\/(settings|company-settings|users|team|user-management|avatar-sync|health|usage-budget|whatsapp-connect|online-payments|ai-settings|audit-logs|device-management)\/?$/;

const MobileApp = lazyRetry(() => import('../mobile/MobileApp'));
const DesktopApp = lazyRetry(() => import('./DesktopApp'));
const BrandApp = lazyRetry(() => import('../brand/BrandApp'));
const CloudApp = lazyRetry(() => import('./CloudApp'));
const AccountConfirmationPortalPage = lazyRetry(() => import('../pages/accountConfirmation/AccountConfirmationPortalPage').then((m) => ({ default: m.AccountConfirmationPortalPage })));
const RetailerApp = lazyRetry(() => import('../retailer/RetailerApp'));
const ShopPolicyPage = lazyRetry(() => import('../pages/ShopPolicyPage'));
const StartPage = lazyRetry(() => import('../pages/StartPage'));
const ServiceApp = lazyRetry(() => import('../service/ServiceApp'));
const ReplacementApp = lazyRetry(() => import('../replacement/ReplacementApp'));
const OrderLinkPage = lazyRetry(() => import('../pages/orderLink/OrderLinkPage').then((m) => ({ default: m.OrderLinkPage })));


export default function App() {
  const { companies, setCompanies, setUseSample, theme, refreshTick } = useApp();
  const { user, booting: authBooting, boot: bootAuth, mustChangePassword } = useAuth();
  const initUiMode = useUiMode((s) => s.init);
  const isMobile = useIsMobile();
  const location = useLocation();
  const [booting, setBooting] = useState(true);
  const [needSetup, setNeedSetup] = useState(false);
  const [cloudMode, setCloudMode] = useState<'checking' | 'cloud' | 'legacy'>('checking');
  useEffect(() => { isCloudNative().then((v) => setCloudMode(v ? 'cloud' : 'legacy')); }, []);
  const [wizardChecked, setWizardChecked] = useState(false);
  const [showWizard, setShowWizard] = useState(false);
  useEffect(() => {
    if (cloudMode !== 'legacy') return; 
    if (!user) { setWizardChecked(false); return; }
    if (user.role !== 'Admin') { setWizardChecked(true); setShowWizard(false); return; }
    systemRepo.setupStatus()
      .then((r) => { setShowWizard(!r.completed); setWizardChecked(true); })
      .catch(() => { setWizardChecked(true); setShowWizard(false); }); 
  }, [user, cloudMode]);

  useEffect(() => { document.documentElement.classList.toggle('dark', theme === 'dark'); }, []); // eslint-disable-line
  useEffect(() => { if (cloudMode === 'legacy') bootAuth(); }, [cloudMode]); // eslint-disable-line
  useEffect(() => { wireOnlineStatus(); }, []);
  useEffect(() => { void loadPublicBrand(); }, []);
  useCompany((s) => s.profile); // new names, words or menus redraw the whole app
  useEffect(() => { if (user && cloudMode === 'legacy' && !mustChangePassword && user.role !== 'Company Salesman') void loadCompany(); }, [user?.id, cloudMode, refreshTick, mustChangePassword]); // eslint-disable-line
  useEffect(() => installFirmScopeSync(), []);
  const companySalesman = user?.role === 'Company Salesman'; 
  useEffect(() => { if (user && !companySalesman) initUiMode(user.role); }, [user]); // eslint-disable-line

  const useSample = useApp((s) => s.useSample);
  const leaveSample = () => { void companyRepo.sample(false).then(() => window.location.reload()).catch((e) => window.alert(e.message)); };
  const boot = () => {
    if (cloudMode !== 'legacy' || !user || mustChangePassword || user.role === 'Company Salesman') return; // the company list needs a login
    setBooting(true);
    companyRepo.list()
      .then((res) => {
        const sample = isMock();
        if (!sample && (!res.ok || res.companies.length === 0)) {
          setNeedSetup(true); setBooting(false); return;
        }
        setUseSample(!!res.sampleBooks);
        setCompanies(res.companies, res.dataPath || '', !sample);
        setNeedSetup(false);
        setBooting(false);
      })
      .catch(() => {
        if (companies.length > 0) {
          setNeedSetup(false);
          setBooting(false);
          return;
        }
        setNeedSetup(true);
        setBooting(false);
      });
  };

  useEffect(boot, [refreshTick, cloudMode, user?.id, mustChangePassword]); // eslint-disable-line

  const selectedFirm = useApp((s) => s.firm);
  const combinedEligible = useAuth((s) => s.combinedEligible);
  const syncScope = cloudMode === 'legacy' && user && !companySalesman && companies.length > 0 ? allFirmsScope() : '';
  const [syncRows, setSyncRows] = useState<SyncCompanyRow[] | null>(null);
  const [syncLimited, setSyncLimited] = useState(false);
  useEffect(() => {
    if (!syncScope) return undefined;
    if (/^\/(r|s|rep|confirm-account|privacy|delete-account|start)(\/|$)/.test(window.location.pathname)) return undefined;
    let live = true;
    companyRepo.dataQualitySummary(syncScope)
      .then((dq) => { if (live) { setSyncRows(dq?.companies || []); setSyncLimited(!!dq?.limited); } })
      .catch(() => {});
    return () => { live = false; };
  }, [syncScope, combinedEligible, refreshTick]);
  const meta = useMemo(() => {
    const badge = syncBadge(syncRows, selectedFirm);
    return syncLimited ? { ...badge, verdict: undefined } : badge;
  }, [syncRows, selectedFirm, syncLimited]);

  let content: React.ReactNode;
  const policyPage = /^\/(privacy|delete-account)\/?$/.exec(location.pathname)?.[1] as 'privacy' | 'delete-account' | undefined;
  if (/^\/start\/?$/.test(location.pathname)) {
    content = (
      <React.Suspense fallback={<div className="h-screen bg-[#f3f4f8]" />}>
        <StartPage />
      </React.Suspense>
    );
  } else if (policyPage) {
    content = (
      <React.Suspense fallback={<div className="grid h-screen place-items-center"><Loading /></div>}>
        <ShopPolicyPage page={policyPage} />
      </React.Suspense>
    );
  } else if (location.pathname.startsWith('/confirm-account')) {
    content = (
      <React.Suspense fallback={<div className="grid h-screen place-items-center"><Loading /></div>}>
        <AccountConfirmationPortalPage />
      </React.Suspense>
    );
  } else if (location.pathname === '/r' || location.pathname.startsWith('/r/')) {
    content = (
      <React.Suspense fallback={<div className="grid h-screen place-items-center"><Loading /></div>}>
        <RetailerApp />
      </React.Suspense>
    );
  } else if (location.pathname === '/s' || location.pathname.startsWith('/s/')) {
    content = (
      <React.Suspense fallback={<div className="grid h-screen place-items-center"><Loading /></div>}>
        <ServiceApp />
      </React.Suspense>
    );
  } else if (location.pathname === '/rep' || location.pathname.startsWith('/rep/')) {
    content = (
      <React.Suspense fallback={<div className="grid h-screen place-items-center"><Loading /></div>}>
        <ReplacementApp />
      </React.Suspense>
    );
  } else if (location.pathname.startsWith('/o/')) {
    content = (
      <React.Suspense fallback={<div className="grid h-screen place-items-center"><Loading /></div>}>
        <OrderLinkPage />
      </React.Suspense>
    );
  } else if (cloudMode === 'checking') {
    content = <div className="grid h-screen place-items-center"><Loading label="Checking session…" /></div>;
  } else if (cloudMode === 'cloud') {
    content = (
      <React.Suspense fallback={<div className="grid h-screen place-items-center"><Loading label="Checking session…" /></div>}>
        <CloudApp />
      </React.Suspense>
    );
  } else if (authBooting) {
    content = <div className="grid h-screen place-items-center"><Loading label="Checking session…" /></div>;
  } else if (!user) {
    content = <LoginPage />;
  } else if (mustChangePassword) {
    content = <FirstPasswordPage />;
  } else if (companySalesman) {
    content = (
      <React.Suspense fallback={<div className="grid h-screen place-items-center"><Loading label="Opening…" /></div>}>
        <BrandApp />
      </React.Suspense>
    );
  } else if (!wizardChecked) {
    content = <div className="grid h-screen place-items-center"><Loading label="Checking setup…" /></div>;
  } else if (showWizard) {
    content = <SetupWizardPage onDone={() => setShowWizard(false)} />;
  } else if (booting) {
    content = <div className="grid h-screen place-items-center"><Loading label="Connecting to local data…" /></div>;
  } else if (needSetup && user.role !== 'Admin') {
    content = (
      <div className="grid min-h-screen place-items-center bg-[var(--bg)] p-6">
        <div className="card w-full max-w-sm space-y-4 p-8">
          <h1 className="text-lg font-bold text-[var(--text)]">Your login is not ready</h1>
          <p className="text-sm text-[var(--text-3)]">No company opens for you yet. Ask the owner to tick your company, then try again.</p>
          <div className="flex gap-2">
            <button className="btn-primary" onClick={boot}>Try again</button>
            <button className="btn-ghost" onClick={() => void useAuth.getState().logout()}>Sign out</button>
          </div>
        </div>
      </div>
    );
  } else if (needSetup && WITHOUT_BOOKS.test(location.pathname)) {
    content = (
      <React.Suspense fallback={<div className="grid h-screen place-items-center"><Loading label="Opening…" /></div>}>
        <DesktopApp lastSync={null} />
      </React.Suspense>
    );
  } else if (needSetup) {
    content = <SetupScreen onRetry={boot} />;
  } else {
    const mobileRoute = location.pathname === '/m' || location.pathname.startsWith('/m/');
    content = (
      <React.Suspense fallback={<div className="grid h-screen place-items-center"><Loading label="Opening workspace…" /></div>}>
        {isMobile || mobileRoute
          ? <MobileApp />
          : <DesktopApp lastSync={meta.lastSync} verdict={meta.verdict} />}
      </React.Suspense>
    );
  }

  return (
    <>
      {content}
      {useSample && user && (
        <div className="fixed bottom-20 left-3 z-50 flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs shadow-lg md:bottom-3">
          <span>Made-up sample, not your books</span>
          {user.role === 'Admin' && <button className="font-semibold text-[var(--accent-text)]" onClick={leaveSample}>Leave sample</button>}
        </div>
      )}
      <UpdateBanner />
    </>
  );
}
