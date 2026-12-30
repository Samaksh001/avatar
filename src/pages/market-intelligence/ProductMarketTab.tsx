import { searched } from '../../utils/downloadName';
import React, { useMemo, useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { miRepo } from '../../data/repositories/marketIntelligenceRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { DataTable } from '../../components/tables/DataTable';
import { SearchBox } from '../../components/filters/Filters';
import { inr, numFmt, pct, ymdToShort } from '../../utils/format';
import { StatusBadge } from './MIComponents';
import { ScoreCell, PushAllowedBadge, NotConfiguredWarning } from './MIComponents';
import type { MIProductMarketRow } from '../../types/marketIntelligence';

export default function ProductMarketTab() {
  const { firm, range } = useApp();
  const [search, setSearch] = useState('');
  const { data, loading, error, reload } = useAsync(
    () => miRepo.productPerformance({ firm, from: range?.from, to: range?.to }),
    [firm, range],
  );

  const rows = useMemo(() => {
    const all = data?.rows || [];
    if (!search.trim()) return all;
    const q = search.toLowerCase();
    return all.filter((r) => r.product.toLowerCase().includes(q) || r.market.toLowerCase().includes(q));
  }, [data, search]);

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-[var(--text-3)]">{rows.length} product × market combination{rows.length === 1 ? '' : 's'} {data && <>— total {inr(data.total.sales)}</>}</p>
        <div className="w-64"><SearchBox value={search} onChange={setSearch} placeholder="Search product or market…" /></div>
      </div>
      <DataTable<MIProductMarketRow>
        exportFilter={searched(search)}
        exportName="product-market-performance"
        initialSort={[{ id: 'sales', desc: true }]}
        rowKey={(r) => `${r.product}::${r.market}`}
        rows={rows}
        columns={[
          { key: 'product', header: 'Product', render: (r) => (
            <div>
              <div className="font-medium text-[var(--text)] max-w-[280px] break-words">{r.product}</div>
              <div className="mt-0.5 flex flex-wrap gap-1">
                {r.statuses.length ? r.statuses.slice(0, 2).map((s) => <StatusBadge key={s} status={s} />) : <NotConfiguredWarning />}
              </div>
            </div>
          ) },
          { key: 'market', header: 'Market' },
          { key: 'sales', header: 'Sales', align: 'right', render: (r) => <span className="font-semibold">{inr(r.sales)}</span> },
          { key: 'quantity', header: 'Qty', align: 'right', render: (r) => numFmt(r.quantity) },
          { key: 'retailerCount', header: 'Retailers', align: 'right', render: (r) => `${r.repeatRetailerCount}/${r.retailerCount}` },
          { key: 'growthPercent', header: 'Growth', align: 'right', render: (r) => r.growthPercent == null ? '—' : pct(r.growthPercent) },
          { key: 'lastSaleDate', header: 'Last Sale', render: (r) => ymdToShort(r.lastSaleDate) },
          { key: 'marketFitScore', header: 'Fit Score', align: 'right', render: (r) => <ScoreCell score={r.marketFitScore} factors={r.marketFitFactors} /> },
          { key: 'pushAllowed', header: 'Push', render: (r) => (
            <div>
              <PushAllowedBadge value={r.pushAllowed} />
              {r.pushWarning && <div className="mt-0.5 text-[10px] text-red-600 dark:text-red-400 max-w-[160px]">{r.pushWarning}</div>}
            </div>
          ) },
        ]}
      />
    </div>
  );
}
