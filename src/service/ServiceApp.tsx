import React, { useEffect, useState } from 'react';
import { brandText, useCompany, useWord } from '../app/company';
import { Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { IconHome, IconTask, IconBox, IconUsers, IconMenu, IconWallet, IconRefresh } from '../components/ui/Icons';
import { fetchState, getSession, needsNewCode, signIn, signOut, SignedOut, Offline, type ServiceState } from './api';
import { ServiceProvider, savedState, useService } from './store';
import { Button, Field, Input, Note, Toasts, ago } from './kit';
import { countComplaintStages } from '../utils/complaintStage';
import { OfficeHome, CentreJobs, ComplaintsTab, ComplaintPage, NewComplaintPage } from './complaints';
import { StockTab, CentreSparesTab } from './stock';
import { CentresTab, CentrePage, CentreAccountTab } from './centres';
import { MoreTab, ProductsPage, SparesPage, TagsPage, WarrantyPage, ReportsPage, HistoryPage } from './more';
import './theme.css';

export default function ServiceApp() {
  const [state, setState] = useState<ServiceState | null>(null);
  const [phase, setPhase] = useState<'loading' | 'signin' | 'ready'>(getSession() ? 'loading' : 'signin');
  const [why, setWhy] = useState('');

  useEffect(() => { document.body.classList.add('s-app'); return () => document.body.classList.remove('s-app'); }, []);
  useEffect(() => {
    const prev = document.title;
    document.title = brandText('Avatar Service');
    return () => { document.title = prev; };
  }, []);

  useEffect(() => {
    if (phase !== 'loading') return;
    fetchState().then((s) => { setState(s); setPhase('ready'); }).catch((e) => {
      if (e instanceof SignedOut) { setWhy(e.message); setPhase('signin'); return; }
      const saved = savedState();
      if (saved) { setState(saved); setPhase('ready'); return; }
      setWhy(e instanceof Offline ? 'No internet. Connect once to open the app.' : (e as Error).message);
      setPhase('signin');
    });
  }, [phase]);

  if (phase === 'loading') return <Splash />;
  if (phase === 'signin' || !state) return <SignIn why={why} onDone={() => { setWhy(''); setPhase('loading'); }} />;
  return (
    <ServiceProvider initial={state} onSignedOut={(m) => { setWhy(m); setState(null); setPhase('signin'); }}>
      <Shell onSignOut={async () => { await signOut(); setState(null); setPhase('signin'); }} />
    </ServiceProvider>
  );
}

function Splash() {
  return (
    <div className="s-band grid min-h-[100dvh] place-items-center">
      <div className="relative z-[1] text-center">
        <Mark size={56} />
        <div className="s-h mt-3 text-[22px]">Avatar Service</div>
        <div className="mt-1 text-[14px] opacity-80">Opening…</div>
      </div>
    </div>
  );
}

function Mark({ size = 40 }: { size?: number }) {
  const logo = useCompany((s) => s.profile.app.logo);
  if (logo) return <img src={logo} alt="" className="inline-block rounded-[14px] bg-white object-contain p-1" style={{ width: size, height: size }} />;
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden className="inline-block">
      <rect width="48" height="48" rx="14" fill="rgba(255,255,255,.16)" />
      <path d="M30.5 11.5a7.5 7.5 0 0 0-9.7 9.3L11.6 30a3.2 3.2 0 0 0 4.5 4.5l9.2-9.2a7.5 7.5 0 0 0 9.3-9.7l-4.3 4.3-3.6-.6-.6-3.6z" fill="#fff" />
      <path d="M26 35.5l3.6 3.6 7.4-7.4" stroke="#f2c94c" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </svg>
  );
}

