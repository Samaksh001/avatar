import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { retailerIdFor } from '../retailerId';
import { useApp } from '../../app/store';
import { useAuth } from '../../app/useAuth';
import { useAsync } from '../../app/useAsync';
import { fieldForceRepo } from '../../data/repositories/fieldForceRepo';
import DayWise from '../../pages/fieldForce/DayWise';
import { AUTO_RETRY_LIMIT, submitWrite, useOutbox } from '../offline/outbox';
import { visitRunning } from '../../../server/lib/visitRunning.mjs';
import { fromServer, rowRunning, visitStillSending, type ActiveVisitDraft } from '../visitInProgress';
import { useRetailerSearch, useSearch } from '../useSearch';
import { holdTaps, useSettles } from '../tapGuard';
import { capturePhoto } from '../photo';
import { useRegisterRefresh } from '../usePullToRefresh';
import { haptic, hapticConfirm } from '../haptics';
import { currentFix, openLocationSettings, startGps, useGps, useGpsStore, type GpsStatus } from '../gps';
import { displayDate, inr } from '../../utils/format';
import { visitOrderWord } from '../../utils/visitOrder';
import { indiaIsoDate, indiaYmd } from '../../utils/indiaDate';
import type { TodayShopRow, VisitRow } from '../../types/fieldForce';
import {
  FilterChips, MCard, ListRow, BigButton, Field, MInput, MTextarea, BottomSheet, Pill, Skeleton, EmptyState, InlineError,
  FirmWriteNotice,
} from '../ui';

type GpsFix = { lat: number; lng: number; accuracy: number | null };
const getGps = (waitMs = 5000): Promise<GpsFix | null> => currentFix(waitMs);

const indiaTime = (at: string | number | Date) => new Date(at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });

