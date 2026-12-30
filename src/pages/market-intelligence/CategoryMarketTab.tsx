import { searched } from '../../utils/downloadName';
import React, { useMemo, useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { miRepo } from '../../data/repositories/marketIntelligenceRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { DataTable } from '../../components/tables/DataTable';
import { SearchBox } from '../../components/filters/Filters';
import { inr, numFmt, pct } from '../../utils/format';
import { ScoreCell } from './MIComponents';
import { TREND_COLORS } from './miConstants';
import type { MICategoryMarketRow } from '../../types/marketIntelligence';

export default function CategoryMarketTab() {
  const { firm, range } = useApp();
  const [search, setSearch] = useState('');
  const [level, setLevel] = useState<'root' | 'parent' | 'direct' | 'category'>('parent');
  const { data, loading, error, reload } = useAsync(
    () => miRepo.categoryPerformance({ firm, from: range?.from, to: range?.to, level }),
    [firm, range, level],
  );

  const rows = useMemo(() => {
    const all = data?.rows || [];
    if (!search.trim()) return all;
    const q = search.toLowerCase();
    return all.filter((r) => r.category.toLowerCase().includes(q) || r.market.toLowerCase().includes(q));
  }, [data, search]);

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <p className="text-sm text-[var(--text-3)]">{rows.length} category × market combination{rows.length === 1 ? '' : 's'} {data && <>— total {inr(data.total.sales)}</>}</p>
          <select className="input text-sm" value={level} onChange={(e) => setLevel(e.target.value as any)}>
            <option value="root">Root Stock Group</option>
            <option value="parent">Parent Stock Group</option>
            <option value="direct">Direct Stock Group</option>
            <option value="category">Stock Category</option>
          </select>
        </div>
        <div className="w-64"><SearchBox value={search} onChange={setSearch} placeholder="Search category or market…" /></div>
      </div>
      <DataTable<MICategoryMarketRow>
        exportFilter={searched(search)}
        exportName="category-market-performance"
        initialSort={[{ id: 'sales', desc: true }]}
        rowKey={(r) => `${r.category}::${r.market}`}
        rows={rows}
        columns={[
          { key: 'category', header: 'Category' },
          { key: 'market', header: 'Market' },
          { key: 'sales', header: 'Sales', align: 'right', render: (r) => <span className="font-semibold">{inr(r.sales)}</span> },
          { key: 'quantity', header: 'Qty', align: 'right', render: (r) => numFmt(r.quantity) },
          { key: 'retailerCount', header: 'Retailers', align: 'right' },
          { key: 'avatarProductCount', header: 'SKUs', align: 'right', render: (r) => `${r.avatarProductCount}/${r.productCount}` },
          { key: 'growthPercent', header: 'Growth', align: 'right', render: (r) => (
            <span className={TREND_COLORS[r.trend] || ''}>{r.growthPercent == null ? r.trend : pct(r.growthPercent)}</span>
          ) },
          { key: 'opportunityScore', header: 'Opportunity', align: 'right', render: (r) => <ScoreCell score={r.opportunityScore} /> },
          { key: 'weakMarketFlag', header: 'Weak?', align: 'center', render: (r) => r.weakMarketFlag ? <span className="text-red-600 font-semibold text-xs">Weak</span> : '—' },
        ]}
      />
    </div>
  );
}
