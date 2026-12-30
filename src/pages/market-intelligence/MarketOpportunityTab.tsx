import { searched } from '../../utils/downloadName';
import React, { useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { miRepo } from '../../data/repositories/marketIntelligenceRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { DataTable } from '../../components/tables/DataTable';
import { SearchBox } from '../../components/filters/Filters';
import { inr } from '../../utils/format';
import { ScoreCell, PushAllowedBadge, FormulaPanel, StatusBadge, NotConfiguredWarning } from './MIComponents';
import type { MIOpportunityRow } from '../../types/marketIntelligence';
import { GiveTaskButton } from '../geo-distribution/ShopActions';

export default function MarketOpportunityTab() {
  const { firm, range } = useApp();
  const [search, setSearch] = useState('');
  const { data, loading, error, reload } = useAsync(() => miRepo.marketOpportunity({ firm, from: range?.from, to: range?.to }), [firm, range]);

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  const all = data?.rows || [];
  const q = search.toLowerCase();
  const rows = q ? all.filter((r) => r.market.toLowerCase().includes(q) || r.productOrCategory.toLowerCase().includes(q)) : all;

  return (
    <div className="space-y-3">
      {data?.formula && <FormulaPanel formula={data.formula} />}
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-[var(--text-3)]">{rows.length} opportunit{rows.length === 1 ? 'y' : 'ies'} ranked by score</p>
        <div className="w-64"><SearchBox value={search} onChange={setSearch} placeholder="Search…" /></div>
      </div>
      <DataTable<MIOpportunityRow>
        exportFilter={searched(search)}
        exportName="market-opportunity-report"
        initialSort={[{ id: 'opportunityScore', desc: true }]}
        rowKey={(r, i) => `${r.market}::${r.productOrCategory}::${i}`}
        rows={rows}
        columns={[
          { key: 'market', header: 'Market' },
          { key: 'productOrCategory', header: 'Product / Category', render: (r) => <span className="max-w-[280px] break-words inline-block">{r.productOrCategory}</span> },
          { key: 'opportunityScore', header: 'Score', align: 'right', render: (r) => <ScoreCell score={r.opportunityScore} factors={r.opportunityFactors} /> },
          { key: 'estimatedOpportunityValue', header: 'Est. Value', align: 'right', render: (r) => <span className="font-semibold text-violet-600 dark:text-violet-300">{inr(r.estimatedOpportunityValue)}</span> },
          { key: 'recommendedProduct', header: 'Recommended Product', render: (r) => (
            <div>
              <div className="max-w-[280px] break-words">{r.recommendedProduct || '—'}</div>
              <div className="mt-0.5 flex flex-wrap gap-1">
                {r.productStatus?.length ? r.productStatus.slice(0, 2).map((s) => <StatusBadge key={s} status={s} />) : r.recommendedProduct ? <NotConfiguredWarning /> : null}
              </div>
            </div>
          ) },
          { key: 'pushAllowed', header: 'Push', render: (r) => <PushAllowedBadge value={r.pushAllowed} /> },
          { key: 'nextAction', header: 'Next Action', render: (r) => <span className="text-xs text-[var(--text-2)]">{r.nextAction}</span> },
          { key: 'give', header: '', sortable: false, csv: () => '', render: (r) => r.recommendedProduct && r.pushAllowed !== 'No' ? (
            <GiveTaskButton spec={{ title: `Push ${r.recommendedProduct} in ${r.market}`, taskType: 'Push specific Avatar product', product: r.recommendedProduct, notes: `${r.market}: ${r.nextAction}`.trim() }} />
          ) : null },
        ]}
      />
    </div>
  );
}
