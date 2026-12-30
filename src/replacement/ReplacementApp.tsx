import { indiaIsoDate } from '../utils/indiaDate';
import { csvCell } from '../utils/csvCell';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Button, Empty, Field, Input, Note, Stepper, TextArea, Toasts, toast, ago, day, dayTime, telLink, whatsappLink } from '../service/kit';
import {
  addItems, addNote, createParcel, createStaff, fetchDetail, fetchParcels, getSession, listStaff, moveParcel, moveTo, resetStaffPassword,
  savedParcels, signIn, signOut, Offline, SignedOut, type Parcel, type ParcelDetail, type Place, type Staff, type Status,
  chooseCompany, chosenCompany, findByCode, companyName, companyShort, sameCompany, savedScope, type Scope,
  fetchCentre, fetchCentres, recordVisit, type Centre, type Visit,
  collectLoyalty, fetchLoyalty, fetchParties, type LoyaltyWaiting, type PartyList, type PickupParty,
} from './api';
import '../service/theme.css';
import { brandText, useCompany } from '../app/company';
import { AppName } from '../components/brand/AppMark';
import { fuzzyMatch, fuzzyRank } from '../service/fuzzy';
import { cleanTyped, readyToVerify } from './receiveCode';


type Role = 'ADMIN' | 'PICKUP' | 'OFFICE' | 'VIEWER' | 'COLLECT';
const ROLE: Record<Role, [string, string]> = { ADMIN: ['Admin', 'एडमिन'], PICKUP: ['Pickup staff', 'पिकअप स्टाफ'], OFFICE: ['Office staff', 'ऑफिस स्टाफ'], VIEWER: ['Viewer', 'व्यूअर'], COLLECT: ['Collect pieces', 'माल उठाना'] };
const roleOf = (r: string): Role => (['ADMIN', 'PICKUP', 'OFFICE', 'VIEWER', 'COLLECT'].includes(r) ? r as Role : 'VIEWER');
const can = {
  add: (r: Role) => r === 'ADMIN' || r === 'PICKUP' || r === 'COLLECT',
  move: (r: Role) => r === 'ADMIN' || r === 'PICKUP',
  receive: (r: Role) => r === 'ADMIN' || r === 'OFFICE',
  admin: (r: Role) => r === 'ADMIN',
  reports: (r: Role) => r === 'ADMIN' || r === 'OFFICE',
  write: (r: Role) => r !== 'VIEWER' && r !== 'COLLECT',
  seeCode: (r: Role) => r !== 'OFFICE',
};
const PLACES: Place[] = ['WITH_PICKUP', 'AT_RETAILER', 'AT_TRANSPORT', 'AT_OFFICE', 'AT_GODOWN', 'AT_HOME', 'OTHER'];
const PLACE: Record<Place, [string, string]> = {
  WITH_PICKUP: ['With pickup person', 'पिकअप वाले के पास'], AT_RETAILER: ['At market shop', 'मार्केट दुकान पर'], AT_TRANSPORT: ['At transport', 'ट्रांसपोर्ट पर'],
  AT_OFFICE: ['At office', 'ऑफिस में'], AT_GODOWN: ['At godown', 'गोदाम में'], AT_HOME: ['At home / company', 'घर / कंपनी'], OTHER: ['Other', 'अन्य'],
};
const STATUSES: Status[] = ['PICKED', 'PACKED', 'AT_RETAILER', 'WITH_PICKUP', 'AT_TRANSPORT', 'AT_OFFICE', 'RECEIVED', 'PARTIAL', 'MISSING', 'CANCELLED'];
const STATUS: Record<Status, [string, string]> = {
  PICKED: ['Picked from customer', 'ग्राहक से लिया'], PACKED: ['Packed', 'पैक हुआ'], AT_RETAILER: ['Kept at market shop', 'दुकान पर रखा'],
  WITH_PICKUP: ['With pickup person', 'पिकअप वाले के पास'], AT_TRANSPORT: ['Sent to transport', 'ट्रांसपोर्ट भेजा'], AT_OFFICE: ['At office / godown', 'ऑफिस / गोदाम'],
  RECEIVED: ['Received at home / company', 'कंपनी में मिला'], PARTIAL: ['Partially received', 'आंशिक रूप से मिला'], MISSING: ['Missing / not found', 'गायब / नहीं मिला'],
  CANCELLED: ['Cancelled / wrong entry', 'रद्द / गलत एंट्री'],
};
const closed = (s: Status) => s === 'RECEIVED' || s === 'CANCELLED';
type Tone = 'open' | 'ok' | 'warn' | 'bad' | 'mute';
const TONE: Record<Tone, [string, string]> = { open: ['var(--accent-soft)', 'var(--accent-text)'], ok: ['var(--ok-bg)', 'var(--ok)'], warn: ['var(--warn-bg)', 'var(--warn)'], bad: ['var(--bad-bg)', 'var(--bad)'], mute: ['var(--surface-3)', 'var(--text-3)'] };
const STATUS_TONE: Record<Status, Tone> = {
  PICKED: 'open', PACKED: 'open', AT_RETAILER: 'open', WITH_PICKUP: 'open', AT_TRANSPORT: 'open', AT_OFFICE: 'open',
  RECEIVED: 'ok', PARTIAL: 'warn', MISSING: 'bad', CANCELLED: 'mute',
};
const DAY = 86_400_000;
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
const ageDays = (p: Parcel) => (p.picked_at ? Math.floor((Date.now() - p.picked_at) / DAY) : 0);
const delayed = (p: Parcel) => !p.received && !closed(p.status) && ageDays(p) >= 2;
const codeFor = (p: Parcel, r: Role) => ((can.seeCode(r) || p.received) && !p.code_hidden ? p.code : '••••');
const extraParties = (p: Parcel): { name: string; mobile: string }[] => { try { const v = JSON.parse(p.extra_parties || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const smsLink = (n: string, text: string) => `sms:${n.replace(/[^\d+]/g, '')}?body=${encodeURIComponent(text)}`;

/** The name on the slip and in the message to the customer: the app name from Company settings. */
const firmName = () => useCompany.getState().profile.app.name.toUpperCase();
function slipText(p: Parcel, items: { item_name: string; quantity: number }[]) {
  const lines = [`${firmName()} REPLACEMENT`,'--------------------', ...(p.code ? [`CODE: ${p.code}`] : []), `Party: ${p.party_name}`];
  if (p.area) lines.push(`Area: ${p.area}`);
  lines.push(`Items: ${items.reduce((a, i) => a + (Number(i.quantity) || 0), 0)} pcs`);
  for (const i of items) lines.push(`  • ${i.item_name} x${i.quantity}`);
  lines.push(`Picked: ${day(p.picked_at)}`, `By: ${p.picked_by_name}`, `Kept at: ${PLACE[p.holding_location][0]}`);
  if (p.location_details) lines.push(`Details: ${p.location_details}`);
  if (p.code) lines.push('--------------------', `Write code ${p.code} on the bundle.`);
  return lines.join('\n');
}
function pickupMessage(p: { code: string; picked_by_name: string }, items: { name: string; qty: number }[]) {
  const pcs = items.reduce((a, i) => a + (i.qty || 1), 0);
  const list = items.slice(0, 4).map((i) => (i.qty > 1 ? `${i.name} x${i.qty}` : i.name)).join(', ');
  return `${firmName()}\nYour replacement material has been collected.\nCode: ${p.code}\nItems: ${pcs} pcs — ${list}${items.length > 4 ? ` +${items.length - 4} more` : ''}\nPicked by: ${p.picked_by_name}\nKeep this code for follow-up.`;
}
const receivedMessage = (p: Parcel) => `${firmName()}\nYour replacement material${p.code ? ` (code ${p.code})` : ''} has been received at our office.\nThank you.`;
async function shareText(text: string, title: string) {
  try { if ((navigator as any).share) { await (navigator as any).share({ title, text }); return; } } catch {  }
  try { await navigator.clipboard.writeText(text); toast('Copied. Paste it anywhere.'); } catch { toast('Could not share on this phone.', 'bad'); }
}
function csvDownload(name: string, header: string[], rows: (string | number | null | undefined)[][]) {
  const blob = new Blob(['﻿' + [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

const CSS = `.s-app.rep{--accent:#1565C0;--accent-hover:#0D4C99;--accent-text:#0D4C99;--accent-soft:#E8F1FC;--accent-soft-2:#D8E9FF;--accent-line:#A9C9F2;--band-1:#1565C0;--band-2:#0B3F7C;--bg:#F5F7FA;--surface-2:#F8FAFC;--surface-3:#EEF2F6;--border:#E2E8F0;--border-soft:#EEF2F6;--border-strong:#CBD5E1;--text:#16202C;--text-2:#334155;--text-3:#64748B;--text-4:#94A3B8}
.rep-card{background:#fff;border:1px solid var(--border);border-radius:14px;padding:16px}
.rep-badge{display:inline-flex;align-items:center;white-space:nowrap;border-radius:6px;padding:4px 8px;font-size:12px;font-weight:600;line-height:1}
.rep-chip{display:inline-flex;flex-shrink:0;align-items:center;justify-content:center;min-height:38px;border-radius:999px;border:1px solid var(--border-strong);background:#fff;padding:0 14px;font-size:14px;font-weight:600;color:var(--text-2);white-space:nowrap}
.rep-chip.on{background:var(--accent);border-color:var(--accent);color:#fff}
.rep-row{display:flex;width:100%;align-items:center;gap:12px;min-height:52px;border-bottom:1px solid var(--border-soft);text-align:left;font-size:15px;font-weight:500;color:var(--text)}
.rep-row:last-child{border-bottom:0}
.rep-row:active{background:var(--surface-2)}
.rep-select{height:44px;width:100%;min-width:0;border-radius:10px;border:1px solid var(--border-strong);background:#fff;padding:0 10px;font-size:14.5px;font-weight:500;color:var(--text)}
.rep-select.on{border-color:var(--accent);color:var(--accent-text);font-weight:600}
.rep-link{font-size:14.5px;font-weight:600;color:var(--accent)}
.rep-h{font-family:var(--f-display);font-weight:700;letter-spacing:-.01em}`;

const Badge = ({ tone, children }: { tone: Tone; children: React.ReactNode }) => <span className="rep-badge" style={{ background: TONE[tone][0], color: TONE[tone][1] }}>{children}</span>;
/** A parcel kept at an 'Other' place has no place status of its own, so the last one must not be shown as if it were there. */
const PLACE_STATUS: Status[] = ['PICKED', 'PACKED', 'AT_RETAILER', 'WITH_PICKUP', 'AT_TRANSPORT', 'AT_OFFICE'];
const statusWords = (p: Parcel): [string, string] => (p.holding_location === 'OTHER' && PLACE_STATUS.includes(p.status) ? ['Kept at another place', 'दूसरी जगह रखा'] : STATUS[p.status]);
const StatusBadge = ({ p }: { p: Parcel }) => <Badge tone={STATUS_TONE[p.status]}>{statusWords(p)[0]}</Badge>;
const Chevron = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-[var(--text-4)]"><path d="M9 6l6 6-6 6" /></svg>;
const ActionRow = ({ label, sub, onClick, href, tone, d }: { label: string; sub?: string; onClick?: () => void; href?: string; tone?: 'bad'; d: string }) => {
  const inner = (<>
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${tone === 'bad' ? 'text-[var(--bad)]' : 'text-[var(--accent)]'}`}><path d={d} /></svg>
    <span className={`min-w-0 flex-1 ${tone === 'bad' ? 'text-[var(--bad)]' : ''}`}>{label}{sub && <span className="block text-[12.5px] font-normal text-[var(--text-3)]">{sub}</span>}</span><Chevron />
  </>);
  return href ? <a className="rep-row" href={href} target={href.startsWith('http') ? '_blank' : undefined} rel="noreferrer">{inner}</a> : <button type="button" className="rep-row" onClick={onClick}>{inner}</button>;
};
const ICON = {
  centre: 'M3 21h18M5 21V8l7-5 7 5v13M9 21v-6h6v6M9 10h.01M15 10h.01',
  pin: 'M12 21s-7-6.2-7-11a7 7 0 1114 0c0 4.8-7 11-7 11zM12 12.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z',
  note: 'M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4',
  plus: 'M12 5v14M5 12h14',
  share: 'M4 12v7a1 1 0 001 1h14a1 1 0 001-1v-7M16 6l-4-4-4 4M12 2v13',
  flag: 'M5 21V4h11l-1.5 4L16 12H5',
  history: 'M3 12a9 9 0 109-9 9 9 0 00-6.4 2.6L3 8M3 3v5h5M12 7v5l3 3',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z',
  chat: 'M21 12a8 8 0 01-11.8 7L4 20l1.1-4.6A8 8 0 1121 12z',
};
const Section = ({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) => (
  <section className="rep-card"><div className="mb-3 flex items-center justify-between gap-2"><h2 className="rep-h text-[16px]">{title}</h2>{right}</div>{children}</section>
);
const Bilingual = ({ en, hi }: { en: string; hi: string }) => <div><div className="rep-h text-[22px]">{en}</div><div className="text-[13px] text-[var(--text-3)]">{hi}</div></div>;
const Labeled = ({ label, value }: { label: string; value?: React.ReactNode }) => (value == null || value === '' ? null : (
  <div className="flex gap-3 border-b border-[var(--border-soft)] py-2 text-[14.5px] last:border-0"><div className="w-36 shrink-0 text-[var(--text-3)]">{label}</div><div className="min-w-0 flex-1 break-words">{value}</div></div>
));
const Chip = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) => <button type="button" onClick={onClick} className={`rep-chip ${on ? 'on' : ''}`}>{children}</button>;

const hasNotes = (p: Parcel, items: ParcelDetail['items'] = [], followUps: ParcelDetail['followUps'] = []) => !!(p.notes?.trim() || items.some((i) => i.remark?.trim()) || followUps.length);
function PickupNotes({ p, items = [], followUps = [] }: { p: Parcel; items?: ParcelDetail['items']; followUps?: ParcelDetail['followUps'] }) {
  if (!hasNotes(p, items, followUps)) return null;
  const remarks = items.filter((i) => i.remark?.trim());
  return (
    <Section title="Notes from pickup — पिकअप के नोट्स">
      {p.notes?.trim() && <div className="whitespace-pre-wrap rounded-[10px] bg-[var(--surface-2)] p-2.5 text-[15px]">{p.notes}<div className="mt-1 text-[12px] text-[var(--text-4)]">{p.picked_by_name ? `${p.picked_by_name} · ` : ''}{dayTime(p.picked_at)}</div></div>}
      {remarks.map((i) => <div key={i.id} className="border-b border-[var(--border-soft)] py-2 text-[14.5px] last:border-0"><b>{i.item_name}</b> x{i.quantity}: {i.remark}</div>)}
      {followUps.map((f) => <div key={f.id} className="border-b border-[var(--border-soft)] py-2 last:border-0"><div className="whitespace-pre-wrap text-[14.5px]">{f.note}</div><div className="text-[12px] text-[var(--text-4)]">{f.actor_name ? `${f.actor_name} · ` : ''}{dayTime(Date.parse(f.created_at))}{f.next_at ? ` · next ${day(Date.parse(f.next_at))}` : ''}</div></div>)}
    </Section>
  );
}


export default function ReplacementApp() {
  const [phase, setPhase] = useState<'signin' | 'ready'>(getSession() ? 'ready' : 'signin');
  const [why, setWhy] = useState('');
  useEffect(() => { document.body.classList.add('s-app', 'rep'); const t = document.title; document.title = brandText('Avatar Replacement'); return () => { document.body.classList.remove('s-app', 'rep'); document.title = t; }; }, []);
  return (
    <>
      <style>{CSS}</style>
      {phase === 'signin' ? <SignIn why={why} onDone={() => { setWhy(''); setPhase('ready'); }} /> : <Depository onSignedOut={(m) => { setWhy(m); setPhase('signin'); }} />}
      <Toasts />
    </>
  );
}

function SignIn({ why, onDone }: { why: string; onDone: () => void }) {
  const [u, setU] = useState(''); const [p, setP] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(why);
  const go = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { await signIn(u, p); onDone(); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="min-h-[100dvh] bg-[var(--bg)]">
      <div className="px-6 pb-12 pt-16 text-white" style={{ background: 'linear-gradient(160deg,var(--band-1),var(--band-2))' }}>
        <div className="rep-h text-[26px]"><AppName /></div>
        <div className="mt-1 text-[14.5px] opacity-85">Replacement material · सामान की रसीद</div>
      </div>
      <form onSubmit={go} className="mx-auto -mt-7 max-w-[440px] px-4">
        <div className="rep-card">
          {err && <div className="mb-3"><Note tone="bad">{err}</Note></div>}
          <Field label="User ID"><Input autoComplete="username" value={u} onChange={(e) => setU(e.target.value)} autoCapitalize="none" /></Field>
          <Field label="Password / PIN"><Input type="password" autoComplete="current-password" value={p} onChange={(e) => setP(e.target.value)} /></Field>
          <Button type="submit" disabled={busy || !u.trim() || !p}>{busy ? 'Signing in…' : 'Sign in'}</Button>
          <div className="mt-3 text-center text-[12.5px] text-[var(--text-3)]">Same login as the Replacement phone app. Everything is saved on the server at once.</div>
        </div>
      </form>
    </div>
  );
}

function Depository({ onSignedOut }: { onSignedOut: (why: string) => void }) {
  const [rows, setRows] = useState<Parcel[] | null>(savedParcels());
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadedAt, setLoadedAt] = useState<number | null>(null);
  const [company, setCompany] = useState(chosenCompany());
  const [scope, setScope] = useState<Scope | null>(savedScope());
  const me = getSession()!.user;
  const role = roleOf(me.role);
  const seq = useRef(0);
  const load = async () => {
    const mine = ++seq.current;
    setLoading(true);
    try {
      const got = await fetchParcels();
      if (mine !== seq.current) return;
      setRows(got); setErr(''); setLoadedAt(Date.now()); setScope(savedScope()); setCompany(chosenCompany());
    } catch (e) {
      if (mine !== seq.current) return;
      if (e instanceof SignedOut) { onSignedOut(e.message); return; }
      setErr(e instanceof Offline ? 'No internet. Showing the list from your last visit; saving needs the internet.' : (e as Error).message);
    } finally { if (mine === seq.current) setLoading(false); }
  };
  const switchCompany = (next: string) => { if (next === company) return; chooseCompany(next); setCompany(next); setRows(null); void load(); };
  useEffect(() => { void load(); const t = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 60_000); return () => window.clearInterval(t); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const out = async () => { await signOut(); onSignedOut(''); };
  const ctx: Ctx = { rows: rows || [], ready: rows !== null, err, loading, loadedAt, reload: load, me, role, signOut: out, company, scope, switchCompany };
  return (
    <div className="mx-auto min-h-[100dvh] max-w-[760px] bg-[var(--bg)] pb-[84px]">
      <Routes>
        <Route path="/rep" element={<Home c={ctx} />} />
        <Route path="/rep/add" element={can.add(role) ? <AddEntry c={ctx} /> : <Navigate to="/rep" replace />} />
        <Route path="/rep/saved/:code" element={<Saved c={ctx} />} />
        <Route path="/rep/search" element={<SearchScreen c={ctx} title="Search" hindi="खोजें" />} />
        <Route path="/rep/history" element={<SearchScreen c={ctx} title="All history" hindi="पूरा इतिहास" />} />
        <Route path="/rep/receive" element={can.receive(role) ? <Receive c={ctx} /> : <Navigate to="/rep" replace />} />
        <Route path="/rep/reports" element={can.reports(role) ? <Reports c={ctx} /> : <Navigate to="/rep" replace />} />
        <Route path="/rep/admin" element={can.admin(role) ? <Admin c={ctx} /> : <Navigate to="/rep" replace />} />
        <Route path="/rep/p/:id" element={<Detail c={ctx} />} />
        <Route path="/rep/centres" element={<CentresScreen c={ctx} />} />
        <Route path="/rep/centres/:id" element={<CentreScreen c={ctx} />} />
        <Route path="/rep/*" element={<Navigate to="/rep" replace />} />
      </Routes>
      <TabBar role={role} />
    </div>
  );
}
interface Ctx { rows: Parcel[]; ready: boolean; err: string; loading: boolean; loadedAt: number | null; reload: () => Promise<void>; me: { id: string; name: string; username: string; role: string }; role: Role; signOut: () => Promise<void>; company: string; scope: Scope | null; switchCompany: (c: string) => void }

function CompanySwitch({ c }: { c: Ctx }) {
  const list = c.scope?.companies?.length ? c.scope.companies : [];
  if (!c.scope || c.scope.locked || list.length < 2) return null;
  return (
    <div role="tablist" aria-label="Company" className="grid gap-1 rounded-[12px] bg-[var(--surface-3)] p-1" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(${list.length > 3 ? 96 : 80}px, 1fr))` }}>
      {list.map((id) => {
        const on = sameCompany(id, c.company);
        return <button key={id} type="button" role="tab" aria-selected={on} onClick={() => c.switchCompany(id)}
          className={`min-h-[42px] rounded-[9px] text-[14.5px] font-semibold ${on ? 'bg-white text-[var(--accent-text)] shadow-[0_1px_2px_rgba(15,23,42,.12)]' : 'text-[var(--text-3)]'}`}>{companyShort(id)}</button>;
      })}
    </div>
  );
}

function TabBar({ role }: { role: Role }) {
  const nav = useNavigate(); const at = useLocation().pathname;
  const tabs: [string, string, string][] = [['/rep', 'Home', 'M3 11l9-7 9 7v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z']];
  if (can.add(role)) tabs.push(['/rep/add', 'Add', 'M12 5v14M5 12h14']);
  tabs.push(['/rep/search', 'Search', 'M11 4a7 7 0 100 14 7 7 0 000-14zM21 21l-4.3-4.3']);
  if (can.receive(role)) tabs.push(['/rep/receive', 'Receive', 'M5 13l4 4L19 7']);
  if (!can.admin(role)) tabs.push(['/rep/centres', 'Centres', ICON.centre]);
  if (can.admin(role)) tabs.push(['/rep/admin', 'Admin', 'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z']);
  const active = (to: string) => (to === '/rep' ? at === '/rep' : at.startsWith(to));
  return (
    <nav className="fixed bottom-0 left-0 right-0 z-20 border-t border-[var(--border)] bg-white" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="mx-auto flex max-w-[760px]">
        {tabs.map(([to, label, d]) => (
          <button key={to} type="button" onClick={() => nav(to)} className="flex min-h-[64px] flex-1 flex-col items-center justify-center gap-1 text-[12px] font-semibold" style={{ color: active(to) ? 'var(--accent)' : 'var(--text-3)' }}>
            <span className={`grid h-8 w-14 place-items-center rounded-full ${active(to) ? 'bg-[var(--accent-soft)]' : ''}`}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
            </span>
            {label}
          </button>
        ))}
      </div>
    </nav>
  );
}

function TopBar({ title, hindi, right }: { title: string; hindi?: string; right?: React.ReactNode }) {
  const nav = useNavigate();
  return (
    <header className="sticky top-0 z-10 flex min-h-[60px] items-center gap-1 border-b border-[var(--border)] bg-[var(--bg)] px-2" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
      <button type="button" aria-label="Back" onClick={() => (window.history.length > 1 ? nav(-1) : nav('/rep'))} className="grid h-11 w-11 place-items-center rounded-full active:bg-[var(--surface-3)]">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 6l-6 6 6 6" /></svg>
      </button>
      <div className="min-w-0 flex-1"><div className="rep-h break-words text-[18px]">{title}</div>{hindi && <div className="text-[11.5px] text-[var(--text-3)]">{hindi}</div>}</div>
      {right}
    </header>
  );
}

function BundleRow({ p, role, onClick }: { p: Parcel; role: Role; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="rep-card s-press block w-full text-left !p-3.5">
      <div className="flex items-center gap-2.5">
        <span className="rep-h text-[20px] tracking-[0.04em] text-[var(--accent)]">{codeFor(p, role)}</span>
        <span className="min-w-0 flex-1 break-words text-[16px] font-semibold">{p.party_name || '(no party name)'}</span>
        {delayed(p) && <span className="shrink-0 text-[13px] font-semibold text-[var(--bad)]">{ageDays(p)} days</span>}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5"><StatusBadge p={p} />{p.priority === 'URGENT' && <Badge tone="bad">Urgent</Badge>}</div>
      <div className="mt-1.5 text-[13.5px] text-[var(--text-3)]">{PLACE[p.holding_location][0]}{p.location_details ? ` — ${p.location_details}` : ''}{p.picked_by_name ? ` · by ${p.picked_by_name}` : ''}</div>
      {p.notes?.trim() && <div className="mt-1.5 line-clamp-2 text-[13.5px]"><span className="font-semibold text-[var(--accent)]">Note:</span> {p.notes}</div>}
    </button>
  );
}


function Home({ c }: { c: Ctx }) {
  const nav = useNavigate();
  const centres = useCentres(c.company);
  const due = centres?.filter((x) => x.due).length || 0;
  const short = centres?.filter((x) => x.shortCount > 0).length || 0;
  const centreLine = !centres ? 'Visit every 2 months: collect used, leave fresh' : [due ? `${due} visit${due === 1 ? '' : 's'} due` : 'No visit due', short ? `${short} running short` : ''].filter(Boolean).join(' · ');
  const [confirmOut, setConfirmOut] = useState(false);
  const t0 = startOfToday();
  const r = c.rows;
  const stats = {
    pending: r.filter((p) => !p.received && !closed(p.status)).length,
    pickedToday: r.filter((p) => (p.picked_at || 0) >= t0).length,
    receivedToday: r.filter((p) => p.received && (p.received_at || 0) >= t0).length,
    delayed: r.filter(delayed).length,
    atTransport: r.filter((p) => !p.received && p.holding_location === 'AT_TRANSPORT').length,
    atMarket: r.filter((p) => !p.received && p.holding_location === 'AT_RETAILER').length,
    withPickup: r.filter((p) => !p.received && p.holding_location === 'WITH_PICKUP').length,
  };
  const follow = r.filter(delayed).sort((a, b) => (a.picked_at || 0) - (b.picked_at || 0));
  const Stat = ({ label, value, to, alert }: { label: string; value: number; to: string; alert?: boolean }) => (
    <button type="button" onClick={() => nav(to)} className="rep-card s-press min-h-[80px] text-left !p-3.5">
      <div className={`rep-h text-[28px] leading-none ${alert && value ? 'text-[var(--bad)]' : ''}`}>{value}</div><div className="mt-1.5 text-[13.5px] font-medium text-[var(--text-3)]">{label}</div>
    </button>
  );
  const Where = ({ label, value, to }: { label: string; value: number; to: string }) => (
    <button type="button" onClick={() => nav(to)} className="s-press flex-1 py-1 text-center">
      <div className="rep-h text-[20px] leading-none">{value}</div><div className="mt-1 text-[12.5px] text-[var(--text-3)]">{label}</div>
    </button>
  );
  return (
    <main className="space-y-3.5 px-4 pt-5" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 20px)' }}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="rep-h text-[22px]">Replacement material</div>
          <div className="text-[13.5px] text-[var(--text-3)]">{c.me.name || 'Staff'} · {ROLE[c.role][0]} / {ROLE[c.role][1]}{c.scope?.locked ? ` · ${companyName(c.company)}` : ''}</div>
          <div className={`mt-1 flex items-center gap-1.5 text-[13px] ${c.err ? 'text-[var(--bad)]' : 'text-[var(--text-4)]'}`}>
            <span className="min-w-0">{c.err || (c.loading ? 'Loading…' : c.loadedAt ? `Updated ${ago(c.loadedAt)}` : 'Saved on the server')}</span>
            <button type="button" onClick={() => void c.reload()} className="shrink-0 font-semibold text-[var(--accent)]">Refresh</button>
          </div>
        </div>
        <button type="button" onClick={() => setConfirmOut(true)} aria-label="Log out" className="grid h-11 w-11 place-items-center rounded-full active:bg-[var(--surface-3)]">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9" /></svg>
        </button>
      </div>
      <CompanySwitch c={c} />
      <button type="button" onClick={() => nav('/rep/search')} className="flex min-h-[48px] w-full items-center gap-2.5 rounded-[12px] border border-[var(--border)] bg-white px-3.5 text-left text-[15px] text-[var(--text-3)]">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M11 4a7 7 0 100 14 7 7 0 000-14zM21 21l-4.3-4.3" /></svg>
        Search CN, party, mobile, item…
      </button>
      {confirmOut && (
        <div className="rep-card">
          <div className="font-semibold">Log out?</div>
          <div className="mt-1 text-[14px] text-[var(--text-3)]">Everything you entered is already saved on the server.</div>
          <div className="mt-3 grid grid-cols-2 gap-2"><Button tone="quiet" onClick={() => setConfirmOut(false)}>Cancel</Button><Button onClick={() => void c.signOut()}>Log out</Button></div>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Stat label="Pending" value={stats.pending} to="/rep/history?f=pending" />
        <Stat label="Delayed" value={stats.delayed} to="/rep/history?f=delayed" alert />
        <Stat label="Picked today" value={stats.pickedToday} to="/rep/history?f=today" />
        <Stat label="Received today" value={stats.receivedToday} to="/rep/history?f=receivedToday" />
      </div>
      <div className="rep-card flex divide-x divide-[var(--border-soft)] !px-1 !py-3">
        <Where label="With staff" value={stats.withPickup} to="/rep/history?loc=WITH_PICKUP" />
        <Where label="At market" value={stats.atMarket} to="/rep/history?loc=AT_RETAILER" />
        <Where label="At transport" value={stats.atTransport} to="/rep/history?loc=AT_TRANSPORT" />
      </div>
      { }
      <div className="rep-card !py-0">
        <ActionRow label="Service centres" sub={centreLine} d={ICON.centre} onClick={() => nav('/rep/centres')} />
        <ActionRow label="All history" d={ICON.history} onClick={() => nav('/rep/history')} />
        {can.reports(c.role) && <ActionRow label="Reports" sub="Delayed, staff, party, place · Excel" d={ICON.chart} onClick={() => nav('/rep/reports')} />}
      </div>
      <h2 className="rep-h pt-1 text-[17px]">Needs follow-up today</h2>
      {!c.ready ? <div className="rep-card text-center text-[var(--text-3)]">Loading…</div>
        : follow.length ? <div className="space-y-2.5">{follow.map((p) => <BundleRow key={p.bundle_id} p={p} role={c.role} onClick={() => nav(`/rep/p/${p.bundle_id}`)} />)}</div>
          : <Empty title="Nothing overdue" sub="Every bundle picked up in the last two days is still on track." />}
      <div className="h-4" />
    </main>
  );
}


type Here = { lat: number; lng: number; acc: number } | null;
type Asking = 'asking' | 'on' | 'off' | 'none';
type SavedState = { loyalty: { ok: boolean; error?: string; units: number; cn: string; ask: Parameters<typeof collectLoyalty>[0] } | null };
function useHere() {
  const [here, setHere] = useState<Here>(null);
  const [state, setState] = useState<Asking>('asking');
  const ask = () => {
    if (!('geolocation' in navigator)) { setState('none'); return; }
    setState('asking');
    navigator.geolocation.getCurrentPosition(
      (p) => { setHere({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy) }); setState('on'); },
      () => setState('off'),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    );
  };
  useEffect(() => { ask(); }, []);
  return { here, state, ask };
}
const kmWords = (k: number | null) => (k == null ? '' : k < 1 ? `${Math.max(10, Math.round(k * 100) * 10)} m` : `${k < 10 ? k.toFixed(1) : Math.round(k)} km`);
const partyLine = (p: PickupParty) => [p.town, p.km != null ? `${kmWords(p.km)}${p.near === 'town' ? ' (town)' : ''}` : '', p.mobile].filter(Boolean).join(' · ');

const PartyRow = ({ p, onPick }: { p: PickupParty; onPick: (p: PickupParty) => void }) => (
  <button type="button" onClick={() => onPick(p)} className="rep-row px-3">
    <span className="min-w-0 flex-1 py-2"><span className="block break-words font-semibold">{p.ledger}</span>
      {partyLine(p) && <span className="block break-words text-[12.5px] text-[var(--text-3)]">{partyLine(p)}</span>}</span>
    {p.waiting > 0 && <Badge tone="warn">{p.waiting} pcs waiting</Badge>}
  </button>
);

function PartySuggest({ q, here, onPick }: { q: string; here: Here; onPick: (p: PickupParty) => void }) {
  const [list, setList] = useState<PartyList | null>(null);
  const [err, setErr] = useState('');
  const lat = here?.lat ?? null; const lng = here?.lng ?? null;
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      fetchParties(q.trim(), lat, lng).then((r) => { if (live) { setList(r); setErr(''); } }).catch((e) => { if (live) setErr((e as Error).message); });
    }, q.trim() ? 250 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [q, lat, lng]);
  if (err) return <div className="mb-3 text-[13px] text-[var(--text-3)]">Tally parties: {err} You can still type the name.</div>;
  if (!list) return <div className="mb-3 text-[13px] text-[var(--text-3)]">Finding the Tally parties…</div>;
  const box = 'mb-3 overflow-hidden rounded-[12px] border border-[var(--border)] bg-white';
  const loyaltyOff = !list.loyalty.ok && <div className="mb-3 text-[12.5px] text-[var(--text-3)]">Loyalty app: {list.loyalty.error || 'not answering'}</div>;
  if (q.trim()) {
    return (<>
      {list.rows.length
        ? <div className={box}>{list.rows.slice(0, 8).map((p) => <PartyRow key={p.key} p={p} onPick={onPick} />)}</div>
        : <div className="mb-3 text-[13px] text-[var(--text-3)]">No Tally party matches “{q.trim()}”. The name is saved as you typed it.</div>}
      {loyaltyOff}
    </>);
  }
  const waitingKeys = new Set(list.waiting.map((p) => p.key));
  const nearest = list.located ? list.rows.filter((p) => p.km != null && !waitingKeys.has(p.key)).slice(0, 6) : [];
  return (<>
    {list.waiting.length > 0 && (<>
      <div className="mb-1.5 text-[12.5px] font-bold text-[var(--warn)]">Pieces waiting in the Loyalty app</div>
      <div className={box}>{list.waiting.slice(0, 8).map((p) => <PartyRow key={p.key} p={p} onPick={onPick} />)}</div>
    </>)}
    {nearest.length > 0 && (<>
      <div className="mb-1.5 text-[12.5px] font-bold text-[var(--text-3)]">Nearest to you</div>
      <div className={box}>{nearest.map((p) => <PartyRow key={p.key} p={p} onPick={onPick} />)}</div>
    </>)}
    {loyaltyOff}
  </>);
}

function LoyaltyPanel({ data, err, skip, setSkip, retry }: { data: LoyaltyWaiting | null; err: string; skip: Set<number>; setSkip: (s: Set<number>) => void; retry: () => void }) {
  if (err || (data && !data.ok)) {
    return (<Section title="Loyalty app — लॉयल्टी ऐप">
      <Note tone="warn">Could not check the Loyalty app: {err || data?.error}</Note>
      <div className="mt-2"><Button tone="quiet" small onClick={retry}>Check again</Button></div>
    </Section>);
  }
  if (!data) return <Section title="Loyalty app — लॉयल्टी ऐप"><div className="text-[14px] text-[var(--text-3)]">Checking what this shop replaced…</div></Section>;
  const last = data.lastPickup && <div className="mt-2 text-[13px] text-[var(--text-3)]">Last pickup: {day(data.lastPickup.at)} · {data.lastPickup.units} pcs{data.lastPickup.cn ? ` · CN ${data.lastPickup.cn}` : ''}</div>;
  if (!data.units) {
    return (<Section title="Loyalty app — लॉयल्टी ऐप">
      <div className="text-[14px] text-[var(--text-2)]">Nothing waiting. {data.member ? `${data.member.name} has` : 'This shop has'} not listed any replaced pieces in the Loyalty app.</div>
      {last}
    </Section>);
  }
  const taking = data.summary.filter((s) => !skip.has(s.productId)).reduce((a, s) => a + s.qty, 0);
  return (
    <Section title="Replaced in the Loyalty app — बदला गया सामान">
      <div className="flex items-baseline gap-2"><span className="rep-h text-[30px] leading-none">{data.units}</span><span className="text-[14px] text-[var(--text-2)]">pcs to collect{data.member ? ` from ${data.member.name}` : ''}</span></div>
      <div className="mt-3 overflow-hidden rounded-[12px] border border-[var(--border)] bg-white">
        {data.summary.map((s) => {
          const on = !skip.has(s.productId);
          return (
            <label key={s.productId} className="rep-row cursor-pointer px-3">
              <input type="checkbox" checked={on} onChange={() => { const n = new Set(skip); if (on) n.add(s.productId); else n.delete(s.productId); setSkip(n); }} className="h-5 w-5 shrink-0 accent-[#1565C0]" />
              <span className={`min-w-0 flex-1 py-2 ${on ? '' : 'text-[var(--text-4)] line-through'}`}><b className="tabular-nums">{s.qty}</b> × {s.name}</span>
              {s.outOfCover > 0 && <Badge tone="warn">{s.outOfCover} past cover</Badge>}
            </label>
          );
        })}
      </div>
      <div className="mt-2 text-[12.5px] text-[var(--text-3)]">{taking === data.units ? 'Taking all of them. Untick what you are not taking today.' : `Taking ${taking} of ${data.units} pcs. The rest stays waiting.`}</div>
      <details className="mt-2 text-[13px]">
        <summary className="rep-link cursor-pointer">See each entry ({data.lines.length})</summary>
        <div className="mt-1.5 space-y-1 text-[var(--text-2)]">
          {data.lines.map((l) => (
            <div key={l.id}>• {l.qty} × {l.product.name} — {l.how === 'qr' ? `QR, replaced ${day(l.at)}` : `${l.writtenOn ? `date on it ${l.writtenOn}` : 'no date written'}, listed ${day(l.at)}`}{l.otherBrand ? ` · shop gave ${l.otherBrand} (our piece was out of stock)` : ''}{l.inCover === false ? ' · past cover' : ''}{l.note ? ` · ${l.note}` : ''}</div>
          ))}
        </div>
      </details>
      {last}
    </Section>
  );
}

function AddEntry({ c }: { c: Ctx }) {
  const nav = useNavigate();
  const [f, setF] = useState({ party_name: '', party_mobile: '', area: '', location_details: '', transport_name: '', lr_number: '', notes: '' });
  const [extra, setExtra] = useState<{ name: string; mobile: string }[]>([]);
  const [items, setItems] = useState<{ name: string; qty: string; remark: string }[]>([{ name: '', qty: '1', remark: '' }]);
  const [place, setPlace] = useState<Place>('WITH_PICKUP');
  const [urgent, setUrgent] = useState(false);
  const [sms, setSms] = useState(false);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const [dupes, setDupes] = useState<Parcel[] | null>(null);
  const { here, state: hereState, ask } = useHere();
  const [picked, setPicked] = useState<PickupParty | null>(null);
  const [loyalty, setLoyalty] = useState<LoyaltyWaiting | null>(null); const [loyaltyErr, setLoyaltyErr] = useState('');
  const [skip, setSkip] = useState<Set<number>>(new Set());
  const [cn, setCn] = useState('');
  const [byHand, setByHand] = useState(false);
  const loadLoyalty = (p: PickupParty) => {
    setLoyalty(null); setLoyaltyErr('');
    fetchLoyalty(p.key).then((r) => setLoyalty(r)).catch((e) => setLoyaltyErr((e as Error).message));
  };
  const pick = (p: PickupParty) => {
    setPicked(p); setSkip(new Set()); setErr('');
    setF({ ...f, party_name: p.ledger, party_mobile: f.party_mobile.trim() ? f.party_mobile : p.mobile, area: f.area.trim() ? f.area : p.town });
    loadLoyalty(p);
  };
  const unpick = () => { setPicked(null); setLoyalty(null); setLoyaltyErr(''); setSkip(new Set()); setF({ ...f, party_name: '' }); };
  const taking = picked && loyalty?.ok ? loyalty.summary.filter((s) => !skip.has(s.productId)) : [];
  const takingIds = taking.flatMap((s) => s.ids);
  const fromLoyalty = taking.map((s) => ({ name: s.name, qty: s.qty, remark: s.outOfCover ? `Loyalty app · ${s.outOfCover} past cover` : 'Loyalty app' }));
  const handItems = items.filter((i) => i.name.trim()).map((i) => ({ name: i.name.trim(), qty: Number(i.qty), remark: i.remark }));
  const clean = [...fromLoyalty, ...handItems];
  const cnNo = cn.trim();
  const persist = async () => {
    setBusy(true); setErr(''); setDupes(null);
    try {
      const notes = cnNo ? `CN ${cnNo}${f.notes.trim() ? `\n${f.notes.trim()}` : ''}` : f.notes;
      const r = await createParcel({ ...f, notes, extra_parties: extra, holding_location: place, urgent, items: clean, ...(picked && picked.ledger === f.party_name.trim() ? { party_ledger: picked.ledger } : {}) }, c.me, c.rows.map((p) => p.code));
      if (!r.ok || !r.code) { setErr(r.error || 'Not saved.'); return; }
      let marked: SavedState['loyalty'] = null;
      if (picked && takingIds.length) {
        const ask2 = { key: picked.key, ids: takingIds, cn: cnNo, parcel: r.code, lat: here?.lat ?? null, lng: here?.lng ?? null };
        const units = taking.reduce((a, s) => a + s.qty, 0);
        try { const m = await collectLoyalty(ask2); marked = { ok: m.ok, error: m.error, units, cn: cnNo, ask: ask2 }; } catch (e) { marked = { ok: false, error: (e as Error).message, units, cn: cnNo, ask: ask2 }; }
      }
      await c.reload();
      if (sms && f.party_mobile.trim()) window.location.href = smsLink(f.party_mobile, pickupMessage({ code: r.code, picked_by_name: c.me.name }, clean));
      nav(`/rep/saved/${r.code}`, { replace: true, state: { loyalty: marked } satisfies SavedState });
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const save = () => {
    if (!f.party_name.trim()) { setErr('Customer / Party name is required.'); return; }
    if (c.role === 'COLLECT' && (!picked || picked.ledger !== f.party_name.trim())) { setErr('Pick one of your shops from the list.'); return; }
    if (takingIds.length && !cnNo) { setErr('Type the CN number to collect the Loyalty app pieces.'); return; }
    if (!cnNo && !clean.length) { setErr('Type the CN number, or add the items by hand.'); return; }
    const blank = byHand ? items.findIndex((i) => !i.name.trim()) : -1;
    if (blank >= 0) { setErr(`Item ${blank + 1} has no name. Write what was collected, or tap Remove.`); return; }
    const noQty = handItems.find((i) => !(i.qty >= 1));
    if (noQty) { setErr(`Write how many pieces of ${noQty.name}: 1 or more.`); return; }
    const t0 = startOfToday();
    const same = c.rows.filter((p) => (p.picked_at || 0) >= t0 && p.party_name.trim().toLowerCase() === f.party_name.trim().toLowerCase());
    if (same.length) { setDupes(same); return; }
    void persist();
  };
  return (
    <div>
      <TopBar title="Add New Entry" hindi="नई एंट्री" />
      <main className="space-y-3.5 px-4 pt-3">
        <div className="text-[13.5px] text-[var(--text-3)]">Saving for <b className="text-[var(--text)]">{companyName(c.company)}</b></div>
        <Section title="Customer details">
          {picked ? (
            <div className="mb-3 flex items-start gap-3 rounded-[12px] border border-[var(--accent-line)] bg-[var(--accent-soft)] p-3">
              <div className="min-w-0 flex-1">
                <div className="text-[11.5px] font-bold text-[var(--accent-text)]">Tally party</div>
                <div className="font-semibold">{picked.ledger}</div>
                {partyLine(picked) && <div className="text-[13px] text-[var(--text-3)]">{partyLine(picked)}</div>}
              </div>
              <button type="button" onClick={unpick} className="rep-link">Change</button>
            </div>
          ) : (<>
            <div className="mb-2 flex items-center gap-2 text-[12.5px] text-[var(--text-3)]">
              {hereState === 'asking' && <span>Finding where you are…</span>}
              {hereState === 'on' && here && <span>Nearest shops first · your location (±{here.acc} m)</span>}
              {hereState === 'off' && (<><span>Location is off, so shops are not sorted by distance.</span><button type="button" onClick={ask} className="rep-link text-[13px]">Use my location</button></>)}
            </div>
            <Field label="Customer / Party name *"><Input value={f.party_name} onChange={(e) => { setF({ ...f, party_name: e.target.value }); setErr(''); }} placeholder="Type the shop's name, town or mobile" /></Field>
            <PartySuggest q={f.party_name} here={here} onPick={pick} />
          </>)}
          <Field label="Mobile number"><Input inputMode="tel" value={f.party_mobile} onChange={(e) => setF({ ...f, party_mobile: e.target.value })} /></Field>
          {extra.map((x, i) => (
            <div key={i} className="mb-3 flex items-end gap-2">
              <div className="flex-[1.4]"><Field label={`Customer ${i + 2}`}><Input value={x.name} onChange={(e) => setExtra(extra.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))} /></Field></div>
              <div className="flex-1"><Field label="Mobile"><Input inputMode="tel" value={x.mobile} onChange={(e) => setExtra(extra.map((y, j) => (j === i ? { ...y, mobile: e.target.value } : y)))} /></Field></div>
              <button type="button" aria-label={`Remove customer ${i + 2}`} onClick={() => setExtra(extra.filter((_, j) => j !== i))} className="mb-4 grid h-11 w-11 place-items-center rounded-full text-[var(--bad)]">✕</button>
            </div>
          ))}
          <button type="button" onClick={() => setExtra([...extra, { name: '', mobile: '' }])} className="mb-3 text-[14px] font-semibold text-[var(--accent)]">+ {extra.length ? 'Add one more customer' : 'Add another customer'}</button>
          <Field label="Area / market"><Input value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })} /></Field>
          {f.party_mobile.trim() && (
            <label className="flex items-center gap-3 text-[15px]"><input type="checkbox" checked={sms} onChange={(e) => setSms(e.target.checked)} className="h-5 w-5 accent-[#1565C0]" />
              <span><span className="font-semibold">Open confirmation SMS</span><span className="block text-[12px] text-[var(--text-3)]">Messages opens with the code filled in; tap Send.</span></span></label>
          )}
        </Section>
        {picked && <LoyaltyPanel data={loyalty} err={loyaltyErr} skip={skip} setSkip={setSkip} retry={() => loadLoyalty(picked)} />}
        <Section title="CN number — सीएन नंबर">
          <Field label={takingIds.length ? 'CN no. *' : 'CN no.'}><Input value={cn} onChange={(e) => { setCn(e.target.value.slice(0, 40)); setErr(''); }} autoCapitalize="characters" placeholder="e.g. RPL/25-26/0042" /></Field>
          {!byHand && <button type="button" onClick={() => setByHand(true)} className="rep-link">+ Add items by hand</button>}
        </Section>
        {byHand && <Section title="Items collected — सामान">
          {items.map((it, i) => (
            <div key={i} className="mb-3 rounded-[12px] border border-[var(--border)] bg-[var(--surface-2)] p-3">
              <div className="mb-2 flex items-center justify-between"><span className="font-semibold">Item {i + 1}</span><button type="button" onClick={() => { if (items.length > 1) setItems(items.filter((_, j) => j !== i)); else { setItems([{ name: '', qty: '1', remark: '' }]); setByHand(false); } setErr(''); }} className="text-[13px] font-semibold text-[var(--bad)]">Remove</button></div>
              <Field label="Item name"><Input value={it.name} onChange={(e) => { setItems(items.map((x, j) => (j === i ? { ...x, name: e.target.value } : x))); setErr(''); }} /></Field>
              <Field label="Quantity"><Input inputMode="numeric" value={it.qty} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, qty: e.target.value.replace(/\D/g, '').slice(0, 4) } : x)))} /></Field>
              <Field label="Problem / remark"><Input value={it.remark} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, remark: e.target.value } : x)))} /></Field>
            </div>
          ))}
          <Button tone="quiet" onClick={() => setItems([...items, { name: '', qty: '1', remark: '' }])}>+ Add more item</Button>
        </Section>}
        <Section title="Where is it kept? — कहाँ रखा है?">
          <div className="mb-3 flex flex-wrap gap-2">{PLACES.map((l) => <Chip key={l} on={place === l} onClick={() => setPlace(l)}>{PLACE[l][0]}</Chip>)}</div>
          <Field label="Location details"><Input value={f.location_details} onChange={(e) => setF({ ...f, location_details: e.target.value })} placeholder="e.g. Kept at Lakeview Electricals counter" /></Field>
          {place === 'AT_TRANSPORT' && (<>
            <Field label="Transport name"><Input value={f.transport_name} onChange={(e) => setF({ ...f, transport_name: e.target.value })} /></Field>
            <Field label="LR number"><Input value={f.lr_number} onChange={(e) => setF({ ...f, lr_number: e.target.value })} /></Field>
          </>)}
        </Section>
        <Section title="Final details">
          <div className="mb-3 flex flex-wrap gap-2"><Chip on={!urgent} onClick={() => setUrgent(false)}>Normal / सामान्य</Chip><Chip on={urgent} onClick={() => setUrgent(true)}>Urgent / जरूरी</Chip></div>
          <Field label="Notes"><TextArea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} rows={3} /></Field>
        </Section>
        {err && <Note tone="bad">{err}</Note>}
        {dupes && (
          <div className="rep-card border-[var(--warn)]">
            <div className="font-semibold">Possible duplicate</div>
            <div className="mt-1 text-[14px]">An entry for “{f.party_name.trim()}” was already made today:</div>
            {dupes.map((d) => <div key={d.bundle_id} className="text-[14px]">• Code {d.code} — {dayTime(d.picked_at)} by {d.picked_by_name}</div>)}
            <div className="mt-1 text-[13px] text-[var(--text-3)]">Save anyway if this is a separate pickup.</div>
            <div className="mt-3 grid grid-cols-2 gap-2"><Button tone="quiet" onClick={() => setDupes(null)}>Let me check</Button><Button onClick={() => void persist()} disabled={busy}>Save anyway</Button></div>
          </div>
        )}
        <div className="sticky bottom-[80px] pb-2 pt-1"><Button onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save entry'}</Button></div>
      </main>
    </div>
  );
}

