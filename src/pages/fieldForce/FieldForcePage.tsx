import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAuth } from '../../app/useAuth';
import { useAsync } from '../../app/useAsync';
import { Loading, ErrorState } from '../../components/common/States';
import { fieldForceRepo } from '../../data/repositories/fieldForceRepo';
import { retailerRepo } from '../../data/repositories/retailerRepo';
import { can } from '../../lib/permissions';
import type { VisitRow } from '../../types/fieldForce';
import type { RetailerRow } from '../../types/retailer';
import { fmtDate, inr } from '../retailer360/Retailer360Page';
import { exportGridXlsx } from '../../utils/gridXlsx';
import { visitOrderWord } from '../../utils/visitOrder';
import { companyTag, homeCompanies } from '../../../server/lib/companyFamily.mjs';
import DayWise from './DayWise';
import { visitSheets } from './fieldExcel';
import { clock as shortClock, hm as shortHm, mapLink, plural, RangePicker, Segments, shortDate, title, Toggle, useCompanyTag } from './parts';
import { shop360Href } from '../../components/tasks/AssignTaskModal';
import { visitRunning } from '../../../server/lib/visitRunning.mjs';

const TABS = ['Attendance', 'Visits', 'Dashboard', 'Settings', 'To review'] as const;
type Tab = typeof TABS[number];

type VisitPreset = { from?: string; to?: string; flagOnly?: boolean; orderOnly?: boolean; who?: string };
type AttPreset = { day?: string; lateOnly?: boolean };
type OpenTarget = { tab: 'Visits'; visits: VisitPreset } | { tab: 'Attendance'; att: AttPreset } | { tab: 'To review' };
const istTodayIso = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
const ALL_DATES_FROM = '2020-01-01';

function Kpi({ label, value, tone = 'ink', onClick }: { label: string; value: string | number; tone?: string; onClick?: () => void }) {
  const tones: Record<string, string> = {
    ink: 'text-[var(--text)]', blue: 'text-blue-600 dark:text-blue-400', green: 'text-emerald-600 dark:text-emerald-400',
    red: 'text-red-600 dark:text-red-400', amber: 'text-amber-600 dark:text-amber-400',
  };
  return (
    <button type="button" onClick={onClick} disabled={!onClick} title={onClick ? 'Open the list' : undefined}
      className={`rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-left ${onClick ? 'cursor-pointer hover:bg-[var(--surface-2)]' : 'cursor-default'}`}>
      <div className="text-[11px] uppercase tracking-wide text-[var(--text-4)]">{label}</div>
      <div className={`mt-1 text-xl font-semibold ${tones[tone] || tones.ink}`}>{value}</div>
    </button>
  );
}

function getGps(): Promise<{ lat?: number; lng?: number }> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) { resolve({}); return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => resolve({}),
      { timeout: 3000 },
    );
  });
}

