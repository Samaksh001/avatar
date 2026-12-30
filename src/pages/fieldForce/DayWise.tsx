import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAsync } from '../../app/useAsync';
import { useAuth } from '../../app/useAuth';
import { fieldForceRepo } from '../../data/repositories/fieldForceRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { exportGridXlsx } from '../../utils/gridXlsx';
import type { AttendanceDay, DayPerson } from '../../types/fieldForce';
import { attendanceSheets, FARE } from './fieldExcel';
import { clock, hm, mapLink, plural, RangePicker, rs, shortDate, title, todayIso, Toggle, useCompanyTag } from './parts';

const worked = (p: DayPerson) => p.status === 'present' || p.status === 'orders' || p.status === 'office';
const dim = 'text-[var(--text-4)]';
const late = 'font-medium text-amber-600 dark:text-amber-400';

function Details({ p, today, seePay }: { p: DayPerson; today: boolean; seePay: boolean }) {
  const inMap = mapLink(p.inLat, p.inLng), outMap = mapLink(p.outLat, p.outLng);
  const money = seePay && p.total ? [p.ta ? `T.A. ${rs(p.ta)}` : '', p.hotel ? `Hotel ${rs(p.hotel)}` : '', p.da ? `D.A. ${rs(p.da)}` : '', p.fareTown ? `${p.fareTown.length <= 3 ? p.fareTown : title(p.fareTown)} fare` : ''].filter(Boolean).join(' · ') : seePay ? FARE[p.fare || ''] : '';
  const facts = [
    p.fromVisits ? 'Did not check in, counted from the visits' : '',
    p.otherCities.length ? `Also ${p.otherCities.map(title).join(', ')}` : '',
    p.earlyMinutes > 0 ? `Left ${hm(p.earlyMinutes)} early` : '', money || '', p.note ? `Note: ${p.note}` : '',
  ].filter(Boolean);
  return (
    <div className="space-y-2 bg-[var(--surface-2)] px-4 py-3 text-sm">
      {(facts.length > 0 || inMap || outMap) && <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-3)]">
        {facts.map((f) => <span key={f}>{f}</span>)}
        {inMap && <a className="text-[var(--accent-text)] hover:underline" href={inMap} target="_blank" rel="noreferrer">{p.fromVisits ? 'First shop on map' : 'Check-in on map'}</a>}
        {outMap && <a className="text-[var(--accent-text)] hover:underline" href={outMap} target="_blank" rel="noreferrer">Check-out on map</a>}
      </div>}
      {p.list.map((v) => (
        <div key={v.id} className="flex items-baseline gap-3">
          <span className="w-16 shrink-0 whitespace-nowrap text-xs tabular-nums text-[var(--text-3)]">{clock(v.timeIn)}</span>
          <span className="min-w-0 flex-1 break-words text-[var(--text)]">{v.shop}{v.city ? <span className={dim}> · {title(v.city)}</span> : null}{!v.order && v.reason ? <span className={dim}> · {v.reason}</span> : null}</span>
          <span className={`shrink-0 text-xs tabular-nums ${dim}`}>{v.timeOut ? (v.minutes != null ? hm(v.minutes) || '0m' : '') : today ? 'there now' : 'not ended'}</span>
          <span className="w-10 shrink-0 text-right text-xs font-semibold text-emerald-600 dark:text-emerald-400">{v.order ? 'Order' : ''}</span>
        </div>
      ))}
    </div>
  );
}

const lastOut = (p: DayPerson, today: boolean) => clock(p.outTime) || (today ? '' : clock(p.lastShopLeft));
const place = (p: DayPerson) => (p.city ? title(p.city) : p.status === 'office' ? 'Office' : p.visits ? 'City not known' : p.status === 'orders' ? 'Orders only' : 'No shop yet');

