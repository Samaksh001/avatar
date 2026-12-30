import { ownOr } from '../../app/company';
import React from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { miRepo } from '../../data/repositories/marketIntelligenceRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { inr, numFmt } from '../../utils/format';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from 'recharts';

const COLORS = ['#3b82f6', '#06b6d4', '#10b981', '#84cc16', '#f59e0b', '#f97316', '#8b5cf6', '#ec4899'];

export default function MIOverviewTab({ onOpenMarket }: { onOpenMarket: (market: string) => void }) {
  const { firm, range } = useApp();
  const from = range?.from, to = range?.to;

  const { data: ov, loading, error, reload } = useAsync(() => miRepo.overview({ firm, from, to }), [firm, from, to]);
  const { data: cityPerf } = useAsync(() => miRepo.marketPerformance({ firm, from, to, marketLevel: 'city' }), [firm, from, to]);
  const { data: marketPerf } = useAsync(() => miRepo.marketPerformance({ firm, from, to, marketLevel: 'marketLabel' }), [firm, from, to]);
  const { data: rk } = useAsync(() => miRepo.rangeKeeperPresence({ firm, from, to }), [firm, from, to]);

  if (loading) return <Loading label="Loading market intelligence…" />;
  if (error || !ov) return <ErrorState error={error || 'Failed'} onRetry={reload} />;

  const cityRows = (cityPerf?.rows || []).filter((r) => r.city).slice(0, 10);
  const top10 = (marketPerf?.rows || []).slice(0, 10);
  const weak10 = (marketPerf?.rows || []).slice().sort((a, b) => a.totalSales - b.totalSales).slice(0, 10);
  const rkByMarket = new Map<string, { sum: number; count: number }>();
  for (const r of rk?.rows || []) {
    const e = rkByMarket.get(r.market) || { sum: 0, count: 0 };
    e.sum += r.presencePercent; e.count++;
    rkByMarket.set(r.market, e);
  }
  const rkChart = [...rkByMarket.entries()].map(([market, e]) => ({ market, avgPresence: Math.round(e.sum / e.count) })).sort((a, b) => a.avgPresence - b.avgPresence).slice(0, 10);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[var(--text)]">Market Intelligence Overview</h1>
        <p className="text-sm text-[var(--text-4)] mt-0.5">{ownOr("Where Avatar sells, where it's weak, and where to push next", 'Where your goods sell, where they are weak, and where to push next')} — respecting Product Intelligence status.</p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">
        <Kpi label={ownOr('Total Avatar Sales', 'Total Sales')} value={inr(ov.totalSales)} color="blue" />
        <Kpi label="Total Quantity" value={numFmt(ov.totalQty)} color="blue" />
        <Kpi label="Active Markets" value={numFmt(ov.activeMarkets, 0)} color="violet" />
        <Kpi label="Active Cities" value={numFmt(ov.activeCities, 0)} color="violet" />
        <Kpi label="Active Districts" value={numFmt(ov.activeDistricts, 0)} color="violet" sub={ov.activeDistricts === 0 ? 'no district data in source' : undefined} />
        <Kpi label={ownOr('Retailers Buying Avatar', 'Retailers Buying')} value={numFmt(ov.activeRetailers, 0)} color="green" />
        <Kpi label={ownOr('Active Avatar Products', 'Active Products')} value={numFmt(ov.activeProducts, 0)} color="green" />
        <Kpi label="Strong Markets" value={numFmt(ov.strongMarkets, 0)} color="green" />
        <Kpi label="Weak Markets" value={numFmt(ov.weakMarkets, 0)} color="amber" />
        <Kpi label="Market Opportunity Value" value={inr(ov.marketOpportunityValue)} color="violet" sub="estimate" />
        <Kpi label="Complaint Issue Sales" value={inr(ov.complaintIssueSales)} color="red" />
        <Kpi label="Do Not Push Sales" value={inr(ov.doNotPushSales)} color="red" />
        <Kpi label="Unknown Market Sales" value={inr(ov.unknownMarketSales)} color={ov.unknownMarketSales > 0 ? 'red' : 'green'} />
        <Kpi label="High-Opportunity Markets" value={numFmt(ov.highPotentialMarkets, 0)} color="green" />
        <Kpi label="Markets Missing Range Keepers" value={numFmt(ov.rangeKeeperMissingMarkets, 0)} color="amber" />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {cityRows.length > 0 && (
          <div className="card p-4">
            <p className="label mb-4">City-wise {ownOr('Avatar ')}Sales</p>
            <ResponsiveContainer width="100%" height={Math.max(180, cityRows.length * 32)}>
              <BarChart data={cityRows} layout="vertical" margin={{ left: 8, right: 48 }}>
                <XAxis type="number" tick={{ fontSize: 11 }} tickFormatter={(v) => `₹${(v / 100000).toFixed(1)}L`} />
                <YAxis type="category" dataKey="market" tick={{ fontSize: 11 }} width={110} />
                <Tooltip formatter={(v: any) => [inr(v), 'Sales']} />
                <Bar dataKey="totalSales" radius={[0, 4, 4, 0]} cursor="pointer" onClick={(d: any) => onOpenMarket(d.market)} label={{ position: 'right', fontSize: 11, formatter: (v: any) => v > 0 ? `₹${(v / 100000).toFixed(1)}L` : '' }}>
                  {cityRows.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}

        <div className="card p-4">
          <p className="label mb-4">Top 10 Markets</p>
          <ResponsiveContainer width="100%" height={Math.max(180, top10.length * 32)}>
            <BarChart data={top10} layout="vertical" margin={{ left: 8, right: 48 }}>
              <XAxis type="number" tick={{ fontSize: 11 }} tickFormatter={(v) => `₹${(v / 100000).toFixed(1)}L`} />
              <YAxis type="category" dataKey="market" tick={{ fontSize: 11 }} width={110} />
              <Tooltip formatter={(v: any) => [inr(v), 'Sales']} />
              <Bar dataKey="totalSales" radius={[0, 4, 4, 0]} cursor="pointer" onClick={(d: any) => onOpenMarket(d.market)} label={{ position: 'right', fontSize: 11, formatter: (v: any) => v > 0 ? `₹${(v / 100000).toFixed(1)}L` : '' }}>
                {top10.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="card p-4">
          <p className="label mb-4">Weakest 10 Markets (by sales)</p>
          <ResponsiveContainer width="100%" height={Math.max(180, weak10.length * 32)}>
            <BarChart data={weak10} layout="vertical" margin={{ left: 8, right: 48 }}>
              <XAxis type="number" tick={{ fontSize: 11 }} tickFormatter={(v) => `₹${(v / 1000).toFixed(0)}K`} />
              <YAxis type="category" dataKey="market" tick={{ fontSize: 11 }} width={110} />
              <Tooltip formatter={(v: any) => [inr(v), 'Sales']} />
              <Bar dataKey="totalSales" radius={[0, 4, 4, 0]} fill="#dc2626" cursor="pointer" onClick={(d: any) => onOpenMarket(d.market)} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {rkChart.length > 0 && (
          <div className="card p-4">
            <p className="label mb-4">Range Keeper Presence — Weakest 10 Markets</p>
            <ResponsiveContainer width="100%" height={Math.max(180, rkChart.length * 32)}>
              <BarChart data={rkChart} layout="vertical" margin={{ left: 8, right: 32 }}>
                <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 11 }} tickFormatter={(v) => `${v}%`} />
                <YAxis type="category" dataKey="market" tick={{ fontSize: 11 }} width={110} />
                <Tooltip formatter={(v: any) => [`${v}%`, 'Avg presence']} />
                <Bar dataKey="avgPresence" radius={[0, 4, 4, 0]} fill="#f59e0b" cursor="pointer" onClick={(d: any) => onOpenMarket(d.market)} label={{ position: 'right', fontSize: 11, formatter: (v: any) => `${v}%` }} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
}

function Kpi({ label, value, sub, color }: { label: string; value: string; sub?: string; color: string }) {
  const c: Record<string, string> = {
    blue: 'border-blue-200 dark:border-blue-900 bg-blue-50/50 dark:bg-blue-950/20',
    green: 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/20',
    violet: 'border-violet-200 dark:border-violet-900 bg-violet-50/50 dark:bg-violet-950/20',
    amber: 'border-amber-200 dark:border-amber-900 bg-amber-50/50 dark:bg-amber-950/20',
    red: 'border-red-200 dark:border-red-900 bg-red-50/50 dark:bg-red-950/20',
  };
  const v: Record<string, string> = {
    blue: 'text-blue-700 dark:text-blue-300', green: 'text-emerald-700 dark:text-emerald-300',
    violet: 'text-violet-700 dark:text-violet-300', amber: 'text-amber-700 dark:text-amber-300',
    red: 'text-red-700 dark:text-red-300',
  };
  return (
    <div className={`rounded-xl border p-3.5 ${c[color] || c.blue}`}>
      <p className="text-[11px] font-semibold text-[var(--text-3)] mb-1 leading-tight">{label}</p>
      <p className={`text-xl font-bold ${v[color] || v.blue}`}>{value}</p>
      {sub && <p className="text-[10px] text-[var(--text-4)] mt-0.5">{sub}</p>}
    </div>
  );
}