function LocationPanel({ status, accuracy, onRetry }: { status: GpsStatus; accuracy: number | null | undefined; onRetry: () => void }) {
  const [help, setHelp] = useState(false);
  if (status === 'off' || status === 'denied' || status === 'unsupported') {
    const text = status === 'off' ? 'Location is switched off on this phone. Turn it on to carry on.'
      : status === 'denied' ? 'This app is not allowed to use your location. Allow it to carry on.'
      : 'This phone cannot share its location.';
    return (
      <div role="alert" className="space-y-2 rounded-[var(--r-lg)] border border-[var(--bad-line)] bg-[var(--bad-bg)] p-3">
        <div className="text-[14px] font-semibold text-[var(--bad)]">{text}</div>
        {status !== 'unsupported' && (
          <div className="grid grid-cols-2 gap-2">
            <BigButton onClick={() => { if (!openLocationSettings()) setHelp(true); }}>Turn on location</BigButton>
            <BigButton tone="ghost" onClick={onRetry}>Try again</BigButton>
          </div>
        )}
        {help && (
          <div className="text-[13px] text-[var(--text-2)]">
            {status === 'off'
              ? 'Swipe down from the top of the screen, tap Location so it lights up, then come back here and tap Try again.'
              : 'Open the phone Settings > Apps > this app (or Chrome) > Permissions > Location, choose Allow, then come back and tap Try again.'}
          </div>
        )}
      </div>
    );
  }
  const dot = status === 'ok' ? 'bg-[var(--ok)]' : 'bg-[var(--warn)] animate-pulse';
  const text = status === 'ok' ? `Location found${accuracy != null ? ` · within ${Math.round(accuracy)} m` : ''}`
    : status === 'slow' ? 'Still finding your location. Near a window or outside it comes faster.'
    : 'Finding your location…';
  return (
    <div className="flex min-h-10 items-center justify-center gap-2 text-[12.5px] text-[var(--text-3)]">
      <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${dot}`} />{text}
    </div>
  );
}

const activeVisitKey = (userId?: number) => `avatar-mobile-active-visit-v1:${userId ?? 'anonymous'}`;
const notEndedKey = (userId?: number) => `avatar-mobile-not-ended-visit-v1:${userId ?? 'anonymous'}`;
function readSavedVisit(key: string): ActiveVisitDraft | null {
  try { const raw = localStorage.getItem(key); return raw ? (JSON.parse(raw) as ActiveVisitDraft) : null; } catch { return null; }
}


interface PickedShop { firm: string; ledgerName: string; mine: boolean | null; underSalesman?: string | null }
const sameShop = (a: PickedShop | null, b: PickedShop | null) => !!a && !!b && a.firm === b.firm && a.ledgerName === b.ledgerName && a.mine === b.mine;

interface VisitStep { end?: boolean; find?: boolean; shop?: PickedShop | null; pushed?: boolean }

export default function Visits() {
  const [sp] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const urlTab = sp.get('tab');
  const role = useAuth((s) => s.user?.role);
  const seesTeam = role === 'Admin' || role === 'Senior Salesman';
  const [tab, setTab] = useState<'days' | 'attendance' | 'visit'>(urlTab === 'visit' || urlTab === 'attendance' ? urlTab : role === 'Admin' || (urlTab === 'days' && seesTeam) ? 'days' : 'attendance');
  function showTab(next: 'days' | 'attendance' | 'visit') {
    setTab(next);
    const q = new URLSearchParams(location.search);
    q.set('tab', next);
    navigate({ pathname: location.pathname, search: `?${q}` }, { replace: true, state: location.state });
  }
  useEffect(() => {
    if (urlTab === 'visit' || urlTab === 'attendance' || (urlTab === 'days' && seesTeam)) setTab(urlTab);
    else showTab(tab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlTab]);
  return (
    <div className="space-y-3">
      <FilterChips options={[...(seesTeam ? [{ key: 'days' as const, label: 'Date wise' }] : []), { key: 'attendance' as const, label: role === 'Admin' ? 'My check-in' : 'Attendance' }, { key: 'visit' as const, label: 'Visit' }]} value={tab} onChange={showTab} />
      {tab === 'days' ? <DayWise phone /> : tab === 'attendance' ? <Attendance /> : <VisitFlow />}
    </div>
  );
}

function Attendance() {
  const { firm } = useApp();
  const { user } = useAuth();
  const { data, loading, error, reload } = useAsync(() => fieldForceRepo.attendanceToday(), []);
  const online = useOutbox((s) => s.online);
  const outboxItems = useOutbox((s) => s.items);
  const queuedAttendance = useMemo(
    () => outboxItems.filter((item) => item.ownerUserId === user?.id && item.entityType.startsWith('attendance_')
      && (item.status === 'pending' || item.status === 'syncing'
        || (item.status === 'synced' && item.result?.ok !== false && !!item.syncedAt && Date.now() - Date.parse(item.syncedAt) < 120_000))),
    [outboxItems, user?.id],
  );
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState('');
  const [offerNoGps, setOfferNoGps] = useState(false);
  const [noGpsReason, setNoGpsReason] = useState('');
  const gps = useGps();
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => { const timer = window.setInterval(() => setClock(new Date()), 30_000); return () => window.clearInterval(timer); }, []);
  const [shopVisit, setShopVisit] = useState<ActiveVisitDraft | null>(null);
  const [askVisit, setAskVisit] = useState(false);
  const [endVisit, setEndVisit] = useState(false);
  const leaveVisit = useRef(false);
  const withoutGps = useRef(false);
  useRegisterRefresh(() => { reload(); startGps(); });

  const a = data?.attendance;
  const latestQueued = queuedAttendance[0];
  const optimisticCheckIn = latestQueued?.entityType === 'attendance_check_in';
  const optimisticCheckOut = latestQueued?.entityType === 'attendance_check_out';
  let checkedIn = !!a?.check_in_time && !a?.check_out_time;
  let done = !!a?.check_out_time;
  if (optimisticCheckIn) { checkedIn = true; done = false; }
  if (optimisticCheckOut) { checkedIn = false; done = true; }
  useSettles(checkedIn ? 'in' : done ? 'out' : 'not in');
  if (loading && !data && queuedAttendance.length === 0) return <Skeleton rows={3} />;
  const locationBlocked = gps.status === 'off' || gps.status === 'denied' || gps.status === 'unsupported';

  async function locationForTap(allowWithout: boolean): Promise<{ ok: boolean; fix: GpsFix | null }> {
    const fix = await getGps(6000);
    if (fix) return { ok: true, fix };
    const status = useGpsStore.getState().status;
    if (status === 'off' || status === 'denied' || status === 'unsupported') return { ok: allowWithout && locationBlocked, fix: null };
    if (allowWithout) return { ok: true, fix: null };
    setOfferNoGps(true);
    setMsg('Your location has not come in yet. Wait a moment and tap again, or go on without it (the office sees it flagged).');
    return { ok: false, fix: null };
  }

  const attendanceFirm = firm === '__combined__' ? null : firm;

  async function checkIn(allowWithout = false) {
    hapticConfirm();
    setBusy(true); setMsg('');
    const again = done;
    const place = await locationForTap(allowWithout);
    if (!place.ok) { setBusy(false); return; }
    setOfferNoGps(false);
    const gps = place.fix;
    const clientAt = new Date().toISOString();
    const reason = !gps && locationBlocked ? noGpsReason.trim() : '';
    const r = await submitWrite({ entityType: 'attendance_check_in', firm, label: again ? 'Attendance · Check in again' : 'Attendance · Check in', payload: { firm: attendanceFirm, lat: gps?.lat, lng: gps?.lng, note, clientAt, clientDate: indiaYmd(), noGpsReason: reason || undefined } });
    if (r.status === 'synced' || r.status === 'conflict') {
      if (r.result && r.result.ok === false) setMsg(r.result.error || 'Could not check in');
      else { setNote(''); setNoGpsReason(''); setMsg(reason ? 'Checked in without location. Your senior has been told why.' : again ? 'Checked in again.' : 'Checked in.'); }
      reload();
    } else if (r.queued) { setNote(''); setNoGpsReason(''); setMsg(online ? 'Checked in. Sending in the background.' : 'Checked in on this phone. It sends when you are back online.'); }
    else setMsg(r.error || 'Could not check in');
    setBusy(false);
  }
  /** The shop visit still running, from the phone and, when online, the server. */
  async function runningVisit(): Promise<ActiveVisitDraft | null> {
    if (!user?.id) return null;
    const saved = readSavedVisit(activeVisitKey(user.id));
    const here = saved && visitRunning({ startedAt: saved.startedAt }) ? saved : null;
    if (!online || visitStillSending(outboxItems, user.id, AUTO_RETRY_LIMIT)) return here;
    const res = await fieldForceRepo.openVisit().catch(() => null);
    if (!res) return here;
    const next = fromServer(here, false, res);
    return next.do === 'keep' ? here : next.visit;
  }
  async function askCheckOut(allowWithout = false) {
    withoutGps.current = allowWithout;
    if (!leaveVisit.current) {
      setBusy(true);
      const visit = await runningVisit();
      setBusy(false);
      if (visit) { hapticConfirm(); setShopVisit(visit); setAskVisit(true); return; }
    }
    await checkOut(allowWithout);
  }
  async function checkOut(allowWithout = false) {
    hapticConfirm();
    setBusy(true); setMsg('');
    const place = await locationForTap(allowWithout);
    if (!place.ok) { setBusy(false); return; }
    setOfferNoGps(false);
    const gps = place.fix;
    const clientAt = new Date().toISOString();
    const r = await submitWrite({ entityType: 'attendance_check_out', firm, label: 'Attendance · Check out', payload: { firm: attendanceFirm, lat: gps?.lat, lng: gps?.lng, clientAt, clientDate: indiaYmd() } });
    if (r.status === 'synced' || r.status === 'conflict') {
      if (r.result && r.result.ok === false) setMsg(r.result.error || 'Could not check out');
      else setMsg(leaveVisit.current && shopVisit ? `Checked out. The visit at ${shopVisit.retailer} is still running.` : 'Checked out. Tap Check in again if that was a mistake.');
      reload();
    } else if (r.queued) setMsg(online ? 'Checked out. Sending in the background.' : 'Checked out on this phone. It sends when you are back online.');
    else setMsg(r.error || 'Could not check out');
    leaveVisit.current = false;
    setBusy(false);
  }

  return (
    <div className="space-y-3">
      {error && <InlineError error={online ? error : 'Offline — showing saved attendance attempts.'} onRetry={online ? reload : undefined} />}
      <MCard className="p-4 text-center">
        <div className="text-[12px] text-[var(--text-3)]">Today</div>
        <div className={`mt-1 text-[22px] font-bold ${checkedIn ? 'text-[var(--ok)]' : done ? 'text-[var(--text-3)]' : 'text-[var(--warn)]'}`}>{checkedIn ? 'Checked In' : done ? 'Checked Out' : 'Not Checked In'}</div>
        <div className="mt-1 text-[13px] font-semibold text-[var(--text-3)]">{indiaTime(clock)}</div>
        {a?.check_in_time && <div className="mt-1 text-[12px] text-[var(--text-4)]">In: {indiaTime(a.check_in_time)}{a.resumed_at ? ` · back in ${indiaTime(a.resumed_at)}` : ''}{a.check_out_time ? ` · Out: ${indiaTime(a.check_out_time)}` : ''}</div>}
        {a?.total_minutes ? <div className="text-[12px] text-[var(--text-4)]">{Math.floor(a.total_minutes / 60)}h {a.total_minutes % 60}m logged</div> : null}
        {latestQueued && latestQueued.status !== 'synced' && <div className="mt-2"><Pill tone="amber">{online ? 'Sending…' : 'Waiting for network'}</Pill></div>}
      </MCard>
      {!checkedIn && <Field label="Note (optional)"><MInput value={note} onChange={(e) => setNote(e.target.value)} placeholder={done ? 'Why you are checking in again…' : 'Starting the route…'} /></Field>}
      {!checkedIn && !done && <BigButton onClick={() => void checkIn()} disabled={busy || locationBlocked}>{busy ? 'Checking in…' : 'Check in'}</BigButton>}
      {checkedIn && <BigButton tone="ghost" onClick={() => void askCheckOut()} disabled={busy || locationBlocked}>{busy ? 'Checking out…' : 'Check out for the day'}</BigButton>}
      {done && (
        <>
          <div className="text-center text-[12.5px] text-[var(--text-4)]">Checked out for the day. Checked out by mistake, or back to work?</div>
          <BigButton tone="ghost" onClick={() => void checkIn()} disabled={busy || locationBlocked}>{busy ? 'Checking in…' : 'Check in again'}</BigButton>
        </>
      )}
      { }
      {msg && <div className="text-center text-[12.5px] text-[var(--warn)]">{msg}</div>}
      <LocationPanel status={gps.status} accuracy={gps.fix?.accuracy} onRetry={() => { setMsg(''); startGps(); }} />
      {offerNoGps && !locationBlocked && (
        <button type="button" onClick={() => void (checkedIn ? askCheckOut(true) : checkIn(true))} disabled={busy}
          className="min-h-11 w-full text-center text-[13.5px] font-semibold text-[var(--accent-text)] disabled:opacity-40">
          {checkedIn ? 'Check out without location' : 'Check in without location'}
        </button>
      )}
      {locationBlocked && (
        <MCard className="space-y-2 p-3">
          {checkedIn ? (
            <>
              <div className="text-[13.5px] font-semibold">Location will not turn on?</div>
              <BigButton tone="ghost" onClick={() => void askCheckOut(true)} disabled={busy}>{busy ? 'Checking out…' : 'Check out without location'}</BigButton>
            </>
          ) : (
            <>
              <div className="text-[13.5px] font-semibold">Location will not turn on?</div>
              <div className="text-[12.5px] text-[var(--text-3)]">You can still check in. Write why. Your senior is told in the app.</div>
              <Field label="Why there is no location">
                <MInput value={noGpsReason} onChange={(e) => setNoGpsReason(e.target.value)} placeholder="GPS not working, phone settings locked…" />
              </Field>
              <BigButton tone="ghost" onClick={() => void checkIn(true)} disabled={busy || noGpsReason.trim().length < 3}>{busy ? 'Checking in…' : 'Check in without location'}</BigButton>
            </>
          )}
        </MCard>
      )}
      {!online && <div className="text-center text-[12px] text-[var(--text-4)]">Offline: it is saved on this phone and sends when the network is back.</div>}
      <BottomSheet open={askVisit} onClose={() => setAskVisit(false)} title="A shop visit is still running" footer={(
        <div className="space-y-2">
          <BigButton onClick={() => { setAskVisit(false); setEndVisit(true); }}>End the visit too</BigButton>
          <BigButton tone="ghost" onClick={() => { leaveVisit.current = true; setAskVisit(false); void checkOut(withoutGps.current); }}>Check out, leave the visit running</BigButton>
        </div>
      )}>
        <div className="text-[14px]">End the visit at <b>{shopVisit?.retailer}</b> too?{shopVisit ? ` It started at ${indiaTime(shopVisit.startedAt)}.` : ''}</div>
      </BottomSheet>
      {shopVisit && <EndVisitSheet open={endVisit} onClose={() => setEndVisit(false)} active={shopVisit} onDone={() => {
        try { if (user?.id) localStorage.removeItem(activeVisitKey(user.id)); } catch { /* private mode */ }
        setEndVisit(false); setShopVisit(null);
        void checkOut(withoutGps.current);
      }} />}
    </div>
  );
}

export const BOTTOM_BAND = 68;
const bandStyle = { height: `calc(${BOTTOM_BAND}px + env(safe-area-inset-bottom))`, paddingBottom: 'env(safe-area-inset-bottom)' };

function VisitFlow() {
  const { firm, setFirm, companies } = useApp();
  const { user } = useAuth();
  const online = useOutbox((s) => s.online);
  const gps = useGps();
  const navigate = useNavigate();
  const location = useLocation();
  const [sp] = useSearchParams();
  const visits = useAsync(() => fieldForceRepo.visits({ firm, month: indiaIsoDate().slice(0, 7) }), [firm]);
  const todayShops = useAsync(() => (online ? fieldForceRepo.todayShops(firm, 60) : Promise.resolve(null)), [firm, online]);
  const [allToday, setAllToday] = useState(false);
  const [active, setActive] = useState<ActiveVisitDraft | null>(null);
  const [notEnded, setNotEnded] = useState<ActiveVisitDraft | null>(null);
  const [starting, setStarting] = useState(false);
  const [endOpen, setEndOpen] = useState(false);
  const endAsked = useRef(!!(location.state as VisitStep | null)?.end);
  useEffect(() => { if (active && endAsked.current) { endAsked.current = false; setEndOpen(true); } }, [active]);
  const [endOldOpen, setEndOldOpen] = useState(false);
  const [outboxRead, setOutboxRead] = useState(() => useOutbox.persist.hasHydrated());
  useEffect(() => (outboxRead ? undefined : useOutbox.persist.onFinishHydration(() => setOutboxRead(true))), [outboxRead]);
  const visitSending = useOutbox((s) => visitStillSending(s.items, user?.id, AUTO_RETRY_LIMIT));
  const [msg, setMsg] = useState('');
  const [startNote, setStartNote] = useState('');
  const todayRef = useRef<HTMLDivElement>(null);
  const recentRef = useRef<HTMLDivElement>(null);
  const open360 = (shopFirm: string, name: string) => navigate(`/m/retailer/${encodeURIComponent(retailerIdFor(shopFirm, name))}`);
  useRegisterRefresh(() => { visits.reload(); todayShops.reload(); });

  const step = (location.state || {}) as VisitStep;
  const [arrivedFirm] = useState(sp.get('firm') || firm);
  const urlName = sp.get('retailer') || '';
  const urlFirm = sp.get('firm') || arrivedFirm;
  const stepShop = useMemo<PickedShop | null>(() => step.shop || (urlName ? { firm: urlFirm, ledgerName: urlName, mine: null } : null), [step.shop, urlName, urlFirm]);
  const [pending, setPending] = useState<PickedShop | null>(null);
  const picked = active ? null : pending || stepShop;
  const findOpen = !active && !!step.find && !pending;
  const tabOnly = { pathname: location.pathname, search: '?tab=visit' };
  useEffect(() => {
    if (!pending || step.find) return;
    if (sameShop(stepShop, pending)) { setPending(null); return; }
    navigate(tabOnly, { replace: true, state: { shop: pending, pushed: !!step.pushed } satisfies VisitStep });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, location, stepShop]);
  function openFind() {
    haptic();
    if (!picked) { const el = document.getElementById('m-scroll'); if (el) el.scrollTop = 0; }
    navigate({ pathname: location.pathname, search: location.search }, { state: { ...step, find: true } satisfies VisitStep });
  }
  const closeFind = () => navigate(-1);
  function closeShop() {
    startTurn.current += 1; 
    if (step.pushed) navigate(-1);
    else navigate(tabOnly, { replace: true, state: null });
  }

  useSettles([findOpen ? 'find' : '', picked ? `${picked.firm}|${picked.ledgerName}` : '', active ? `${active.firm}|${active.retailer}` : '', endOpen ? 'end' : ''].join('~'), { onMount: !!picked });
  const locationBlocked = gps.status === 'off' || gps.status === 'denied' || gps.status === 'unsupported';
  const behind = !!picked || findOpen;
  useSettles(`${locationBlocked}|${todayShops.error ? 'error' : ''}|${(todayShops.data?.rows || []).slice(0, allToday ? undefined : TODAY_ROWS).map((r) => r.ledgerName).join('|')}`, { from: todayRef, off: behind });
  useSettles((visits.data?.rows || []).slice(0, RECENT_ROWS).map((v) => v.id).join('|'), { from: recentRef, off: behind });

  function rememberActive(next: ActiveVisitDraft | null) {
    setActive(next);
    if (!user?.id) return;
    try {
      if (next) localStorage.setItem(activeVisitKey(user.id), JSON.stringify(next));
      else localStorage.removeItem(activeVisitKey(user.id));
    } catch {  }
  }

  function rememberNotEnded(next: ActiveVisitDraft | null) {
    setNotEnded(next);
    if (!user?.id) return;
    try {
      if (next) localStorage.setItem(notEndedKey(user.id), JSON.stringify(next));
      else localStorage.removeItem(notEndedKey(user.id));
    } catch {  }
  }

  useEffect(() => {
    if (!user?.id) return;
    let saved = readSavedVisit(activeVisitKey(user.id));
    if (saved && !visitRunning({ startedAt: saved.startedAt })) { rememberNotEnded(saved); rememberActive(null); saved = null; }
    else setNotEnded(readSavedVisit(notEndedKey(user.id)));
    let shown = saved && (firm === '__combined__' || saved.firm === firm) ? saved : null;
    if (shown && !shown.id && shown.startKey) {
      const sent = useOutbox.getState().items.find((i) => i.key === shown!.startKey && (i.status === 'synced' || i.status === 'conflict'));
      const id = Number(sent?.result?.id);
      if (id > 0) { shown = { ...shown, id }; rememberActive(shown); }
    }
    setActive(shown);
    if (!online || !outboxRead || visitSending) return;
    let cancelled = false;
    fieldForceRepo.openVisit(firm === '__combined__' ? undefined : firm).then((res) => {
      if (cancelled) return;
      const next = fromServer(shown, !!saved && !shown, res);
      if (next.do === 'show') setActive(next.visit);
      else if (next.do === 'save') rememberActive(next.visit);
    }).catch(() => {  });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, firm, online, outboxRead, visitSending]);

  async function choose(found: PickedShop) {
    haptic();
    setMsg('');
    const shopFirm = companies.find((c) => c.key === found.firm || c.name === found.firm)?.key || found.firm;
    const shop = { ...found, firm: shopFirm };
    if (shopFirm && firm !== '__combined__' && shopFirm !== firm) setFirm(shopFirm);
    if (step.find && stepShop) { setPending(shop); navigate(-1); } 
    else navigate(tabOnly, { replace: !!step.find, state: { shop, pushed: true } satisfies VisitStep });
    if (shop.mine === false && online) {
      const res = await fieldForceRepo.visitParty(shop.firm, shop.ledgerName).catch(() => null);
      if (res && res.ok === false) setMsg(res.error || 'Could not open this shop.');
    }
  }

  const startBusy = useRef(false);
  const startTurn = useRef(0);
  const shownShop = useRef<PickedShop | null>(null);
  shownShop.current = picked;
  useEffect(() => () => { shownShop.current = null; startTurn.current += 1; }, []);
  async function startVisit(shop: PickedShop) {
    if (startBusy.current) return;
    startBusy.current = true;
    try { await sendStart(shop, ++startTurn.current); } finally { startBusy.current = false; setStarting(false); }
  }
  async function sendStart(shop: PickedShop, turn: number) {
    hapticConfirm();
    setStarting(true); setMsg('');
    const shopFirm = shop.firm && shop.firm !== '__combined__' ? shop.firm : firm;
    if (!shopFirm || shopFirm === '__combined__') { setMsg('Tap Close, choose the company at the top, then choose the shop again.'); return; }
    const fix = await getGps(5000);
    if (turn !== startTurn.current || !sameShop(shownShop.current, shop)) return; 
    const status = useGpsStore.getState().status;
    if (!fix && (status === 'off' || status === 'denied' || status === 'unsupported')) { setMsg('Turn on location to start a visit.'); return; }
    const startedAt = new Date().toISOString();
    const retailer = shop.ledgerName;
    const r = await submitWrite({ entityType: 'visit_start', firm: shopFirm, label: `Visit started · ${retailer}`, payload: {
      firm: shopFirm, retailerLedgerName: retailer, lat: fix?.lat, lng: fix?.lng, accuracy: fix?.accuracy, clientStartedAt: startedAt, clientVisitDate: indiaYmd(),
      note: startNote.trim() || undefined,
    } });
    if ((r.status === 'synced' || r.status === 'conflict') && r.result && r.result.ok === false) {
      setMsg(r.result.error || 'Could not start the visit');
    } else if (r.status === 'synced' || r.status === 'conflict' || r.queued) {
      const id = r.resultRef && /^\d+$/.test(r.resultRef) ? Number(r.resultRef) : undefined;
      rememberActive({ id, startKey: r.key, retailer, firm: shopFirm, startedAt,
        distanceFromRetailerM: r.result?.distanceFromRetailerM, accuracyM: r.result?.accuracyM ?? fix?.accuracy ?? null,
        gpsMissing: r.result?.gpsMissing ?? !fix, firstGpsCaptured: r.result?.firstGpsCaptured,
        gpsSourceUnverified: r.result?.gpsSourceUnverified, suspiciousAccuracy: r.result?.suspiciousAccuracy,
        outOfScope: r.result?.outOfScope ?? (shop.mine === false ? true : undefined), underSalesman: r.result?.underSalesman ?? shop.underSalesman ?? null,
        farFromShop: !!r.result?.farFromShop });
      setStartNote('');
      if (sameShop(shownShop.current, shop)) closeShop();
      setMsg(r.queued ? 'Visit saved offline. You can complete it without signal.'
        : r.result?.firstGpsCaptured ? 'Visit started · first shop location saved.'
        : r.result?.farFromShop ? `Visit started · you are ${Math.round(r.result.distanceFromRetailerM || 0)} m from the shop's saved spot. The office will check it.`
        : 'Visit started.');
      todayShops.reload();
    } else setMsg(r.error || 'Could not start visit');
  }

  const startedLabel = (iso: string) => {
    const sameDay = indiaYmd(iso) === indiaYmd();
    return sameDay ? indiaTime(iso) : `${displayDate(iso)}, ${indiaTime(iso)}`;
  };
  const shopQuery = (shopFirm: string, name: string) => `retailer=${encodeURIComponent(name)}&firm=${encodeURIComponent(shopFirm)}`;

  return (
    <div className={`space-y-3 ${picked ? 'invisible' : ''}`}>
      <FirmWriteNotice firm={firm} />
      {active ? (
        <MCard className="border-2 border-[var(--ok-line)] p-4">
          <div className="text-[12px] text-[var(--ok)]">Visit in progress</div>
          <button type="button" onClick={() => open360(active.firm, active.retailer)} className="mt-0.5 block break-words text-left text-[16px] font-bold text-[var(--accent-text)] underline decoration-dotted underline-offset-4">{active.retailer}</button>
          <div className="mt-1 text-[12px] text-[var(--text-4)]">Started {startedLabel(active.startedAt)}{active.distanceFromRetailerM != null ? ` · ${Math.round(active.distanceFromRetailerM)} m from the shop` : active.gpsMissing ? ' · no location (flagged)' : ''}{active.accuracyM != null ? ` · ±${Math.round(active.accuracyM)} m` : ''}{!active.id ? ' · waiting to send' : ''}</div>
          {active.gpsSourceUnverified && <div className="mt-1 text-[12px] text-[var(--warn)]">The distance uses a shop location the office has not checked yet.</div>}
          {active.outOfScope && <div className="mt-1 text-[12px] font-semibold text-[var(--warn)]">Not one of your regular shops{active.underSalesman ? ` (it is under ${active.underSalesman})` : ''}. You can still take its order, a promise and show its statement. The office has been told.</div>}
          {active.suspiciousAccuracy && <div className="mt-1 text-[12px] text-[var(--bad)]">Unusually exact location (0 m). The office may check it.</div>}
          { }
          <div className="mt-3 grid grid-cols-2 gap-2">
            {[
              { label: 'Order', go: () => { if (active.firm && active.firm !== firm) setFirm(active.firm); navigate(`/m/order?${shopQuery(active.firm, active.retailer)}`); } },
              { label: 'Promise', go: () => navigate(`/m/retailer/${encodeURIComponent(retailerIdFor(active.firm, active.retailer))}?promise=1`) },
              { label: 'Statement', go: () => navigate(`/m/retailer/${encodeURIComponent(retailerIdFor(active.firm, active.retailer))}?statement=1`) },
              { label: 'Shop page', go: () => open360(active.firm, active.retailer) },
            ].map((b) => (
              <button key={b.label} type="button" onClick={b.go}
                className="min-h-12 rounded-[var(--r-md)] border border-[var(--accent-line)] bg-[var(--surface)] text-[14px] font-semibold text-[var(--accent-text)] active:bg-[var(--surface-3)]">{b.label}</button>
            ))}
          </div>
          <div className="mt-4"><BigButton onClick={() => setEndOpen(true)}>End visit</BigButton></div>
        </MCard>
      ) : (
        <>
          { }
          <button type="button" onClick={openFind}
            className="flex min-h-[64px] w-full items-center justify-between gap-3 rounded-[var(--r-lg)] border border-[var(--accent-line)] bg-[var(--surface)] px-4 py-3 text-left active:bg-[var(--surface-3)]">
            <span className="min-w-0">
              <span className="block text-[13px] text-[var(--text-3)]">Shop for this visit</span>
              <span className="block text-[16px] font-semibold text-[var(--text-4)]">Find any shop</span>
            </span>
            <span className="shrink-0 text-[14px] font-semibold text-[var(--accent-text)]">Choose</span>
          </button>
          <div className="px-1 text-center text-[12.5px] text-[var(--text-4)]">Choose the shop first, here or in today's shops below. Then tap Start visit.</div>
          <LocationPanel status={gps.status} accuracy={gps.fix?.accuracy} onRetry={() => { setMsg(''); startGps(); }} />
        </>
      )}
      {msg && <div className="text-center text-[12.5px] text-[var(--warn)]">{msg}</div>}
      { }
      {notEnded && (
        <MCard className="p-3">
          <div className="text-[12px] text-[var(--text-3)]">Visit not ended</div>
          <div className="break-words text-[15px] font-semibold">{notEnded.retailer}</div>
          <div className="mt-0.5 text-[12px] text-[var(--text-4)]">Started {startedLabel(notEnded.startedAt)}. End it here; the office sees it was ended later.</div>
          <button type="button" onClick={() => setEndOldOpen(true)}
            className="mt-2 min-h-11 w-full rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] text-[14px] font-semibold text-[var(--text-2)] active:bg-[var(--surface-3)]">End this visit</button>
        </MCard>
      )}

      { }
      <div ref={todayRef}>
        <TodayShops data={todayShops.data} loading={todayShops.loading} error={todayShops.error} online={online} onRetry={todayShops.reload}
          all={allToday} onAll={() => setAllToday((v) => !v)} activeVisit={!!active}
          onTap={(row) => (active ? open360(row.firm, row.ledgerName) : void choose({ firm: row.firm, ledgerName: row.ledgerName, mine: true }))} />
      </div>

      { }
      <div ref={recentRef}>
        <div className="mb-1 flex items-center justify-between px-1">
          <span className="text-[13px] font-semibold text-[var(--text-3)]">Recent visits</span>
          <button type="button" onClick={() => navigate('/m/visits/past')} className="min-h-10 px-2 text-[13px] font-semibold text-[var(--accent-text)]">All past visits →</button>
        </div>
        {visits.loading ? <Skeleton rows={4} /> : visits.error ? <InlineError error={online ? visits.error : 'Offline — recent visits will refresh when reconnected.'} onRetry={online ? visits.reload : undefined} /> : (
          <MCard>
            {(visits.data?.rows || []).length === 0 ? <div className="p-3"><EmptyState title="No visits this month" /></div>
              : (visits.data?.rows || []).slice(0, RECENT_ROWS).map((v) => (
                <ListRow key={v.id} title={v.retailer_ledger_name} onClick={() => open360(v.firm || firm, v.retailer_ledger_name)} subtitle={<span>{v.time_in ? `${displayDate(v.time_in)}, ${indiaTime(v.time_in)}` : ''}{v.review_flag ? ` · ⚠ ${v.review_flag}` : ''}</span>}
                  right={v.order_created || v.time_out ? visitOrderWord(v) :rowRunning(v) ? 'In progress' : 'Not ended'} tone={v.order_created ? 'green' : 'ink'} />
              ))}
          </MCard>
        )}
      </div>

      {picked && (
        <ChosenShopPanel shop={picked} showFirm={firm === '__combined__'} covered={findOpen} note={startNote} onNote={setStartNote}
          starting={starting} msg={msg} onStart={() => void startVisit(picked)} onChange={openFind} onClose={closeShop}
          onOpenPage={() => open360(picked.firm && picked.firm !== '__combined__' ? picked.firm : firm, picked.ledgerName)}
          location={<LocationPanel status={gps.status} accuracy={gps.fix?.accuracy} onRetry={() => { setMsg(''); startGps(); }} />} />
      )}
      <FindShopPanel open={findOpen} onClose={closeFind} firm={firm}
        onPick={(r) => void choose({ firm: r.firm || firm, ledgerName: r.ledgerName, mine: r.mine, underSalesman: r.underSalesman ?? null })} />
      {active && <EndVisitSheet open={endOpen} onClose={() => setEndOpen(false)} active={active}
        onDone={() => { rememberActive(null); setEndOpen(false); if (online) { visits.reload(); todayShops.reload(); } }} />}
      {notEnded && <EndVisitSheet open={endOldOpen} onClose={() => setEndOldOpen(false)} active={notEnded}
        onDone={() => { rememberNotEnded(null); setEndOldOpen(false); if (online) visits.reload(); }} />}
    </div>
  );
}

