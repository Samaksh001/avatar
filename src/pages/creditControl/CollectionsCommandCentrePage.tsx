import React, { FormEvent, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAuth } from '../../app/useAuth';
import { getToken } from '../../data/repositories/iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';
import { AnimatedNumber } from '../../components/common/AnimatedNumber';
import { AssignTaskModal, telHref, waHref, shop360Href } from '../../components/tasks/AssignTaskModal';
import { CreatePromiseModal } from '../../components/creditControl/CreditActionModals';
import type { OutstandingRiskRow } from '../../types/creditControl';
import ContactPreferencesPanel from './ContactPreferencesPanel';
import VoiceCallReviewPanel from './VoiceCallReviewPanel';

const TABS = [
  { id: 'queue', label: 'Call queue' },
  { id: 'campaigns', label: 'Campaigns' },
  { id: 'preferences', label: 'Contact preferences' },
  { id: 'review', label: 'Call review' },
] as const;
type TabId = typeof TABS[number]['id'];
function isTabId(value: string | null): value is TabId { return !!value && TABS.some((t) => t.id === value); }

type Row = Record<string, any>;
const money = (value: unknown) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(Number(value || 0));
async function api(path: string, init?: RequestInit) {
  const token = getToken();
  const response = await fetch(`/api/collections${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.ok === false) throw new Error(body.error || 'Request failed');
  return body;
}

type CallRow = OutstandingRiskRow & {
  phone: string; overdueDays: number; oldestBillDays: number | null;
  promise: { amount: number; date: string } | null;
  doNotCall: boolean; pausedUntil: string | null; queueId: number | null;
};
type CallList = { rows: CallRow[]; hasBills: boolean; readOnly: boolean };
const shortDate = (value: string | null | undefined) => {
  const s = String(value || '');
  if (!s) return '';
  const d = new Date(/^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : s);
  return Number.isNaN(d.getTime()) ? s : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};
const reminderText = (r: CallRow) => `Namaste ${r.retailer} ji. A gentle reminder: ${money(r.overdue > 0 ? r.overdue : r.outstanding)} is due on your account${r.overdueDays > 0 ? ` (the oldest bill is ${r.overdueDays} days past its due date)` : ''}. Please arrange the payment when you can. Thank you.`;
const chipStyle = { background: 'var(--accent-soft-2)', color: 'var(--accent-text)' };
const badChipStyle = { background: 'var(--bad-bg)', color: 'var(--bad)' };

export default function CollectionsCommandCentrePage() {
  const { firm } = useApp();
  const { user, permissions } = useAuth();
  const canManage = user?.role === 'Admin' || !!permissions?.manageCreditControl;
  const canGive = user?.role === 'Admin' || !!permissions?.createTasks;
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const tab: TabId = isTabId(requestedTab) ? requestedTab : 'queue';
  const setTab = (id: TabId) => { const next = new URLSearchParams(searchParams); next.set('tab', id); setSearchParams(next); };
  const [data, setData] = useState<Row>({ metrics: {}, recommended: [], queue: [] }); const [campaigns, setCampaigns] = useState<Row[]>([]);
  const sentShop = searchParams.get('retailer') || ''; const sentPhone = searchParams.get('phone') || '';
  const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [form, setForm] = useState({ retailerLedgerName: sentShop, phone: sentPhone, purpose: 'payment_reminder', scheduledAt: '', script: '', attempts: '3' });
  const [bulkAt, setBulkAt] = useState('');
  const [campaign, setCampaign] = useState({ name: '', minOverdue: '1', maxTargets: '200', scriptProfile: 'Normal', scheduledAt: '', autoLaunch: false });
  const load = async () => { if (!canManage || !firm || firm === '__combined__') return; try { const q = `?firm=${encodeURIComponent(firm)}`; const [dashboard, campaignData] = await Promise.all([api(`/dashboard${q}`), api(`/campaigns${q}`)]); setData(dashboard); setCampaigns(campaignData.rows || []); setError(''); } catch (e: any) { setError(e.message); } };
  useEffect(() => { load(); }, [firm, canManage]);
  const combined = !firm || firm === '__combined__';
  const [calls, setCalls] = useState<CallList | null>(null);
  const [callsError, setCallsError] = useState('');
  const [callSearch, setCallSearch] = useState('');
  const [callSalesman, setCallSalesman] = useState('');
  const [callLimit, setCallLimit] = useState(50);
  const [promiseFor, setPromiseFor] = useState<CallRow | null>(null);
  const [taskFor, setTaskFor] = useState<CallRow | null>(null);
  const [moreOpen, setMoreOpen] = useState(isTabId(requestedTab));
  const loadCalls = async () => {
    if (!firm) return;
    try { const q = new URLSearchParams({ firm }); if (sentShop) q.set('retailer', sentShop); const body = await api(`/who-to-call?${q}`); setCalls({ rows: body.rows || [], hasBills: body.hasBills !== false, readOnly: !!body.readOnly }); setCallsError(''); } catch (e: any) { setCallsError(e.message); }
  };
  useEffect(() => { setCalls(null); setCallLimit(50); void loadCalls(); }, [firm, sentShop]);
  const showEveryShop = () => { const next = new URLSearchParams(searchParams); next.delete('retailer'); next.delete('phone'); setSearchParams(next); };
  const callSalesmen = useMemo(() => [...new Set((calls?.rows || []).map((r) => r.salesman).filter(Boolean))].sort(), [calls]);
  const shownCalls = useMemo(() => {
    const q = callSearch.trim().toLowerCase();
    return (calls?.rows || []).filter((r) => (!callSalesman || r.salesman === callSalesman) && (!q || [r.retailer, r.phone, r.salesman, r.group].some((v) => String(v || '').toLowerCase().includes(q))));
  }, [calls, callSearch, callSalesman]);
  const shownDue = shownCalls.reduce((sum, r) => sum + (calls?.hasBills ? r.overdue : r.outstanding), 0);
  const phoneOf = (r: CallRow) => r.phone || (sentShop ? sentPhone : '');
  const dial = async (r: CallRow) => {
    setError('');
    if (r.queueId && !combined && canManage) {
      try { await api(`/queue/${r.queueId}/call-now`, { method: 'POST', body: JSON.stringify({ firm, dialled: true }) }); await Promise.all([load(), loadCalls()]); } catch (e: any) { setError(e.message); return; }
    }
    setNotice(`Your phone is dialling ${phoneOf(r)}. If ${r.retailer} promises to pay, press "Promised ₹ on date".${r.queueId && canManage ? ' The call queue under More shows this call as in progress.' : ''}`);
  };
  const queueMetrics = useMemo(() => { const rows: Row[] = data.queue || []; return { inProgress: rows.filter((row) => row.status === 'In progress').length, callbacks: rows.filter((row) => row.status === 'Callback requested').length, needsReview: rows.filter((row) => row.status === 'Needs review').length, scheduled: rows.filter((row) => row.status === 'Scheduled').length }; }, [data.queue]);
  const updateForm = (key: string, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const toggleSelected = (retailer: string) => setSelected((current) => { const next = new Set(current); if (next.has(retailer)) next.delete(retailer); else next.add(retailer); return next; });
  const schedule = async (event: FormEvent) => { event.preventDefault(); try { await api('/queue', { method: 'POST', body: JSON.stringify({ firm, ...form, scheduledAt: new Date(form.scheduledAt).toISOString(), attempts: Number(form.attempts) }) }); setNotice('Collection call scheduled.'); setForm({ retailerLedgerName: '', phone: '', purpose: 'payment_reminder', scheduledAt: '', script: '', attempts: '3' }); await load(); } catch (e: any) { setError(e.message); } };
  const bulkSchedule = async () => { if (!bulkAt || !selected.size) { setError('Choose at least one retailer and a bulk schedule time.'); return; } const rows = (data.recommended || []).filter((row: Row) => selected.has(row.retailer)); const results = await Promise.allSettled(rows.map((row: Row) => api('/queue', { method: 'POST', body: JSON.stringify({ firm, retailerLedgerName: row.retailer, phone: row.mobile, scheduledAt: new Date(bulkAt).toISOString(), attempts: 3, priorityScore: row.priorityScore, script: 'Normal collection reminder' }) }))); const failed = results.filter((result) => result.status === 'rejected').length; setSelected(new Set()); setNotice(`${results.length - failed} call(s) scheduled${failed ? `; ${failed} blocked by contact policy or missing data` : ''}.`); await load(); };
  const markDialled = async (id: number, phone: string) => { try { await api(`/queue/${id}/call-now`, { method: 'POST', body: JSON.stringify({ firm, dialled: true }) }); setNotice(`Your phone is dialling ${phone}. When the call ends, pick what happened in this row.`); await load(); } catch (e: any) { setError(e.message); } };
  const pause = async (id: number) => { const reason = window.prompt('Pause reason', 'Paused from command centre'); if (!reason) return; try { await api(`/queue/${id}/pause`, { method: 'POST', body: JSON.stringify({ firm, reason }) }); setNotice('Queue item paused.'); await load(); } catch (e: any) { setError(e.message); } };
  const disposition = async (row: Row, value: string) => { if (!value) return; const body: Row = { firm, disposition: value, note: '' }; if (value === 'promise') { const amount = window.prompt('Promised amount'); const date = window.prompt('Promise date (YYYY-MM-DD)'); if (!amount || !date) return; body.promise = { amount: Number(amount), date }; body.note = window.prompt('Promise note', 'Captured during reviewed call') || ''; } else if (value === 'dispute') { body.note = window.prompt('Dispute reason'); if (!body.note) return; } else if (value === 'callback') body.note = window.prompt('Callback request / preferred time') || 'Customer requested callback'; else body.note = window.prompt('Disposition note', value) || value; try { await api(`/queue/${row.id}/disposition`, { method: 'POST', body: JSON.stringify(body) }); setNotice(value === 'promise' ? 'Pending Promise to Pay created; future calls stopped.' : value === 'dispute' ? 'Dispute opened; automated collections stopped.' : `Disposition recorded: ${value}.`); await load(); } catch (e: any) { setError(e.message); } };
  const createCampaign = async (event: FormEvent) => { event.preventDefault(); try { await api('/campaigns', { method: 'POST', body: JSON.stringify({ firm, name: campaign.name, channel: 'voice', priority: 'Normal', filters: { minOverdue: Number(campaign.minOverdue) || 1 }, retryPolicy: [{ afterHours: 4 }, { afterHours: 24 }], scriptProfile: campaign.scriptProfile, autoLaunch: campaign.autoLaunch, scheduledAt: campaign.autoLaunch ? new Date(campaign.scheduledAt).toISOString() : null }) }); setCampaign({ name: '', minOverdue: '1', maxTargets: '200', scriptProfile: 'Normal', scheduledAt: '', autoLaunch: false }); setNotice('Campaign created.'); await load(); } catch (e: any) { setError(e.message); } };
  const launch = async (id: number) => { try { const result = await api(`/campaigns/${id}/launch`, { method: 'POST', body: JSON.stringify({ firm, maxTargets: Number(campaign.maxTargets) || 200 }) }); setNotice(`Campaign launched: ${result.created} policy-eligible calls queued.`); await load(); } catch (e: any) { setError(e.message); } };
  const primaryStats: { label: string; value: number; sub?: string }[] = [
    { label: 'Recommended calls', value: Number(data.metrics?.recommendedCalls) || 0, sub: 'policy-eligible today' },
    { label: 'Due now', value: Number(data.metrics?.dueCalls) || 0 },
    { label: 'PTP due today', value: Number(data.metrics?.ptpDueToday) || 0, sub: 'promises to pay' },
    { label: 'Open promises', value: Number(data.metrics?.openPromises) || 0 },
  ];
  const queueChips: { label: string; value: number }[] = [
    { label: 'Scheduled', value: queueMetrics.scheduled },
    { label: 'Calling now', value: queueMetrics.inProgress },
    { label: 'Callbacks', value: queueMetrics.callbacks },
    { label: 'Needs review', value: queueMetrics.needsReview },
  ];
  return <div className="space-y-5">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-[length:var(--t-2xl)] font-bold" style={{ fontFamily: 'var(--f-display)', color: 'var(--text)' }}>Payment Reminders</h1><p className="mt-1 text-sm" style={{ color: 'var(--text-3)' }}>Shops with overdue money, biggest first. Call them, send a WhatsApp reminder, or note what they promised.</p></div><button className="btn-outline" onClick={() => { void load(); void loadCalls(); }}>Refresh</button></div>
    {(error || notice) ? <div className={`rounded-lg border px-3 py-2 text-sm ${error ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>{error || notice}</div> : null}
    {combined ? <div className="rounded-lg border px-3 py-2 text-sm" style={{ borderColor: 'var(--warn-line)', background: 'var(--warn-bg)', color: 'var(--warn)' }}>All Firms (Combined): this list is read-only. Choose a company at the top to record a promise or give a call to a salesman.</div> : null}
    {sentShop ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}><span>Showing only <b>{sentShop}</b>.</span><button className="btn-outline text-xs" onClick={showEveryShop}>Show every shop</button></div> : null}
    <div className="card overflow-auto">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] p-4">
        <div><h2 className="font-semibold">Who to call</h2><p className="mt-1 text-xs" style={{ color: 'var(--text-3)' }}>{calls ? `${shownCalls.length.toLocaleString('en-IN')} shop${shownCalls.length === 1 ? '' : 's'} · ${money(shownDue)} ${calls.hasBills ? 'overdue' : 'owed'}. ` : ''}Call dials from your phone. WhatsApp opens with the message ready; you press send.</p></div>
        <div className="flex flex-wrap gap-2">
          <input className="input text-xs" placeholder="Search shop or phone" value={callSearch} onChange={(e) => { setCallSearch(e.target.value); setCallLimit(50); }} />
          {callSalesmen.length > 1 ? <select className="input text-xs" value={callSalesman} onChange={(e) => { setCallSalesman(e.target.value); setCallLimit(50); }}><option value="">Every salesman</option>{callSalesmen.map((s) => <option key={s} value={s}>{s}</option>)}</select> : null}
        </div>
      </div>
      {callsError ? <div className="m-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{callsError}</div> : null}
      {calls && !calls.hasBills ? <p className="px-4 pt-3 text-xs" style={{ color: 'var(--text-3)' }}>These books have no bill dates, so this lists every shop that owes money, biggest balance first.</p> : null}
      <table className="w-full text-sm"><thead className="text-left text-xs uppercase tracking-wide" style={{ background: 'var(--surface-inset)', color: 'var(--text-4)' }}><tr><th className="p-3">Shop</th><th className="p-3 text-right">Overdue</th><th className="p-3 text-right">Days overdue</th><th className="p-3">Phone</th><th className="p-3">Salesman</th><th className="p-3">Do this</th></tr></thead>
        <tbody>{!calls && !callsError ? <tr><td colSpan={6} className="p-8 text-center" style={{ color: 'var(--text-4)' }}>Loading…</td></tr>
          : shownCalls.length ? shownCalls.slice(0, callLimit).map((r) => {
            const phone = phoneOf(r); const tel = telHref(phone); const wa = waHref(phone, reminderText(r));
            const noCall = r.doNotCall || !!r.pausedUntil;
            return <tr key={`${r.firm}::${r.retailer}`} className="row-live border-t border-[var(--border)] align-top">
              <td className="min-w-[200px] p-3"><Link className="font-medium hover:underline" to={shop360Href(r.firm, r.retailer, 'Outstanding & Promises')} title="Open what this shop owes">{r.retailer}</Link>
                <div className="text-xs" style={{ color: 'var(--text-4)' }}>{money(r.outstanding)} owed in all{combined ? ` · ${r.firm}` : ''}</div>
                {(r.promise || r.brokenPromises > 0 || r.doNotCall || r.pausedUntil) ? <div className="mt-1 flex flex-wrap gap-1 text-xs">
                  {r.promise ? <span className="chip" style={chipStyle}>Promised {money(r.promise.amount)} on {shortDate(r.promise.date)}</span> : null}
                  {r.brokenPromises > 0 ? <span className="chip" style={badChipStyle}>Broke {r.brokenPromises} promise{r.brokenPromises === 1 ? '' : 's'}</span> : null}
                  {r.doNotCall ? <span className="chip" style={badChipStyle}>Do not call</span> : null}
                  {r.pausedUntil ? <span className="chip" style={badChipStyle}>Paused till {shortDate(r.pausedUntil)}</span> : null}
                </div> : null}</td>
              <td className="p-3 text-right font-semibold tabular-nums">{calls?.hasBills ? money(r.overdue) : '—'}</td>
              <td className="p-3 whitespace-nowrap text-right tabular-nums">{r.overdueDays > 0 ? `${r.overdueDays} days` : '—'}</td>
              <td className="whitespace-nowrap p-3">{phone || <span style={{ color: 'var(--text-4)' }}>No phone in Tally</span>}</td>
              <td className="p-3">{r.salesman || '—'}</td>
              <td className="p-3"><div className="flex min-w-72 flex-wrap gap-2">
                {tel && !noCall ? <a className="btn-primary text-xs" href={tel} title="Dials from this phone or computer. Nobody is called automatically." onClick={() => void dial(r)}>Call</a> : null}
                {wa && !r.pausedUntil ? <a className="btn-outline text-xs" href={wa} target="_blank" rel="noreferrer" title="Opens WhatsApp with a polite reminder. You press send.">WhatsApp</a> : null}
                <button className="btn-outline text-xs" disabled={combined} title={combined ? 'Choose a company to record a promise' : undefined} onClick={() => setPromiseFor(r)}>Promised ₹ on date</button>
                {canGive ? <button className="btn-outline text-xs" disabled={combined} title={combined ? 'Choose a company to give a call to a salesman' : undefined} onClick={() => setTaskFor(r)}>Give to salesman</button> : null}
                <Link className="btn-outline text-xs" to={shop360Href(r.firm, r.retailer)}>Open shop</Link>
              </div></td>
            </tr>; })
          : <tr><td colSpan={6} className="p-8 text-center" style={{ color: 'var(--text-4)' }}>{sentShop ? `${sentShop} owes nothing right now.` : callSearch || callSalesman ? 'No shop matches.' : 'No shop has overdue money.'}</td></tr>}</tbody>
      </table>
      {shownCalls.length > callLimit ? <div className="border-t border-[var(--border)] p-3 text-center"><button className="btn-outline text-xs" onClick={() => setCallLimit((n) => n + 50)}>Show 50 more ({(shownCalls.length - callLimit).toLocaleString('en-IN')} left)</button></div> : null}
    </div>
    {promiseFor ? <CreatePromiseModal row={promiseFor} onClose={() => setPromiseFor(null)} onCreated={() => { setError(''); setNotice(`Promise saved for ${promiseFor.retailer}. It is in Credit Control under Promises.`); void loadCalls(); }} /> : null}
    {taskFor ? <AssignTaskModal firm={firm} heading={`Give to salesman — ${taskFor.retailer}`} defaultTitle={`Collect ${money(Math.min(taskFor.overdue > 0 ? taskFor.overdue : taskFor.outstanding, taskFor.outstanding))} from ${taskFor.retailer}`} defaultTaskType="Collect payment" targetRetailerLedgerName={taskFor.retailer} defaultNotes={`Owes ${money(taskFor.outstanding)} in all${taskFor.overdue > 0 ? `; ${money(Math.min(taskFor.overdue, taskFor.outstanding))} of it overdue${taskFor.overdueDays > 0 ? `, oldest bill ${taskFor.overdueDays} days past due` : ''}` : ''}. Collect no more than he owes. Phone: ${phoneOf(taskFor) || 'not in Tally'}.`} dueInDays={2} onClose={() => setTaskFor(null)} onCreated={() => { setError(''); setNotice(`Task given for ${taskFor.retailer}. The salesman sees it in Tasks and on the phone.`); }} /> : null}
    {canManage ? <details className="card p-4" open={moreOpen} onToggle={(e) => setMoreOpen((e.currentTarget as HTMLDetailsElement).open)}>
    <summary className="cursor-pointer list-none"><div className="font-semibold">More: call queue, campaigns, contact settings, call review</div><p className="mt-1 text-xs" style={{ color: 'var(--text-3)' }}>Scheduled calls, campaigns, who not to call and when, and the review of past calls.</p></summary>
    {combined ? <p className="mt-4 text-sm" style={{ color: 'var(--text-3)' }}>Choose a company at the top to see its call queue, campaigns and contact settings.</p> : <div className="mt-4 space-y-5">
    <div className="grid grid-cols-2 divide-x divide-y divide-[var(--border-soft)] overflow-hidden rounded-[var(--r-lg)] border sm:grid-cols-4 sm:divide-y-0"
      style={{ borderColor: 'var(--border)', background: 'var(--surface)', boxShadow: 'var(--sh-1)' }}>
      {primaryStats.map((s) => (
        <div key={s.label} className="flex flex-col p-3.5">
          <span className="text-[length:var(--t-micro)] font-semibold uppercase tracking-[0.1em]" style={{ color: 'var(--text-4)' }}>{s.label}</span>
          <span className="mt-1 text-[length:var(--t-2xl)] font-bold tabular-nums" style={{ color: 'var(--text)', fontFamily: 'var(--f-display)' }}><AnimatedNumber value={s.value} format={(n) => String(Math.round(n))} /></span>
          {s.sub && <span className="mt-0.5 text-[length:var(--t-tiny)]" style={{ color: 'var(--text-4)' }}>{s.sub}</span>}
        </div>
      ))}
    </div>
    <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs" style={{ color: 'var(--text-3)' }}>
      <span className="font-semibold uppercase tracking-wide" style={{ color: 'var(--text-4)' }}>Queue right now</span>
      {queueChips.map((c) => <span key={c.label}>{c.label} <b className="tabular-nums" style={{ color: 'var(--text)' }}>{c.value}</b></span>)}
    </div>
    <nav className="module-view-switcher" aria-label="Payment reminders view">
      <span className="module-view-set">
        {TABS.map((t) => <button key={t.id} onClick={() => setTab(t.id)} className={`module-view-link ${tab === t.id ? 'is-active' : ''}`}>{t.label}</button>)}
      </span>
    </nav>
    {tab === 'queue' ? <div className="space-y-5"><div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]"><div className="card overflow-auto"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] p-4"><div><h2 className="font-semibold">Today’s recommended calls</h2><p className="mt-1 text-xs" style={{ color: 'var(--text-3)' }}>Priority uses overdue value, delay and broken promises. Contact policy is rechecked when scheduling and calling.</p></div><div className="flex flex-wrap gap-2"><input type="datetime-local" className="input text-xs" value={bulkAt} onChange={(e) => setBulkAt(e.target.value)}/><button className="btn-primary text-xs" onClick={bulkSchedule}>Schedule selected ({selected.size})</button></div></div><table className="w-full text-sm"><thead className="text-left text-xs uppercase tracking-wide" style={{ background: 'var(--surface-inset)', color: 'var(--text-4)' }}><tr><th className="p-3">Select</th><th className="p-3">Retailer</th><th className="p-3">Overdue</th><th className="p-3">Broken PTP</th><th className="p-3">Priority</th><th className="p-3">Action</th></tr></thead><tbody>{(data.recommended || []).length ? (data.recommended || []).map((row: Row, i: number) => <tr key={row.retailer} className="enter row-live border-t border-[var(--border)]" style={{ ['--enter-i' as any]: Math.min(i, 12) }}><td className="p-3"><input type="checkbox" disabled={!row.mobile} checked={selected.has(row.retailer)} onChange={() => toggleSelected(row.retailer)}/></td><td className="min-w-[200px] p-3 font-medium">{row.retailer}<div className="text-xs" style={{ color: 'var(--text-4)' }}>{row.mobile || 'No registered phone'}</div></td><td className="p-3">{money(row.overdue)}</td><td className="p-3">{row.brokenPromises || 0}</td><td className="p-3">{row.priorityScore || 0}</td><td className="p-3"><button className="btn-outline text-xs" disabled={!row.mobile} onClick={() => setForm((current) => ({ ...current, retailerLedgerName: row.retailer, phone: row.mobile || '', script: 'Normal collection reminder' }))}>Prepare</button></td></tr>) : <tr><td colSpan={6} className="p-8 text-center" style={{ color: 'var(--text-4)' }}>No policy-eligible overdue customers found.</td></tr>}</tbody></table></div><form className="card space-y-3 p-4" onSubmit={schedule}><h2 className="font-semibold">Schedule one call</h2><input required className="input w-full" placeholder="Retailer ledger" value={form.retailerLedgerName} onChange={(e) => updateForm('retailerLedgerName', e.target.value)}/><input required className="input w-full" placeholder="Phone" value={form.phone} onChange={(e) => updateForm('phone', e.target.value)}/><select className="input w-full" value={form.purpose} onChange={(e) => updateForm('purpose', e.target.value)}><option value="payment_reminder">Payment reminder</option><option value="ptp_follow_up">PTP follow-up</option><option value="account_confirmation">Account confirmation</option></select><div className="grid grid-cols-[1fr_90px] gap-2"><input required type="datetime-local" className="input w-full" value={form.scheduledAt} onChange={(e) => updateForm('scheduledAt', e.target.value)}/><input required min="1" max="6" type="number" className="input w-full" title="Maximum attempts" value={form.attempts} onChange={(e) => updateForm('attempts', e.target.value)}/></div><textarea required className="input min-h-24 w-full" placeholder="Approved call script" value={form.script} onChange={(e) => updateForm('script', e.target.value)}/><button className="btn-primary w-full justify-center">Schedule call</button></form></div><div className="card overflow-auto"><div className="border-b border-[var(--border)] p-4"><h2 className="font-semibold">Communication queue</h2><p className="mt-1 text-xs" style={{ color: 'var(--text-3)' }}>Retryable outcomes create the next attempt automatically. Promise/dispute outcomes stop future scheduled calls.</p></div><table className="w-full text-sm"><thead className="text-left text-xs uppercase tracking-wide" style={{ background: 'var(--surface-inset)', color: 'var(--text-4)' }}><tr><th className="p-3">Retailer</th><th className="p-3">Schedule</th><th className="p-3">Attempt</th><th className="p-3">Status</th><th className="p-3">Actions</th></tr></thead><tbody>{(data.queue || []).length ? (data.queue || []).slice(0, 100).map((row: Row, i: number) => <tr key={row.id} className="enter row-live border-t border-[var(--border)]" style={{ ['--enter-i' as any]: Math.min(i, 12) }}><td className="p-3 font-medium">{row.retailer_ledger_name}<div className="text-xs" style={{ color: 'var(--text-4)' }}>{row.phone} · {row.purpose}</div></td><td className="p-3">{new Date(row.scheduled_at).toLocaleString()}</td><td className="p-3">{row.attempt_no} / {row.max_attempts}</td><td className="p-3"><span className="chip" style={{ background: 'var(--accent-soft-2)', color: 'var(--accent-text)' }}>{row.status}</span>{row.stop_reason ? <div className="mt-1 max-w-64 text-xs" style={{ color: 'var(--text-4)' }}>{row.stop_reason}</div> : null}</td><td className="p-3"><div className="flex min-w-72 flex-wrap gap-2">{row.status === 'Scheduled' && row.phone ? <a className="btn-primary text-xs" href={`tel:${String(row.phone).replace(/[^\d+]/g, '')}`} title="Dials from this phone or computer. Nobody is called automatically." onClick={() => void markDialled(row.id, String(row.phone))}>Call {row.phone}</a> : null}{row.status === 'Scheduled' ? <button className="btn-outline text-xs" onClick={() => pause(row.id)}>Pause</button> : null}{['Scheduled','In progress'].includes(row.status) ? <select className="input text-xs" value="" onChange={(e) => disposition(row, e.target.value)}><option value="">Record outcome…</option><option value="unanswered">Unanswered</option><option value="busy">Busy</option><option value="failed">Failed</option><option value="voicemail">Voicemail</option><option value="callback">Callback requested</option><option value="promise">Promise to Pay</option><option value="dispute">Payment dispute</option></select> : null}</div></td></tr>) : <tr><td colSpan={5} className="p-8 text-center" style={{ color: 'var(--text-4)' }}>No calls scheduled.</td></tr>}</tbody></table></div></div> : null}
    {tab === 'campaigns' ? <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]"><div className="card p-4"><h2 className="font-semibold">Campaigns</h2><div className="mt-4 space-y-2">{campaigns.length ? campaigns.map((row, i) => <div className="enter flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--border)] p-3" style={{ ['--enter-i' as any]: Math.min(i, 12) }} key={row.id}><span><b>{row.name}</b><span style={{ color: 'var(--text-4)' }}> · {row.status}{row.auto_launch ? ' · automatic' : ''}</span>{row.scheduled_at ? <div className="text-xs" style={{ color: 'var(--text-4)' }}>Scheduled {new Date(row.scheduled_at).toLocaleString()}</div> : null}</span>{['Draft','Paused'].includes(row.status) ? <button className="btn-outline text-xs" onClick={() => launch(row.id)}>Launch now</button> : null}</div>) : <div className="text-sm" style={{ color: 'var(--text-4)' }}>No campaigns yet.</div>}</div></div><form className="card space-y-3 p-4" onSubmit={createCampaign}><h2 className="font-semibold">Create campaign</h2><input required className="input w-full" placeholder="Campaign name" value={campaign.name} onChange={(e) => setCampaign((current) => ({ ...current, name: e.target.value }))}/><label className="block text-xs font-medium" style={{ color: 'var(--text-2)' }}>Minimum overdue<input min="1" type="number" className="input mt-1 w-full" value={campaign.minOverdue} onChange={(e) => setCampaign((current) => ({ ...current, minOverdue: e.target.value }))}/></label><label className="block text-xs font-medium" style={{ color: 'var(--text-2)' }}>Maximum targets<input min="1" max="1000" type="number" className="input mt-1 w-full" value={campaign.maxTargets} onChange={(e) => setCampaign((current) => ({ ...current, maxTargets: e.target.value }))}/></label><label className="block text-xs font-medium" style={{ color: 'var(--text-2)' }}>Script profile<select className="input mt-1 w-full" value={campaign.scriptProfile} onChange={(e) => setCampaign((current) => ({ ...current, scriptProfile: e.target.value }))}><option>Friendly</option><option>Normal</option><option>Firm</option></select></label><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={campaign.autoLaunch} onChange={(e) => setCampaign((current) => ({ ...current, autoLaunch: e.target.checked }))}/>Launch automatically at a scheduled time</label>{campaign.autoLaunch ? <input required type="datetime-local" className="input w-full" value={campaign.scheduledAt} onChange={(e) => setCampaign((current) => ({ ...current, scheduledAt: e.target.value }))}/> : null}<button className="btn-primary w-full justify-center">Create campaign</button></form></div> : null}
    {tab === 'preferences' ? <ContactPreferencesPanel firm={firm}/> : null}
    {tab === 'review' ? <VoiceCallReviewPanel firm={firm}/> : null}
    </div>}
    </details> : null}
  </div>;
}
