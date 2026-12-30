import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { fieldForceRepo } from '../../data/repositories/fieldForceRepo';
import { displayDate } from '../../utils/format';
import { visitOrderWord } from '../../utils/visitOrder';
import { indiaIsoDate } from '../../utils/indiaDate';
import type { VisitRow } from '../../types/fieldForce';
import { retailerIdFor } from '../retailerId';
import { useRegisterRefresh } from '../usePullToRefresh';
import { EmptyState, FilterChips, InlineError, MCard, SearchBar, SelectPill, Skeleton } from '../ui';

type Period = 'today' | 'week' | 'month' | 'last' | 'custom';
type View = 'visits' | 'parties';
const PERIODS: { key: Period; label: string }[] = [
  { key: 'today', label: 'Today' }, { key: 'week', label: '7 days' }, { key: 'month', label: 'This month' },
  { key: 'last', label: 'Last month' }, { key: 'custom', label: 'Pick dates' },
];
const ALL = '__all__';

const iso = (d: Date) => d.toISOString().slice(0, 10);
function rangeOf(p: Period, from: string, to: string): { from: string; to: string } {
  const today = indiaIsoDate();
  const t = new Date(`${today}T00:00:00Z`);
  if (p === 'today') return { from: today, to: today };
  if (p === 'week') return { from: iso(new Date(t.getTime() - 6 * 86_400_000)), to: today };
  if (p === 'month') return { from: `${today.slice(0, 7)}-01`, to: today };
  if (p === 'last') {
    const first = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() - 1, 1));
    const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 0));
    return { from: iso(first), to: iso(last) };
  }
  return { from: from || today, to: to || today };
}
const timeOf = (at?: string | null) => (at ? new Date(at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '');
function minutesText(m: number) {
  const n = Math.round(m);
  if (n < 60) return `${n} min`;
  return `${Math.floor(n / 60)} h ${n % 60 ? `${n % 60} min` : ''}`.trim();
}
const mins = (v: VisitRow) => Number(v.duration_minutes) || 0;
type Row = VisitRow & { city?: string };

export default function PastVisits() {
  const navigate = useNavigate();
  const { firm } = useApp();
  const [period, setPeriod] = useState<Period>('week');
  const [from, setFrom] = useState(indiaIsoDate());
  const [to, setTo] = useState(indiaIsoDate());
  const [q, setQ] = useState('');
  const [city, setCity] = useState(ALL);
  const [person, setPerson] = useState(ALL);
  const [view, setView] = useState<View>('visits');
  const [open, setOpen] = useState<number | null>(null);
  const r = rangeOf(period, from, to);
  const res = useAsync(() => fieldForceRepo.pastVisits({ firm, from: r.from, to: r.to }), [firm, r.from, r.to]);
  useRegisterRefresh(() => res.reload());

  const all = (res.data?.rows || []) as Row[];
  const cities = useMemo(() => [...new Set(all.map((v) => v.city || '').filter(Boolean))].sort(), [all]);
  const people = useMemo(() => [...new Set(all.map((v) => v.user_name || v.salesman || '').filter(Boolean))].sort(), [all]);
  const needle = q.trim().toLowerCase();
  const rows = all.filter((v) => (!needle || v.retailer_ledger_name.toLowerCase().includes(needle))
    && (city === ALL || (v.city || '') === city)
    && (person === ALL || (v.user_name || v.salesman || '') === person));

  const total = rows.reduce((a, v) => a + mins(v), 0);
  const orders = rows.filter((v) => v.order_created).length;
  const parties = useMemo(() => {
    const m = new Map<string, { firm: string; name: string; city: string; visits: number; minutes: number; orders: number; last: string }>();
    for (const v of rows) {
      const k = `${v.firm}::${v.retailer_ledger_name}`;
      const p = m.get(k) || { firm: v.firm, name: v.retailer_ledger_name, city: v.city || '', visits: 0, minutes: 0, orders: 0, last: '' };
      p.visits += 1; p.minutes += mins(v); if (v.order_created) p.orders += 1;
      if ((v.time_in || v.visit_date) > p.last) p.last = v.time_in || v.visit_date;
      m.set(k, p);
    }
    return [...m.values()].sort((a, b) => b.minutes - a.minutes);
  }, [rows]);

  const open360 = (f: string, name: string) => navigate(`/m/retailer/${encodeURIComponent(retailerIdFor(f || firm, name))}`);

  return (
    <div className="space-y-3 pb-6">
      <FilterChips options={PERIODS} value={period} onChange={setPeriod} />
      {period === 'custom' && (
        <div className="grid grid-cols-2 gap-2">
          <label className="text-[12px] text-[var(--text-3)]">From<input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="mt-0.5 min-h-11 w-full rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] px-2 text-[14px] text-[var(--text)]" /></label>
          <label className="text-[12px] text-[var(--text-3)]">To<input type="date" value={to} min={from} max={indiaIsoDate()} onChange={(e) => setTo(e.target.value)} className="mt-0.5 min-h-11 w-full rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] px-2 text-[14px] text-[var(--text)]" /></label>
        </div>
      )}
      <SearchBar value={q} onChange={setQ} placeholder="Search party…" />
      <div className="flex gap-2">
        <SelectPill label="City" className="min-w-0 flex-1" value={city} onChange={setCity}
          options={[{ key: ALL, label: 'All cities' }, ...cities.map((c) => ({ key: c, label: c }))]} />
        {people.length > 1 && <SelectPill label="Salesman" className="min-w-0 flex-1" value={person} onChange={setPerson}
          options={[{ key: ALL, label: 'Everyone' }, ...people.map((p) => ({ key: p, label: p }))]} />}
      </div>

      {res.loading && !res.data ? <Skeleton rows={5} /> : res.error ? <InlineError error={res.error} onRetry={res.reload} /> : (
        <>
          <div className="grid grid-cols-3 gap-2">
            {[['Visits', String(rows.length)], ['Time spent', minutesText(total)], ['With order', `${orders}${rows.length ? ` (${Math.round((orders / rows.length) * 100)}%)` : ''}`]].map(([k, v]) => (
              <div key={k} className="rounded-[var(--r-md)] border border-[var(--border-soft)] bg-[var(--surface)] px-2.5 py-2">
                <div className="text-[11.5px] text-[var(--text-4)]">{k}</div>
                <div className="font-[family-name:var(--f-display)] text-[16px] font-semibold tabular-nums text-[var(--text)]">{v}</div>
              </div>
            ))}
          </div>
          <FilterChips fit options={[{ key: 'visits', label: 'Each visit' }, { key: 'parties', label: 'By party' }]} value={view} onChange={setView} />

          {rows.length === 0 ? <EmptyState title="No visits" sub="Nothing matches these dates and filters." /> : view === 'parties' ? (
            <MCard>
              {parties.map((p) => (
                <button key={`${p.firm}::${p.name}`} type="button" onClick={() => open360(p.firm, p.name)} className="flex w-full items-start justify-between gap-3 border-b border-[var(--border-soft)] px-4 py-3 text-left last:border-b-0 active:bg-[var(--surface-3)]">
                  <span className="min-w-0">
                    <span className="block break-words text-[14.5px] font-semibold text-[var(--text)]">{p.name}</span>
                    <span className="block text-[12.5px] text-[var(--text-3)]">{[p.city, `${p.visits} visit${p.visits === 1 ? '' : 's'}`, `avg ${minutesText(p.minutes / p.visits)}`, `last ${displayDate(p.last)}`].filter(Boolean).join(' · ')}</span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-[14px] font-semibold tabular-nums text-[var(--text)]">{minutesText(p.minutes)}</span>
                    <span className={`block text-[12px] ${p.orders ? 'text-[var(--ok)]' : 'text-[var(--text-4)]'}`}>{p.orders ? `${p.orders} order${p.orders === 1 ? '' : 's'}` : 'No order'}</span>
                  </span>
                </button>
              ))}
            </MCard>
          ) : (
            <MCard>
              {rows.map((v) => {
                const isOpen = open === v.id;
                const who = v.user_name || v.salesman || '';
                return (
                  <div key={v.id} className="border-b border-[var(--border-soft)] last:border-b-0">
                    <button type="button" onClick={() => setOpen(isOpen ? null : v.id)} aria-expanded={isOpen} className="flex w-full items-start justify-between gap-3 px-4 py-3 text-left active:bg-[var(--surface-3)]">
                      <span className="min-w-0">
                        <span className="block break-words text-[14.5px] font-semibold text-[var(--text)]">{v.retailer_ledger_name}</span>
                        <span className="block text-[12.5px] text-[var(--text-3)]">{[displayDate(v.visit_date), v.time_in ? `${timeOf(v.time_in)}${v.time_out ? `–${timeOf(v.time_out)}` : ''}` : '', v.city || ''].filter(Boolean).join(' · ')}</span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block text-[14px] font-semibold tabular-nums text-[var(--text)]">{v.time_out ? minutesText(mins(v)) : 'Not ended'}</span>
                        <span className={`block text-[12px] ${v.order_created ? 'text-[var(--ok)]' : 'text-[var(--text-4)]'}`}>{v.time_out || v.order_created ? visitOrderWord(v) : ''}</span>
                      </span>
                    </button>
                    {isOpen && (
                      <div className="space-y-1 px-4 pb-3 text-[13px] text-[var(--text-2)]">
                        {people.length > 1 && who && <div><span className="text-[var(--text-4)]">By </span>{who}</div>}
                        {v.order_created ? <div><span className="text-[var(--text-4)]">Order </span>{v.order_ref || 'made'}</div> : v.no_order_reason ? <div><span className="text-[var(--text-4)]">No order: </span>{v.no_order_reason}</div> : null}
                        {v.long_visit_reason && <div><span className="text-[var(--text-4)]">Long visit: </span>{v.long_visit_reason}</div>}
                        {v.note && <div><span className="text-[var(--text-4)]">Note: </span>{v.note}</div>}
                        {v.distance_from_retailer_m != null && <div><span className="text-[var(--text-4)]">Distance from shop </span>{Math.round(v.distance_from_retailer_m)} m</div>}
                        {v.photo_path && <div className="text-[var(--text-4)]">Photo taken</div>}
                        {v.review_flag && <div className="text-[var(--warn)]">⚠ {v.review_flag}{v.review_status ? ` · ${v.review_status}` : ''}</div>}
                        <button type="button" onClick={() => open360(v.firm, v.retailer_ledger_name)} className="mt-1 min-h-10 text-[13px] font-semibold text-[var(--accent-text)]">Open shop page →</button>
                      </div>
                    )}
                  </div>
                );
              })}
            </MCard>
          )}
        </>
      )}
    </div>
  );
}