const TODAY_ROWS = 6; 
const RECENT_ROWS = 25;

function ChosenShopPanel({ shop, showFirm, covered, note, onNote, starting, msg, location, onStart, onChange, onClose, onOpenPage }: {
  shop: PickedShop; showFirm: boolean; covered: boolean; note: string; onNote: (v: string) => void; starting: boolean; msg: string; location: ReactNode;
  onStart: () => void; onChange: () => void; onClose: () => void; onOpenPage: () => void;
}) {
  const bandRef = useRef<HTMLDivElement>(null);
  const esc = useRef<() => void>(() => {});
  esc.current = () => { if (!covered && !starting) onClose(); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') esc.current(); };
    const onResize = () => holdTaps(bandRef.current?.getBoundingClientRect().top ?? 0);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => { document.removeEventListener('keydown', onKey); window.removeEventListener('resize', onResize); };
  }, []);
  const topBtn = 'min-h-12 rounded-[var(--r-md)] px-4 text-[14px] font-semibold text-[var(--accent-text)] active:bg-[var(--surface-3)] disabled:opacity-40';
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Shop for this visit" className="fixed inset-0 z-40 flex flex-col bg-[var(--bg)]">
      <SheetHead title="Start a visit" sub="Check the shop, then tap Start visit" />
      <div className="flex items-center justify-between gap-2 px-3 pt-2">
        <button type="button" onClick={onChange} disabled={starting} className={`${topBtn} border border-[var(--border)] bg-[var(--surface)]`}>Change</button>
        <button type="button" onClick={onClose} disabled={starting} className={topBtn}>Close</button>
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto px-3 pb-4 pt-3" style={{ overscrollBehavior: 'contain' }}>
        <MCard className="border-[var(--accent-line)] p-4">
          <div className="text-[13px] text-[var(--text-3)]">Shop for this visit</div>
          <div className="mt-0.5 break-words text-[19px] font-bold leading-snug">{shop.ledgerName}</div>
          {showFirm && shop.firm && shop.firm !== '__combined__' && <div className="text-[12px] text-[var(--text-4)]">{shop.firm}</div>}
          {shop.mine === false && (
            <div className="mt-1 text-[12.5px] text-[var(--warn)]">Not in your list{shop.underSalesman ? ` · under ${shop.underSalesman}` : ''}. The office is told.</div>
          )}
          <div className="mt-3"><Field label="Note (optional)"><MInput value={note} onChange={(e) => onNote(e.target.value)} placeholder="Why you are visiting, who you met…" /></Field></div>
          <button type="button" onClick={onOpenPage} disabled={starting}
            className="mt-3 min-h-11 w-full rounded-[var(--r-md)] border border-[var(--border)] text-[13.5px] font-semibold text-[var(--accent-text)] active:bg-[var(--surface-3)] disabled:opacity-40">Open shop page</button>
        </MCard>
        {location}
        {msg && <div role="status" className="text-center text-[13px] text-[var(--warn)]">{msg}</div>}
      </div>
      <div ref={bandRef} className="shrink-0 overflow-hidden border-t border-[var(--border-soft)] bg-[var(--surface)] px-3 pt-[5px]" style={bandStyle}>
        <button type="button" onClick={onStart} disabled={starting}
          className="block h-14 w-full overflow-hidden rounded-[var(--r-md)] bg-[var(--accent)] px-3 text-center text-[var(--on-accent)] active:bg-[var(--accent-hover)] disabled:opacity-40 animate-[settle_.7s_ease-out]">
          <span className="block text-[15px] font-semibold leading-tight">{starting ? 'Starting the visit at' : 'Start visit at'}</span>
          <span className="block break-words text-[14px] font-bold leading-tight">{shop.ledgerName}</span>
        </button>
      </div>
    </div>,
    document.body,
  );
}