function SignIn({ why, onDone }: { why: string; onDone: () => void }) {
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const word = useWord();
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!login.trim() || !password) { setError('Type your login and password.'); return; }
    setBusy(true); setError('');
    try { await signIn(login, password); onDone(); } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="min-h-[100dvh] bg-[var(--bg)]">
      <div className="s-band px-6 pb-14 pt-[max(env(safe-area-inset-top),48px)]">
        <div className="relative z-[1] mx-auto max-w-[420px]">
          <Mark size={52} />
          <h1 className="s-h mt-4 text-[28px] leading-tight">Avatar Service</h1>
          <p className="mt-1.5 text-[15px] opacity-85">Complaints, spares and accounts for the office and every {word('service centre')}.</p>
        </div>
      </div>
      <form onSubmit={submit} className="relative z-[2] mx-auto -mt-8 max-w-[420px] px-4">
        <div className="s-card p-5">
          {why && <div className="mb-4"><Note tone="warn">{why}</Note></div>}
          <Field label="Login"><Input autoComplete="username" autoCapitalize="none" value={login} onChange={(e) => setLogin(e.target.value)} placeholder="e.g. centre01" /></Field>
          <Field label="Password"><Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          {error && <div className="mb-3"><Note tone="bad">{error}</Note></div>}
          <Button type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</Button>
        </div>
        <p className="mt-4 px-2 text-center text-[13px] text-[var(--text-3)]">Use the login the office gave you. Forgot it? Ask the office to set a new password.</p>
      </form>
    </div>
  );
}

interface Tab { to: string; label: string; icon: typeof IconHome; end?: boolean; badge?: number }

function Shell({ onSignOut }: { onSignOut: () => void }) {
  const svc = useService();
  const { office, data, myCentre, me } = svc;
  const loc = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);

  const tabs: Tab[] = office
    ? [
      { to: '/s', label: 'Home', icon: IconHome, end: true },
      { to: '/s/complaints', label: 'Find', icon: IconTask, badge: data.complaints.filter((c) => c.status === 'Registered').length },
      { to: '/s/centres', label: 'Centres', icon: IconUsers },
      { to: '/s/more', label: 'More', icon: IconMenu },
    ]
    : [
      { to: '/s', label: 'Jobs', icon: IconTask, end: true, badge: data.complaints.filter((c) => c.assignedServiceCentreId === myCentre && c.status === 'Assigned').length },
      { to: '/s/spares', label: 'Spares', icon: IconBox, badge: data.stockShipments.filter((s) => s.receiverServiceCentreId === myCentre && s.status === 'SENT').length + data.spareRequests.filter((r) => r.serviceCentreId === myCentre && r.status === 'DISPATCHED').length },
      { to: '/s/account', label: 'Account', icon: IconWallet },
      { to: '/s/more', label: 'More', icon: IconMenu },
    ];

  if (!me) return null;
  const jobCounts = countComplaintStages((office ? data.complaints : data.complaints.filter((c) => c.assignedServiceCentreId === myCentre)).map((c) => c.status));
  return (
    <div className="min-h-[100dvh] bg-[var(--bg)] pb-[calc(env(safe-area-inset-bottom)+76px)]">
      <SyncBar />
      <div className="s-frame">
        <Routes>
          <Route path="/s" element={office ? <OfficeHome /> : <CentreJobs />} />
          <Route path="/s/complaints" element={office ? <ComplaintsTab /> : <Navigate to="/s" replace />} />
          <Route path="/s/c/:id" element={<ComplaintPage />} />
          <Route path="/s/new" element={<NewComplaintPage />} />
          <Route path="/s/stock" element={office ? <StockTab /> : <Navigate to="/s/spares" replace />} />
          <Route path="/s/spares" element={office ? <Navigate to="/s/stock" replace /> : <CentreSparesTab />} />
          <Route path="/s/centres" element={office ? <CentresTab /> : <Navigate to="/s" replace />} />
          <Route path="/s/centre/:id" element={office ? <CentrePage /> : <Navigate to="/s/account" replace />} />
          <Route path="/s/account" element={office ? <Navigate to="/s/centres" replace /> : <CentreAccountTab />} />
          <Route path="/s/more" element={<MoreTab onSignOut={onSignOut} jobCounts={jobCounts} />} />
          <Route path="/s/more/products" element={<ProductsPage />} />
          <Route path="/s/more/spares" element={<SparesPage />} />
          <Route path="/s/more/tags" element={<TagsPage />} />
          <Route path="/s/more/warranty" element={<WarrantyPage />} />
          <Route path="/s/more/reports" element={<ReportsPage />} />
          <Route path="/s/more/history" element={<HistoryPage />} />
          <Route path="/s/*" element={<Navigate to="/s" replace />} />
        </Routes>
      </div>
      <nav className="s-tabs" aria-label="Sections">
        <div className="grid" style={{ gridTemplateColumns: `repeat(${tabs.length}, 1fr)` }}>
          {tabs.map((t) => (
            <NavLink key={t.to} to={t.to} end={t.end} className={({ isActive }) => `s-tab ${isActive || (t.to !== '/s' && loc.pathname.startsWith(t.to)) ? 'on' : ''}`}>
              <t.icon width={22} height={22} />
              <span>{t.label}</span>
              {!!t.badge && <span className="s-badge s-num">{t.badge > 99 ? '99+' : t.badge}</span>}
            </NavLink>
          ))}
        </div>
      </nav>
      <Toasts />
    </div>
  );
}

