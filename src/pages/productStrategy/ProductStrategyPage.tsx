import { ownBrand, useHasOwnBrand } from '../../app/company';
import React, { useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { Loading, ErrorState } from '../../components/common/States';
import { productStrategyRepo } from '../../data/repositories/productStrategyRepo';
import { taskRepo } from '../../data/repositories/taskRepo';
import { DataTable } from '../../components/tables/DataTable';
import type { SimpleCol } from '../../components/tables/DataTable';
import type { ProductForecast, RetailerDepthRow } from '../../types/productStrategy';
import { inr } from '../../utils/format';
import { AssignTaskModal } from '../../components/tasks/AssignTaskModal';

const TABS = ['What to do', 'Shops to deepen', 'Salesmen', 'Formula', 'Audit log'] as const;
type Tab = typeof TABS[number];


function suggestedTaskType(f: ProductForecast): string {
  if (f.classification === 'Do Not Push' || !f.pushRecommendation) return 'Move dead stock carefully';
  if (f.stockoutRisk && f.stockoutRisk !== 'Low' && f.stockoutRisk !== 'None') return 'Push specific Avatar product';
  return 'Push specific Avatar product';
}

function ProductDetail({ f, firm, onClose }: { f: ProductForecast; firm: string; onClose: () => void }) {
  const [assigning, setAssigning] = useState(false);
  const days = f.salesWindowDays || 0;
  const line = 'flex items-baseline justify-between gap-3 border-b border-[var(--border)] py-2 text-sm last:border-0';
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/30" onClick={onClose}>
      <aside className="h-full w-full max-w-[480px] overflow-y-auto bg-[var(--bg)] shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 flex items-start justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface)] px-5 py-4">
          <h3 className="text-base font-bold leading-snug text-[var(--text)]">{f.tallyName}</h3>
          <button type="button" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-xl text-[var(--text-3)] hover:bg-[var(--surface-3)]" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="space-y-4 p-5">
          {!f.pushRecommendation && <div className="rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/30 dark:text-red-300">Don't push: {f.pushRecommendationReason || 'marked never-push'}</div>}
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4">
            <div className={line}><span className="text-[var(--text-3)]">Sold{days ? ` in ${days} days` : ''}</span><b className="tabular-nums">{Math.round(f.salesQty).toLocaleString('en-IN')} pcs · {inr(f.salesValue)}</b></div>
            <div className={line}><span className="text-[var(--text-3)]">Sells a month</span><b className="tabular-nums">{Math.round(f.monthlySalesQty ?? 0).toLocaleString('en-IN')} pcs</b></div>
            <div className={line}><span className="text-[var(--text-3)]">Shops buying it</span><b className="tabular-nums">{f.retailerCount}</b></div>
            <div className={line}><span className="text-[var(--text-3)]">In stock</span><b className="tabular-nums">{Math.round(f.currentStock).toLocaleString('en-IN')} pcs · {inr(f.stockValue)}</b></div>
            <div className={line}><span className="text-[var(--text-3)]">Stock lasts</span><b>{lasts(f)}</b></div>
            {!!f.minStock && <div className={line}><span className="text-[var(--text-3)]">Minimum stock</span><b className="tabular-nums">{qty(f.minStock)} pcs</b></div>}
            {!!f.onOrder && <div className={line}><span className="text-[var(--text-3)]">On order</span><b className="tabular-nums">{qty(f.onOrder)} pcs</b></div>}
            {f.recommendedReorder > 0 && <div className={line}><span className="text-[var(--text-3)]">Order</span><b className="tabular-nums text-red-600 dark:text-red-400">{Math.round(f.recommendedReorder).toLocaleString('en-IN')} pcs{f.reorderDate ? ` by ${f.reorderDate.split('-').reverse().join('-')}` : ''}</b></div>}
            <div className={line}><span className="text-[var(--text-3)]">Last sold</span><b>{ymd(f.lastSaleDate)}</b></div>
          </div>
          <button className="btn-primary w-full py-2.5 text-sm" onClick={() => setAssigning(true)}>Give a task about this product</button>
          <details className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-xs text-[var(--text-3)]">
            <summary className="cursor-pointer py-1 font-semibold text-[var(--text-2)]">How it was worked out</summary>
            <div className="mt-2 grid grid-cols-2 gap-1.5 pb-2">
              <div>Strategic score: {f.strategicScore} ({f.classification})</div>
              <div>Forecast score: {f.forecastScore}</div>
              <div>Confidence: {Math.round(f.confidenceScore)}%</div>
              <div>Statuses: {f.statuses.join(', ') || '—'}</div>
              {f.topPositiveFactors.length > 0 && <div className="col-span-2">For: {f.topPositiveFactors.join(', ')}</div>}
              {f.topNegativeFactors.length > 0 && <div className="col-span-2">Against: {f.topNegativeFactors.join(', ')}</div>}
            </div>
          </details>
        </div>
      </aside>
      {assigning && (
        <AssignTaskModal
          firm={firm}
          defaultTitle={`${f.pushRecommendation ? 'Push' : 'Clear'}: ${f.tallyName}`}
          defaultTaskType={suggestedTaskType(f)}
          targetProductName={f.tallyName}
          defaultNotes={f.actionRecommendation}
          onClose={() => setAssigning(false)}
          onCreated={() => {}}
        />
      )}
    </div>
  );
}

type Bucket = 'order' | 'soon' | 'sell' | 'stuck' | 'dont';
function bucketOf(f: ProductForecast): Bucket | null {
  const monthly = f.monthlySalesQty ?? 0;
  if (f.orderNow) return 'order'; // the same list as Buying & safety stock, so the two pages never differ
  if (!f.pushRecommendation) return f.currentStock > 0 || f.salesQty > 0 ? 'dont' : null;
  if (f.salesQty > 0 && f.stockCoverageDays < 30) return 'soon';
  if (f.currentStock > 0 && (f.salesQty === 0 || monthly === 0 || f.stockCoverageDays > 180)) return 'stuck';
  if (f.salesQty > 0) return 'sell';
  return null;
}
function lasts(f: ProductForecast) {
  if (!(f.monthlySalesQty ?? 0) || f.stockCoverageDays >= 999) return f.currentStock > 0 ? 'Not selling' : '—';
  const d = f.stockCoverageDays;
  if (d <= 0) return f.currentStock > 0 ? 'Under a day' : 'Out of stock';
  if (d < 60) return d === 1 ? '1 day' : `${d} days`;
  if (d < 365) return `${Math.round(d / 30)} months`;
  return 'Over a year';
}
const qty = (n: number) => Math.round(n || 0).toLocaleString('en-IN');
const ymd = (s?: string) => (s && s.length >= 8 ? `${s.slice(6, 8)}-${s.slice(4, 6)}-${s.slice(0, 4)}` : '—');
const BUCKETS: { key: Bucket; title: string; hint: string; tone: string; ring: string }[] = [
  { key: 'order', title: 'Order now', hint: 'Below the minimum stock, as in Buying & safety stock', tone: 'text-red-600 dark:text-red-400', ring: 'ring-red-500' },
  { key: 'soon', title: 'Less than a month left', hint: 'Above the minimum, already on order, or sold only now and then', tone: 'text-sky-600 dark:text-sky-400', ring: 'ring-sky-500' },
  { key: 'sell', title: 'Sell more', hint: 'Selling, with stock to spare: give to salesmen', tone: 'text-emerald-600 dark:text-emerald-400', ring: 'ring-emerald-500' },
  { key: 'stuck', title: 'Money stuck', hint: 'Stock not selling, or more than 6 months of it', tone: 'text-amber-600 dark:text-amber-400', ring: 'ring-amber-500' },
  { key: 'dont', title: "Don't push", hint: 'Complaints, or marked never-push', tone: 'text-[var(--text-2)]', ring: 'ring-slate-400' },
];

function StrategyTab({ firm }: { firm: string }) {
  const { data, loading, error, reload } = useAsync(() => productStrategyRepo.report(firm), [firm]);
  const hasBrand = useHasOwnBrand();
  const [bucket, setBucket] = useState<Bucket>('order');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<ProductForecast | null>(null);
  const [assignFor, setAssignFor] = useState<ProductForecast | null>(null);
  const groups = React.useMemo(() => {
    const g: Record<Bucket, ProductForecast[]> = { order: [], soon: [], sell: [], stuck: [], dont: [] };
    let quiet = 0;
    for (const f of data?.forecasts || []) { const b = bucketOf(f); if (b) g[b].push(f); else quiet++; }
    g.order.sort((a, b) => b.salesValue - a.salesValue);
    g.soon.sort((a, b) => a.stockCoverageDays - b.stockCoverageDays || b.salesValue - a.salesValue);
    g.sell.sort((a, b) => b.salesValue - a.salesValue);
    g.stuck.sort((a, b) => b.stockValue - a.stockValue);
    g.dont.sort((a, b) => b.stockValue - a.stockValue);
    return { g, quiet };
  }, [data]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const { g, quiet } = groups;
  const all = data.forecasts || [];
  const manyFirms = new Set(all.map((f) => f.firm)).size > 1;
  const searching = q.trim().length > 1;
  const rows = searching ? all.filter((f) => f.tallyName.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 200) : g[bucket].slice(0, 500);
  const windowDays = all.find((f) => f.salesWindowDays)?.salesWindowDays;
  const sum = (list: ProductForecast[], k: 'stockValue' | 'salesValue') => list.reduce((n, f) => n + (f[k] || 0), 0);
  const figure: Record<Bucket, [string, string]> = {
    order: [`${g.order.length}`, g.order.length === 1 ? 'product' : 'products'],
    soon: [`${g.soon.length}`, g.soon.length === 1 ? 'product' : 'products'],
    sell: [`${g.sell.length}`, `products · ${inr(sum(g.sell, 'salesValue'), { compact: true })} sold`],
    stuck: [inr(sum(g.stuck, 'stockValue'), { compact: true }), `in ${g.stuck.length} products`],
    dont: [`${g.dont.length}`, `products · ${inr(sum(g.dont, 'stockValue'), { compact: true })} in stock`],
  };
  const th = 'px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-[var(--text-4)]';
  const td = 'px-3 py-3 align-middle';
  const giveBtn = (f: ProductForecast, label: string) => (
    <button className="whitespace-nowrap rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-semibold text-[var(--text-2)] hover:border-[var(--accent)] hover:text-[var(--accent-text)]" onClick={(e) => { e.stopPropagation(); setAssignFor(f); }}>{label}</button>
  );
  const mode: Bucket | 'search' = searching ? 'search' : bucket;
  const stuckLike = mode === 'stuck' || mode === 'dont';
  return (
    <div className="space-y-5">
      {!all.length && <p className="rounded-xl border border-[var(--warn-line)] bg-[var(--warn-bg)] px-4 py-3 text-sm text-[var(--warn)]">{hasBrand ? `No item in Tally counts as ${ownBrand()}, so everything here is zero. The owner can set the brand in Company settings, Brand & items.` : 'There is no item with stock or sales in these books yet.'}</p>}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {BUCKETS.map((b) => {
          const on = !searching && bucket === b.key;
          return (
            <button key={b.key} type="button" onClick={() => { setBucket(b.key); setQ(''); }}
              className={`rounded-2xl border bg-[var(--surface)] p-4 text-left transition-shadow hover:shadow-[var(--sh-2)] ${on ? `border-transparent ring-2 ${b.ring}` : 'border-[var(--border)]'}`}>
              <div className="text-sm font-semibold text-[var(--text)]">{b.title}</div>
              <div className={`mt-1.5 text-2xl font-bold tabular-nums ${b.tone}`}>{figure[b.key][0]}</div>
              <div className="text-xs text-[var(--text-3)]">{figure[b.key][1]}</div>
              <div className="mt-2 text-xs leading-snug text-[var(--text-4)]">{b.hint}</div>
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <input className="input min-w-[260px] flex-1" value={q} onChange={(e) => setQ(e.target.value)} placeholder={hasBrand ? `Find any ${ownBrand()} product` : 'Find any product'} />
        <div className="text-xs text-[var(--text-4)]">{windowDays ? `Monthly rate from ${windowDays} days of sales in these books. ` : ''}{quiet ? `${quiet} products with no stock and no sales are left out.` : ''}</div>
      </div>
      {mode === 'order' && <p className="text-xs text-[var(--text-3)]">The same list as Buying & safety stock: stock in that company is below its minimum and not enough is on order.</p>}
      <div className="card overflow-hidden p-0">
        <div className="max-h-[640px] overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 z-[1] border-b border-[var(--border)] bg-[var(--surface-2)]">
              <tr>
                <th className={th}>Product</th>
                {manyFirms && <th className={th}>Company</th>}
                {mode === 'order' && <><th className={`${th} text-right`}>Sells a month</th><th className={`${th} text-right`}>In stock</th><th className={th}>Lasts</th><th className={`${th} text-right`}>Order qty</th></>}
                {mode === 'soon' && <><th className={`${th} text-right`}>Sells a month</th><th className={`${th} text-right`}>In stock</th><th className={th}>Lasts</th><th className={`${th} text-right`}>On order</th></>}
                {mode === 'sell' && <><th className={`${th} text-right`}>Sold</th><th className={`${th} text-right`}>Shops buying</th><th className={`${th} text-right`}>In stock</th><th className={th}>Lasts</th><th className={th} /></>}
                {stuckLike && <><th className={`${th} text-right`}>Stock value</th><th className={`${th} text-right`}>In stock</th><th className={th}>Last sold</th><th className={th}>{mode === 'dont' ? 'Why' : 'Lasts'}</th>{mode === 'stuck' && <th className={th} />}</>}
                {mode === 'search' && <><th className={th}>List</th><th className={`${th} text-right`}>Sold</th><th className={`${th} text-right`}>In stock</th><th className={th}>Lasts</th></>}
              </tr>
            </thead>
            <tbody>
              {rows.map((f) => {
                const b = bucketOf(f);
                return (
                  <tr key={`${f.firm}|${f.itemKey}`} className="cursor-pointer border-b border-[var(--border)] last:border-0 hover:bg-[var(--surface-2)]" onClick={() => setSelected(f)}>
                    <td className={`${td} font-medium text-[var(--text)]`}>{f.tallyName}</td>
                    {manyFirms && <td className={`${td} text-xs text-[var(--text-3)]`}>{f.firm || '—'}</td>}
                    {mode === 'order' && <>
                      <td className={`${td} text-right tabular-nums`}>{qty(f.monthlySalesQty ?? 0)}</td>
                      <td className={`${td} text-right tabular-nums`}>{qty(f.currentStock)}</td>
                      <td className={`${td} font-semibold text-red-600 dark:text-red-400`}>{lasts(f)}</td>
                      <td className={`${td} text-right text-base font-bold tabular-nums`}>{f.recommendedReorder > 0 ? qty(f.recommendedReorder) : '—'}</td>
                    </>}
                    {mode === 'soon' && <>
                      <td className={`${td} text-right tabular-nums`}>{qty(f.monthlySalesQty ?? 0)}</td>
                      <td className={`${td} text-right tabular-nums`}>{qty(f.currentStock)}</td>
                      <td className={td}>{lasts(f)}</td>
                      <td className={`${td} text-right tabular-nums`}>{f.onOrder ? qty(f.onOrder) : '—'}</td>
                    </>}
                    {mode === 'sell' && <>
                      <td className={`${td} text-right tabular-nums`}>{inr(f.salesValue)}</td>
                      <td className={`${td} text-right tabular-nums`}>{f.retailerCount}</td>
                      <td className={`${td} text-right tabular-nums`}>{qty(f.currentStock)}</td>
                      <td className={td}>{lasts(f)}</td>
                      <td className={`${td} text-right`}>{giveBtn(f, 'Give to salesman')}</td>
                    </>}
                    {stuckLike && <>
                      <td className={`${td} text-right font-semibold tabular-nums`}>{inr(f.stockValue)}</td>
                      <td className={`${td} text-right tabular-nums`}>{qty(f.currentStock)}</td>
                      <td className={td}>{ymd(f.lastSaleDate)}</td>
                      <td className={`${td} text-xs text-[var(--text-3)]`}>{mode === 'dont' ? (f.pushRecommendationReason || f.statuses.join(', ') || 'Never push') : lasts(f)}</td>
                      {mode === 'stuck' && <td className={`${td} text-right`}>{giveBtn(f, 'Give clearing task')}</td>}
                    </>}
                    {mode === 'search' && <>
                      <td className={`${td} text-xs`}>{b ? BUCKETS.find((x) => x.key === b)!.title : 'No stock, no sales'}</td>
                      <td className={`${td} text-right tabular-nums`}>{inr(f.salesValue)}</td>
                      <td className={`${td} text-right tabular-nums`}>{qty(f.currentStock)}</td>
                      <td className={td}>{lasts(f)}</td>
                    </>}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!rows.length && <div className="p-10 text-center text-sm text-[var(--text-4)]">{searching ? (hasBrand ? `No ${ownBrand()} product by that name.` : 'No product by that name.') : bucket === 'order' ? 'Nothing is below its minimum stock.' : 'Nothing here.'}</div>}
        </div>
      </div>
      {selected && <ProductDetail f={selected} firm={firm} onClose={() => setSelected(null)} />}
      {assignFor && (
        <AssignTaskModal
          firm={firm}
          defaultTitle={`${bucketOf(assignFor) === 'stuck' ? 'Clear stock' : 'Push'}: ${assignFor.tallyName}`}
          defaultTaskType={bucketOf(assignFor) === 'stuck' ? 'Move dead stock carefully' : 'Push specific Avatar product'}
          targetProductName={assignFor.tallyName}
          defaultNotes={bucketOf(assignFor) === 'stuck'
            ? `${qty(assignFor.currentStock)} in stock (${inr(assignFor.stockValue)}), last sold ${ymd(assignFor.lastSaleDate)}.`
            : `Sold to ${assignFor.retailerCount} shops so far; ${qty(assignFor.currentStock)} in stock. Take it to shops that don't buy it yet.`}
          onClose={() => setAssignFor(null)}
          onCreated={() => {}}
        />
      )}
    </div>
  );
}

function RetailerDepthTab({ firm }: { firm: string }) {
  const { data, loading, error, reload } = useAsync(() => productStrategyRepo.retailerDepth(firm), [firm]);
  const [assigningFor, setAssigningFor] = useState<RetailerDepthRow | null>(null);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const rows = data?.rows || [];
  const columns: SimpleCol<RetailerDepthRow>[] = [
    { key: 'retailer', header: 'Retailer' },
    { key: 'currentCategories', header: 'Current Categories', align: 'right' },
    { key: 'possibleCategories', header: 'Possible', align: 'right' },
    { key: 'depthPct', header: 'Depth %', align: 'right', render: (r) => `${r.depthPct}%` },
    { key: 'missingCategories', header: 'Missing', align: 'right', render: (r) => <span className="text-amber-600 dark:text-amber-400">{r.missingCategories}</span> },
    {
      key: 'action', header: 'Action', sortable: false,
      render: (r) => r.missingCategories > 0
        ? <button className="btn-outline px-2 py-1 text-[11px]" onClick={(e) => { e.stopPropagation(); setAssigningFor(r); }}>Assign task</button>
        : null,
    },
  ];
  return (
    <div className="space-y-2">
      <div className="text-xs text-[var(--text-4)]">Lowest depth first — biggest category-adoption opportunity</div>
      <DataTable columns={columns} rows={rows} rowKey={(r) => r.retailer} exportName="retailer-depth" compareLabel="Retailer Depth" />
      {assigningFor && (
        <AssignTaskModal
          firm={firm}
          defaultTitle={`Deepen range: ${assigningFor.retailer}`}
          defaultTaskType="Visit retailer"
          targetRetailerLedgerName={assigningFor.retailer}
          defaultNotes={`Stocks ${assigningFor.currentCategories}/${assigningFor.possibleCategories} categories (${assigningFor.depthPct}% depth) — ${assigningFor.missingCategories} category(ies) missing. Pitch the missing categories on next visit.`}
          onClose={() => setAssigningFor(null)}
          onCreated={() => {}}
        />
      )}
    </div>
  );
}

function SalesmanExecutionTab({ firm }: { firm: string }) {
  const { data, loading, error, reload } = useAsync(() => productStrategyRepo.salesmanExecution(firm), [firm]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const rows = data?.rows || [];
  return (
    <div className="card overflow-hidden p-0">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
            <th className="px-3 py-2">Salesman</th><th className="px-2 py-2 text-right">Visits</th><th className="px-2 py-2 text-right">Productive %</th><th className="px-2 py-2 text-right">Task Completion %</th>
          </tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.salesman} className="border-b border-[var(--border)] last:border-0">
              <td className="px-3 py-1.5">{r.salesman}</td><td className="px-2 py-1.5 text-right tabular-nums">{r.visits}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">{r.productivePct}%</td><td className="px-2 py-1.5 text-right tabular-nums">{r.taskCompletionPct}%</td>
            </tr>
          ))}</tbody>
        </table>
        {rows.length === 0 && <div className="p-6 text-center text-sm text-[var(--text-4)]">No salesman execution data yet.</div>}
      </div>
    </div>
  );
}

function FormulaWeightsTab() {
  const { data, loading, error, reload } = useAsync(() => productStrategyRepo.settings(), []);
  const [problem, setProblem] = useState('');
  const [form, setForm] = useState<Record<string, number> | null>(null);
  const [saving, setSaving] = useState(false);
  React.useEffect(() => { if (data) setForm(data as any); }, [data]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!form) return null;
  const keys: (keyof typeof form)[] = ['historicalDemand', 'retailerDepth', 'marketOpportunity', 'salesmanExecution', 'wholesaleConversion', 'strategicScore', 'schemeImpact', 'seasonalIndex', 'lostOrderRecovery'];
  const total = keys.reduce((s, k) => s + Number(form[k] || 0), 0);
  const save = async () => { setSaving(true); setProblem(''); try { await productStrategyRepo.saveSettings(form); reload(); } catch (e: any) { setProblem(String(e?.message || e)); } finally { setSaving(false); } };
  return (
    <div className="card max-w-xl space-y-3 p-4">
      <div className="text-sm font-semibold">Forecast Formula Weights</div>
      <p className="text-xs text-[var(--text-4)]">Forecast Score = Σ(weight × factor) − penalties. Weights should sum to ~1.0 (currently {total.toFixed(2)}).</p>
      <div className="grid grid-cols-2 gap-3">
        {keys.map((k) => (
          <label key={k} className="text-xs capitalize">{k.replace(/([A-Z])/g, ' $1')}
            <input type="number" step="0.01" className="input mt-1 block w-full" value={form[k]} onChange={(e) => setForm((f) => ({ ...f!, [k]: Number(e.target.value) }))} />
          </label>
        ))}
      </div>
      {problem && <p role="alert" className="text-sm text-[var(--bad)]">{problem}</p>}
      <button className="btn-primary text-sm" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save weights'}</button>
    </div>
  );
}

function AuditLogTab() {
  const { data, loading, error, reload } = useAsync(() => productStrategyRepo.auditLog(200), []);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  return (
    <div className="card overflow-hidden p-0">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
            <th className="px-3 py-2">When</th><th className="px-2 py-2">Action</th><th className="px-2 py-2">Note</th><th className="px-2 py-2">Author</th>
          </tr></thead>
          <tbody>{(data?.rows || []).map((r: any) => (
            <tr key={r.id} className="border-b border-[var(--border)] last:border-0">
              <td className="px-3 py-1.5 text-xs">{new Date(r.created_at).toLocaleString('en-IN')}</td>
              <td className="px-2 py-1.5">{r.action}</td><td className="px-2 py-1.5 text-xs text-[var(--text-3)]">{r.note || '—'}</td><td className="px-2 py-1.5 text-xs">{r.author}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}

export default function ProductStrategyPage() {
  const { firm } = useApp();
  const [tab, setTab] = useState<Tab>('What to do');
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Product plan</h1>
        <p className="text-sm text-[var(--text-4)]">What to order, what to sell more of, where money is stuck, from this company's own sales and stock. Products with complaints are never pushed.</p>
      </div>
      <div className="flex flex-wrap gap-1 border-b border-[var(--border)]">
        {TABS.map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${tab === t ? 'border-[var(--accent)] text-[var(--accent-text)]' : 'border-transparent text-[var(--text-3)] hover:text-[var(--text-2)]'}`}>{t}</button>
        ))}
      </div>
      {tab === 'What to do' && <StrategyTab firm={firm} />}
      {tab === 'Shops to deepen' && <RetailerDepthTab firm={firm} />}
      {tab === 'Salesmen' && <SalesmanExecutionTab firm={firm} />}
      {tab === 'Formula' && <FormulaWeightsTab />}
      {tab === 'Audit log' && <AuditLogTab />}
    </div>
  );
}