function SheetHead({ title, sub }: { title: string; sub: string }) {
  return (
    <div className="shrink-0 border-b border-[var(--border-soft)] bg-[var(--surface)]" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
      <div className="flex min-h-14 flex-col justify-center px-4">
        <div className="break-words text-[18px] font-semibold leading-tight">{title}</div>
        <div className="break-words text-[12.5px] text-[var(--text-3)]">{sub}</div>
      </div>
    </div>
  );
}

function TodayShops({ data, loading, error, online, onRetry, onTap, all, onAll, activeVisit }: {
  data: { day: string; total?: number; rows: TodayShopRow[]; note?: string } | null | undefined; loading: boolean; error: string | null; online: boolean;
  onRetry: () => void; onTap: (row: TodayShopRow) => void; all: boolean; onAll: () => void; activeVisit: boolean;
}) {
  if (!online) return null;
  if (loading && !data) return <Skeleton rows={3} />;
  if (error) return <InlineError error={error} onRetry={onRetry} />;
  if (!data || data.note) return null;
  const rows = data.rows || [];
  const shown = all ? rows : rows.slice(0, TODAY_ROWS);
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between px-1">
        <div className="text-[13px] font-semibold text-[var(--text-3)]">Today's shops · {data.day}</div>
        <div className="text-[12px] text-[var(--text-4)]">{rows.length}</div>
      </div>
      <MCard>
        {rows.length === 0 ? <div className="p-3"><EmptyState title="Nothing due today" sub="No route shops for today, no money due and no quiet shops." /></div>
          : shown.map((row) => (
            <button key={`${row.firm}::${row.ledgerName}`} type="button" onClick={() => onTap(row)}
              className={`block min-h-14 w-full border-b border-[var(--border-soft)] px-3.5 py-2.5 text-left last:border-b-0 active:bg-[var(--surface-3)]`}>
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <div className="break-words text-[14.5px] font-semibold leading-snug">{row.ledgerName}</div>
                  <div className="mt-0.5 text-[12px] text-[var(--text-3)]">{row.reason}{row.outstanding >= 1 ? ` · due ${inr(row.outstanding)}` : ''}{row.daysSinceVisit != null ? ` · last visit ${row.daysSinceVisit === 0 ? 'today' : `${row.daysSinceVisit} days ago`}` : ' · never visited'}</div>
                </div>
                {row.visitedToday ? <Pill tone="green">Visited</Pill> : <span className="shrink-0 text-[12px] font-semibold text-[var(--accent-text)]">{activeVisit ? 'Open' : 'Choose'}</span>}
              </div>
            </button>
          ))}
      </MCard>
      {rows.length > TODAY_ROWS && (
        <button type="button" onClick={onAll} className="mt-1 min-h-11 w-full text-center text-[13px] font-semibold text-[var(--accent-text)]">
          {all ? 'Show fewer' : `Show all ${rows.length}`}
        </button>
      )}
    </div>
  );
}

