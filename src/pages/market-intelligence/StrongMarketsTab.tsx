import { searched } from '../../utils/downloadName';
import React, { useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { miRepo } from '../../data/repositories/marketIntelligenceRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { DataTable } from '../../components/tables/DataTable';
import { SearchBox } from '../../components/filters/Filters';
import { inr, numFmt, pct } from '../../utils/format';
import type { MIStrongMarketRow } from '../../types/marketIntelligence';
import { GiveTaskButton } from '../geo-distribution/ShopActions';

export default function StrongMarketsTab() {
  const { firm, range } = useApp();
  const [search, setSearch] = useState('');
  const { data, loading, error, reload } = useAsync(() => miRepo.strongMarkets({ firm, from: range?.from, to: range?.to }), [firm, range]);

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  const all = data?.rows || [];
  const q = search.toLowerCase();
  const rows = q ? all.filter((r) => r.market.toLowerCase().includes(q) || r.product.toLowerCase().includes(q) || r.category.toLowerCase().includes(q)) : all;

  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/20 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
        {data?.thresholdInfo}
      </div>
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-[var(--text-3)]">{rows.length} strong market/product pairing{rows.length === 1 ? '' : 's'}</p>
        <div className="w-64"><SearchBox value={search} onChange={setSearch} placeholder="Search…" /></div>
      </div>
      <DataTable<MIStrongMarketRow>
        exportFilter={searched(search)}
        exportName="strong-markets"
        initialSort={[{ id: 'sales', desc: true }]}
        rowKey={(r, i) => `${r.market}::${r.product}::${i}`}
        rows={rows}
        columns={[
          { key: 'market', header: 'Market' },
          { key: 'product', header: 'Product', render: (r) => <span className="max-w-[280px] break-words inline-block">{r.product}</span> },
          { key: 'category', header: 'Category' },
          { key: 'sales', header: 'Sales', align: 'right', render: (r) => <span className="font-semibold">{inr(r.sales)}</span> },
          { key: 'quantity', header: 'Qty', align: 'right', render: (r) => numFmt(r.quantity) },
          { key: 'retailerCount', header: 'Retailers', align: 'right' },
          { key: 'growthPercent', header: 'Growth', align: 'right', render: (r) => r.growthPercent == null ? '—' : pct(r.growthPercent) },
          { key: 'reasonStrong', header: 'Why Strong', render: (r) => <span className="text-xs text-emerald-700 dark:text-emerald-300">{r.reasonStrong}</span> },
          { key: 'recommendedAction', header: 'Recommended Action', render: (r) => <span className="text-xs text-[var(--text-2)]">{r.recommendedAction}</span> },
          { key: 'give', header: '', sortable: false, csv: () => '', render: (r) => r.product && !/^do not/i.test(r.recommendedAction || '') ? (
            <GiveTaskButton spec={{ title: `Push ${r.product} in ${r.market}`, taskType: 'Push specific Avatar product', product: r.product, notes: `${r.market}: ${r.recommendedAction} ${r.reasonStrong || ''}`.trim() }} />
          ) : null },
        ]}
      />
    </div>
  );
}
