import React, { useMemo, useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { reportService } from '../../services';
import { Loading, ErrorState } from '../../components/common/States';
import { DrilldownDrawer, type DrillRequest } from '../../components/drilldown/DrilldownDrawer';
import { inr, numFmt } from '../../utils/format';
import { exportXlsx } from '../../utils/xlsxExport';
import { downloadLabel, firmLabel } from '../../utils/downloadName';
import type { GroupByDim, DateRange } from '../../types';

const WHAT: { key: GroupByDim; label: string; one: string }[] = [
  { key: 'rootStockGroup', label: 'Brands', one: 'Brand' },
  { key: 'salesmen', label: 'Salesmen', one: 'Salesman' },
  { key: 'ledger', label: 'Parties', one: 'Party' },
  { key: 'parentStockGroup', label: 'Product groups', one: 'Product group' },
  { key: 'stockItem', label: 'Products', one: 'Product' },
  { key: 'firm', label: 'Companies', one: 'Company' },
];
const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
const monthRange = (y: number, m: number): DateRange => ({ from: ymd(new Date(y, m, 1)), to: ymd(new Date(y, m + 1, 0)) });
const MONTH = (y: number, m: number) => new Date(y, m, 1).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
type Period = { label: string; range: DateRange };
const day = (s: string) => `${Number(s.slice(6, 8))} ${new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, 1).toLocaleDateString('en-IN', { month: 'short' })} ${s.slice(2, 4)}`;
const dates = (r: DateRange) => `${day(r.from)} to ${day(r.to)}`;
/** This month up to today, against the same days of an earlier month. */
const sameDays = (monthsBack: number): Period[] => {
  const t = new Date();
  return [-monthsBack, 0].map((o) => {
    const d = new Date(t.getFullYear(), t.getMonth() + o, 1); const full = monthRange(d.getFullYear(), d.getMonth());
    const to = `${full.from.slice(0, 6)}${pad(t.getDate())}`;
    return { label: `${MONTH(d.getFullYear(), d.getMonth())} to date`, range: { from: full.from, to: to < full.to ? to : full.to } };
  });
};
/** The month still running is not a fair last month, so the change is between the last two finished months. */
const running = (p?: Period) => !!p && p.range.to > ymd(new Date());
const PRESETS: { key: string; label: string; periods: () => Period[] }[] = [
  { key: 'mom', label: 'This month vs last', periods: () => sameDays(1) },
  { key: 'yoy', label: 'This month vs a year ago', periods: () => sameDays(12) },
  { key: '6m', label: 'Last 6 months', periods: () => { const t = new Date(); return [-5, -4, -3, -2, -1, 0].map((o) => { const d = new Date(t.getFullYear(), t.getMonth() + o, 1); return { label: MONTH(d.getFullYear(), d.getMonth()), range: monthRange(d.getFullYear(), d.getMonth()) }; }); } },
  { key: 'fy', label: 'This year vs last', periods: () => {
    const t = new Date(); const fy = t.getMonth() >= 3 ? t.getFullYear() : t.getFullYear() - 1;
    const today = new Date(t.getFullYear(), t.getMonth(), t.getDate()); const lastYear = new Date(t.getFullYear() - 1, t.getMonth(), t.getDate());
    return [{ label: `FY ${String(fy - 1).slice(2)}-${String(fy).slice(2)} to date`, range: { from: ymd(new Date(fy - 1, 3, 1)), to: ymd(lastYear) } }, { label: `FY ${String(fy).slice(2)}-${String(fy + 1).slice(2)} to date`, range: { from: ymd(new Date(fy, 3, 1)), to: ymd(today) } }];
  } },
];

type Row = { name: string; values: number[]; change: number | null };

export default function ComparePage() {
  const { firm, companies } = useApp();
  const [what, setWhat] = useState<GroupByDim>('rootStockGroup');
  const [preset, setPreset] = useState('6m');
  const [qty, setQty] = useState(false);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [drill, setDrill] = useState<DrillRequest | null>(null);
  const periods = useMemo(() => PRESETS.find((p) => p.key === preset)!.periods(), [preset]);
  const last = periods.length - 1 - (periods.length > 2 && running(periods[periods.length - 1]) ? 1 : 0);
  const { data, loading, error, reload } = useAsync(
    () => Promise.all(periods.map((p) => reportService.grouped({ firm, range: p.range, fact: 'sales', groupBy: what }))),
    [firm, what, preset],
  );
  React.useEffect(() => setPicked(new Set()), [what]);
  const rows: Row[] = useMemo(() => {
    if (!data) return [];
    const names = new Map<string, number[]>();
    data.forEach((res, i) => (res.rows || []).forEach((r) => {
      const v = names.get(r.name) || periods.map(() => 0);
      v[i] = qty ? r.qty : r.amount; names.set(r.name, v);
    }));
    const n = periods.length;
    return [...names.entries()].map(([name, values]) => {
      const prev = values[last - 1] || 0; const cur = values[last] || 0;
      return { name, values, change: n > 1 && prev ? Math.round(((cur - prev) / Math.abs(prev)) * 100) : null };
    }).sort((a, b) => (b.values[n - 1] || 0) - (a.values[n - 1] || 0) || (b.values[n - 2] || 0) - (a.values[n - 2] || 0));
  }, [data, qty, periods, last]);
  const changeOf = periods.length > 1 ? `${periods[last].label} against ${periods[last - 1].label}: ${dates(periods[last].range)} against ${dates(periods[last - 1].range)}` : '';
  const one = WHAT.find((w) => w.key === what)!.one;
  const query = q.trim().toLowerCase();
  const shown = rows.filter((r) => !query || r.name.toLowerCase().includes(query));
  const totals = periods.map((_, i) => shown.reduce((s, r) => s + (r.values[i] || 0), 0));
  const fmt = (v: number) => (qty ? numFmt(v, 0) : inr(v));
  const pickedRows = rows.filter((r) => picked.has(r.name));
  const top = Math.max(1, ...pickedRows.flatMap((r) => r.values));
  const toggle = (name: string) => setPicked((s) => { const n = new Set(s); n.has(name) ? n.delete(name) : n.add(name); return n; });
  const chip = (on: boolean) => `rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors ${on ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-3)] hover:text-[var(--text)]'}`;
  const PALETTE = ['var(--viz-1)','#16a34a', '#d97706', '#2563eb', '#dc2626', '#0891b2'];
  const dl = () => downloadLabel({ firm: firmLabel(firm, companies), what: `Compare ${WHAT.find((w) => w.key === what)!.label.toLowerCase()}`, period: periods.map((p) => p.label).join(' vs '), ext: 'xlsx' });
  const download = () => exportXlsx(dl().fileName,
    [{ key: 'name', header: one }, ...periods.map((p, i) => ({ key: `p${i}`, header: p.label })), { key: 'change', header: `Change % (${periods[last].label} against ${periods[last - 1].label})` }],
    shown.map((r) => ({ name: r.name, ...Object.fromEntries(r.values.map((v, i) => [`p${i}`, Math.round(v)])), change: r.change ?? '' })), 'Compare', dl().title);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Compare</h1>
        <p className="text-sm text-[var(--text-4)]">Brands, salesmen, parties or products side by side across months. Tick rows to put just those against each other; click a name to open it.</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex flex-wrap rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5">{WHAT.filter((w) => w.key !== 'firm' || companies.length > 1).map((w) => <button key={w.key} type="button" className={chip(what === w.key)} onClick={() => setWhat(w.key)}>{w.label}</button>)}</div>
        <div className="inline-flex flex-wrap rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5">{PRESETS.map((p) => <button key={p.key} type="button" className={chip(preset === p.key)} onClick={() => setPreset(p.key)}>{p.label}</button>)}</div>
        <div className="inline-flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5"><button type="button" className={chip(!qty)} onClick={() => setQty(false)}>₹</button><button type="button" className={chip(qty)} onClick={() => setQty(true)}>Qty</button></div>
      </div>
      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && (
        <>
          {pickedRows.length > 0 && (
            <div className="card p-4">
              <div className="mb-3 flex items-center justify-between"><div className="text-sm font-semibold text-[var(--text)]">{pickedRows.length} picked</div><button className="text-xs font-semibold text-[var(--accent-text)]" onClick={() => setPicked(new Set())}>Clear</button></div>
              <div className="space-y-3">
                {periods.map((p, i) => (
                  <div key={p.label} className="grid grid-cols-[110px_minmax(0,1fr)] items-center gap-3">
                    <div className="text-xs font-semibold text-[var(--text-3)]">{p.label}</div>
                    <div className="space-y-1">
                      {pickedRows.map((r, j) => (
                        <div key={r.name} className="flex items-center gap-2">
                          <span className="h-3 rounded-sm" style={{ width: `${Math.max(0.5, (r.values[i] / top) * 100)}%`, background: PALETTE[j % PALETTE.length] }} />
                          <span className="whitespace-nowrap text-[11px] tabular-nums text-[var(--text-3)]">{fmt(r.values[i])}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap gap-3 text-xs">{pickedRows.map((r, j) => <span key={r.name} className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm" style={{ background: PALETTE[j % PALETTE.length] }} />{r.name}</span>)}</div>
            </div>
          )}
          <div className="card overflow-hidden p-0">
            <div className="flex flex-wrap items-center gap-3 border-b border-[var(--border)] px-4 py-3">
              <input className="input w-64 text-sm" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Find a ${one.toLowerCase()}`} />
              <span className="text-xs text-[var(--text-4)]">{shown.length} {WHAT.find((w) => w.key === what)!.label.toLowerCase()}</span>
              <button className="btn-ghost ml-auto text-sm" onClick={download}>Download Excel</button>
            </div>
            <div className="max-h-[640px] overflow-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 z-[1] bg-[var(--surface-2)]"><tr>
                  <th className="w-10 px-3 py-2.5" />
                  <th className="px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-[var(--text-4)]">{one}</th>
                  {periods.map((p) => <th key={p.label} className="px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wide text-[var(--text-4)]">{p.label}</th>)}
                  {periods.length > 1 && <th className="px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wide text-[var(--text-4)]">Change</th>}
                </tr></thead>
                <tbody>
                  {shown.slice(0, 500).map((r) => (
                    <tr key={r.name} className={`border-t border-[var(--border)] hover:bg-[var(--surface-2)] ${picked.has(r.name) ? 'bg-[var(--accent-soft)]' : ''}`}>
                      <td className="px-3 py-2"><input type="checkbox" checked={picked.has(r.name)} onChange={() => toggle(r.name)} aria-label={`Pick ${r.name}`} className="accent-[var(--accent)]" /></td>
                      <td className="px-3 py-2"><button className="text-left font-medium text-[var(--text)] hover:underline" onClick={() => what !== 'firm' && setDrill({ title: `${one}: ${r.name}`, fact: 'sales', dim: what, value: r.name })}>{r.name || '(none)'}</button></td>
                      {r.values.map((v, i) => <td key={i} className={`px-3 py-2 text-right tabular-nums ${i === r.values.length - 1 ? 'font-semibold text-[var(--text)]' : 'text-[var(--text-3)]'}`}>{v ? fmt(v) : '—'}</td>)}
                      {periods.length > 1 && <td className="px-3 py-2 text-right tabular-nums">{r.change == null ? (r.values[last] ? <span className="text-xs font-semibold text-[var(--ok)]">new</span> : '—') : <span className={`font-semibold ${r.change >= 0 ? 'text-[var(--ok)]' : 'text-[var(--bad)]'}`}>{r.change > 0 ? '+' : ''}{r.change}%</span>}</td>}
                    </tr>
                  ))}
                  <tr className="border-t-2 border-[var(--border)] bg-[var(--surface-2)] font-semibold">
                    <td /><td className="px-3 py-2.5">Total</td>
                    {totals.map((t, i) => <td key={i} className="px-3 py-2.5 text-right tabular-nums">{fmt(t)}</td>)}
                    {periods.length > 1 && <td className="px-3 py-2.5 text-right tabular-nums">{totals[last - 1] ? `${Math.round(((totals[last] - totals[last - 1]) / Math.abs(totals[last - 1])) * 100)}%` : '—'}</td>}
                  </tr>
                </tbody>
              </table>
              {!shown.length && <div className="p-10 text-center text-sm text-[var(--text-4)]">No sales in these periods.</div>}
            </div>
          </div>
          {changeOf && <p className="text-xs text-[var(--text-3)]">Change is {changeOf}.</p>}
          <p className="text-xs text-[var(--text-4)]">A name opens its sales for the dates picked at the top of the page, by salesman, party or product.</p>
        </>
      )}
      <DrilldownDrawer request={drill} onClose={() => setDrill(null)} />
    </div>
  );
}
