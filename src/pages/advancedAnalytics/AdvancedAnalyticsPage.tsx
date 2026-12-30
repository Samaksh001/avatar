import React, { useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { Loading, ErrorState } from '../../components/common/States';
import { advancedAnalyticsRepo } from '../../data/repositories/advancedAnalyticsRepo';
import { inr } from '../retailer360/Retailer360Page';
import { HierarchyTable } from '../../components/hierarchy/HierarchyTable';
import type { HierarchyType } from '../../types/hierarchy';

const HIERARCHY_DIMS: Record<string, HierarchyType> = { salesman: 'ledgerGroup', ledgerGroup: 'ledgerGroup', stockGroup: 'stockGroup' };
const HIERARCHY_START: Record<string, string> = { salesman: 'Sundry Debtors' };
const FACT_OPTIONS = [
  { key: 'salesGross', label: 'Sales (before returns)' }, { key: 'salesNet', label: 'Sales (net of returns)' },
  { key: 'purchase', label: 'Purchase' }, { key: 'receipt', label: 'Receipt' }, { key: 'payment', label: 'Payment' },
];

const TABS = ['Analytics View', 'Monthly Trend', 'Compare Two', 'Avatar vs Wholesale'] as const;
type Tab = typeof TABS[number];

const DIM_LABELS: Record<string, string> = { ledgerGroup: 'Ledger Group', stockGroup: 'Stock Group', salesman: 'Salesman', retailer: 'Retailer', city: 'City', district: 'District', category: 'Category', product: 'Product' };
const MODE_LABELS: Record<string, string> = {
  salesValue: 'Sales Value', salesQty: 'Sales Quantity', growth: 'Growth %', retailerDepth: 'Retailer Depth',
  collectionPerformance: 'Collection Performance', avatarPenetration: 'Avatar Penetration', wholesaleDependency: 'Wholesale Dependency', forecastOpportunity: 'Forecast Opportunity',
};
const MODE_EXPLANATIONS: Record<string, string> = {
  salesValue: 'Total sales value for each entity in the selected time range.',
  salesQty: 'Total units sold for each entity in the selected time range.',
  growth: '% change in sales value vs. the same-length immediately-prior period. Blank means there was no sale in the prior period to compare against.',
  retailerDepth: 'How many of the possible Avatar categories each retailer currently buys — low depth means room to cross-sell more categories to them.',
  collectionPerformance: 'How much of each retailer’s billed sales has actually been collected vs. left outstanding, plus a rough days-to-collect estimate.',
  avatarPenetration: 'Share of a retailer’s total category needs currently met by Avatar products, vs. bought elsewhere (wholesale/competitors).',
  wholesaleDependency: 'How reliant a retailer still is on wholesale-sourced goods rather than buying the same categories directly from Avatar.',
  forecastOpportunity: 'Projected extra revenue if a retailer started buying the categories they’re currently missing, ranked by potential impact.',
};
function colLabel(c: string) { return c.replace(/([A-Z])/g, ' $1').replace(/^./, (s) => s.toUpperCase()); }
function fmtCell(v: any) { if (v == null) return '—'; if (typeof v === 'number') return Number.isInteger(v) ? v.toLocaleString('en-IN') : v.toFixed(2); return String(v); }

function biggestMovers<T extends { name?: string; retailer?: string; growth?: number | null; amount?: number; prev?: number }>(rows: T[]) {
  const withGrowth = rows.filter((r) => typeof r.growth === 'number');
  const gainers = [...withGrowth].sort((a, b) => (b.growth as number) - (a.growth as number)).slice(0, 5);
  const decliners = [...withGrowth].filter((r) => (r.growth as number) < 0).sort((a, b) => (a.growth as number) - (b.growth as number)).slice(0, 5);
  const newContributors = rows.filter((r) => r.growth == null && (r.prev ?? 0) === 0 && (r.amount ?? 0) > 0)
    .sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0)).slice(0, 5);
  return { gainers, decliners, newContributors };
}

