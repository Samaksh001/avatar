import { searched } from '../../utils/downloadName';
import React, { useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { geoRepo } from '../../data/repositories/geoMarketRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { DataTable } from '../../components/tables/DataTable';
import { SearchBox } from '../../components/filters/Filters';
import { DrilldownDrawer, type DrillRequest } from '../../components/drilldown/DrilldownDrawer';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, LineChart, Line } from 'recharts';
import { ownBrand } from '../../app/company';
import { inr, numFmt, pct, ymdToShort, dateToYmd } from '../../utils/format';
import { StatusBadge, ConfidenceBadge, SourceBadge, ScoreCell, GeoKpi } from './GeoComponents';
import { scoreColor } from './geoConstants';
import type { GeoLevel, GeoLedgerRow, GeoProductRow, GeoWholesaleRow } from '../../types/geoMarket';
import type { DateRange } from '../../types';

const BAR = ['#3b82f6', '#06b6d4', '#10b981', '#84cc16', '#f59e0b', '#f97316', '#8b5cf6', '#ec4899'];

interface ViewProps { market: string; level: GeoLevel; range: DateRange }

const isoOf = (ymd?: string) => (ymd && ymd.length === 8 ? `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}` : '');

export function useRangeOverride(resetKey: unknown, globalRange: DateRange | null) {
  const [customRange, setCustomRange] = useState<DateRange | null>(null);
  React.useEffect(() => { setCustomRange(null); }, [resetKey]);
  const fallback: DateRange = { from: '20000101', to: dateToYmd(new Date()) };
  const range = customRange || globalRange || fallback;
  return { range, isCustom: !!customRange, setCustomRange, reset: () => setCustomRange(null) };
}

export function RangeOverridePicker({ range, isCustom, globalRange, onSetRange, onReset }: {
  range: DateRange; isCustom: boolean; globalRange: DateRange | null;
  onSetRange: (r: DateRange) => void; onReset: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="label">Period for this view</span>
      <input type="date" className="input py-1 text-xs" value={isoOf(range.from)}
        onChange={(e) => e.target.value && onSetRange({ from: dateToYmd(new Date(e.target.value)), to: range.to })} />
      <span className="text-[var(--text-4)]">→</span>
      <input type="date" className="input py-1 text-xs" value={isoOf(range.to)}
        onChange={(e) => e.target.value && onSetRange({ from: range.from, to: dateToYmd(new Date(e.target.value)) })} />
      {isCustom ? (
        <button className="btn-ghost py-1 text-xs text-[var(--accent-text)]" onClick={onReset}>Reset to {ymdToShort(globalRange?.from)}–{ymdToShort(globalRange?.to)}</button>
      ) : (
        <span className="text-[var(--text-4)]">(global date filter — pick a date above to scope just this view)</span>
      )}
    </div>
  );
}