function Row({ p, today, seePay, phone }: { p: DayPerson; today: boolean; seePay: boolean; phone: boolean }) {
  const [open, setOpen] = useState(false);
  const toggle = () => setOpen(!open);
  const expense = p.total ? <span className="font-semibold text-[var(--text)]">{rs(p.total)}</span> : <span className={`text-xs ${dim}`} title={FARE[p.fare || '']}>{p.fare ? 'no fare' : '—'}</span>;
  if (phone) return (
    <div className="border-t border-[var(--border)]">
      <button type="button" aria-expanded={open} onClick={toggle} className="flex min-h-14 w-full cursor-pointer items-center gap-3 px-3 py-2 text-left">
        <span className="min-w-0 flex-1">
          <span className="block break-words text-[15px] font-semibold text-[var(--text)]">{title(p.name)}</span>
          <span className="block break-words text-[13px] text-[var(--text-3)]">{place(p)}{p.visits > 0 ? ` · ${plural(p.visits, 'shop')} · ${plural(p.orders, 'order')}` : ''}</span>
        </span>
        <span className="shrink-0 text-right text-[13px] tabular-nums">
          <span className={`block ${p.lateMinutes > 0 ? late : 'text-[var(--text-2)]'}`}>{clock(p.inTime)}</span>
          {seePay && <span className="block">{expense}</span>}
        </span>
      </button>
      {open && <Details p={p} today={today} seePay={seePay} />}
    </div>
  );
  const cell = 'px-3 py-2.5';
  return (
    <>
      <tr onClick={toggle} className="cursor-pointer border-t border-[var(--border)] hover:bg-[var(--surface-2)]">
        <td className={`${cell} pl-4`}><button type="button" aria-expanded={open} className="cursor-pointer break-words text-left font-semibold text-[var(--text)]">{title(p.name)}</button></td>
        <td className={`${cell} break-words ${p.city ? 'text-[var(--text-2)]' : dim}`}>{place(p)}</td>
        <td className={`${cell} whitespace-nowrap tabular-nums`}>{clock(p.inTime) || <span className={dim}>—</span>}{p.lateMinutes > 0 && <span className={`ml-2 text-xs ${late}`}>{hm(p.lateMinutes)} late</span>}</td>
        <td className={`${cell} whitespace-nowrap tabular-nums`}>{lastOut(p, today) || <span className={dim}>—</span>}</td>
        <td className={`${cell} text-right tabular-nums`}>{p.visits || <span className={dim}>0</span>}</td>
        <td className={`${cell} text-right tabular-nums`}>{p.orders ? <span className="font-semibold text-emerald-600 dark:text-emerald-400">{p.orders}</span> : <span className={dim}>0</span>}</td>
        {seePay && <td className={`${cell} text-right tabular-nums`}>{expense}</td>}
        <td className={`${cell} pr-4 text-right text-xs ${dim}`} aria-hidden>{open ? '▴' : '▾'}</td>
      </tr>
      {open && <tr><td colSpan={seePay ? 8 : 7} className="p-0"><Details p={p} today={today} seePay={seePay} /></td></tr>}
    </>
  );
}

function Day({ day, startOpen, seePay, phone }: { day: AttendanceDay; startOpen: boolean; seePay: boolean; phone: boolean }) {
  const [open, setOpen] = useState(startOpen);
  useEffect(() => { setOpen(startOpen); }, [startOpen]);
  const t = day.totals;
  const at = day.people.filter(worked);
  const names = (f: (p: DayPerson) => boolean) => day.people.filter(f).map((p) => title(p.name)).join(', ');
  const rest = ([
    ['Absent', names((p) => p.status === 'absent')],
    [day.today ? 'Not in yet' : 'No check-in or visit', names((p) => p.status === 'unmarked' && !p.noLogin)],
    ['Off', names((p) => p.status === 'off')],
    ['No app login', names((p) => p.status === 'unmarked' && p.noLogin)],
  ] as const).filter(([, n]) => n);
  const th = `px-3 py-2 text-left text-xs font-medium ${dim}`;
  return (
    <div className="card overflow-hidden p-0">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full cursor-pointer flex-wrap items-baseline gap-x-4 gap-y-0.5 px-4 py-3 text-left hover:bg-[var(--surface-2)]">
        <span className={`text-base font-semibold text-[var(--text)] ${phone ? 'flex-1' : ''}`}>{day.today ? `Today, ${shortDate(day.date)}` : shortDate(day.date)}</span>
        <span className={`text-sm text-[var(--text-3)] ${phone ? 'order-last basis-full' : 'flex-1'}`}>{t.present} present · {plural(t.visits, 'visit')} · {plural(t.orders, 'order')}</span>
        {seePay && t.total ? <span className="text-sm font-semibold tabular-nums text-[var(--text)]">{rs(t.total)}</span> : null}
        <span aria-hidden className={`text-xs ${dim}`}>{open ? '▴' : '▾'}</span>
      </button>
      {open && at.length > 0 && (phone ? at.map((p) => <Row key={p.key} p={p} today={day.today} seePay={seePay} phone />) : (
        <div className="overflow-x-auto border-t border-[var(--border)]">
          <table className="w-full min-w-[760px] table-fixed text-sm">
            <colgroup><col className="w-[22%]" /><col className="w-[22%]" /><col className="w-[18%]" /><col className="w-[11%]" /><col className="w-[8%]" /><col className="w-[8%]" />{seePay && <col className="w-[8%]" />}<col className="w-[3%]" /></colgroup>
            <thead><tr><th className={`${th} pl-4`}>Salesman</th><th className={th}>City</th><th className={th}>In</th><th className={th}>Out</th><th className={`${th} text-right`}>Visits</th><th className={`${th} text-right`}>Orders</th>{seePay && <th className={`${th} text-right`}>Expense</th>}<th /></tr></thead>
            <tbody>{at.map((p) => <Row key={p.key} p={p} today={day.today} seePay={seePay} phone={false} />)}</tbody>
          </table>
        </div>
      ))}
      {open && rest.length > 0 && <div className="space-y-1 border-t border-[var(--border)] px-4 py-3 text-[13px] text-[var(--text-3)]">{rest.map(([label, n]) => <div key={label}><span className="font-medium text-[var(--text-2)]">{label}:</span> {n}</div>)}</div>}
      {open && !day.people.length && <div className={`border-t border-[var(--border)] p-6 text-center text-sm ${dim}`}>Nobody here.</div>}
    </div>
  );
}