function EndVisitSheet({ open, onClose, active, onDone }: { open: boolean; onClose: () => void; active: ActiveVisitDraft; onDone: () => void }) {
  const [orderCreated, setOrderCreated] = useState<boolean | null>(null);
  const [reason, setReason] = useState('');
  const [reasons, setReasons] = useState<string[]>([]);
  const [requireReason, setRequireReason] = useState<'short' | 'long' | 'location' | null>(null);
  const [locationReason, setLocationReason] = useState('');
  const [endNote, setEndNote] = useState('');
  const [photo, setPhoto] = useState<{ dataUrl: string; approxBytes: number } | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  async function addPhoto() {
    setPhotoBusy(true); setMsg('');
    try {
      const captured = await capturePhoto();
      if (captured) setPhoto(captured);
    } catch (e: any) { setMsg(e.message || 'Could not capture photo'); }
    setPhotoBusy(false);
  }

  async function submit() {
    hapticConfirm();
    setSaving(true); setMsg('');
    const endGps = await getGps(1500);
    const patch: any = {
      visitId: active.id,
      visitStartKey: active.startKey,
      orderCreated: !!orderCreated,
      clientEndedAt: new Date().toISOString(),
      endAccuracy: endGps?.accuracy,
    };
    if (orderCreated === false && reason.trim()) {
      patch.noOrderReason = reason.trim();
      patch.longVisitReason = reason.trim();
    }
    if (locationReason.trim()) patch.locationMismatchReason = locationReason.trim();
    if (photo) patch.photoDataUrl = photo.dataUrl;
    if (endNote.trim()) patch.note = endNote.trim();
    try {
      const r = await submitWrite({
        entityType: 'visit_end',
        firm: active.firm,
        label: `Visit completed · ${active.retailer}`,
        payload: patch,
      });
      if (r.status === 'synced' || r.status === 'conflict' || r.queued) onDone();
      else if (r.result?.requireReason) {
        setRequireReason(r.result.requireReason);
        setReasons(r.result.reasons || []);
        setMsg(`Please pick a ${r.result.requireReason === 'location' ? 'location mismatch' : r.result.requireReason} reason.`);
      } else setMsg(r.error || 'Could not end visit');
    } catch (e: any) { setMsg(e.message || 'Failed'); } finally { setSaving(false); }
  }

  const locationReasonsAvailable = requireReason === 'location' ? reasons : [];

  return (
    <BottomSheet open={open} onClose={onClose} title="End visit" footer={<BigButton onClick={submit} disabled={saving || orderCreated === null}>{saving ? 'Saving…' : 'Complete visit'}</BigButton>}>
      <div className="space-y-3">
        <div>
          <div className="mb-1 text-[12px] font-semibold text-[var(--text-3)]">Order created?</div>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => { haptic(); setOrderCreated(true); }} className={`rounded-[var(--r-md)] border py-3 text-[14px] font-bold ${orderCreated === true ? 'border-emerald-400 bg-[var(--ok-bg)] text-[var(--ok)]' : 'border-[var(--border)]'}`}>Yes, order taken</button>
            <button onClick={() => { haptic(); setOrderCreated(false); }} className={`rounded-[var(--r-md)] border py-3 text-[14px] font-bold ${orderCreated === false ? 'border-amber-400 bg-[var(--warn-bg)] text-[var(--warn)]' : 'border-[var(--border)]'}`}>No order</button>
          </div>
        </div>
        {(requireReason === 'short' || requireReason === 'long') && (
          <Field label={requireReason === 'long' ? 'Long-visit reason' : 'No-order reason'}>
            {reasons.length > 0 ? (
              <div className="flex flex-wrap gap-2">{reasons.map((rz) => <button key={rz} onClick={() => setReason(rz)} className={`rounded-full px-3 py-1.5 text-[12px] font-semibold ${reason === rz ? 'bg-[var(--accent)] text-[var(--on-accent)]' : 'border border-[var(--border)]'}`}>{rz}</button>)}</div>
            ) : <MTextarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason…" />}
          </Field>
        )}
        {requireReason === 'location' && (
          <Field label="Location mismatch reason" hint="Your GPS at check-in was far from the retailer's known location.">
            {locationReasonsAvailable.length > 0 ? (
              <div className="flex flex-wrap gap-2">{locationReasonsAvailable.map((rz) => <button key={rz} onClick={() => setLocationReason(rz)} className={`rounded-full px-3 py-1.5 text-[12px] font-semibold ${locationReason === rz ? 'bg-[var(--accent)] text-[var(--on-accent)]' : 'border border-[var(--border)]'}`}>{rz}</button>)}</div>
            ) : <MTextarea rows={2} value={locationReason} onChange={(e) => setLocationReason(e.target.value)} placeholder="Reason…" />}
          </Field>
        )}
        <Field label="Note (optional)"><MTextarea rows={2} value={endNote} onChange={(e) => setEndNote(e.target.value)} placeholder="What happened at the shop…" /></Field>
        <Field label="Photo (optional)" hint="Shelf, board, or shop-front evidence for this visit.">
          {photo ? (
            <div className="flex items-center gap-2">
              <img src={photo.dataUrl} alt="Visit evidence" className="h-16 w-16 rounded-lg object-cover border border-[var(--border)]" />
              <div className="flex-1 text-[12px] text-[var(--text-4)]">{Math.round(photo.approxBytes / 1024)} KB</div>
              <button onClick={() => setPhoto(null)} className="rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-[12px] font-semibold">Remove</button>
            </div>
          ) : (
            <button onClick={addPhoto} disabled={photoBusy} className="w-full rounded-[var(--r-md)] border border-dashed border-[var(--border)] py-2.5 text-[13px] font-semibold text-[var(--text-3)] disabled:opacity-50">{photoBusy ? 'Opening camera…' : '+ Add photo'}</button>
          )}
        </Field>
        {msg && <div className="text-[12px] text-[var(--warn)]">{msg}</div>}
      </div>
    </BottomSheet>
  );
}