function SyncBar() {
  const { waiting, refused, photosWaiting, photosRefused, forgetPhoto, look, stale, savedAt, retry, forget, loading, reload } = useService();
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  if (!waiting.length && !refused.length && !photosWaiting && !photosRefused.length && !stale) return null;
  const head = refused.length
    ? `${refused.length} change${refused.length === 1 ? ' was' : 's were'} not accepted and undone here`
    : photosRefused.length
      ? `${photosRefused.length} photo${photosRefused.length === 1 ? ' was' : 's were'} not accepted`
    : waiting.length
      ? `${waiting.length} change${waiting.length === 1 ? '' : 's'} waiting to send. Saved here, goes when online.`
      : photosWaiting ? `${photosWaiting} photo${photosWaiting === 1 ? '' : 's'} waiting to send. Saved here, goes when online.`
      : `No internet. Showing the list from ${ago(savedAt)}.`;
  return (
    <div className="sticky top-0 z-20 border-b border-[var(--border)] bg-[var(--warn-bg)] px-4 py-2 text-[13.5px] text-[var(--warn)]">
      <div className="s-frame flex items-center gap-2">
        <div className="min-w-0 flex-1 font-medium">{head}</div>
        {(refused.length > 0 || photosRefused.length > 0 || waiting.length > 0) && <button type="button" onClick={() => setOpen(!open)} className="min-h-[36px] shrink-0 px-2 font-semibold underline">{open ? 'Hide' : refused.length || photosRefused.length ?'See why' : 'See them'}</button>}
        <button type="button" onClick={() => (waiting.length || refused.length || photosWaiting || photosRefused.length ? retry() : reload())} aria-label="Try again" className="grid h-9 w-9 place-items-center rounded-full">
          <IconRefresh width={18} height={18} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>
      {open && (
        <div className="s-frame mt-2 space-y-2 pb-1">
          {refused.map((c) => (
            <div key={c.idempotencyKey} className="rounded-[10px] bg-[var(--surface)] p-3 text-[var(--text-2)]">
              <div className="font-semibold text-[var(--text)]">{c.label}</div>
              <div className="mt-0.5">{c.error}</div>
              <div className="mt-0.5 text-[12.5px] text-[var(--text-3)]">Not done. The screen shows it as it was before.</div>
              <div className="mt-1 flex flex-wrap gap-x-5">
                {needsNewCode(c) && look.complaint.has(Number(c.payload.localId)) && <button type="button" onClick={() => { setOpen(false); nav(`/s/c/${c.payload.localId}`); }} className="min-h-[34px] font-semibold text-[var(--accent-text)]">Open the job and type the code again</button>}
                <button type="button" onClick={() => forget(c.idempotencyKey)} className="min-h-[34px] font-semibold text-[var(--bad)]">Remove this change</button>
              </div>
            </div>
          ))}
          {photosRefused.map((p) => (
            <div key={p.id} className="rounded-[10px] bg-[var(--surface)] p-3 text-[var(--text-2)]">
              <div className="font-semibold text-[var(--text)]">Photo{look.complaint.has(p.complaintId) ? ` for ${look.complaint.get(p.complaintId)?.complaintNumber}` : ' for a job that is no longer in your list'}, taken {ago(p.at)}</div>
              <div className="mt-0.5">{p.error}</div>
              <button type="button" onClick={() => forgetPhoto(p.id)} className="mt-1 min-h-[34px] font-semibold text-[var(--bad)]">Remove this photo</button>
            </div>
          ))}
          {waiting.map((c) => (
            <div key={c.idempotencyKey} className="flex items-center gap-2 rounded-[10px] bg-[var(--surface)] px-3 py-2 text-[var(--text-2)]">
              <div className="min-w-0 flex-1 font-semibold text-[var(--text)]">{c.label}</div>
              <div className="shrink-0 text-[12.5px] text-[var(--text-3)]">waiting · {ago(c.createdAt)}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export { Mark };