function Dashboard({ firm, canReview, onOpen }: { firm: string; canReview: boolean; onOpen: (t: OpenTarget) => void }) {
  const { data, loading, error, reload } = useAsync(() => fieldForceRepo.overview(firm), [firm]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const c = data.cards;
  const today = istTodayIso();
  const todayYmd = today.replace(/-/g, '');
  const allVisits = (extra: VisitPreset = {}) => onOpen({ tab: 'Visits', visits: { from: ALL_DATES_FROM, to: today, ...extra } });
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
        <Kpi label="Present Today" value={c.presentToday} tone="green" onClick={() => onOpen({ tab: 'Attendance', att: { day: todayYmd } })} />
        <Kpi label="Late Today" value={c.lateToday} tone="amber" onClick={() => onOpen({ tab: 'Attendance', att: { day: todayYmd, lateOnly: true } })} />
        <Kpi label="Visits Today" value={c.visitsToday} onClick={() => onOpen({ tab: 'Visits', visits: { from: today, to: today } })} />
        <Kpi label="Total Visits" value={c.totalVisits} onClick={() => allVisits()} />
        <Kpi label="Productive Visits" value={c.productiveVisits} tone="green" onClick={() => allVisits({ orderOnly: true })} />
        <Kpi label="Productive %" value={`${c.productivePct}%`} tone="green" onClick={() => allVisits({ orderOnly: true })} />
        <Kpi label="Pending Review" value={c.pendingReview} tone={c.pendingReview > 0 ? 'red' : 'ink'} onClick={() => (canReview ? onOpen({ tab: 'To review' }) : allVisits({ flagOnly: true }))} />
        <Kpi label="Avg Visit (min)" value={c.avgVisitMinutes} onClick={() => allVisits()} />
      </div>
      <div className="card overflow-hidden p-0">
        <div className="px-3 py-2 text-sm font-semibold">Salesman Visit Performance</div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
              <th className="px-3 py-2">Salesman</th><th className="px-2 py-2 text-right">Visits</th><th className="px-2 py-2 text-right">Productive</th>
              <th className="px-2 py-2 text-right">Productive %</th><th className="px-2 py-2 text-right">Flagged</th><th className="px-2 py-2 text-right">Avg Min</th>
            </tr></thead>
            <tbody>{data.bySalesman.map((r) => (
              <tr key={r.salesman} className="cursor-pointer border-b border-[var(--border)] last:border-0 hover:bg-[var(--surface-2)]" title="Open his visits" onClick={() => allVisits({ who: r.salesman })}>
                <td className="px-3 py-1.5">{r.salesman}</td><td className="px-2 py-1.5 text-right">{r.visits}</td>
                <td className="px-2 py-1.5 text-right text-emerald-600 dark:text-emerald-400">{r.productive}</td>
                <td className="px-2 py-1.5 text-right">{r.productivePct}%</td>
                <td className="px-2 py-1.5 text-right text-red-600 dark:text-red-400">
                  {r.flagged ? <button className="hover:underline" onClick={(e) => { e.stopPropagation(); allVisits({ who: r.salesman, flagOnly: true }); }}>{r.flagged}</button> : '—'}
                </td>
                <td className="px-2 py-1.5 text-right">{r.avgMinutes}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </div>
      {data.noOrderReasons.length > 0 && (
        <div className="card p-4">
          <div className="mb-2 text-sm font-semibold">No-Order Reasons</div>
          <div className="space-y-1.5">
            {data.noOrderReasons.map((r) => (
              <div key={r.label} className="flex items-center justify-between text-xs"><span className="text-[var(--text-3)]">{r.label}</span><span className="tabular-nums">{r.value}</span></div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function CheckInOutCard({ firm }: { firm: string }) {
  const { data, loading, reload } = useAsync(() => fieldForceRepo.attendanceToday(), []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const att = data?.attendance;
  const doCheckIn = async () => {
    setBusy(true); setError(null);
    try { const gps = await getGps(); const r = await fieldForceRepo.checkIn(firm, gps.lat, gps.lng); if (!r.ok) setError(r.error || 'Failed'); reload(); } finally { setBusy(false); }
  };
  const doCheckOut = async () => {
    setBusy(true); setError(null);
    try { const gps = await getGps(); const r = await fieldForceRepo.checkOut(gps.lat, gps.lng); if (!r.ok) setError(r.error || 'Failed'); reload(); } finally { setBusy(false); }
  };
  if (loading) return <Loading />;
  return (
    <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
      <div>
        <div className="text-sm font-semibold">Today&apos;s Attendance</div>
        <div className="text-xs text-[var(--text-4)]">
          {att?.check_in_time ? `Checked in ${new Date(att.check_in_time).toLocaleTimeString('en-IN')}${att.late_minutes > 0 ? ` (${att.late_minutes}m late)` : ''}` : 'Not checked in yet'}
          {att?.check_out_time && ` · Checked out ${new Date(att.check_out_time).toLocaleTimeString('en-IN')} · ${att.total_minutes}m worked`}
        </div>
        {error && <div className="mt-1 text-xs text-red-600 dark:text-red-400">{error}</div>}
      </div>
      <div className="flex gap-2">
        {!att?.check_in_time && <button className="btn-primary text-sm" disabled={busy} onClick={doCheckIn}>{busy ? 'Working…' : 'Check in'}</button>}
        {att?.check_in_time && !att?.check_out_time && <button className="btn-outline text-sm" disabled={busy} onClick={doCheckOut}>{busy ? 'Working…' : 'Check out'}</button>}
        {att?.check_out_time && <span className="chip bg-emerald-100 text-emerald-700 text-xs dark:bg-emerald-950/40 dark:text-emerald-300">Day Complete</span>}
      </div>
    </div>
  );
}

const IST: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' };
const clock = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleTimeString('en-IN', IST) : '');
const hm = (min: number | null | undefined) => (min && min > 0 ? `${Math.floor(min / 60)}h ${String(Math.round(min % 60)).padStart(2, '0')}m` : '');
const weekday = (ymd: string) => { const d = new Date(`${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}T00:00:00`); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN', { weekday: 'short' }); };
const dmy = (ymd: string) => (ymd && ymd.length >= 8 ? `${ymd.slice(6, 8)}-${ymd.slice(4, 6)}-${ymd.slice(0, 4)}` : ymd);
const distanceOf = (v: VisitRow) => { const m = Number(v.distance_from_retailer_m); return Number.isFinite(m) && m > 0 ? (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`) : ''; };
const indiaDay = (at: string) => new Date(Date.parse(at) + 330 * 60_000).toISOString().slice(0, 10);
const minutesOfDay = (iso: string | null) => { if (!iso) return null; const t = new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }); const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const fromMinutes = (m: number) => { const h = Math.floor(m / 60), mm = Math.round(m % 60); return `${((h + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };

function AttendanceTab({ firm, preset }: { firm: string; preset?: AttPreset }) {
  const [view, setView] = useState<'days' | 'month'>('days');
  const day = preset?.day ? `${preset.day.slice(0, 4)}-${preset.day.slice(4, 6)}-${preset.day.slice(6, 8)}` : undefined;
  const role = useAuth((s) => s.user?.role);
  const lead = <Segments options={[['days', 'Day by day'], ['month', 'Month']] as const} value={view} onChange={setView} />;
  return (
    <div className="space-y-4">
      {role !== 'Admin' && <CheckInOutCard firm={firm} />}
      {view === 'days' ? <DayWise day={day} lateOnly={preset?.lateOnly} lead={lead} /> : <MonthAttendance preset={preset} lead={lead} />}
    </div>
  );
}

function MonthAttendance({ preset, lead }: { preset?: AttPreset; lead?: React.ReactNode }) {
  const company = useCompanyTag();
  const [month, setMonth] = useState(preset?.day ? `${preset.day.slice(0, 4)}-${preset.day.slice(4, 6)}` : new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 7));
  const [who, setWho] = useState('');
  const [day, setDay] = useState(preset?.day || '');
  const [lateOnly, setLateOnly] = useState(!!preset?.lateOnly);
  const { data, loading, error, reload } = useAsync(() => fieldForceRepo.attendance({ month }), [month]);
  const home = homeCompanies(data?.rows || []);
  const all = (data?.rows || []).filter((r) => !company || home.get(Number(r.user_id)) === company).sort((a, b) => b.date.localeCompare(a.date) || String(a.user_name).localeCompare(String(b.user_name)));
  const people = [...new Set(all.map((r) => r.user_name || r.salesman || 'Unknown'))].sort();
  const rows = all.filter((r) => (!who || (r.user_name || r.salesman || 'Unknown') === who) && (!day || r.date === day) && (!lateOnly || r.day_status === 'Late'));
  const summary = people.map((name) => {
    const mine = all.filter((r) => (r.user_name || r.salesman || 'Unknown') === name);
    const ins = mine.map((r) => minutesOfDay(r.check_in_time)).filter((m): m is number => m != null);
    const worked = mine.reduce((n, r) => n + (r.total_minutes || 0), 0);
    return {
      name, days: mine.length, late: mine.filter((r) => r.late_minutes > 0).length, early: mine.filter((r) => r.early_checkout_minutes > 0).length,
      noOut: mine.filter((r) => r.check_in_time && !r.check_out_time).length,
      worked, avgIn: ins.length ? fromMinutes(ins.reduce((a, b) => a + b, 0) / ins.length) : '',
    };
  }).filter((s) => !who || s.name === who);
  const download = () => {
    const nameOf = (r: (typeof rows)[number]) => r.user_name || r.salesman || 'Unknown';
    exportGridXlsx(`Attendance ${company ? `${company} ` : ''}${month}${who ? ` ${title(who)}` : ''}`, [
      { name: 'Summary', columns: [
        { key: 'person', header: 'SALESMAN', width: 24 }, { key: 'days', header: 'DAYS PRESENT', width: 15 }, { key: 'avgIn', header: 'USUALLY IN AT', width: 15 }, { key: 'workedHours', header: 'TIME WORKED', width: 14 },
        { key: 'late', header: 'DAYS LATE', width: 12 }, { key: 'early', header: 'LEFT EARLY', width: 12 }, { key: 'noOut', header: 'NO CHECK-OUT', width: 15 },
      ], rows: summary.map((s) => ({ ...s, person: title(s.name), workedHours: hm(s.worked) })) },
      ...summary.map((s) => ({ s, mine: rows.filter((r) => nameOf(r) === s.name).reverse() })).filter((x) => x.mine.length).map(({ s, mine }) => ({ name: title(s.name), columns: [
        { key: 'date', header: 'DATE', width: 12, kind: 'date' as const }, { key: 'day', header: 'DAY', width: 7 }, { key: 'inTime', header: 'IN', width: 11 }, { key: 'outTime', header: 'OUT', width: 11 }, { key: 'worked', header: 'WORKED', width: 11 },
        { key: 'late', header: 'LATE (MIN)', width: 12 }, { key: 'early', header: 'EARLY (MIN)', width: 12 }, { key: 'status', header: 'STATUS', width: 14 },
        { key: 'inMap', header: 'IN MAP', width: 9, kind: 'link' as const }, { key: 'outMap', header: 'OUT MAP', width: 10, kind: 'link' as const }, { key: 'note', header: 'NOTE', width: 46 },
      ], rows: mine.map((r) => ({
        date: r.date, day: weekday(r.date), inTime: clock(r.check_in_time), outTime: clock(r.check_out_time), worked: hm(r.total_minutes), late: r.late_minutes > 0 ? r.late_minutes : '', early: r.early_checkout_minutes > 0 ? r.early_checkout_minutes : '',
        status: r.day_status, inMap: mapLink(r.check_in_lat, r.check_in_lng), outMap: mapLink(r.check_out_lat, r.check_out_lng), note: r.note || '',
      })) })),
    ]);
  };
  const th = 'px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-[var(--text-4)]';
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {lead}
        <input type="month" className="input w-44" value={month} onChange={(e) => { setMonth(e.target.value); setDay(''); }} />
        <select className="input w-52" value={who} onChange={(e) => setWho(e.target.value)} aria-label="Person"><option value="">Everyone</option>{people.map((p) => <option key={p} value={p}>{p}</option>)}</select>
        {day && <button onClick={() => setDay('')} className="chip cursor-pointer bg-[var(--accent)] text-xs text-white" title="Show the whole month">Only {dmy(day)} ✕</button>}
        <Toggle on={lateOnly} onClick={() => setLateOnly(!lateOnly)}>Late only</Toggle>
        <button className="btn-outline ml-auto px-4 py-2 text-sm" disabled={!rows.length} onClick={download}>Download Excel</button>
      </div>
      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && summary.length > 0 && !day && !lateOnly && (
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead><tr>{['Salesman', 'Days present', 'Usually in at', 'Time worked', 'Days late', 'Left early', 'No check-out'].map((h, i) => <th key={h} className={`px-3 py-2 text-xs font-medium text-[var(--text-4)] ${i ? 'text-right' : 'pl-4 text-left'}`}>{h}</th>)}</tr></thead>
            <tbody>{summary.map((s) => (
              <tr key={s.name} onClick={() => setWho(who === s.name ? '' : s.name)} className="cursor-pointer border-t border-[var(--border)] tabular-nums hover:bg-[var(--surface-2)]">
                <td className="px-3 py-2.5 pl-4"><button type="button" aria-expanded={who === s.name} className="cursor-pointer font-semibold text-[var(--text)]">{title(s.name)}</button></td>
                <td className="px-3 py-2.5 text-right font-semibold">{s.days}</td>
                <td className="px-3 py-2.5 text-right text-[var(--text-2)]">{s.avgIn || '—'}</td>
                <td className="px-3 py-2.5 text-right text-[var(--text-2)]">{hm(s.worked) || '—'}</td>
                {[s.late, s.early, s.noOut].map((n, i) => <td key={i} className={`px-3 py-2.5 text-right ${n ? 'text-amber-600 dark:text-amber-400' : 'text-[var(--text-4)]'}`}>{n || '—'}</td>)}
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {data && !who && !day && !lateOnly && summary.length > 0 && <p className="text-[13px] text-[var(--text-3)]">Tap a salesman to see each day.</p>}
      {data && (!!who || !!day || lateOnly || !summary.length) && (
        <div className="card overflow-hidden p-0">
          <div className="max-h-[640px] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-[var(--surface-2)]"><tr>
                <th className={th}>Date</th><th className={th}>Person</th><th className={th}>In</th><th className={th}>Out</th><th className={th}>Worked</th>
                <th className={th}>Late by</th><th className={th}>Left early</th><th className={th}>Where</th><th className={th}>Note</th>
              </tr></thead>
              <tbody>{rows.map((r) => {
                const inMap = mapLink(r.check_in_lat, r.check_in_lng), outMap = mapLink(r.check_out_lat, r.check_out_lng);
                return (
                  <tr key={r.id} className="border-t border-[var(--border)]">
                    <td className="px-3 py-2.5 whitespace-nowrap"><span className="font-medium text-[var(--text)]">{dmy(r.date)}</span> <span className="text-xs text-[var(--text-4)]">{weekday(r.date)}</span></td>
                    <td className="px-3 py-2.5 font-medium text-[var(--text)]">{r.user_name || r.salesman}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap tabular-nums">{clock(r.check_in_time) || '—'}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap tabular-nums">{clock(r.check_out_time) || (r.check_in_time ? <span className="text-[var(--text-4)]">not checked out</span> : '—')}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap font-semibold tabular-nums">{hm(r.total_minutes) || '—'}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{r.late_minutes > 0 ? <span className="font-semibold text-amber-600 dark:text-amber-400">{hm(r.late_minutes) || `${r.late_minutes}m`}</span> : <span className="text-[var(--text-4)]">on time</span>}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{r.early_checkout_minutes > 0 ? <span className="font-semibold text-orange-600 dark:text-orange-400">{hm(r.early_checkout_minutes) || `${r.early_checkout_minutes}m`}</span> : '—'}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-xs">
                      {inMap ? <a className="text-[var(--accent-text)] hover:underline" href={inMap} target="_blank" rel="noreferrer">in</a> : null}
                      {inMap && outMap ? ' · ' : null}
                      {outMap ? <a className="text-[var(--accent-text)] hover:underline" href={outMap} target="_blank" rel="noreferrer">out</a> : null}
                      {!inMap && !outMap ? '—' : null}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-[var(--text-3)]">{r.note || ''}</td>
                  </tr>
                );
              })}</tbody>
            </table>
            {!rows.length && !loading && <div className="p-10 text-center text-sm text-[var(--text-4)]">{day || lateOnly ? 'Nobody matches these filters.' : 'No attendance in this month.'}</div>}
          </div>
        </div>
      )}
    </div>
  );
}

function EndVisitModal({ visit, onClose, onSaved }: { visit: VisitRow; onClose: () => void; onSaved: () => void }) {
  const { data: reasons } = useAsync(() => fieldForceRepo.visitReasons(), []);
  const [orderCreated, setOrderCreated] = useState(false);
  const [orderRef, setOrderRef] = useState('');
  const [noOrderReason, setNoOrderReason] = useState('');
  const [longVisitReason, setLongVisitReason] = useState('');
  const [note, setNote] = useState('');
  const [requireReason, setRequireReason] = useState<'short' | 'long' | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setSaving(true); setError(null);
    try {
      const r = await fieldForceRepo.endVisit(visit.id, { orderCreated, orderRef: orderRef || undefined, noOrderReason: noOrderReason || undefined, longVisitReason: longVisitReason || undefined, note: note || undefined });
      if (!r.ok) { setError(r.error || 'Could not end visit'); setRequireReason(r.requireReason || null); return; }
      onSaved(); onClose();
    } finally { setSaving(false); }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30" onClick={onClose}>
      <div className="w-96 rounded-xl bg-[var(--surface)] p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <h3 className="mb-1 text-sm font-semibold">End Visit — {visit.retailer_ledger_name}</h3>
        <p className="mb-3 text-xs text-[var(--text-4)]">Started {new Date(visit.time_in!).toLocaleTimeString('en-IN')}</p>
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={orderCreated} onChange={(e) => setOrderCreated(e.target.checked)} />Order was created during this visit</label>
          {orderCreated && <label className="block text-xs">Order # (optional)<input className="input mt-1 block w-full" value={orderRef} onChange={(e) => setOrderRef(e.target.value)} /></label>}
          {(requireReason === 'short' || (!orderCreated && !requireReason)) && (
            <label className="block text-xs">No-order reason (required if visit is short)
              <select className="input mt-1 block w-full" value={noOrderReason} onChange={(e) => setNoOrderReason(e.target.value)}>
                <option value="">— select —</option>{(reasons?.short || []).map((r) => <option key={r}>{r}</option>)}
              </select>
            </label>
          )}
          {requireReason === 'long' && (
            <label className="block text-xs">Long-visit reason (required)
              <select className="input mt-1 block w-full" value={longVisitReason} onChange={(e) => setLongVisitReason(e.target.value)}>
                <option value="">— select —</option>{(reasons?.long || []).map((r) => <option key={r}>{r}</option>)}
              </select>
            </label>
          )}
          <label className="block text-xs">Note<textarea className="input mt-1 block w-full" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        </div>
        {error && <div className="mt-2 rounded bg-red-50 p-2 text-xs text-red-700 dark:bg-red-950/30 dark:text-red-300">{error}</div>}
        <div className="mt-3 flex justify-end gap-2"><button className="btn-outline text-xs" onClick={onClose}>Cancel</button><button className="btn-primary text-xs" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'End visit'}</button></div>
      </div>
    </div>
  );
}

function VisitsTab({ firm, preset }: { firm: string; preset?: VisitPreset }) {
  const { user } = useAuth();
  const { data, loading, error, reload } = useAsync(() => fieldForceRepo.visits({ firm, flagOnly: false }), [firm]);
  const [endingVisit, setEndingVisit] = useState<VisitRow | null>(null);
  const company = useCompanyTag();
  const today = istTodayIso();
  const [from, setFrom] = useState(preset?.from || today);
  const [to, setTo] = useState(preset?.to || today);
  const [who, setWho] = useState(preset?.who || '');
  const [flagOnly, setFlagOnly] = useState(!!preset?.flagOnly);
  const [orderOnly, setOrderOnly] = useState(!!preset?.orderOnly);
  const [q, setQ] = useState('');
  const [openNames, setOpenNames] = useState<Record<string, boolean>>({});

  const running = (v: VisitRow) => visitRunning({ endedAt: v.time_out, visitDate: v.visit_date, startedAt: v.time_in || v.created_at });
  const openVisit = data?.rows.find((v) => v.user_id === user?.id && running(v));
  const noMinutes = (v: VisitRow) => (v.time_out ? 'ended a later day' : running(v) ? 'there now' : 'not ended');
  const ymd = (s: string) => s.replace(/-/g, '');
  const personOf = (v: VisitRow) => v.user_name || v.salesman || 'Unknown';
  const isWho = (v: VisitRow, name: string) => personOf(v) === name || v.salesman === name;
  const inRange = (data?.rows || []).filter((v) => { const d = ymd(String(v.visit_date || '')); return d >= ymd(from) && d <= ymd(to); });
  const people = [...new Set([...inRange.map(personOf), ...(who ? [who] : [])])].sort((a, b) => a.localeCompare(b));
  const needle = q.trim().toLowerCase();
  const rows = inRange.filter((v) => (!who || isWho(v, who)) && (!flagOnly || !!v.review_flag) && (!orderOnly || !!v.order_created) && (!needle || String(v.retailer_ledger_name || '').toLowerCase().includes(needle)));
  const filtered = !!who || flagOnly || orderOnly || !!needle;
  const groups = [...new Set(rows.map(personOf))].map((name) => {
    const mine = rows.filter((v) => personOf(v) === name).sort((a, b) => String(b.time_in || b.visit_date).localeCompare(String(a.time_in || a.visit_date)));
    const done = mine.filter((v) => v.duration_minutes != null);
    const minutes = done.reduce((n, v) => n + (Number(v.duration_minutes) || 0), 0);
    return { name, mine, minutes, avg: done.length ? Math.round(minutes / done.length) : 0, orders: mine.filter((v) => v.order_created).length, flagged: mine.filter((v) => v.review_flag).length };
  }).sort((a, b) => b.mine.length - a.mine.length || a.name.localeCompare(b.name));
  const orders = rows.filter((v) => v.order_created).length;
  const oneDay = from === to;
  const download = () => exportGridXlsx(`Visits ${company ? `${company} ` : ''}${from} to ${to}${who ? ` ${title(who)}` : ''}`, visitSheets(rows.map((v) => ({
    person: title(personOf(v)), company: companyTag(v.firm), date: v.visit_date, shop: v.retailer_ledger_name, in: shortClock(v.time_in), out: shortClock(v.time_out),
    minutes: v.duration_minutes, state: noMinutes(v), order: !!v.order_created, orderRef: v.order_ref || '', reason: (v.order_said && !v.order_created ? visitOrderWord(v) : v.no_order_reason) || v.long_visit_reason || '',
    distance: distanceOf(v), flag: v.review_flag || '', map: mapLink(v.lat, v.lng), note: v.note || '', at: v.time_in || v.created_at,
  })).sort((a, b) => a.at.localeCompare(b.at))));
  const dim = 'text-[var(--text-4)]';
  const th = `px-3 py-2 text-left text-xs font-medium ${dim}`;
  const cell = 'px-3 py-2.5';

  return (
    <div className="space-y-3">
      {user?.role !== 'Admin' && <StartVisit firm={firm} openVisit={openVisit} onEnd={setEndingVisit} onStarted={reload} />}
      {user?.role === 'Admin' && openVisit && <div className="card flex items-center justify-between gap-3 px-4 py-3 text-sm"><span>Your visit to <b>{openVisit.retailer_ledger_name}</b> is still open.</span><button className="btn-primary text-xs" onClick={() => setEndingVisit(openVisit)}>End visit</button></div>}
      <div className="flex flex-wrap items-center gap-2">
        <RangePicker from={from} to={to} allFrom={ALL_DATES_FROM} onChange={(a, b) => { setFrom(a); setTo(b); }} />
        <select className="input w-44" aria-label="Salesman" value={who} onChange={(e) => setWho(e.target.value)}><option value="">All salesmen</option>{people.map((p) => <option key={p} value={p}>{title(p)}</option>)}</select>
        <input className="input w-48" aria-label="Find a shop" placeholder="Find a shop" value={q} onChange={(e) => setQ(e.target.value)} />
        <Toggle on={orderOnly} onClick={() => setOrderOnly(!orderOnly)}>With an order</Toggle>
        <Toggle on={flagOnly} onClick={() => setFlagOnly(!flagOnly)}>Flagged</Toggle>
        <button className="btn-outline ml-auto px-4 py-2 text-sm" disabled={!rows.length} onClick={download}>Download Excel</button>
      </div>
      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && !loading && (
        <div className="card overflow-hidden p-0">
          <div className="px-4 py-3 text-sm text-[var(--text-3)]"><b className="text-base font-semibold text-[var(--text)]">{plural(rows.length, 'visit')}</b> · {plural(orders, 'order')}{oneDay ? ` · ${from === today ? 'Today' : shortDate(from)}` : ''}</div>
          {groups.length > 0 ? <div className="overflow-x-auto border-t border-[var(--border)]">
            <table className="w-full min-w-[760px] table-fixed text-sm">
              <colgroup><col className="w-[34%]" /><col className="w-[12%]" /><col className="w-[12%]" /><col className="w-[17%]" /><col className="w-[17%]" /><col className="w-[8%]" /></colgroup>
              <thead><tr><th className={`${th} pl-4`}>Salesman</th><th className={`${th} text-right`}>Visits</th><th className={`${th} text-right`}>Orders</th><th className={`${th} text-right`}>Time at shops</th><th className={`${th} text-right`}>Average visit</th><th /></tr></thead>
              <tbody>{groups.map((g) => {
                const open = openNames[g.name] ?? filtered;
                return (
                  <React.Fragment key={g.name}>
                    <tr className="cursor-pointer border-t border-[var(--border)] hover:bg-[var(--surface-2)]" onClick={() => setOpenNames((m) => ({ ...m, [g.name]: !open }))}>
                      <td className={`${cell} pl-4`}><button type="button" aria-expanded={open} className="cursor-pointer font-semibold text-[var(--text)]">{title(g.name)}</button>{g.flagged > 0 && <span className="ml-2 text-xs text-red-600 dark:text-red-400">{g.flagged} flagged</span>}</td>
                      <td className={`${cell} text-right tabular-nums`}>{g.mine.length}</td>
                      <td className={`${cell} text-right tabular-nums`}>{g.orders ? <span className="font-semibold text-emerald-600 dark:text-emerald-400">{g.orders}</span> : <span className={dim}>0</span>}</td>
                      <td className={`${cell} text-right tabular-nums text-[var(--text-2)]`}>{shortHm(g.minutes) || '—'}</td>
                      <td className={`${cell} text-right tabular-nums text-[var(--text-2)]`}>{g.avg ? `${g.avg} min` : '—'}</td>
                      <td className={`${cell} pr-4 text-right text-xs ${dim}`} aria-hidden>{open ? '▴' : '▾'}</td>
                    </tr>
                    {open && <tr><td colSpan={6} className="bg-[var(--surface-2)] px-4 py-2">
                      {g.mine.map((v) => {
                        const map = mapLink(v.lat, v.lng);
                        const extra = [v.no_order_reason || v.long_visit_reason, v.review_flag, v.note].filter(Boolean).join(' · ');
                        return (
                          <div key={v.id} className="flex items-baseline gap-3 py-1.5">
                            <span className={`${oneDay ? "w-20" : "w-40"} shrink-0 text-xs tabular-nums text-[var(--text-3)]`}>{oneDay ? '' : `${shortDate(v.visit_date)}, `}{shortClock(v.time_in)}</span>
                            <span className="min-w-0 flex-1"><span className="text-[var(--text)]">{v.retailer_ledger_name}</span>{extra && <span className={`block text-xs ${v.review_flag ? 'text-red-600 dark:text-red-400' : dim}`}>{extra}</span>}</span>
                            <span className={`w-28 shrink-0 text-right text-xs tabular-nums ${dim}`}>{v.duration_minutes != null ? shortHm(v.duration_minutes) || '0m' : noMinutes(v)}</span>
                            <span className={`w-24 shrink-0 text-right text-xs ${v.order_created ? 'font-semibold text-emerald-600 dark:text-emerald-400' : 'text-[var(--warn)]'}`}>{v.order_created ? `Order${v.order_ref ? ` ${v.order_ref}` : ''}` : v.order_said ? visitOrderWord(v) : ''}</span>
                            <span className="w-14 shrink-0 text-right text-xs">{map ? <a className="text-[var(--accent-text)] hover:underline" href={map} target="_blank" rel="noreferrer" title={distanceOf(v) ? `${distanceOf(v)} from the shop` : 'Where he was'}>Map</a> : null}</span>
                          </div>
                        );
                      })}
                    </td></tr>}
                  </React.Fragment>
                );
              })}</tbody>
            </table>
          </div> : <div className={`border-t border-[var(--border)] p-10 text-center text-sm ${dim}`}>No visits here.</div>}
        </div>
      )}
      {endingVisit && <EndVisitModal visit={endingVisit} onClose={() => setEndingVisit(null)} onSaved={reload} />}
    </div>
  );
}

function StartVisit({ firm, openVisit, onEnd, onStarted }: { firm: string; openVisit?: VisitRow; onEnd: (v: VisitRow) => void; onStarted: () => void }) {
  const [retailerSearch, setRetailerSearch] = useState('');
  const [retailerResults, setRetailerResults] = useState<RetailerRow[] | null>(null);
  const [starting, setStarting] = useState(false);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (!retailerSearch.trim()) { setRetailerResults(null); return; }
    const t = setTimeout(() => { retailerRepo.list({ firm, search: retailerSearch, limit: 10 }).then((r) => setRetailerResults(r.rows)).catch(() => setRetailerResults(null)); }, 250);
    return () => clearTimeout(t);
  }, [retailerSearch, firm]);
  const start = async (retailer: RetailerRow) => {
    setStarting(true); setProblem('');
    try {
      const gps = await getGps();
      const r = await fieldForceRepo.startVisit(firm, retailer.ledgerName, gps.lat, gps.lng);
      if (r.ok === false) { setProblem(r.error || 'The visit did not start.'); return; }
      setRetailerSearch(''); setRetailerResults(null); onStarted();
    } catch (e: any) { setProblem(e?.message || 'The visit did not start.'); } finally { setStarting(false); }
  };
  return (
    <div className="card space-y-2 p-4">
      <div className="text-sm font-semibold">Start a visit</div>
      {openVisit ? (
        <div className="flex items-center justify-between text-sm">
          <div><div className="font-medium">{openVisit.retailer_ledger_name}</div><div className="text-xs text-[var(--text-4)]">Since {shortClock(openVisit.time_in)}</div></div>
          <button className="btn-primary text-xs" onClick={() => onEnd(openVisit)}>End visit</button>
        </div>
      ) : (
        <div className="relative">
          <input className="input w-full" placeholder="Search retailer…" value={retailerSearch} onChange={(e) => setRetailerSearch(e.target.value)} disabled={starting} />
          {retailerResults && retailerResults.length > 0 && (
            <div className="absolute z-10 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-lg">
              {retailerResults.map((r) => (
                <button key={r.id} className="block w-full px-3 py-2 text-left text-sm hover:bg-[var(--surface-2)]" onClick={() => start(r)}>
                  <div className="font-medium">{r.ledgerName}</div><div className="text-xs text-[var(--text-4)]">{r.state}</div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {problem && <p role="alert" className="text-sm text-[var(--bad)]">{problem}</p>}
    </div>
  );
}

function ReviewTab({ firm, focusId }: { firm: string; focusId: number | null }) {
  const { data, loading, error, reload } = useAsync(() => fieldForceRepo.visits({ firm, flagOnly: true }), [firm]);
  const [show, setShow] = useState<'waiting' | 'checked' | 'all'>('waiting');
  const [who, setWho] = useState('');
  const [busy, setBusy] = useState<number | null>(null);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [saved, setSaved] = useState<Record<number, VisitRow>>({});
  const all = (data?.rows || []).map((v) => saved[v.id] || v);
  const isWaiting = (v: VisitRow) => v.review_status === 'Pending Review';
  const waiting = all.filter((v) => isWaiting(v) || !!saved[v.id]);
  const checked = all.filter((v) => !isWaiting(v));
  const personOf = (v: VisitRow) => v.user_name || v.salesman || 'Unknown';
  const people = [...new Set(all.map(personOf))].sort((a, b) => a.localeCompare(b));
  const list = (show === 'waiting' ? waiting : show === 'checked' ? checked : all)
    .filter((v) => !who || personOf(v) === who)
    .sort((a, b) => String(b.time_in || b.visit_date).localeCompare(String(a.time_in || a.visit_date)));
  const focus = focusId ? all.find((v) => v.id === focusId) : null;
  useEffect(() => { if (focus && !isWaiting(focus)) setShow('all'); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [focus?.id]);
  useEffect(() => { if (focusId && data) document.getElementById(`ff-visit-${focusId}`)?.scrollIntoView({ block: 'center' }); }, [focusId, data, show]);
  const review = async (v: VisitRow, status: 'OK' | 'Not OK' | 'Pending Review', moveShopHere = false) => {
    setBusy(v.id); setMsg(null);
    try {
      const r = await fieldForceRepo.reviewVisit(v.id, status, status === 'Pending Review' ? undefined : notes[v.id], moveShopHere);
      if (!r.ok) { setMsg(r.error || 'Could not save.'); return; }
      setSaved((m) => ({ ...m, [v.id]: r.visit || { ...v, review_status: status } }));
    } catch (e: any) { setMsg(e?.message || 'Could not save.'); }
    finally { setBusy(null); }
  };
  const [noteFor, setNoteFor] = useState<number | null>(null);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Segments options={[['waiting', `To check (${all.filter(isWaiting).length})`], ['checked', `Checked (${checked.length})`], ['all', 'All']] as const} value={show} onChange={setShow} />
        <select className="input w-44" value={who} onChange={(e) => setWho(e.target.value)} aria-label="Salesman"><option value="">All salesmen</option>{people.map((p) => <option key={p} value={p}>{title(p)}</option>)}</select>
        <button className="btn-ghost ml-auto text-xs" onClick={() => { setSaved({}); reload(); }}>Refresh</button>
      </div>
      {msg && <div className="rounded bg-red-50 p-2 text-xs text-red-700 dark:bg-red-950/30 dark:text-red-300">{msg}</div>}
      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && (
        <div className="card overflow-hidden p-0">
          {list.length === 0 && <div className="p-10 text-center text-sm text-[var(--text-4)]">{show === 'waiting' ? 'Nothing to check. Every flagged visit has been looked at.' : 'No visits here.'}</div>}
          {list.map((v) => {
            const map = mapLink(v.lat, v.lng);
            const pending = isWaiting(v);
            const reason = v.no_order_reason || v.long_visit_reason || '';
            return (
              <div key={v.id} id={`ff-visit-${v.id}`} className={`flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[var(--border)] px-4 py-3 last:border-0 ${v.id === focusId ? 'bg-[var(--accent-soft)]' : ''}`}>
                <div className="min-w-0 flex-1 basis-80">
                  <div className="text-sm"><Link className="font-semibold text-[var(--text)] hover:underline" title="Open the shop" to={shop360Href(v.firm, v.retailer_ledger_name, 'Timeline')}>{v.retailer_ledger_name}</Link> <span className="text-red-600 dark:text-red-400">· {String(v.review_flag || '').split(/\s*\+\s*/).filter(Boolean).join(', ')}</span></div>
                  <div className="mt-0.5 text-[13px] text-[var(--text-3)]">
                    {title(personOf(v))} · {shortDate(v.visit_date)}, {shortClock(v.time_in) || '—'}{v.duration_minutes != null ? ` · ${shortHm(v.duration_minutes) || '0m'}` : v.time_out ? ` · ended ${shortDate(indiaDay(v.time_out))}, ${shortClock(v.time_out)}` : ''} · {v.order_created ? `Order${v.order_ref ? ` ${v.order_ref}` : ''}` : visitOrderWord(v)}{reason ? ` · ${reason}` : ''}
                    {distanceOf(v) ? ` · ${distanceOf(v)} from the shop` : ''}{map ? <> · <a className="text-[var(--accent-text)] hover:underline" href={map} target="_blank" rel="noreferrer">Map</a></> : null}
                  </div>
                  {v.note && <div className="mt-0.5 text-xs text-[var(--text-4)]">{v.note}</div>}
                  {!pending && (
                    <div className={`mt-0.5 text-xs font-medium ${v.review_status === 'Not OK' ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                      {v.review_status}{v.reviewed_by ? ` · checked by ${v.reviewed_by}` : ''}{v.reviewed_at ? ` · ${new Date(v.reviewed_at).toLocaleString('en-IN')}` : ''}{v.review_note ? ` · ${v.review_note}` : ''}
                    </div>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {pending ? (
                    <>
                      {noteFor === v.id || notes[v.id] ? <input autoFocus={noteFor === v.id} className="input w-52 text-sm" aria-label="Note" placeholder="Note" value={notes[v.id] || ''} onChange={(e) => setNotes((m) => ({ ...m, [v.id]: e.target.value }))} />
                        : <button className="btn-ghost text-xs" onClick={() => setNoteFor(v.id)}>Add note</button>}
                      <button className="btn-outline text-xs" disabled={busy === v.id} onClick={() => review(v, 'Not OK')}>Not OK</button>
                      {/Location Mismatch/i.test(String(v.review_flag || '')) && v.lat != null && v.lng != null && <button className="btn-outline text-xs" title="The shop is really where this visit was. Save this as its location." disabled={busy === v.id} onClick={() => review(v, 'OK', true)}>OK, move the shop here</button>}
                      <button className="btn-primary text-xs" disabled={busy === v.id} onClick={() => review(v, 'OK')}>OK</button>
                    </>
                  ) : (
                    <button className="btn-ghost text-xs" disabled={busy === v.id} onClick={() => review(v, 'Pending Review')}>{saved[v.id] ? 'Undo' : 'Check again'}</button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function SettingsTab() {
  const { data, loading, error, reload } = useAsync(() => fieldForceRepo.settings(), []);
  const [form, setForm] = useState<Record<string, any> | null>(null);
  const [saving, setSaving] = useState(false);
  React.useEffect(() => { if (data) setForm(data); }, [data]);
  const save = async () => { if (!form) return; setSaving(true); setProblem(''); setWrong(''); try { const r = await fieldForceRepo.saveSettings(form); if (r?.ok === false) { setProblem(r.error || 'Could not save.'); setWrong(r.field || ''); return; } reload(); } catch (e: any) { setProblem(String(e?.message || e)); } finally { setSaving(false); } };
  const [problem, setProblem] = useState('');
  const [wrong, setWrong] = useState('');
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!form) return null;
  const numField = (key: string, label: string) => (
    <label className="text-xs">{label}<input type="number" aria-invalid={wrong === key} style={wrong === key ? { borderColor: 'var(--bad)' } : undefined} className="input mt-1 block w-full" value={form[key] ?? ''} onChange={(e) => setForm((f) => ({ ...f!, [key]: Number(e.target.value) }))} /></label>
  );
  return (
    <div className="card max-w-xl space-y-3 p-4">
      <div className="grid grid-cols-2 gap-3">
        {numField('min_visit_minutes', 'Min Visit Minutes (short-visit reason required below this)')}
        {numField('long_visit_minutes', 'Long Visit Minutes (long-visit reason required above this)')}
        {numField('instant_order_minutes', 'Instant Order Threshold (min)')}
        {numField('max_distance_m', 'Max GPS Distance (m)')}
        <label className="text-xs">Work Start<input type="time" className="input mt-1 block w-full" value={form.work_start ?? ''} onChange={(e) => setForm((f) => ({ ...f!, work_start: e.target.value }))} /></label>
        <label className="text-xs">Work End<input type="time" className="input mt-1 block w-full" value={form.work_end ?? ''} onChange={(e) => setForm((f) => ({ ...f!, work_end: e.target.value }))} /></label>
      </div>
      {problem && <p role="alert" className="text-sm text-[var(--bad)]">{problem}</p>}
      <button className="btn-primary text-sm" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save settings'}</button>
    </div>
  );
}

export default function FieldForcePage() {
  const { firm } = useApp();
  const { permissions } = useAuth();
  const canAdmin = can(permissions, 'manageUsers');
  const [params] = useSearchParams();
  const askedTab = (params.get('tab') || '').toLowerCase();
  const focusId = Number(params.get('visit') || 0) || null;
  const asked: Tab | null = askedTab === 'review' ? 'To review' : TABS.find((t) => t.toLowerCase() === askedTab) || null;
  const [picked, setPicked] = useState<Tab | null>(asked);
  const [visitPreset, setVisitPreset] = useState<VisitPreset | undefined>();
  const [attPreset, setAttPreset] = useState<AttPreset | undefined>();
  const [presetKey, setPresetKey] = useState(0);
  const adminOnly = (t: Tab) => t === 'Settings' || t === 'To review';
  const tab: Tab = picked && (!adminOnly(picked) || canAdmin) ? picked : 'Attendance';
  const visibleTabs = TABS.filter((t) => !adminOnly(t) || canAdmin);
  const setTab = (t: Tab) => { setVisitPreset(undefined); setAttPreset(undefined); setPicked(t); };
  const openTarget = (t: OpenTarget) => {
    setVisitPreset(t.tab === 'Visits' ? t.visits : undefined);
    setAttPreset(t.tab === 'Attendance' ? t.att : undefined);
    setPresetKey((k) => k + 1);
    setPicked(t.tab);
  };
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Attendance &amp; Visits</h1>
      </div>
      <div className="flex flex-wrap gap-1 border-b border-[var(--border)]">
        {visibleTabs.map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${tab === t ? 'border-[var(--accent)] text-[var(--accent-text)]' : 'border-transparent text-[var(--text-3)] hover:text-[var(--text-2)]'}`}>{t}</button>
        ))}
      </div>
      {tab === 'To review' && canAdmin && <ReviewTab firm={firm} focusId={focusId} />}
      {tab === 'Dashboard' && <Dashboard firm={firm} canReview={canAdmin} onOpen={openTarget} />}
      {tab === 'Attendance' && <AttendanceTab key={`att-${presetKey}`} firm={firm} preset={attPreset} />}
      {tab === 'Visits' && <VisitsTab key={`visits-${presetKey}`} firm={firm} preset={visitPreset} />}
      {tab === 'Settings' && canAdmin && <SettingsTab />}
    </div>
  );
}
