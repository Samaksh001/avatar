import { searched } from '../../utils/downloadName';
import React, { useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { miRepo } from '../../data/repositories/marketIntelligenceRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { DataTable } from '../../components/tables/DataTable';
import { SearchBox } from '../../components/filters/Filters';
import { inr } from '../../utils/format';
import type { MIWeakMarketRow } from '../../types/marketIntelligence';
import { GiveTaskButton } from '../geo-distribution/ShopActions';

export default function WeakMarketsTab() {
  const { firm, range } = useApp();
  const [search, setSearch] = useState('');
  const { data, loading, error, reload } = useAsync(() => miRepo.weakMarkets({ firm, from: range?.from, to: range?.to }), [firm, range]);

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  const all = data?.rows || [];
  const q = search.toLowerCase();
  const rows = q ? all.filter((r) => r.market.toLowerCase().includes(q) || r.product.toLowerCase().includes(q) || r.category.toLowerCase().includes(q)) : all;

  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50/50 dark:bg-red-950/20 px-3 py-2 text-xs text-red-700 dark:text-red-300">
        {data?.thresholdInfo}
      </div>
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-[var(--text-3)]">{rows.length} weak market/product pairing{rows.length === 1 ? '' : 's'}</p>
        <div className="w-64"><SearchBox value={search} onChange={setSearch} placeholder="Search…" /></div>
      </div>
      <DataTable<MIWeakMarketRow>
        exportFilter={searched(search)}
        exportName="weak-markets"
        initialSort={[{ id: 'currentSales', desc: false }]}
        rowKey={(r, i) => `${r.market}::${r.product}::${i}`}
        rows={rows}
        columns={[
          { key: 'market', header: 'Market' },
          { key: 'product', header: 'Product', render: (r) => <span className="max-w-[280px] break-words inline-block">{r.product}</span> },
          { key: 'category', header: 'Category' },
          { key: 'currentSales', header: 'Current Sales', align: 'right', render: (r) => inr(r.currentSales) },
          { key: 'missingRetailers', header: 'Missing Retailers', align: 'right', render: (r) => r.missingRetailers ?? '—' },
          { key: 'lowRepeatRate', header: 'Low Repeat?', align: 'center', render: (r) => r.lowRepeatRate ? <span className="text-amber-600 font-semibold text-xs">Yes</span> : 'No' },
          { key: 'weakReason', header: 'Why Weak', render: (r) => <span className="text-xs text-red-700 dark:text-red-300">{r.weakReason}</span> },
          { key: 'recommendedAction', header: 'Recommended Action', render: (r) => <span className="text-xs text-[var(--text-2)]">{r.recommendedAction}</span> },
          { key: 'give', header: '', sortable: false, csv: () => '', render: (r) => r.product && !/^do not/i.test(r.recommendedAction || '') ? (
            <GiveTaskButton spec={{ title: `Push ${r.product} in ${r.market}`, taskType: 'Push specific Avatar product', product: r.product, notes: `${r.market} is weak: ${r.weakReason}. ${r.recommendedAction}`.trim() }} />
          ) : null },
        ]}
      />
    </div>
  );
}