type FoundShop = { id?: string; ledgerName: string; state?: string; firm?: string; mine: boolean; exact?: boolean; underSalesman?: string | null };

function FindShopPanel({ open, onClose, firm, onPick }: { open: boolean; onClose: () => void; firm: string; onPick: (row: FoundShop) => void }) {
  const { companies } = useApp();
  const here = companies.find((c) => c.key === firm)?.name || firm;
  const [q, setQ] = useState('');
  const typed = q.trim();
  const oneLetter = typed.length === 1;
  const [fresh, setFresh] = useState(true);
  useEffect(() => { if (open) setFresh(true); }, [open]);
  const online = useOutbox((s) => s.online);
  const offline = useRetailerSearch(firm, q, open && !online && !oneLetter);
  const live = useSearch(q, (query) => fieldForceRepo.visitRetailers(firm, query.trim()).then((res) => ({ ...res, forQuery: query.trim(), forFirm: firm })), { delay: 250, enabled: open && online && !!firm && !oneLetter, key: firm });
  const current = !!live.data && live.data.forQuery === typed && live.data.forFirm === firm;
  const searching = online && !!firm && !oneLetter && !current && !live.error;
  const rows: FoundShop[] = oneLetter ? [] : online ? (current ? live.data?.rows || [] : []) : offline.rows.map((r) => ({ ledgerName: r.ledgerName, state: r.state, mine: true, underSalesman: null }));
  const more = online && current && !oneLetter ? live.data?.more : undefined;
  const exactRows = rows.filter((r) => r.exact);
  const mineRows = rows.filter((r) => r.mine && !r.exact);
  const otherRows = rows.filter((r) => !r.mine && !r.exact);
  const listNow = !open ? '' : searching ? 'searching' : online && live.error ? 'error' : rows.map((r) => `${r.firm || ''}|${r.ledgerName}`).join('\n');
  useSettles(listNow);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCloseRef.current(); };
    document.addEventListener('keydown', onKey);
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = before; };
  }, [open]);
  if (!open) return null;
  const leftOut = (more?.mine || 0) + (more?.others || 0);
  const hint = !online ? 'No internet: only your own saved shops show.'
    : oneLetter ? 'Type one more letter.'
    : !typed ? 'Type 2 letters to find any shop of your companies.'
    : leftOut > 0 ? 'More shops match than fit here. Type more of the name, town or code.'
    : 'Tap a shop to choose it. The visit starts only when you tap Start visit.';
  const shopRow = (r: FoundShop) => (
    <button key={`${r.mine ? 'm' : 'o'}:${r.firm || ''}:${r.ledgerName}`} type="button" onClick={() => onPick(r)}
      className="mb-2.5 block min-h-14 w-full rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-left active:bg-[var(--surface-3)]">
      <div className="break-words text-[15px] font-semibold leading-snug">{r.ledgerName}</div>
      <div className="mt-0.5 text-[12.5px] text-[var(--text-3)]">
        {[r.state, r.firm && r.firm !== here && r.firm !== firm ? r.firm : ''].filter(Boolean).join(' · ')}{!r.mine && (r.state || (r.firm && r.firm !== here && r.firm !== firm)) ? ' · ' : ''}
        {!r.mine && <span className="font-semibold text-[var(--warn)]">Not your party{r.underSalesman ? ` · under ${r.underSalesman}` : ''}</span>}
      </div>
    </button>
  );
  const heading = (text: string) => <div className="mb-2 mt-1 px-1 text-[12px] font-bold text-[var(--text-3)]">{text}</div>;
  const leftOutLine = (n: number | undefined, what: string) => (n ? <div className="mb-3 px-1 text-[13px] text-[var(--text-3)]">{n} more {what}. Type more of the name to see them.</div> : null);
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Find a shop" className="fixed inset-0 z-50 flex flex-col bg-[var(--bg)]">
      <SheetHead title="Find a shop" sub="Any shop of your companies, by name, town or code" />
      { }
      <div className="flex items-center gap-2 px-3 pt-2">
        <input autoFocus type="search" data-search-box="" enterKeyHint="search" autoComplete="off" value={q} onChange={(e) => { setFresh(false); setQ(e.target.value); }}
          placeholder="Shop name, town or code" aria-label="Shop name, town or code"
          className="h-12 min-w-0 flex-1 rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] px-3.5 text-[16px] outline-none focus:border-[var(--accent)]" />
        <button type="button" onClick={onClose} className="min-h-12 shrink-0 rounded-[var(--r-md)] px-3 text-[14px] font-semibold text-[var(--accent-text)] active:bg-[var(--surface-3)]">Close</button>
      </div>
      <div className="mt-2 flex-1 overflow-y-auto px-3 pb-3" style={{ overscrollBehavior: 'contain' }}>
        {fresh && <div className="min-h-[64px] px-1 pt-1 text-[13px] leading-snug text-[var(--text-3)]">Tap a shop to choose it. The visit starts only when you tap Start visit on the next screen.</div>}
        {searching ? (
          <div role="status" className="px-1 pt-2 text-[14px] text-[var(--text-3)]">Searching…</div>
        ) : online && live.error && !oneLetter ? (
          <div role="alert" className="px-1 pt-2 text-[14px] text-[var(--bad)]">The shop list did not load: {live.error}</div>
        ) : oneLetter ? (
          <div className="px-1 pt-2 text-[14px] text-[var(--text-3)]">Type one more letter.</div>
        ) : rows.length === 0 ? (
          <div className="pt-6"><EmptyState icon="search" title={typed ? 'No shops match' : 'Type to search'} /></div>
        ) : (
          <div key={listNow} className="animate-[settle_.7s_ease-out]">
            {exactRows.length > 0 && <>{heading('This number')}{exactRows.map(shopRow)}</>}
            {online && (mineRows.length > 0 || !exactRows.length) && heading(exactRows.length ? 'Your shops with a near name or number' : 'Your shops')}
            {exactRows.length > 0 && !mineRows.length ? null : mineRows.length ? mineRows.map(shopRow) : <div className="mb-3 px-1 text-[13px] text-[var(--text-3)]">None of your shops match.</div>}
            {typed ? leftOutLine(more?.mine, 'of your shops match') : null}
            {otherRows.length > 0 && <>{heading(exactRows.length ? 'Other parties with a near name or number' : 'Other parties')}{otherRows.map(shopRow)}{typed ? leftOutLine(more?.others, 'other parties match') : null}</>}
          </div>
        )}
      </div>
      { }
      <div className="flex shrink-0 items-center justify-center overflow-hidden border-t border-[var(--border-soft)] bg-[var(--surface)] px-4 text-center text-[13px] leading-snug text-[var(--text-3)]" style={bandStyle}>
        <div className="min-w-0">{hint}</div>
      </div>
    </div>,
    document.body,
  );
}