function Saved({ c }: { c: Ctx }) {
  const { code } = useParams(); const nav = useNavigate(); const loc = useLocation();
  const p = c.rows.find((r) => r.code === code) || null;
  const [detail, setDetail] = useState<ParcelDetail | null>(null);
  const [mark, setMark] = useState<SavedState['loyalty']>((loc.state as SavedState | null)?.loyalty ?? null);
  const [trying, setTrying] = useState(false);
  const markAgain = async () => {
    if (!mark) return;
    setTrying(true);
    let next = mark;
    try { const m = await collectLoyalty(mark.ask); next = { ...mark, ok: m.ok, error: m.error }; } catch (e) { next = { ...mark, ok: false, error: (e as Error).message }; }
    setMark(next); setTrying(false);
    nav(loc.pathname, { replace: true, state: { loyalty: next } satisfies SavedState });
  };
  useEffect(() => { if (p) fetchDetail(p.bundle_id).then(setDetail).catch(() => {}); }, [p?.bundle_id]); // eslint-disable-line react-hooks/exhaustive-deps
  const items = detail?.items || [];
  const pcs = items.reduce((a, i) => a + (Number(i.quantity) || 0), 0);
  return (
    <main className="px-6 pt-10 text-center">
      <svg className="mx-auto" width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="#1565C0" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M8 12l3 3 5-6" /></svg>
      <div className="rep-h mt-3 text-[22px]">Entry saved</div>
      <div className="mt-6 rounded-[20px] bg-[var(--accent-soft)] p-6 text-[var(--accent-text)]">
        <div className="text-[12.5px] font-bold">Depository code</div>
        <div className="rep-h mt-1 text-[56px] leading-none tracking-[0.08em]">{code}</div>
      </div>
      <div className="mt-4 text-[17px] font-semibold">Write this code on the packed material.</div>
      <div className="text-[14px] text-[var(--text-3)]">यह कोड सामान पर लिखें।</div>
      {p && <div className="mt-1 text-[14px] text-[var(--text-3)]">{p.party_name} · {pcs || '…'} pcs · {PLACE[p.holding_location][0]}</div>}
      {mark && (mark.ok
        ? <div className="mx-auto mt-4 max-w-[420px] text-left"><Note tone="ok">Marked collected in the Loyalty app: {mark.units} pcs · CN {mark.cn}</Note></div>
        : (
          <div className="mx-auto mt-4 max-w-[420px] space-y-2 text-left">
            <Note tone="warn">The entry is saved, but the Loyalty app was not marked: {mark.error}</Note>
            <Button tone="quiet" onClick={() => void markAgain()} disabled={trying}>{trying ? 'Trying…' : 'Mark in the Loyalty app again'}</Button>
          </div>
        ))}
      <div className="mx-auto mt-6 max-w-[420px] space-y-2.5">
        {p && <Button onClick={() => void shareText(slipText(p, items), 'Share slip')}>Share / print slip</Button>}
        <div className={`grid gap-2.5 ${p?.party_mobile ? 'grid-cols-2' : ''}`}>
          {p?.party_mobile && <a href={whatsappLink(p.party_mobile, slipText(p, items))} target="_blank" rel="noreferrer" className="s-press flex min-h-[50px] items-center justify-center rounded-[var(--r-md)] border border-[var(--border)] bg-white font-semibold">WhatsApp</a>}
          <Button tone="quiet" onClick={() => nav('/rep/add', { replace: true })}>Add another</Button>
        </div>
        <div className="flex justify-center gap-6 pt-2">
          {p && <button type="button" onClick={() => nav(`/rep/p/${p.bundle_id}`)} className="rep-link">Open this entry</button>}
          <button type="button" onClick={() => nav('/rep', { replace: true })} className="rep-link">Dashboard</button>
        </div>
      </div>
    </main>
  );
}