export default function DayWise({ day, lateOnly: late0, phone = false, lead }: { day?: string; lateOnly?: boolean; phone?: boolean; lead?: React.ReactNode }) {
  const today = todayIso();
  const role = useAuth((s) => s.user?.role);
  const chosen = useCompanyTag();
  const company = phone && role !== 'Admin' ? '' : chosen;
  const [from, setFrom] = useState(day || today);
  const [to, setTo] = useState(day || today);
  const [who, setWho] = useState('');
  const [lateOnly, setLateOnly] = useState(!!late0);
  const { data, loading, error, reload } = useAsync(() => fieldForceRepo.days(from, to), [from, to]);
  const seePay = !!data?.seePay;
  useEffect(() => {
    if (!data?.booksLoading) return undefined;
    const t = setTimeout(() => reload(), 15_000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);
  const names = useMemo(() => {
    const m = new Map<string, string>();
    for (const d of data?.days || []) for (const p of d.people) if (!company || p.company === company) m.set(p.key, title(p.name));
    return [...m].sort((a, b) => a[1].localeCompare(b[1]));
  }, [data, company]);
  useEffect(() => { if (who && data && !names.some(([k]) => k === who)) setWho(''); }, [names, who, data]);
  const days = useMemo(() => (data?.days || []).map((d) => {
    if (!who && !lateOnly && !company) return d;
    const people = d.people.filter((p) => (!company || p.company === company) && (!who || p.key === who) && (!lateOnly || p.lateMinutes > 0));
    const at = (...s: string[]) => people.filter((p) => s.includes(p.status)).length;
    const sum = (k: 'visits' | 'orders' | 'ta' | 'hotel' | 'da' | 'total') => people.reduce((n, p) => n + (p[k] || 0), 0);
    return { ...d, people, totals: { present: at('present', 'orders', 'office'), fromVisits: people.filter((p) => p.fromVisits).length, unmarked: at('unmarked'), absent: at('absent'), off: at('off'), visits: sum('visits'), orders: sum('orders'), ta: sum('ta'), hotel: sum('hotel'), da: sum('da'), total: sum('total') } };
  }), [data, who, lateOnly, company]);
  const noFares = seePay ? [...new Set(days.flatMap((d) => d.people.filter((p) => p.fare === 'no-list').map((p) => title(p.name))))].sort() : [];
  const total = days.reduce((n, d) => n + (d.totals.total || 0), 0);
  const excel = () => exportGridXlsx(`Attendance ${company ? `${company} ` : ''}${from === to ? from : `${from} to ${to}`}`, attendanceSheets(days, { clock, title }));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {lead}
        <RangePicker from={from} to={to} onChange={(a, b) => { setFrom(a); setTo(b); }} />
        <select className="input w-44" value={who} onChange={(e) => setWho(e.target.value)} aria-label="Salesman"><option value="">All salesmen</option>{names.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
        <Toggle on={lateOnly} onClick={() => setLateOnly(!lateOnly)}>Late only</Toggle>
        {!phone && <button type="button" className="btn-outline ml-auto px-4 py-2 text-sm" disabled={!names.length} onClick={excel}>Download Excel</button>}
      </div>
      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {!loading && !error && data && <>
        {data.booksLoading && <div role="status" className="text-sm text-[var(--text-3)]">The books are loading. Cities and expense fill in within a minute or two.</div>}
        {seePay && (days.length > 1 || noFares.length > 0) && <div className="text-[13px] text-[var(--text-3)]">
          {days.length > 1 && <>Expense for these dates <b className="font-semibold tabular-nums text-[var(--text)]">{rs(total)}</b>. </>}
          {noFares.length > 0 && <span title={noFares.join(', ')}>{plural(noFares.length, 'salesman').replace('salesmans', 'salesmen')} without a fare list {noFares.length === 1 ? 'is' : 'are'} not counted.{!phone && <> <Link className="text-[var(--accent-text)] hover:underline" to="/attendance">Add fares</Link></>}</span>}
        </div>}
        {days.map((d, i) => <Day key={d.date} day={d} startOpen={i === 0} seePay={seePay} phone={phone} />)}
        {!days.length && <div className={`card p-8 text-center text-sm ${dim}`}>No dates to show.</div>}
      </>}
    </div>
  );
}
