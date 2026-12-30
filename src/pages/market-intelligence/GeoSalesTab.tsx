import { ownOr } from '../../app/company';
import { searched } from '../../utils/downloadName';
import React, { useMemo, useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { miRepo } from '../../data/repositories/marketIntelligenceRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { DataTable } from '../../components/tables/DataTable';
import { SearchBox } from '../../components/filters/Filters';
import { inr, numFmt, pct } from '../../utils/format';
import { ConfidenceBadge, SourceBadge, ScoreCell, PushAllowedBadge } from './MIComponents';
import { TREND_COLORS } from './miConstants';
import type { MIMarketRow, MarketLevel } from '../../types/marketIntelligence';

export default function GeoSalesTab({ level, onOpenMarket }: { level: MarketLevel; onOpenMarket: (market: string) => void }) {
  const { firm, range } = useApp();
  const [search, setSearch] = useState('');
  const { data, loading, error, reload } = useAsync(
    () => miRepo.marketPerformance({ firm, from: range?.from, to: range?.to, marketLevel: level }),
    [firm, range, level],
  );

  const rows = useMemo(() => {
    const all = data?.rows || [];
    if (!search.trim()) return all;
    const q = search.toLowerCase();
    return all.filter((r) => r.market.toLowerCase().includes(q) || r.city.toLowerCase().includes(q) || r.district.toLowerCase().includes(q));
  }, [data, search]);

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  const label = level === 'city' ? 'City' : level === 'district' ? 'District' : level === 'salesmenRoute' ? 'Salesperson Route' : 'Market';

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-[var(--text-3)]">{rows.length} {label.toLowerCase()}{rows.length === 1 ? '' : 's'} with {ownOr('Avatar ')}sales {data && <>— total {inr(data.total.sales)}</>}</p>
        <div className="w-64"><SearchBox value={search} onChange={setSearch} placeholder={`Search ${label.toLowerCase()}…`} /></div>
      </div>
      <DataTable<MIMarketRow>
        exportFilter={searched(search)}
        exportName={`market-${level}-performance`}
        onRowClick={(r) => onOpenMarket(r.market)}
        rows={rows}
        initialSort={[{ id: 'totalSales', desc: true }]}
        columns={[
          { key: 'market', header: label, render: (r) => (
            <div>
              <div className="font-medium text-[var(--text)]">{r.market}</div>
              <div className="mt-0.5 flex gap-1"><SourceBadge value={r.source} /><ConfidenceBadge value={r.confidence} /></div>
            </div>
          ) },
          { key: 'totalSales', header: 'Sales', align: 'right', render: (r) => <span className="font-semibold">{inr(r.totalSales)}</span> },
          { key: 'totalQty', header: 'Qty', align: 'right', render: (r) => numFmt(r.totalQty) },
          { key: 'retailerCount', header: 'Retailers', align: 'right', render: (r) => `${r.activeRetailerCount}/${r.retailerCount}` },
          { key: 'avatarProductCount', header: 'Products', align: 'right' },
          { key: 'topProduct', header: 'Top Product', render: (r) => <span className="text-[var(--text-2)] text-xs">{r.topProduct || '—'}</span> },
          { key: 'growthPercent', header: 'Growth', align: 'right', render: (r) => (
            <span className={TREND_COLORS[r.trend]}>{r.growthPercent == null ? r.trend : pct(r.growthPercent)}</span>
          ) },
          { key: 'penetrationScore', header: 'Fit Score', align: 'right', render: (r) => <ScoreCell score={r.penetrationScore} factors={r.marketFitFactors} /> },
          { key: 'classification', header: 'Class', render: (r) => (
            <span className={`chip text-[10px] ${r.classification === 'Strong' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300' : r.classification === 'Weak' ? 'bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300' : 'bg-[var(--surface-3)] text-[var(--text-3)]'}`}>{r.classification}</span>
          ) },
          { key: 'pushAllowed', header: 'Push', render: (r) => <PushAllowedBadge value={r.pushAllowed} /> },
        ]}
      />
    </div>
  );
}