function SearchScreen({ c, title, hindi }: { c: Ctx; title: string; hindi: string }) {
  const nav = useNavigate();
  const qs = new URLSearchParams(useLocation().search);
  const [q, setQ] = useState('');
  const [quick, setQuick] = useState<string>(qs.get('f') || '');
  const [loc, setLoc] = useState<Place | ''>((qs.get('loc') as Place) || '');
  const [st, setSt] = useState<Status | ''>('');
  const t0 = startOfToday();
  const textOf = (b: Parcel) => [b.code, b.party_name, b.party_mobile, b.area, b.location_details, b.picked_by_name, b.received_by_name, b.transport_name, b.lr_number, b.extra_parties, b.item_names, b.notes,
    PLACE[b.holding_location]?.[0], STATUS[b.status]?.[0], b.picked_at ? day(b.picked_at) : ''];
  const shown = fuzzyRank(c.rows.filter((b) => (quick !== 'notes' || !!b.notes?.trim())
    && (quick !== 'pending' || (!b.received && !closed(b.status))) && (quick !== 'received' || b.received) && (quick !== 'delayed' || delayed(b)) && (quick !== 'urgent' || b.priority === 'URGENT')
    && (quick !== 'today' || (b.picked_at || 0) >= t0) && (quick !== 'receivedToday' || (b.received && (b.received_at || 0) >= t0))
    && (!loc || (b.holding_location === loc && !b.received)) && (!st || b.status === st))
    .sort((a, b) => (b.picked_at || 0) - (a.picked_at || 0)), q, textOf);
  const toggle = (k: string) => setQuick(quick === k ? '' : k);
  return (
    <div>
      <TopBar title={title} hindi={`${hindi} · ${companyName(c.company)}`} />
      <main className="space-y-3 px-4 pt-3">
        <CompanySwitch c={c} />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="CN, party, mobile, item, place, transport…" autoFocus={title === 'Search'} />
        { }
        <div className="s-scroll-x">
          <Chip on={!quick} onClick={() => setQuick('')}>All</Chip>
          {(quick === 'today' || quick === 'receivedToday') && <Chip on onClick={() => setQuick('')}>{quick === 'today' ? 'Picked today' : 'Received today'} ✕</Chip>}
          <Chip on={quick === 'pending'} onClick={() => toggle('pending')}>Pending</Chip>
          <Chip on={quick === 'delayed'} onClick={() => toggle('delayed')}>Delayed</Chip>
          <Chip on={quick === 'urgent'} onClick={() => toggle('urgent')}>Urgent</Chip>
          <Chip on={quick === 'received'} onClick={() => toggle('received')}>Received</Chip>
          <Chip on={quick === 'notes'} onClick={() => toggle('notes')}>With notes</Chip>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <select aria-label="Location" className={`rep-select ${loc ? 'on' : ''}`} value={loc} onChange={(e) => setLoc(e.target.value as Place | '')}>
            <option value="">Any place</option>{PLACES.map((l) => <option key={l} value={l}>{PLACE[l][0]}</option>)}
          </select>
          <select aria-label="Status" className={`rep-select ${st ? 'on' : ''}`} value={st} onChange={(e) => setSt(e.target.value as Status | '')}>
            <option value="">Any status</option>{STATUSES.map((s) => <option key={s} value={s}>{STATUS[s][0]}</option>)}
          </select>
        </div>
        <div className="flex items-center justify-between text-[13px] text-[var(--text-3)]">
          <span>{shown.length} entr{shown.length === 1 ? 'y' : 'ies'}</span>
          {(quick || loc || st) && <button type="button" onClick={() => { setQuick(''); setLoc(''); setSt(''); }} className="font-semibold text-[var(--accent)]">Clear filters</button>}
        </div>
        {!c.ready ? <div className="rep-card text-center text-[var(--text-3)]">Loading…</div>
          : shown.length ? <div className="space-y-2.5">{shown.map((p) => <BundleRow key={p.bundle_id} p={p} role={c.role} onClick={() => nav(`/rep/p/${p.bundle_id}`)} />)}</div>
            : <Empty title="Nothing found" sub="Try the code, the customer's name or the mobile number." />}
      </main>
    </div>
  );
}