function MoverCard({ title, tone, rows }: { title: string; tone: 'green' | 'red' | 'blue'; rows: { name?: string; retailer?: string; amount?: number; growth?: number | null }[] }) {
  const toneCls = tone === 'green' ? 'text-emerald-600 dark:text-emerald-400' : tone === 'red' ? 'text-red-600 dark:text-red-400' : 'text-blue-600 dark:text-blue-400';
  if (rows.length === 0) return null;
  return (
    <div className="card p-3">
      <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">{title}</div>
      <div className="space-y-1.5">
        {rows.map((r, i) => (
          <div key={i} className="flex items-center justify-between gap-2 text-xs">
            <span className="break-words">{r.name || r.retailer}</span>
            <span className={`shrink-0 tabular-nums font-medium ${toneCls}`}>{r.growth != null ? `${r.growth > 0 ? '+' : ''}${r.growth}%` : inr(r.amount || 0)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function AnalyticsViewTab({ firm }: { firm: string }) {
  const { range } = useApp();
  const { data: meta } = useAsync(() => advancedAnalyticsRepo.meta(firm), [firm]);
  const [dimension, setDimension] = useState('salesman');
  const [mode, setMode] = useState('salesValue');
  const [timeMode, setTimeMode] = useState('thisMonth');
  const [view, setView] = useState<'flat' | 'tree'>('tree');
  const [fact, setFact] = useState('salesNet');
  const { data, loading, error, reload } = useAsync(() => advancedAnalyticsRepo.view({ firm, dimension, mode, timeMode }), [firm, dimension, mode, timeMode]);
  const availableModes = (meta?.modes || []).filter((m) => dimension === 'retailer' || !(meta?.retailerOnlyModes || []).includes(m));
  const hierType = HIERARCHY_DIMS[dimension];

  return (
    <div className="space-y-3">
      <div className="card flex flex-wrap items-end gap-3 p-3">
        <label className="text-xs">Dimension
          <select className="input mt-1 block w-40" value={dimension} onChange={(e) => setDimension(e.target.value)}>
            {(meta?.dimensions || []).map((d) => <option key={d} value={d}>{DIM_LABELS[d] || d}</option>)}
          </select>
        </label>
        {hierType ? (
          <>
            <label className="text-xs">View
              <div className="mt-1 flex gap-1">
                <button className={`chip cursor-pointer text-xs ${view === 'tree' ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`} onClick={() => setView('tree')}>Tree (expand sub-groups)</button>
                <button className={`chip cursor-pointer text-xs ${view === 'flat' ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`} onClick={() => setView('flat')}>Flat</button>
              </div>
            </label>
            {view === 'tree' && (
              <label className="text-xs">Fact
                <select className="input mt-1 block w-40" value={fact} onChange={(e) => setFact(e.target.value)}>
                  {FACT_OPTIONS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
                </select>
              </label>
            )}
          </>
        ) : null}
        {(!hierType || view === 'flat') && (
          <label className="text-xs">View Mode
            <select className="input mt-1 block w-48" value={mode} onChange={(e) => setMode(e.target.value)}>
              {availableModes.map((m) => <option key={m} value={m}>{MODE_LABELS[m] || m}</option>)}
            </select>
          </label>
        )}
        {(!hierType || view === 'flat') && (
          <label className="text-xs">Time Range
            <select className="input mt-1 block w-40" value={timeMode} onChange={(e) => setTimeMode(e.target.value)}>
              {(meta?.timeModes || []).filter((t) => t !== 'custom').map((t) => <option key={t} value={t}>{meta?.timeModeLabels[t] || t}</option>)}
            </select>
          </label>
        )}
      </div>

      {hierType && view === 'tree' ? (
        <>
          <p className="text-xs text-[var(--text-4)]">Click ▶ beside a name to expand into its real Tally sub-groups, all the way down to individual ledgers — not just one flattened level.</p>
          <HierarchyTable firm={firm} type={hierType} fact={fact} range={range} startGroup={HIERARCHY_START[dimension]} />
        </>
      ) : (
        <>
          {loading && <Loading />}
          {error && <ErrorState error={error} onRetry={reload} />}
          {data?.error && <div className="card p-4 text-sm text-amber-600 dark:text-amber-400">{data.error}</div>}
          {data && !data.error && (
            <>
              {MODE_EXPLANATIONS[mode] && <p className="text-xs text-[var(--text-4)]">{MODE_EXPLANATIONS[mode]}</p>}
              {(() => {
                const { gainers, decliners, newContributors } = biggestMovers(data.rows as any[]);
                return (gainers.length > 0 || decliners.length > 0 || newContributors.length > 0) ? (
                  <div className="grid gap-3 sm:grid-cols-3">
                    <MoverCard title="Biggest Gainers" tone="green" rows={gainers} />
                    <MoverCard title="Biggest Decliners" tone="red" rows={decliners} />
                    <MoverCard title="New Contributors (no prior sales)" tone="blue" rows={newContributors} />
                  </div>
                ) : null;
              })()}
              <div className="card overflow-hidden p-0">
                <div className="px-3 py-2 text-xs text-[var(--text-4)]">{data.rows.length.toLocaleString('en-IN')} rows{data.range ? ` · ${data.range.from} – ${data.range.to}` : ''}{data.compareLabel ? ` · vs ${data.compareLabel}` : ''}</div>
                <div className="max-h-[600px] overflow-auto">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-[var(--surface)]"><tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
                      {data.columns.map((c) => <th key={c} className={`px-3 py-2 ${c !== 'name' && c !== 'retailer' ? 'text-right' : ''}`}>{colLabel(c)}</th>)}
                    </tr></thead>
                    <tbody>{data.rows.slice(0, 500).map((r, i) => (
                      <tr key={i} className="border-b border-[var(--border)] last:border-0">
                        {data.columns.map((c) => <td key={c} className={`px-3 py-1.5 ${c !== 'name' && c !== 'retailer' ? 'text-right tabular-nums' : ''}`}>{fmtCell(r[c])}</td>)}
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

function MonthlyTrendTab({ firm }: { firm: string }) {
  const [dimension, setDimension] = useState('salesman');
  const [valueMode, setValueMode] = useState('amount');
  const { data, loading, error, reload } = useAsync(() => advancedAnalyticsRepo.monthlyTrend(firm, dimension, 3, valueMode), [firm, dimension, valueMode]);
  return (
    <div className="space-y-3">
      <div className="card flex flex-wrap items-end gap-3 p-3">
        <label className="text-xs">Dimension
          <select className="input mt-1 block w-40" value={dimension} onChange={(e) => setDimension(e.target.value)}>
            {Object.entries(DIM_LABELS).filter(([k]) => k !== 'city' && k !== 'district').map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label className="text-xs">Value
          <select className="input mt-1 block w-32" value={valueMode} onChange={(e) => setValueMode(e.target.value)}>
            <option value="amount">Sales Value</option><option value="qty">Sales Quantity</option>
          </select>
        </label>
      </div>
      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && (
        <div className="card overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
                <th className="px-3 py-2">Name</th>{data.months.map((m) => <th key={m} className="px-2 py-2 text-right">{m}</th>)}
              </tr></thead>
              <tbody>{data.rows.map((r, i) => (
                <tr key={i} className="border-b border-[var(--border)] last:border-0">
                  <td className="px-3 py-1.5">{r.name}</td>
                  {data.months.map((m) => <td key={m} className="px-2 py-1.5 text-right tabular-nums">{valueMode === 'amount' ? inr(r[m]) : fmtCell(r[m])}</td>)}
                </tr>
              ))}</tbody>
            </table>
            {data.rows.length === 0 && <div className="p-6 text-center text-sm text-[var(--text-4)]">No data for this window.</div>}
          </div>
        </div>
      )}
    </div>
  );
}

function CompareTwoTab({ firm }: { firm: string }) {
  const [dimension, setDimension] = useState('salesman');
  const [valueA, setValueA] = useState('');
  const [valueB, setValueB] = useState('');
  const [timeMode, setTimeMode] = useState('ytd');
  const { data: options } = useAsync(() => advancedAnalyticsRepo.view({ firm, dimension, mode: 'salesValue', timeMode }), [firm, dimension, timeMode]);
  const { data, loading, error, reload } = useAsync(() => (valueA && valueB ? advancedAnalyticsRepo.compare({ firm, dimension, valueA, valueB, timeMode }) : Promise.resolve(null)), [firm, dimension, valueA, valueB, timeMode]);
  return (
    <div className="space-y-3">
      <div className="card flex flex-wrap items-end gap-3 p-3">
        <label className="text-xs">Dimension
          <select className="input mt-1 block w-40" value={dimension} onChange={(e) => { setDimension(e.target.value); setValueA(''); setValueB(''); }}>
            {Object.entries(DIM_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label className="text-xs">A
          <select className="input mt-1 block w-48" value={valueA} onChange={(e) => setValueA(e.target.value)}>
            <option value="">— select —</option>
            {(options?.rows || []).map((r: any) => <option key={r.name} value={r.name}>{r.name}</option>)}
          </select>
        </label>
        <label className="text-xs">B
          <select className="input mt-1 block w-48" value={valueB} onChange={(e) => setValueB(e.target.value)}>
            <option value="">— select —</option>
            {(options?.rows || []).map((r: any) => <option key={r.name} value={r.name}>{r.name}</option>)}
          </select>
        </label>
        <label className="text-xs">Time Range
          <select className="input mt-1 block w-32" value={timeMode} onChange={(e) => setTimeMode(e.target.value)}>
            <option value="thisMonth">This Month</option><option value="thisQuarter">This Quarter</option><option value="ytd">YTD</option><option value="thisFY">This FY</option>
          </select>
        </label>
      </div>
      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && (
        <div className="grid gap-4 sm:grid-cols-2">
          {[data.a, data.b].map((r, i) => (
            <div key={i} className="card space-y-2 p-4">
              <div className="text-sm font-semibold">{r.name}</div>
              <div className="text-xs text-[var(--text-4)]">Amount</div><div className="text-lg font-semibold">{inr(r.amount)}</div>
              <div className="grid grid-cols-2 gap-2 text-xs"><div><span className="text-[var(--text-4)]">Qty: </span>{fmtCell(r.qty)}</div><div><span className="text-[var(--text-4)]">Vouchers: </span>{fmtCell(r.voucherCount)}</div></div>
            </div>
          ))}
        </div>
      )}
      {!valueA || !valueB ? <div className="p-6 text-center text-sm text-[var(--text-4)]">Pick both A and B to compare.</div> : null}
    </div>
  );
}

function AvatarVsWholesaleTab({ firm }: { firm: string }) {
  const [timeMode, setTimeMode] = useState('ytd');
  const { data, loading, error, reload } = useAsync(() => advancedAnalyticsRepo.avatarVsWholesale(firm, timeMode), [firm, timeMode]);
  return (
    <div className="space-y-3">
      <div className="card flex items-end gap-3 p-3">
        <label className="text-xs">Time Range
          <select className="input mt-1 block w-40" value={timeMode} onChange={(e) => setTimeMode(e.target.value)}>
            <option value="thisMonth">This Month</option><option value="thisQuarter">This Quarter</option><option value="ytd">YTD</option><option value="thisFY">This FY</option><option value="rolling365">Rolling 365 Days</option>
          </select>
        </label>
      </div>
      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && (
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="card p-4"><div className="text-xs text-[var(--text-4)]">Avatar Sales</div><div className="mt-1 text-xl font-semibold text-emerald-600 dark:text-emerald-400">{inr(data.avatar.amount)}</div><div className="text-xs text-[var(--text-4)]">{fmtCell(data.avatar.qty)} units</div></div>
          <div className="card p-4"><div className="text-xs text-[var(--text-4)]">Wholesale Sales</div><div className="mt-1 text-xl font-semibold text-blue-600 dark:text-blue-400">{inr(data.wholesale.amount)}</div><div className="text-xs text-[var(--text-4)]">{fmtCell(data.wholesale.qty)} units</div></div>
          <div className="card p-4"><div className="text-xs text-[var(--text-4)]">Avatar Share</div><div className="mt-1 text-xl font-semibold">{data.avatarSharePct}%</div></div>
        </div>
      )}
    </div>
  );
}

export default function AdvancedAnalyticsPage() {
  const { firm } = useApp();
  const [tab, setTab] = useState<Tab>('Analytics View');
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Advanced Analytics &amp; Comparative Intelligence</h1>
        <p className="text-sm text-[var(--text-4)]">Growth, penetration, depth, collection, and conversion analytics across every dimension — real Tally data, period comparisons, and side-by-side entity comparisons.</p>
      </div>
      <div className="flex flex-wrap gap-1 border-b border-[var(--border)]">
        {TABS.map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${tab === t ? 'border-[var(--accent)] text-[var(--accent-text)]' : 'border-transparent text-[var(--text-3)] hover:text-[var(--text-2)]'}`}>{t}</button>
        ))}
      </div>
      {tab === 'Analytics View' && <AnalyticsViewTab firm={firm} />}
      {tab === 'Monthly Trend' && <MonthlyTrendTab firm={firm} />}
      {tab === 'Compare Two' && <CompareTwoTab firm={firm} />}
      {tab === 'Avatar vs Wholesale' && <AvatarVsWholesaleTab firm={firm} />}
    </div>
  );
}
