import { searched } from '../../utils/downloadName';
import React, { useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { miRepo } from '../../data/repositories/marketIntelligenceRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { DataTable } from '../../components/tables/DataTable';
import { SearchBox } from '../../components/filters/Filters';
import { inr } from '../../utils/format';
import { ScoreCell } from './MIComponents';
import type { MIGapRow } from '../../types/marketIntelligence';
import { GiveTaskButton } from '../geo-distribution/ShopActions';

export default function MarketGapTab() {
  const { firm, range } = useApp();
  const [search, setSearch] = useState('');
  const [scope, setScope] = useState<'product' | 'category'>('category');
  const { data, loading, error, reload } = useAsync(
    () => miRepo.marketGap({ firm, from: range?.from, to: range?.to, scope }),
    [firm, range, scope],
  );

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  const all = data?.rows || [];
  const q = search.toLowerCase();
  const rows = q ? all.filter((r) => r.market.toLowerCase().includes(q) || r.productOrCategory.toLowerCase().includes(q)) : all;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <p className="text-sm text-[var(--text-3)]">{rows.length} gap{rows.length === 1 ? '' : 's'} found</p>
          <select className="input text-sm" value={scope} onChange={(e) => setScope(e.target.value as any)}>
            <option value="category">By Category</option>
            <option value="product">By Product</option>
          </select>
        </div>
        <div className="w-64"><SearchBox value={search} onChange={setSearch} placeholder="Search…" /></div>
      </div>
      <DataTable<MIGapRow>
        exportFilter={searched(search)}
        exportName="market-gap-report"
        initialSort={[{ id: 'missingRetailers', desc: true }]}
        rowKey={(r, i) => `${r.market}::${r.productOrCategory}::${i}`}
        rows={rows}
        columns={[
          { key: 'market', header: 'Market' },
          { key: 'productOrCategory', header: scope === 'category' ? 'Category' : 'Product', render: (r) => <span className="max-w-[280px] break-words inline-block">{r.productOrCategory}</span> },
          { key: 'retailersBuying', header: 'Buying', align: 'right', render: (r) => `${r.retailersBuying}/${r.totalActiveRetailers}` },
          { key: 'missingRetailers', header: 'Missing', align: 'right', render: (r) => <span className="font-semibold text-amber-600">{r.missingRetailers}</span> },
          { key: 'currentSales', header: 'Current Sales', align: 'right', render: (r) => inr(r.currentSales) },
          { key: 'estimatedPotential', header: 'Est. Potential', align: 'right', render: (r) => <span title={r.estimatedPotentialNote} className="font-semibold text-violet-600 dark:text-violet-300">{inr(r.estimatedPotential)}</span> },
          { key: 'opportunityScore', header: 'Score', align: 'right', render: (r) => <ScoreCell score={r.opportunityScore} /> },
          { key: 'suggestedAction', header: 'Suggested Action', render: (r) => <span className="text-xs text-[var(--text-2)]">{r.suggestedAction}</span> },
          { key: 'give', header: '', sortable: false, csv: () => '', render: (r) => scope === 'product' && r.productOrCategory ? (
            <GiveTaskButton spec={{ title: `Push ${r.productOrCategory} in ${r.market}`, taskType: 'Push specific Avatar product', product: r.productOrCategory, notes: `${r.missingRetailers} of ${r.totalActiveRetailers} active shops in ${r.market} do not buy it. ${r.suggestedAction}`.trim() }} />
          ) : null },
        ]}
      />
    </div>
  );
}