export function MarketSummaryView({ market, level, range }: ViewProps) {
  const { firm } = useApp();
  const { data, loading, error, reload } = useAsync(() => geoRepo.summary({ firm, from: range?.from, to: range?.to, market, level }), [firm, range, market, level]);
  if (loading) return <Loading />;
  if (error || !data) return <ErrorState error={error || 'Failed'} onRetry={reload} />;
  const conv = data.totalRetailers ? Math.round((data.retailersBuyingAvatar / data.totalRetailers) * 100) : 0;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <GeoKpi label="Avatar Sales" value={inr(data.avatarSales)} tone="green" />
        <GeoKpi label="Wholesale Sales" value={inr(data.wholesaleSales)} tone="blue" />
        <GeoKpi label="Retailers (Avatar / Total)" value={`${data.retailersBuyingAvatar}/${data.totalRetailers}`} tone="violet" sub={`${conv}% buy Avatar`} />
        <GeoKpi label="Not Buying Avatar" value={numFmt(data.retailersNotBuyingAvatar, 0)} tone="amber" sub="conversion targets" />
        <GeoKpi label="Avatar Qty" value={numFmt(data.avatarQty, 0)} tone="green" />
        <GeoKpi label="Repeat Buyers" value={numFmt(data.repeatBuyingRetailers, 0)} tone="violet" />
        <GeoKpi label="Avatar / Wholesale Categories" value={`${data.avatarCategories}/${data.wholesaleCategories}`} tone="ink" />
        <GeoKpi label="Last Sale" value={ymdToShort(data.lastSaleDate)} tone="ink" />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ChartCard title="Monthly Avatar Trend">
          <ResponsiveContainer width="100%" height={200}>
            <LineChart data={data.monthlyTrend} margin={{ left: 4, right: 12 }}>
              <XAxis dataKey="month" tick={{ fontSize: 11 }} tickFormatter={(m) => `${m.slice(4, 6)}/${m.slice(2, 4)}`} />
              <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `${(v / 100000).toFixed(0)}L`} />
              <Tooltip formatter={(v: any) => [inr(v), ownBrand()]} labelFormatter={(m) => `${m}`} />
              <Line type="monotone" dataKey="value" stroke="#10b981" strokeWidth={2} dot={{ r: 3 }} />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>
        <ChartCard title="Avatar vs Wholesale">
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={data.avatarVsWholesale.map((x) => ({ ...x, name: x.name === 'Avatar' ? ownBrand() : x.name }))} margin={{ left: 4, right: 12 }}>
              <XAxis dataKey="name" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `${(v / 100000).toFixed(0)}L`} />
              <Tooltip formatter={(v: any) => inr(v)} />
              <Bar dataKey="value" radius={[4, 4, 0, 0]}>{data.avatarVsWholesale.map((_, i) => <Cell key={i} fill={i === 0 ? '#10b981' : '#3b82f6'} />)}</Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
        <TopList title="Top Avatar Products" rows={data.topProducts} fmt={inr} />
        <TopList title="Top Retailers (Avatar)" rows={data.topRetailers} fmt={inr} />
        <TopList title="Avatar Category Split" rows={data.categorySplit} fmt={inr} />
        <TopList title="Product Status Split (Avatar sales)" rows={data.statusSplit} fmt={inr} />
      </div>
    </div>
  );
}
function ChartCard({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="card p-4"><p className="label mb-3">{title}</p>{children}</div>;
}
function TopList({ title, rows, fmt }: { title: string; rows: { name: string; value: number }[]; fmt: (n: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="card p-4">
      <p className="label mb-3">{title}</p>
      {rows.length === 0 ? <p className="text-sm text-[var(--text-4)]">No data.</p> : (
        <div className="space-y-1.5">
          {rows.slice(0, 8).map((r, i) => (
            <div key={i} className="flex items-center gap-2 text-xs">
              <span className="w-40 break-words text-[var(--text-2)]" title={r.name}>{r.name}</span>
              <div className="h-2 flex-1 rounded-full bg-[var(--surface-3)] overflow-hidden">
                <div className="h-full rounded-full" style={{ width: `${(r.value / max) * 100}%`, background: BAR[i % BAR.length] }} />
              </div>
              <span className="w-20 text-right font-medium">{fmt(r.value)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function MarketLedgersView({ market, level, range }: ViewProps) {
  const { firm } = useApp();
  const [drill, setDrill] = useState<DrillRequest | null>(null);
  const [search, setSearch] = useState('');
  const { data, loading, error, reload } = useAsync(() => geoRepo.ledgers({ firm, from: range?.from, to: range?.to, market, level }), [firm, range, market, level]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const allRows = data?.rows || [];
  const q = search.trim().toLowerCase();
  const rows = q ? allRows.filter((r) => r.retailer.toLowerCase().includes(q)) : allRows;
  return (
    <>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-[var(--text-3)]">{rows.length} ledger{rows.length === 1 ? '' : 's'} in {market}{q ? ` matching "${search}"` : ''} — click a row for its vouchers.</p>
        <div className="w-64"><SearchBox value={search} onChange={setSearch} placeholder="Search ledgers…" /></div>
      </div>
      <DataTable<GeoLedgerRow>
        exportFilter={searched(search)}
        exportName={`geo-${market}-ledgers`}
        rowKey={(r) => r.retailer}
        onRowClick={(r) => setDrill({ title: r.retailer, fact: 'salesNet', dim: 'ledger', value: r.retailer, filters: [] })}
        rows={rows}
        initialSort={[{ id: 'totalSales', desc: true }]}
        columns={[
          { key: 'retailer', header: 'Ledger', render: (r) => (
            <div><div className="font-medium text-[var(--text)] max-w-[280px] break-words">{r.retailer}</div>
            <div className="text-[11px] text-[var(--text-4)] max-w-[280px] break-words">{r.address || '— no address —'}</div></div>
          ) },
          { key: 'city', header: 'Resolved', render: (r) => (
            <div className="flex flex-col gap-0.5"><span className="text-xs">{r.city || r.district || '—'}</span>
            <div className="flex gap-1"><ConfidenceBadge value={r.confidence} /></div></div>
          ) },
          { key: 'avatarSales', header: 'Avatar', align: 'right', render: (r) => <span className="font-medium text-emerald-700 dark:text-emerald-300">{inr(r.avatarSales)}</span> },
          { key: 'wholesaleSales', header: 'Wholesale', align: 'right', render: (r) => inr(r.wholesaleSales) },
          { key: 'avatarProducts', header: 'Sam. SKUs', align: 'right' },
          { key: 'salesman', header: 'Salesman', render: (r) => <span className="text-xs text-[var(--text-3)] max-w-[120px] break-words inline-block">{r.salesman || '—'}</span> },
          { key: 'lastSaleDate', header: 'Last Sale', render: (r) => ymdToShort(r.lastSaleDate) },
        ]}
      />
      <DrilldownDrawer request={drill} onClose={() => setDrill(null)} />
    </>
  );
}

const brandOf = (r: GeoProductRow) => (r.stockGroupPath || '').split(' / ')[0].trim() || '(no group)';

export function MarketProductsView({ market, level, range, fixed }: ViewProps & { fixed?: 'avatar' | 'wholesale' }) {
  const { firm } = useApp();
  const [cls, setCls] = useState<'' | 'avatar' | 'wholesale'>(fixed || '');
  const [drill, setDrill] = useState<DrillRequest | null>(null);
  const [search, setSearch] = useState('');
  const [brand, setBrand] = useState('');
  const { data, loading, error, reload } = useAsync(
    () => geoRepo.products({ firm, from: range?.from, to: range?.to, market, level, classification: (fixed || cls) || undefined }),
    [firm, range, market, level, cls, fixed],
  );
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const allRows = data?.rows || [];
  const brandCounts = new Map<string, { count: number; sales: number }>();
  for (const r of allRows) {
    const b = brandOf(r);
    const c = brandCounts.get(b) || { count: 0, sales: 0 };
    c.count += 1; c.sales += r.sales || 0;
    brandCounts.set(b, c);
  }
  const brands = [...brandCounts.entries()].sort((a, b) => b[1].sales - a[1].sales);
  const activeBrand = brand && brandCounts.has(brand) ? brand : '';
  const q = search.trim().toLowerCase();
  const rows = allRows.filter((r) => (!activeBrand || brandOf(r) === activeBrand) && (!q || r.product.toLowerCase().includes(q)));
  const shownSales = rows.reduce((s, r) => s + (r.sales || 0), 0);
  return (
    <>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-[var(--text-3)]">{rows.length} product{rows.length === 1 ? '' : 's'}{activeBrand ? ` of ${activeBrand}` : ''}{q ? ` matching "${search}"` : ''} {data && <>— {inr(activeBrand || q ? shownSales : data.total.sales)}</>}</p>
        <div className="flex flex-wrap items-center gap-2">
          {brands.length > 1 && (
            <select className="input h-8 max-w-[220px] py-0 text-xs" value={activeBrand} onChange={(e) => setBrand(e.target.value)} aria-label="Filter by brand">
              <option value="">All brands ({brands.length})</option>
              {brands.map(([b, c]) => <option key={b} value={b}>{b} · {c.count}</option>)}
            </select>
          )}
          {!fixed && (
            <div className="flex gap-1">
              {(['', 'avatar', 'wholesale'] as const).map((c) => (
                <button key={c} onClick={() => setCls(c)} className={`chip cursor-pointer text-xs ${cls === c ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>
                  {c === '' ? 'All' : c === 'avatar' ? 'Avatar' : 'Wholesale'}
                </button>
              ))}
            </div>
          )}
          <div className="w-64"><SearchBox value={search} onChange={setSearch} placeholder="Search products…" /></div>
        </div>
      </div>
      <DataTable<GeoProductRow>
        exportFilter={searched(search)}
        exportName={`geo-${market}-products`}
        rowKey={(r) => r.product}
        onRowClick={(r) => setDrill(r.isRolledUp
          ? { title: `${r.product} — ${market}`, fact: 'salesNet', filters: [{ field: 'stockGroupAny', values: [r.matchedStockGroup || r.product] }] }
          : { title: `${r.product} — ${market}`, fact: 'salesNet', dim: 'stockItem', value: r.product, filters: [] })}
        rows={rows}
        initialSort={[{ id: 'sales', desc: true }]}
        columns={[
          { key: 'product', header: 'Product', render: (r) => (
            <div><div className="font-medium text-[var(--text)] max-w-[280px] break-words">{r.product}{r.isRolledUp && <span className="chip ml-1.5 bg-violet-100 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300 text-[10px] align-middle">{r.skuCount} SKUs</span>}</div>
            <div className="text-[11px] text-[var(--text-4)] max-w-[280px] break-words">{r.stockGroupPath}</div></div>
          ) },
          { key: 'isAvatar', header: 'Type', render: (r) => <span className={`chip text-[10px] ${r.isAvatar ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300' : 'bg-[var(--surface-3)] text-[var(--text-3)]'}`}>{r.isAvatar ? 'Avatar' : 'Wholesale'}</span> },
          { key: 'statuses', header: 'Status', sortable: false, render: (r) => <div className="flex flex-wrap gap-1">{r.statuses.slice(0, 2).map((s) => <StatusBadge key={s} status={s} />)}</div> },
          { key: 'sales', header: 'Sales', align: 'right', render: (r) => <span className="font-medium">{inr(r.sales)}</span> },
          { key: 'quantity', header: 'Qty', align: 'right', render: (r) => numFmt(r.quantity) },
          { key: 'retailerCount', header: 'Retailers', align: 'right', render: (r) => `${r.repeatRetailerCount}/${r.retailerCount}` },
          { key: 'pushAllowed', header: 'Push', render: (r) => r.isAvatar ? <PushTag value={r.pushAllowed} warn={r.pushWarning} /> : '—' },
        ]}
      />
      <DrilldownDrawer request={drill} onClose={() => setDrill(null)} />
    </>
  );
}

export function MarketAvatarView({ market, level, range }: ViewProps) {
  const { firm } = useApp();
  const [drill, setDrill] = useState<DrillRequest | null>(null);
  const [search, setSearch] = useState('');
  const { data, loading, error, reload } = useAsync(() => geoRepo.avatarProducts({ firm, from: range?.from, to: range?.to, market, level }), [firm, range, market, level]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const allRows = data?.rows || [];
  const q = search.trim().toLowerCase();
  const rows = q ? allRows.filter((r) => r.product.toLowerCase().includes(q)) : allRows;
  return (
    <>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-[var(--text-3)]">{rows.length} Avatar product{rows.length === 1 ? '' : 's'} in {market}{q ? ` matching "${search}"` : ''}. Push column enforces Product Intelligence status.</p>
        <div className="w-64"><SearchBox value={search} onChange={setSearch} placeholder="Search products…" /></div>
      </div>
      <DataTable<GeoProductRow>
        exportFilter={searched(search)}
        exportName={`geo-${market}-avatar-products`}
        rowKey={(r) => r.product}
        onRowClick={(r) => setDrill(r.isRolledUp
          ? { title: `${r.product} — ${market}`, fact: 'salesNet', filters: [{ field: 'stockGroupAny', values: [r.matchedStockGroup || r.product] }] }
          : { title: `${r.product} — ${market}`, fact: 'salesNet', dim: 'stockItem', value: r.product, filters: [] })}
        rows={rows}
        initialSort={[{ id: 'sales', desc: true }]}
        columns={[
          { key: 'product', header: 'Product', render: (r) => <span className="font-medium max-w-[280px] break-words inline-block">{r.product}{r.isRolledUp && <span className="chip ml-1.5 bg-violet-100 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300 text-[10px] align-middle">{r.skuCount} SKUs</span>}</span> },
          { key: 'statuses', header: 'Status', sortable: false, render: (r) => <div className="flex flex-wrap gap-1">{r.statuses.length ? r.statuses.slice(0, 2).map((s) => <StatusBadge key={s} status={s} />) : <span className="text-[10px] text-amber-600">unconfigured</span>}</div> },
          { key: 'sales', header: 'Sales', align: 'right', render: (r) => <span className="font-medium">{inr(r.sales)}</span> },
          { key: 'quantity', header: 'Qty', align: 'right', render: (r) => numFmt(r.quantity) },
          { key: 'retailerCount', header: 'Retailers', align: 'right', render: (r) => `${r.repeatRetailerCount}/${r.retailerCount}` },
          { key: 'marketFitScore', header: 'Fit', align: 'right', render: (r) => r.marketFitScore != null ? <ScoreCell score={r.marketFitScore} factors={r.marketFitFactors} /> : '—' },
          { key: 'pushAllowed', header: 'Push', render: (r) => <PushTag value={r.pushAllowed} warn={r.pushWarning} /> },
          { key: 'recommendation', header: 'Recommendation', render: (r) => <span className="text-xs text-[var(--text-2)] max-w-[220px] inline-block">{r.recommendation}</span> },
        ]}
      />
      <DrilldownDrawer request={drill} onClose={() => setDrill(null)} />
    </>
  );
}

export function MarketWholesaleView({ market, level, range }: ViewProps) {
  const { firm } = useApp();
  const [search, setSearch] = useState('');
  const { data, loading, error, reload } = useAsync(() => geoRepo.wholesaleProducts({ firm, from: range?.from, to: range?.to, market, level }), [firm, range, market, level]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const allRows = data?.rows || [];
  const q = search.trim().toLowerCase();
  const rows = q ? allRows.filter((r) => r.product.toLowerCase().includes(q)) : allRows;
  return (
    <>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-[var(--text-3)]">{rows.length} wholesale product{rows.length === 1 ? '' : 's'} in {market}{q ? ` matching "${search}"` : ''}. Foundation data for the future Wholesale Comparison Engine.</p>
        <div className="w-64"><SearchBox value={search} onChange={setSearch} placeholder="Search products…" /></div>
      </div>
      <DataTable<GeoWholesaleRow>
        exportFilter={searched(search)}
        exportName={`geo-${market}-wholesale-products`}
        rowKey={(r) => r.product}
        rows={rows}
        initialSort={[{ id: 'sales', desc: true }]}
        columns={[
          { key: 'product', header: 'Wholesale Product', render: (r) => <span className="font-medium max-w-[280px] break-words inline-block">{r.product}</span> },
          { key: 'category', header: 'Category' },
          { key: 'sales', header: 'Sales', align: 'right', render: (r) => <span className="font-medium">{inr(r.sales)}</span> },
          { key: 'quantity', header: 'Qty', align: 'right', render: (r) => numFmt(r.quantity) },
          { key: 'retailerCount', header: 'Retailers', align: 'right' },
          { key: 'topRetailers', header: 'Top Retailers', sortable: false, render: (r) => <span className="text-[11px] text-[var(--text-3)] max-w-[280px] inline-block break-words">{r.topRetailers.join(', ')}</span> },
          { key: 'avatarPresentInCategory', header: 'Avatar Opportunity', sortable: false, render: (r) => (
            <span className={`text-xs ${r.avatarPresentInCategory ? 'text-[var(--text-4)]' : 'text-violet-600 dark:text-violet-300 font-medium'}`}>{r.possibleAvatarOpportunity}</span>
          ) },
        ]}
      />
    </>
  );
}

export function PushTag({ value, warn }: { value: string; warn?: string | null }) {
  const color = value === 'No' ? 'bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300'
    : value === 'Yes' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
    : value === 'Unknown' ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
    : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
  return (
    <div>
      <span className={`chip text-[10px] font-semibold ${color}`}>{value === 'Yes' ? 'Push OK' : value}</span>
      {warn && <div className="mt-0.5 text-[10px] text-amber-600 max-w-[150px]">{warn}</div>}
    </div>
  );
}