function Receive({ c }: { c: Ctx }) {
  const nav = useNavigate();
  const [code, setCode] = useState('');
  const [textMode, setTextMode] = useState(false);
  const [result, setResult] = useState<{ kind: 'none' | 'already' | 'cancelled' | 'many' | 'found'; list: Parcel[] } | null>(null);
  const [items, setItems] = useState<ParcelDetail['items']>([]);
  const [followUps, setFollowUps] = useState<ParcelDetail['followUps']>([]);
  const [partial, setPartial] = useState(false); const [missing, setMissing] = useState('');
  const [done, setDone] = useState<Parcel | null>(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const verify = async () => {
    setDone(null); setErr('');
    let all: Parcel[] = [];
    try { all = await findByCode(code); } catch (e) { setErr((e as Error).message); return; }
    const open = all.filter((p) => !p.received && !closed(p.status));
    const r = open.length === 1 ? { kind: 'found' as const, list: open } : open.length > 1 ? { kind: 'many' as const, list: open } : all.some((p) => p.received) ? { kind: 'already' as const, list: all.filter((p) => p.received) } : all.length ? { kind: 'cancelled' as const, list: all } : { kind: 'none' as const, list: [] };
    setResult(r);
    setItems([]); setFollowUps([]);
    if (r.kind === 'found' || r.kind === 'already' || r.kind === 'cancelled') { try { const d = await fetchDetail(r.list[0].bundle_id); setItems(d.items); setFollowUps(d.followUps || []); } catch {  } }
  };
  const confirm = async (p: Parcel) => {
    setBusy(true); setErr('');
    try {
      const status: Status = partial ? 'PARTIAL' : 'RECEIVED';
      const r = await moveParcel(p, { status, holding_location: 'AT_OFFICE', ...(partial ? { status_note: missing.trim() ? `Still missing: ${missing.trim()}` : 'Only part of the bundle arrived.' } : {}) });
      if (!r.ok) { setErr(r.error || 'Not saved.'); return; }
      await c.reload(); setDone(p); toast(partial ? 'Marked partially received.' : 'Marked received.');
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const p = result?.list[0];
  return (
    <main className="space-y-3.5 px-4" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 20px)' }}>
      <Bilingual en="Verify Received Code" hi="कोड डालकर रसीद पक्की करें" />
      <div className="text-[14px] text-[var(--text-3)]">{textMode ? 'Type the code written on the bundle as it is (an entry made on the PC: its CN / parcel code, e.g. R5-269-273).' : 'Enter the 4-digit code written on the bundle.'}</div>
      <input key={textMode ? 'text' : 'num'} value={code} onChange={(e) => { setCode(cleanTyped(e.target.value, textMode)); setResult(null); setDone(null); }} onKeyDown={(e) => { if (e.key === 'Enter' && readyToVerify(code, textMode)) void verify(); }}
        inputMode={textMode ? 'text' : 'numeric'} autoCapitalize={textMode ? 'characters' : undefined} autoFocus aria-label={textMode ? 'Code on the bundle' : '4-digit code'} className={`h-[84px] w-full rounded-[16px] border border-[var(--border-strong)] bg-white text-center outline-none focus:border-[var(--accent)] ${textMode ? 'text-[26px] tracking-[0.08em]' : 'text-[38px] tracking-[0.3em]'}`} />
      <button type="button" className="text-[14px] font-semibold text-[var(--accent)] underline" onClick={() => { setTextMode(!textMode); setCode(''); setResult(null); setDone(null); }}>
        {textMode ? 'Back to a 4-digit code' : 'Code has letters or dashes? (an entry made on the PC)'}
      </button>
      <Button onClick={() => void verify()} disabled={!readyToVerify(code, textMode)}>Verify code</Button>
      {err && <Note tone="bad">{err}</Note>}
      {result?.kind === 'none' && <Note tone="bad"><b>Code not found.</b> No open entry has code {code}. Check the number written on the bundle.</Note>}
      {result?.kind === 'already' && p && <Note tone="bad"><b>Already received.</b> Code {p.code} ({p.party_name}) was received by {p.received_by_name || 'the office'}{p.received_at ? ` on ${dayTime(p.received_at)}` : ''}.</Note>}
      {result?.kind === 'cancelled' && p && <Note tone="bad"><b>This entry was cancelled.</b> Code {p.code} ({p.party_name}) was never received. If the bundle is here, ask an Admin to make a new entry for it.</Note>}
      {(result?.kind === 'already' || result?.kind === 'cancelled') && p && <PickupNotes p={p} items={items} followUps={followUps} />}
      {result?.kind === 'many' && (<>
        <Note tone="bad"><b>More than one open entry uses this code.</b> Pick the right one by customer and date.</Note>
        <div className="space-y-2.5">{result.list.map((b) => <BundleRow key={b.bundle_id} p={b} role={c.role} onClick={() => nav(`/rep/p/${b.bundle_id}`)} />)}</div>
      </>)}
      {result?.kind === 'found' && p && (done ? (<>
        <Note tone="ok">{partial ? <><b>Partly received.</b> Code {p.code} from {p.party_name} stays open until the rest arrives.</> : <><b>Received.</b> Code {p.code} from {p.party_name} is now marked received at the office and locked.</>}</Note>
        {p.party_mobile && <a href={smsLink(p.party_mobile, receivedMessage(p))} className="s-press flex min-h-[48px] items-center justify-center rounded-[var(--r-md)] border border-[var(--border)] bg-white font-semibold">Tell the customer by SMS</a>}
        <Button tone="quiet" onClick={() => { setCode(''); setTextMode(false); setResult(null); setDone(null); setPartial(false); setMissing(''); }}>Verify another</Button>
      </>) : (<>
        <Section title="Bundle found">
          <Labeled label="Customer / party" value={p.party_name} /><Labeled label="Area" value={p.area} /><Labeled label="Picked by" value={p.picked_by_name} />
          <Labeled label="Picked on" value={dayTime(p.picked_at)} /><Labeled label="Currently at" value={PLACE[p.holding_location][0]} /><Labeled label="Location details" value={p.location_details} />
          <div className="mt-3 font-semibold">Items ({items.reduce((a, i) => a + (Number(i.quantity) || 0), 0)} pcs)</div>
          {items.map((i) => <div key={i.id} className="flex justify-between border-b border-[var(--border-soft)] py-1.5 last:border-0"><span>{i.item_name}</span><b>x{i.quantity}</b></div>)}
          {!items.length && p.item_names && <div className="text-[14px] text-[var(--text-3)]">{p.item_names}</div>}
        </Section>
        <PickupNotes p={p} items={items} followUps={followUps} />
        <label className="flex items-center gap-3 text-[15px]"><input type="checkbox" checked={partial} onChange={(e) => setPartial(e.target.checked)} className="h-5 w-5 accent-[#1565C0]" />
          <span><span className="font-semibold">Only part of the bundle arrived</span><span className="block text-[12px] text-[var(--text-3)]">Marks it Partially received instead of Received</span></span></label>
        {partial && <Field label="What is still missing?"><Input value={missing} onChange={(e) => setMissing(e.target.value.slice(0, 200))} placeholder="e.g. 2 fans" /></Field>}
        {p.status === 'PARTIAL' && !partial && <Note tone="warn">Part of this bundle came earlier. Confirm received only when everything has arrived.</Note>}
        <Button onClick={() => void confirm(p)} disabled={busy || (partial && p.status === 'PARTIAL')}>{busy ? 'Saving…' : partial ? 'Confirm partially received' : 'Confirm received'}</Button>
        <Button tone="quiet" onClick={() => nav(`/rep/p/${p.bundle_id}`)}>Open full details</Button>
      </>))}
      <div className="h-6" />
    </main>
  );
}


function Detail({ c }: { c: Ctx }) {
  const { id } = useParams();
  const p = useMemo(() => c.rows.find((r) => String(r.bundle_id) === String(id)) || null, [c.rows, id]);
  const [d, setD] = useState<ParcelDetail | null>(null);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const [codeTry, setCodeTry] = useState(''); const [partial, setPartial] = useState(false); const [missing, setMissing] = useState('');
  const fourDigit = /^\d{4}$/.test(String(p?.code || ''));
  const [move, setMove] = useState<{ place: Place; details: string; note: string; transport: string; lr: string } | null>(null);
  const [follow, setFollow] = useState<{ note: string; next: string } | null>(null);
  const [newItems, setNewItems] = useState<{ name: string; qty: string; remark: string }[] | null>(null);
  const [status, setStatus] = useState(false);
  const loadDetail = async () => { if (p) { try { setD(await fetchDetail(p.bundle_id)); } catch (e) { setErr((e as Error).message); } } };
  useEffect(() => { void loadDetail(); }, [p?.bundle_id, p?.updated_at]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!c.ready) return <div><TopBar title="Entry" /><main className="p-4 text-[var(--text-3)]">Loading…</main></div>;
  if (!p) return <div><TopBar title="Entry" /><main className="p-4"><Empty title="This entry is not on your list" /></main></div>;
  const run = async (fn: () => Promise<{ ok: boolean; error?: string }>, ok: string) => {
    setBusy(true); setErr('');
    try { const r = await fn(); if (!r.ok) { setErr(r.error || 'Not saved.'); return false; } toast(ok); await c.reload(); await loadDetail(); return true; }
    catch (e) { setErr((e as Error).message); return false; } finally { setBusy(false); }
  };
  const items = d?.items || [];
  const pcs = items.reduce((a, i) => a + (Number(i.quantity) || 0), 0);
  const parties = extraParties(p);
  const history = [
    ...(d?.events || []).map((e) => ({ at: e.created_at, text: `${e.from_status ? `${e.from_status} → ` : ''}${e.to_status}`, sub: [e.note, e.location ? e.location.replace(/_/g, ' ').toLowerCase() : ''].filter(Boolean).join(' · '), who: e.actor_name })),
  ].sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const locked = p.received;
  return (
    <div>
      <TopBar title={p.party_name || 'Entry'} hindi={`Code ${codeFor(p, c.role)}`} />
      <main className="space-y-3.5 px-4 pt-3">
        {err && <Note tone="bad">{err}</Note>}
        <div className="rep-card">
          <div className="flex items-start justify-between gap-3">
            <div className="rep-h text-[40px] leading-none tracking-[0.06em] text-[var(--accent)]">{codeFor(p, c.role)}</div>
            {delayed(p) && <div className="pt-1 text-[13.5px] font-semibold text-[var(--bad)]">Pending {ageDays(p)} days</div>}
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5"><StatusBadge p={p} />{p.priority === 'URGENT' && <Badge tone="bad">Urgent</Badge>}</div>
          <div className="mt-2 text-[14px] text-[var(--text-3)]">Kept: {PLACE[p.holding_location][0]}{p.location_details ? ` — ${p.location_details}` : ''}</div>
          {p.party_mobile && (
            <div className="mt-3.5 grid grid-cols-2 gap-2">
              <a href={telLink(p.party_mobile)} className="s-press flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--r-md)] border border-[var(--border)] font-semibold">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={ICON.phone} /></svg>Call</a>
              <a href={whatsappLink(p.party_mobile, slipText(p, items))} target="_blank" rel="noreferrer" className="s-press flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--r-md)] border border-[var(--border)] font-semibold">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={ICON.chat} /></svg>WhatsApp</a>
            </div>
          )}
        </div>

        {d && <PickupNotes p={p} items={items} followUps={d.followUps} />}

        {can.receive(c.role) && !p.received && !closed(p.status) && (
          <Section title="Confirm receipt — रसीद पक्की करें">
            { }
            <div className="mb-2 text-[14px] text-[var(--text-3)]">{fourDigit || p.code_hidden ? 'Type the code written on the bundle you are holding.' : 'Type the code written on the bundle (this entry was made on the PC: its CN / parcel code).'}</div>
            <Input inputMode={fourDigit ? 'numeric' : 'text'} value={codeTry} onChange={(e) => setCodeTry(fourDigit ? e.target.value.replace(/\D/g, '').slice(0, 4) : e.target.value.slice(0, 40))} placeholder="Code on bundle" aria-label="Code on bundle" />
            <label className="my-3 flex items-center gap-3 text-[15px]"><input type="checkbox" checked={partial} onChange={(e) => setPartial(e.target.checked)} className="h-5 w-5 accent-[#1565C0]" />
              <span><span className="font-semibold">Only part of the bundle arrived</span><span className="block text-[12px] text-[var(--text-3)]">Marks it Partially received instead of Received</span></span></label>
            {partial && <Field label="What is still missing?"><Input value={missing} onChange={(e) => setMissing(e.target.value.slice(0, 200))} placeholder="e.g. 2 fans" /></Field>}
            <Button disabled={busy || (partial && p.status === 'PARTIAL') || (fourDigit ? codeTry.length !== 4 : !codeTry.trim())} onClick={() => {
              void run(async () => {
                const match = (await findByCode(codeTry)).find((b) => b.bundle_id === p.bundle_id);
                if (!match) return { ok: false, error: 'That code does not match this bundle.' };
                return moveParcel(match, { status: partial ? 'PARTIAL' : 'RECEIVED', holding_location: 'AT_OFFICE', ...(partial ? { status_note: missing.trim() ? `Still missing: ${missing.trim()}` : 'Only part of the bundle arrived.' } : {}) });
              }, partial ? 'Marked partially received.' : 'Marked received.').then((ok) => {
                if (ok && p.party_mobile && window.confirm('Tell the customer by SMS that it was received?')) window.location.href = smsLink(p.party_mobile, receivedMessage(p));
              });
            }}>Verify &amp; mark received</Button>
          </Section>
        )}
        {p.received && (
          <div className="rep-card flex items-center gap-3"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#1565C0" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M8 12l3 3 5-6" /></svg>
            <div className="min-w-0 flex-1"><div className="font-semibold">{STATUS[p.status][0]}</div><div className="text-[13.5px] text-[var(--text-3)]">By {p.received_by_name || 'the office'} · {dayTime(p.received_at)}</div></div>
            {can.admin(c.role) && <button type="button" className="rep-link" disabled={busy} onClick={() => { if (window.confirm('Open this entry again? It goes back to At office and can be changed.')) void run(() => moveParcel(p, { status: 'AT_OFFICE', holding_location: 'AT_OFFICE', status_note: 'Opened again by an Admin' }), 'Opened again.'); }}>Reopen</button>}</div>
        )}

        <section className="rep-card !py-1">
          {can.move(c.role) && !locked && <ActionRow label="Update location" d={ICON.pin} onClick={() => { setFollow(null); setNewItems(null); setStatus(false); setMove(move ? null : { place: p.holding_location, details: p.location_details, note: '', transport: p.transport_name, lr: p.lr_number }); }} />}
          {can.write(c.role) && <ActionRow label="Add follow-up note" d={ICON.note} onClick={() => { setMove(null); setNewItems(null); setStatus(false); setFollow(follow ? null : { note: '', next: '' }); }} />}
          {can.write(c.role) && !locked && <ActionRow label="Add item" d={ICON.plus} onClick={() => { setMove(null); setFollow(null); setStatus(false); setNewItems(newItems ? null : [{ name: '', qty: '1', remark: '' }]); }} />}
          <ActionRow label="Share slip" d={ICON.share} onClick={() => void shareText(slipText(p, items), 'Share slip')} />
          {(c.role === 'ADMIN' || c.role === 'OFFICE') && !locked && <ActionRow label="Change status" sub="Missing, cancelled or at office" d={ICON.flag} onClick={() => { setMove(null); setFollow(null); setNewItems(null); setStatus(!status); }} />}
          {locked && can.move(c.role) && <div className="py-2.5 text-[13.5px] text-[var(--text-3)]">This entry is locked because it has been received.</div>}
          {move && (
            <div className="mb-3 mt-1 rounded-[12px] border border-[var(--border)] bg-[var(--surface-2)] p-3">
              <div className="mb-2 font-semibold">Update location</div>
              <div className="mb-3 flex flex-wrap gap-2">{PLACES.map((l) => <Chip key={l} on={move.place === l} onClick={() => setMove({ ...move, place: l })}>{PLACE[l][0]}</Chip>)}</div>
              <Field label="Location details"><Input value={move.details} onChange={(e) => setMove({ ...move, details: e.target.value })} /></Field>
              {move.place === 'AT_TRANSPORT' && (<><Field label="Transport name"><Input value={move.transport} onChange={(e) => setMove({ ...move, transport: e.target.value })} /></Field><Field label="LR number"><Input value={move.lr} onChange={(e) => setMove({ ...move, lr: e.target.value })} /></Field></>)}
              <Field label="Note"><Input value={move.note} onChange={(e) => setMove({ ...move, note: e.target.value })} /></Field>
              <div className="grid grid-cols-2 gap-2"><Button tone="quiet" onClick={() => setMove(null)}>Cancel</Button>
                <Button disabled={busy} onClick={async () => { if (await run(() => moveTo(p, move.place, move.details, move.note, move.transport, move.lr, c.me), 'Location updated.')) setMove(null); }}>Update</Button></div>
            </div>
          )}
          {follow && (
            <div className="mb-3 mt-1 rounded-[12px] border border-[var(--border)] bg-[var(--surface-2)] p-3">
              <div className="mb-2 font-semibold">Add follow-up note</div>
              <TextArea value={follow.note} onChange={(e) => setFollow({ ...follow, note: e.target.value })} rows={3} placeholder="e.g. Shop says parcel given to Raju transport" />
              <label className="mt-2 block text-[13px] font-semibold text-[var(--text-2)]">Follow up on<Input type="date" value={follow.next} onChange={(e) => setFollow({ ...follow, next: e.target.value })} /></label>
              <div className="mt-3 grid grid-cols-2 gap-2"><Button tone="quiet" onClick={() => setFollow(null)}>Cancel</Button>
                <Button disabled={busy || !follow.note.trim()} onClick={async () => { if (await run(() => addNote(p, follow.note, follow.next ? Date.parse(follow.next) : null, c.me), 'Note saved.')) setFollow(null); }}>Save</Button></div>
            </div>
          )}
          {newItems && (
            <div className="mb-3 mt-1 rounded-[12px] border border-[var(--border)] bg-[var(--surface-2)] p-3">
              {newItems.map((it, i) => (
                <div key={i} className="mb-2 grid grid-cols-[1fr_72px] gap-2">
                  <Input placeholder="Item name" value={it.name} onChange={(e) => setNewItems(newItems.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                  <Input inputMode="numeric" aria-label="Quantity" value={it.qty} onChange={(e) => setNewItems(newItems.map((x, j) => (j === i ? { ...x, qty: e.target.value.replace(/\D/g, '').slice(0, 4) } : x)))} />
                  <div className="col-span-2"><Input placeholder="Problem / remark" value={it.remark} onChange={(e) => setNewItems(newItems.map((x, j) => (j === i ? { ...x, remark: e.target.value } : x)))} /></div>
                </div>
              ))}
              <button type="button" onClick={() => setNewItems([...newItems, { name: '', qty: '1', remark: '' }])} className="mb-2 text-[14px] font-semibold text-[var(--accent)]">+ Another item</button>
              <div className="grid grid-cols-2 gap-2"><Button tone="quiet" onClick={() => setNewItems(null)}>Cancel</Button>
                <Button disabled={busy || !newItems.some((x) => x.name.trim())} onClick={async () => {
                  const named = newItems.filter((x) => x.name.trim());
                  const bad = named.find((x) => !(Number(x.qty) >= 1));
                  if (bad) { setErr(`Write how many pieces of ${bad.name.trim()}: 1 or more.`); return; }
                  if (await run(() => addItems(p, named.map((x) => ({ ...x, qty: Number(x.qty) }))), 'Items added.')) setNewItems(null);
                }}>Add items</Button></div>
            </div>
          )}
          {status && (
            <div className="mb-3 mt-1 flex flex-wrap gap-2">
              {(['MISSING', 'CANCELLED', 'AT_OFFICE'] as Status[]).filter((s) => s !== p.status).map((s) => (
                <button key={s} type="button" className="rep-chip" style={s !== 'AT_OFFICE' ? { color: 'var(--bad)' } : undefined}
                  onClick={() => { if (window.confirm(`Mark this entry "${STATUS[s][0]}"?`)) void run(() => moveParcel(p, { status: s, holding_location: s === 'AT_OFFICE' ? 'AT_OFFICE' : p.holding_location }), `Marked ${STATUS[s][0].toLowerCase()}.`).then(() => setStatus(false)); }}>{STATUS[s][0]}</button>
              ))}
            </div>
          )}
        </section>

        <Section title={`Items collected (${pcs || '…'} pcs)`}>
          {items.map((i) => <div key={i.id} className="flex justify-between gap-3 border-b border-[var(--border-soft)] py-2 last:border-0"><div><div>{i.item_name}</div>{i.remark && <div className="text-[13px] text-[var(--text-3)]">{i.remark}</div>}</div><b className="shrink-0">x{i.quantity}</b></div>)}
          {d && !items.length && <div className="text-[14px] text-[var(--text-3)]">{p.item_names || 'No items written.'}</div>}
          {!d && <div className="text-[14px] text-[var(--text-3)]">Loading…</div>}
        </Section>

        <Section title="Details">
          <Labeled label="Customer / party" value={p.party_name} />
          <Labeled label="Mobile" value={p.party_mobile} />
          {parties.map((x, i) => <Labeled key={i} label={`Customer ${i + 2}`} value={`${x.name}${x.mobile ? ` · ${x.mobile}` : ''}`} />)}
          <Labeled label="Area" value={p.area} />
          <Labeled label="Picked by" value={p.picked_by_name} />
          <Labeled label="Pickup date" value={dayTime(p.picked_at)} />
          <Labeled label="Kept at" value={PLACE[p.holding_location][0]} />
          <Labeled label="Location details" value={p.location_details} />
          <Labeled label="Transport" value={p.transport_name} />
          <Labeled label="LR number" value={p.lr_number} />
          <Labeled label="Priority" value={p.priority === 'URGENT' ? 'Urgent' : 'Normal'} />
          <Labeled label="Notes" value={p.notes} />
          <Labeled label="Last updated" value={dayTime(p.updated_at)} />
        </Section>

        <Section title="Movement history — इतिहास">
          {history.map((h, i) => <div key={i} className="border-b border-[var(--border-soft)] py-2 last:border-0"><div>{h.text}</div>{h.sub && <div className="text-[13px] text-[var(--text-3)]">{h.sub}</div>}<div className="text-[12px] text-[var(--text-4)]">{h.who ? `${h.who} · ` : ''}{dayTime(Date.parse(h.at))}</div></div>)}
          {d && !history.length && <div className="text-[14px] text-[var(--text-3)]">Nothing yet.</div>}
        </Section>

        <div className="h-4" />
      </main>
    </div>
  );
}


type ReportTab = 'PENDING' | 'DELAYED' | 'STAFF' | 'PARTY' | 'LOCATION';
const TABS: [ReportTab, string, string][] = [['PENDING', 'Pending', 'बाकी'], ['DELAYED', 'Delayed', 'देरी'], ['STAFF', 'Staff', 'स्टाफ'], ['PARTY', 'Party', 'पार्टी'], ['LOCATION', 'Location', 'जगह']];
function Reports({ c }: { c: Ctx }) {
  const nav = useNavigate();
  const [tab, setTab] = useState<ReportTab>('PENDING');
  const [days, setDays] = useState(3);
  const r = c.rows;
  const open = (b: Parcel) => !b.received && !closed(b.status);
  const pending = r.filter(open).sort((a, b) => (a.picked_at || 0) - (b.picked_at || 0));
  const late = r.filter((b) => open(b) && ageDays(b) >= days).sort((a, b) => ageDays(b) - ageDays(a));
  const turnaround = (b: Parcel) => (b.received && b.received_at && b.picked_at ? Math.floor((b.received_at - b.picked_at) / DAY) : ageDays(b));
  const staff = Object.entries(r.filter((b) => b.picked_by_name).reduce<Record<string, Parcel[]>>((m, b) => { (m[b.picked_by_name] ||= []).push(b); return m; }, {}))
    .map(([name, rows]) => { const done = rows.filter((b) => b.received); return { name, picked: rows.length, pending: rows.filter(open).length, received: done.length, avg: done.length ? Math.round(done.reduce((a, b) => a + turnaround(b), 0) / done.length) : 0 }; })
    .sort((a, b) => b.picked - a.picked);
  const party = Object.entries(r.filter((b) => b.party_name.trim()).reduce<Record<string, Parcel[]>>((m, b) => { (m[b.party_name.trim()] ||= []).push(b); return m; }, {}))
    .map(([name, rows]) => ({ name, total: rows.length, pending: rows.filter(open).length, received: rows.filter((b) => b.received).length })).sort((a, b) => b.total - a.total);
  const where = PLACES.map((l) => ({ l, n: r.filter((b) => !b.received && b.holding_location === l).length })).filter((x) => x.n > 0);
  const exportAll = () => csvDownload(`replacements-${companyShort(c.company)}-${indiaIsoDate()}.csv`,
    ['Sr', 'Code', 'Customer / Party', 'Mobile', 'Area', 'Items', 'Picked by', 'Picked on', 'Kept at', 'Location details', 'Transport', 'LR', 'Status', 'Priority', 'Received on', 'Received by', 'Notes'],
    r.map((b, i) => [i + 1, b.code, b.party_name, b.party_mobile, b.area, b.item_names, b.picked_by_name, dayTime(b.picked_at), PLACE[b.holding_location][0], b.location_details, b.transport_name, b.lr_number, STATUS[b.status][0], b.priority === 'URGENT' ? 'Urgent' : 'Normal', b.received_at ? dayTime(b.received_at) : '', b.received_by_name, b.notes]));
  const Row = ({ a, b, children }: { a: React.ReactNode; b?: React.ReactNode; children?: React.ReactNode }) => <div className="rep-card !p-3"><div className="flex items-center justify-between gap-3"><div className="font-semibold">{a}</div><div className="text-[14px] text-[var(--text-3)]">{b}</div></div>{children}</div>;
  return (
    <div>
      <TopBar title="Reports" hindi={`रिपोर्ट · ${companyName(c.company)}`} right={<button type="button" onClick={exportAll} className="mr-1 rounded-full px-3 py-2 text-[14px] font-semibold text-[var(--accent)]">Excel</button>} />
      <main className="space-y-3 px-4 pt-3">
        <div className="s-scroll-x">{TABS.map(([k, en]) => <Chip key={k} on={tab === k} onClick={() => setTab(k)}>{en}</Chip>)}</div>
        {tab === 'PENDING' && (pending.length ? pending.map((p) => <BundleRow key={p.bundle_id} p={p} role={c.role} onClick={() => nav(`/rep/p/${p.bundle_id}`)} />) : <Empty title="Nothing pending" />)}
        {tab === 'DELAYED' && (<>
          <label className="flex items-center gap-3 text-[14px] font-medium text-[var(--text-3)]">Older than
            <select aria-label="Older than" className="rep-select !w-auto" value={days} onChange={(e) => setDays(Number(e.target.value))}>{[2, 3, 5, 7, 15].map((n) => <option key={n} value={n}>{n} days</option>)}</select>
          </label>
          {late.length ? late.map((p) => <BundleRow key={p.bundle_id} p={p} role={c.role} onClick={() => nav(`/rep/p/${p.bundle_id}`)} />) : <Empty title="Nothing delayed" sub={`No open bundle is older than ${days} days.`} />}
        </>)}
        {tab === 'STAFF' && staff.map((s) => <Row key={s.name} a={s.name} b={`${s.picked} picked`}><div className="mt-1 text-[13.5px] text-[var(--text-3)]">{s.pending} pending · {s.received} received · avg {s.avg} days to receive</div></Row>)}
        {tab === 'PARTY' && party.map((s) => <Row key={s.name} a={s.name} b={`${s.total} entries`}><div className="mt-1 text-[13.5px] text-[var(--text-3)]">{s.pending} pending · {s.received} received</div></Row>)}
        {tab === 'LOCATION' && (where.length ? where.map((x) => <Row key={x.l} a={PLACE[x.l][0]} b={`${x.n} open bundles`} />) : <Empty title="Nothing open" />)}
      </main>
    </div>
  );
}


function Admin({ c }: { c: Ctx }) {
  const [staff, setStaff] = useState<Staff[] | null>(null);
  const [err, setErr] = useState('');
  const [adding, setAdding] = useState(false);
  const [n, setN] = useState({ userId: '', password: '', name: '', mobile: '', role: 'PICKUP' as Role });
  const [reset, setReset] = useState<{ id: string; name: string; pw: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async () => { try { setStaff(await listStaff()); setErr(''); } catch (e) { setErr((e as Error).message); } };
  useEffect(() => { void load(); }, []);
  const ownerAdmin = (staff || []).some((s) => s.id === getSession()?.user.id && (s.role === 'admin' || s.role === 'owner'));
  const people = (staff || []).filter((s) => (s.replacementRole || s.role === 'admin' || s.role === 'owner') && (s.role === 'admin' || s.role === 'owner' || (s.replacementCompany ? sameCompany(s.replacementCompany, c.company) : !s.companies || s.companies.some((x) => sameCompany(x, c.company)))));
  return (
    <div>
      <TopBar title="Admin" hindi={`एडमिन · ${companyName(c.company)}`} />
      <main className="space-y-3.5 px-4 pt-3">
        {err && <Note tone="bad">{err}</Note>}
        <Section title={`Staff (${people.length})`} right={<button type="button" onClick={() => setAdding(!adding)} className="text-[14px] font-semibold text-[var(--accent)]">{adding ? 'Close' : '+ Add staff'}</button>}>
          {adding && (
            <div className="mb-3 rounded-[12px] border border-[var(--border)] bg-[var(--surface-2)] p-3">
              <Field label="User ID"><Input value={n.userId} onChange={(e) => setN({ ...n, userId: e.target.value.trim().toLowerCase() })} placeholder="e.g. ramesh" autoCapitalize="none" /></Field>
              <Field label="Password (8 or more characters)"><Input value={n.password} onChange={(e) => setN({ ...n, password: e.target.value })} /></Field>
              <Field label="Name"><Input value={n.name} onChange={(e) => setN({ ...n, name: e.target.value })} /></Field>
              <Field label="Mobile (optional)"><Input inputMode="tel" value={n.mobile} onChange={(e) => setN({ ...n, mobile: e.target.value })} /></Field>
              <div className="mb-3 flex flex-wrap gap-2">{(['PICKUP', 'OFFICE', 'VIEWER', ...(ownerAdmin ? ['ADMIN'] : [])] as Role[]).map((r) => <Chip key={r} on={n.role === r} onClick={() => setN({ ...n, role: r })}>{ROLE[r][0]}</Chip>)}</div>
              <Button disabled={busy || !n.userId || n.password.length < 8} onClick={async () => {
                setBusy(true); setErr('');
                try { const r = await createStaff({ ...n, role: n.role as any }); if (!r.ok) { setErr(r.error || 'Not created.'); return; } toast(`${n.name || n.userId} can now sign in.`); setAdding(false); setN({ userId: '', password: '', name: '', mobile: '', role: 'PICKUP' }); await load(); }
                catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
              }}>{busy ? 'Creating…' : 'Create login'}</Button>
            </div>
          )}
          {!staff ? (err ? null : <div className="text-[var(--text-3)]">Loading…</div>) : people.map((s) => (
            <div key={s.id} className="border-b border-[var(--border-soft)] py-2.5 last:border-0">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0"><div className="font-semibold">{s.name}</div><div className="text-[13px] text-[var(--text-3)]">{s.email} · {s.role === 'admin' || s.role === 'owner' ? 'Admin' : ROLE[roleOf(String(s.replacementRole))][0]}{s.role !== 'admin' && s.role !== 'owner' && !s.replacementCompany && s.companies?.length ? ` · ${s.companies.map(companyShort).join(', ')}` : ''}{s.status !== 'active' ? ' · switched off' : ''}</div>
                  <div className="text-[12px] text-[var(--text-4)]">{s.lastLoginAt ? `Last signed in ${ago(Date.parse(s.lastLoginAt))}` : 'Never signed in'}</div></div>
                {s.mayReset !== false && s.role !== 'admin' && s.role !== 'owner' && <button type="button" onClick={() => setReset({ id: s.id, name: s.name, pw: '' })} className="shrink-0 text-[13.5px] font-semibold text-[var(--accent)]">Reset password</button>}
              </div>
              {reset?.id === s.id && (
                <div className="mt-2 flex gap-2"><Input value={reset.pw} onChange={(e) => setReset({ ...reset, pw: e.target.value })} placeholder="New password (8 or more)" />
                  <div className="w-28 shrink-0"><Button disabled={busy || reset.pw.length < 8} onClick={async () => {
                    setBusy(true); setErr('');
                    try { const r = await resetStaffPassword(s.id, reset.pw); if (!r.ok) { setErr(r.error || 'Not changed.'); return; } toast(`New password set for ${s.name}.`); setReset(null); }
                    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
                  }}>Save</Button></div></div>
              )}
            </div>
          ))}
          <div className="mt-2 text-[12.5px] text-[var(--text-3)]">The same logins also appear on the website under People.</div>
        </Section>
        <Section title="Data">
          <Button tone="quiet" onClick={() => csvDownload(`replacements-${companyShort(c.company)}-${indiaIsoDate()}.csv`,
            ['Code', 'Customer / Party', 'Mobile', 'Area', 'Items', 'Picked by', 'Picked on', 'Kept at', 'Status', 'Received on'],
            c.rows.map((b) => [b.code, b.party_name, b.party_mobile, b.area, b.item_names, b.picked_by_name, dayTime(b.picked_at), PLACE[b.holding_location][0], STATUS[b.status][0], b.received_at ? dayTime(b.received_at) : '']))}>Export everything to Excel (CSV)</Button>
          <div className="mt-2 text-[12.5px] text-[var(--text-3)]">Everything is saved on the server as you go; nothing is kept on this phone.</div>
        </Section>
        <Section title="Account"><Button tone="danger" onClick={() => void c.signOut()}>Log out</Button></Section>
      </main>
    </div>
  );
}


let centresCache: { company: string; at: number; rows: Centre[] } | null = null;
function useCentres(company: string) {
  const [rows, setRows] = useState<Centre[] | null>(centresCache && centresCache.company === company ? centresCache.rows : null);
  useEffect(() => {
    if (centresCache && centresCache.company === company && Date.now() - centresCache.at < 60_000) { setRows(centresCache.rows); return; }
    let live = true;
    fetchCentres().then((r) => { centresCache = { company, at: Date.now(), rows: r }; if (live) setRows(r); }).catch(() => { if (live) setRows((x) => x); });
    return () => { live = false; };
  }, [company]);
  return rows;
}
const visitWords = (x: Pick<Centre, 'daysToVisit'>) => (x.daysToVisit < 0 ? `Visit ${-x.daysToVisit} days late` : x.daysToVisit === 0 ? 'Visit today' : x.daysToVisit <= 7 ? `Visit in ${x.daysToVisit} days` : `Next visit in ${x.daysToVisit} days`);

function CentresScreen({ c }: { c: Ctx }) {
  const nav = useNavigate();
  const [rows, setRows] = useState<Centre[] | null>(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { setRows(null); fetchCentres().then((r) => { centresCache = { company: c.company, at: Date.now(), rows: r }; setRows(r); }).catch((e) => setErr((e as Error).message)); }, [c.company]);
  const shown = (rows || []).filter((x) => fuzzyMatch(q, x.name, x.city, x.contact));
  const due = shown.filter((x) => x.due || x.shortCount > 0);
  const later = shown.filter((x) => !(x.due || x.shortCount > 0));
  const Card = ({ x }: { x: Centre }) => (
    <button type="button" onClick={() => nav(`/rep/centres/${x.id}`)} className="rep-card s-press block w-full text-left !p-3.5">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 break-words text-[16px] font-semibold">{x.name}</span>
        <span className={`shrink-0 text-[13px] font-semibold ${x.overdue ? 'text-[var(--bad)]' : x.due ? 'text-[var(--warn)]' : 'text-[var(--text-3)]'}`}>{visitWords(x)}</span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {x.used > 0 && <Badge tone="open">{x.used} used to collect</Badge>}
        {x.shortCount > 0 && <Badge tone="bad">{x.shortCount} spare{x.shortCount === 1 ? '' : 's'} running short</Badge>}
        {!x.company && <Badge tone="warn">No company set</Badge>}
      </div>
      <div className="mt-1.5 text-[13.5px] text-[var(--text-3)]">{[x.city, x.contact].filter(Boolean).join(' · ') || 'No town written'}{x.lastVisit ? ` · last visit ${day(x.lastVisit.at)}` : ' · not visited yet'}</div>
    </button>
  );
  return (
    <div>
      <TopBar title="Service centres" hindi={`सर्विस सेंटर · ${companyName(c.company)}`} />
      <main className="space-y-3 px-4 pt-3">
        <div className="text-[13.5px] text-[var(--text-3)]">Every visit: collect their used spares, leave fresh ones. Centres running short come first.</div>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Centre, town or owner" />
        {err && <Note tone="bad">{err}</Note>}
        {!rows && !err ? <div className="rep-card text-center text-[var(--text-3)]">Loading…</div>
          : !shown.length ? <Empty title="No service centre here" sub="The office sets each centre's company in the Service app (Centres, Edit)." />
          : (<>
            {due.length > 0 && <><h2 className="rep-h pt-1 text-[16px]">Go soon</h2><div className="space-y-2.5">{due.map((x) => <Card key={x.id} x={x} />)}</div></>}
            {later.length > 0 && <><h2 className="rep-h pt-2 text-[16px]">Later</h2><div className="space-y-2.5">{later.map((x) => <Card key={x.id} x={x} />)}</div></>}
          </>)}
        <div className="h-4" />
      </main>
    </div>
  );
}

type VisitLine = { spareId: number; name: string; used: number; fresh: number; collect: number; give: number; short: boolean; perMonth: number };
function CentreScreen({ c }: { c: Ctx }) {
  const { id } = useParams();
  const [d, setD] = useState<{ centre: Centre; visits: Visit[]; spares: { id: number; name: string; code: string }[] } | null>(null);
  const [err, setErr] = useState('');
  const [lines, setLines] = useState<VisitLine[] | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ charged: number; officeShort: Visit['officeShort'] } | null>(null);
  const canVisit = c.role !== 'VIEWER' && c.role !== 'COLLECT';
  const load = () => fetchCentre(Number(id)).then((r) => { setD(r); setErr(''); }).catch((e) => setErr((e as Error).message));
  useEffect(() => { void load(); }, [id, c.company]); // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <div><TopBar title="Service centre" /><main className="p-4"><Note tone="bad">{err}</Note></main></div>;
  if (!d) return <div><TopBar title="Service centre" /><main className="p-4 text-[var(--text-3)]">Loading…</main></div>;
  const x = d.centre;
  const start = () => {
    setDone(null);
    setLines(x.spares.filter((s) => s.used > 0 || s.short || s.suggestGive > 0).map((s) => ({ spareId: s.spareId, name: s.name, used: s.used, fresh: s.fresh, collect: s.used, give: s.suggestGive, short: s.short, perMonth: s.perMonth })));
  };
  const addSpare = (spareId: number) => {
    if (!lines || lines.some((l) => l.spareId === spareId)) return;
    const sp = d.spares.find((s) => s.id === spareId); const have = x.spares.find((s) => s.spareId === spareId);
    if (sp) setLines([...lines, { spareId, name: sp.name, used: have?.used || 0, fresh: have?.fresh || 0, collect: 0, give: 1, short: false, perMonth: have?.perMonth || 0 }]);
  };
  const save = async () => {
    if (!lines) return;
    const send = lines.filter((l) => l.collect > 0 || l.give > 0).map((l) => ({ spareId: l.spareId, usedCollected: l.collect, freshGiven: l.give }));
    if (!send.length && !note.trim()) { setErr('Write what you collected or left, or a note.'); return; }
    setBusy(true);
    try {
      const r = await recordVisit(x.id, send, note.trim());
      if (!r.ok) { toast(r.error || 'Not saved.', 'bad'); return; }
      centresCache = null;
      setDone({ charged: r.charged || 0, officeShort: r.officeShort || [] }); setLines(null); setNote('');
      toast('Visit saved.'); await load();
    } catch (e) { toast((e as Error).message, 'bad'); } finally { setBusy(false); }
  };
  const totalCollect = (lines || []).reduce((a, l) => a + l.collect, 0);
  const totalGive = (lines || []).reduce((a, l) => a + l.give, 0);
  return (
    <div>
      <TopBar title={x.name} hindi={[x.city, companyName(x.company || c.company)].filter(Boolean).join(' · ')} />
      <main className="space-y-3.5 px-4 pt-3">
        <div className="rep-card">
          <div className="flex items-start justify-between gap-3">
            <div className={`text-[17px] font-semibold ${x.overdue ? 'text-[var(--bad)]' : ''}`}>{visitWords(x)}</div>
            {!x.company && <Badge tone="warn">No company set</Badge>}
          </div>
          <div className="mt-1 text-[13.5px] text-[var(--text-3)]">Every {x.visitEveryDays} days · {x.lastVisit ? `last on ${day(x.lastVisit.at)} by ${x.lastVisit.by}` : 'not visited yet'}</div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-[12px] bg-[var(--surface-2)] py-2"><div className="rep-h text-[20px]">{x.used}</div><div className="text-[12px] text-[var(--text-3)]">used to collect</div></div>
            <div className="rounded-[12px] bg-[var(--surface-2)] py-2"><div className="rep-h text-[20px]">{x.fresh}</div><div className="text-[12px] text-[var(--text-3)]">fresh there</div></div>
            <div className="rounded-[12px] bg-[var(--surface-2)] py-2"><div className={`rep-h text-[20px] ${x.shortCount ? 'text-[var(--bad)]' : ''}`}>{x.shortCount}</div><div className="text-[12px] text-[var(--text-3)]">running short</div></div>
          </div>
          {x.phone && (
            <div className="mt-3 grid grid-cols-2 gap-2">
              <a href={telLink(x.phone)} className="s-press flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--r-md)] border border-[var(--border)] font-semibold">Call</a>
              <a href={whatsappLink(x.phone, '')} target="_blank" rel="noreferrer" className="s-press flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--r-md)] border border-[var(--border)] font-semibold">WhatsApp</a>
            </div>
          )}
          {x.address && <div className="mt-2 text-[13px] text-[var(--text-3)]">{x.address}</div>}
        </div>

        {done && (
          <Note tone="ok"><b>Visit saved.</b> {done.charged ? `₹${Math.round(done.charged)} charged to the centre for the fresh spares beyond the used ones swapped.` : 'A one-for-one swap: nothing charged.'}
            {done.officeShort.length > 0 && <> The office books did not have {done.officeShort.map((o) => `${o.missing} × ${o.name}`).join(', ')}; the office is told.</>}</Note>
        )}

        {!lines ? (<>
          {canVisit && <Button onClick={start}>Start the visit</Button>}
          <Section title="Their spares">
            {x.spares.length ? x.spares.map((s) => (
              <div key={s.spareId} className="flex items-center gap-3 border-b border-[var(--border-soft)] py-2.5 last:border-0">
                <div className="min-w-0 flex-1">
                  <div className="break-words font-semibold">{s.name}</div>
                  <div className={`text-[12.5px] ${s.short ? 'font-semibold text-[var(--bad)]' : 'text-[var(--text-3)]'}`}>{s.out ? 'No fresh left' : s.short ? `Will run out in about ${s.runsOutInDays} days` : s.perMonth ? `Uses about ${s.perMonth} a month` : 'Not used lately'}{s.suggestGive ? ` · bring ${s.suggestGive}` : ''}</div>
                </div>
                <div className="shrink-0 text-right text-[13px]"><div><b>{s.used}</b> used</div><div className="text-[var(--text-3)]">{s.fresh} fresh</div></div>
              </div>
            )) : <div className="text-[14px] text-[var(--text-3)]">No spares at this centre yet.</div>}
          </Section>
        </>) : (
          <Section title="This visit">
            <div className="mb-2 text-[13.5px] text-[var(--text-3)]">Count what is really in your hand. Collect = used (faulty) spares you take. Leave = fresh spares you give.</div>
            {lines.map((l, i) => (
              <div key={l.spareId} className="mb-2.5 rounded-[12px] border border-[var(--border)] bg-[var(--surface-2)] p-3">
                <div className="flex items-center justify-between gap-2"><span className="min-w-0 break-words font-semibold">{l.name}</span>{l.short && <Badge tone="bad">Running short</Badge>}</div>
                <div className="mb-2 text-[12.5px] text-[var(--text-3)]">They have {l.used} used · {l.fresh} fresh{l.perMonth ? ` · use ~${l.perMonth}/month` : ''}</div>
                <div className="grid grid-cols-2 gap-3">
                  <div><div className="mb-1 text-[12.5px] font-semibold text-[var(--text-2)]">Collect used</div><Stepper value={l.collect} onChange={(n) => setLines(lines.map((y, j) => (j === i ? { ...y, collect: n } : y)))} /></div>
                  <div><div className="mb-1 text-[12.5px] font-semibold text-[var(--text-2)]">Leave fresh</div><Stepper value={l.give} onChange={(n) => setLines(lines.map((y, j) => (j === i ? { ...y, give: n } : y)))} /></div>
                </div>
              </div>
            ))}
            <select aria-label="Add a spare" className="rep-select mb-3" value="" onChange={(e) => addSpare(Number(e.target.value))}>
              <option value="">+ Add another spare</option>
              {d.spares.filter((sp) => !lines.some((l) => l.spareId === sp.id)).map((sp) => <option key={sp.id} value={sp.id}>{sp.name}</option>)}
            </select>
            <Field label="Note (optional)"><TextArea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Owner was out, left with his son" /></Field>
            <div className="mb-2 text-[13.5px] text-[var(--text-3)]">Collecting {totalCollect} used, leaving {totalGive} fresh. A one-for-one swap costs the centre nothing; fresh beyond the used ones is charged to them.</div>
            <div className="grid grid-cols-2 gap-2"><Button tone="quiet" onClick={() => setLines(null)}>Cancel</Button><Button disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save visit'}</Button></div>
          </Section>
        )}

        {d.visits.length > 0 && (
          <Section title="Past visits">
            {d.visits.map((v) => (
              <div key={v.id} className="border-b border-[var(--border-soft)] py-2 last:border-0">
                <div className="font-semibold">{dayTime(v.at)} · {v.by}</div>
                <div className="text-[13px] text-[var(--text-3)]">Took {v.usedCollected} used, left {v.freshGiven} fresh{v.charged ? ` · ₹${Math.round(v.charged)} charged` : ''}</div>
                {v.lines.length > 0 && <div className="text-[12.5px] text-[var(--text-4)]">{v.lines.map((l) => `${l.name}: -${l.usedCollected} used, +${l.freshGiven} fresh`).join(' · ')}</div>}
                {v.note && <div className="text-[13px]">{v.note}</div>}
              </div>
            ))}
          </Section>
        )}
        <div className="h-4" />
      </main>
    </div>
  );
}
