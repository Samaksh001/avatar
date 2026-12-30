import { searched } from '../../utils/downloadName';
import React, { useMemo, useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { geoRepo } from '../../data/repositories/geoMarketRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { DataTable } from '../../components/tables/DataTable';
import { SearchBox } from '../../components/filters/Filters';
import { inr } from '../../utils/format';
import { FormulaPanel, ScoreCell, StatusBadge } from './GeoComponents';
import { PushTag } from './MarketViews';
import { PotentialExplainSheet } from './PotentialExplainSheet';
import type { GeoOpportunityRow } from '../../types/geoMarket';

export default function OpportunityEngineTab() {
  const { firm, range } = useApp();
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [explain, setExplain] = useState<GeoOpportunityRow | null>(null);
  const { data, loading, error, reload } = useAsync(() => geoRepo.opportunities({ firm, from: range?.from, to: range?.to }), [firm, range]);

  const types = useMemo(() => [...new Set((data?.rows || []).map((r) => r.opportunityType))], [data]);
  const rows = useMemo(() => {
    let all = data?.rows || [];
    if (type) all = all.filter((r) => r.opportunityType === type);
    if (search.trim()) { const q = search.toLowerCase(); all = all.filter((r) => r.market.toLowerCase().includes(q) || r.productOrCategory.toLowerCase().includes(q)); }
    return all;
  }, [data, type, search]);

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  return (
    <div className="space-y-3">
      {data?.formula && <FormulaPanel formula={data.formula} />}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <p className="text-sm text-[var(--text-3)]">{rows.length} opportunit{rows.length === 1 ? 'y' : 'ies'}</p>
          <select className="input text-sm" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">All opportunity types</option>
            {types.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
        <div className="w-64"><SearchBox value={search} onChange={setSearch} placeholder="Search market or product…" /></div>
      </div>
      <DataTable<GeoOpportunityRow>
        exportFilter={searched(search)}
        exportName="geo-opportunities"
        compareLabel="Opportunity Engine"
        rowKey={(r, i) => `${r.market}::${r.productOrCategory}::${i}`}
        rows={rows}
        initialSort={[{ id: 'opportunityScore', desc: true }]}
        columns={[
          { key: 'market', header: 'Market', render: (r) => <div><div className="font-medium">{r.market}</div><div className="text-[11px] text-[var(--text-4)]">{r.district}</div></div> },
          { key: 'opportunityType', header: 'Type', render: (r) => <span className="chip text-[10px] bg-violet-100 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300">{r.opportunityType}</span> },
          { key: 'productOrCategory', header: 'Product / Category', render: (r) => (
            <div><span className="max-w-[280px] break-words inline-block">{r.productOrCategory}</span>
            {r.productStatus?.length ? <div className="mt-0.5 flex gap-1">{r.productStatus.slice(0, 2).map((s) => <StatusBadge key={s} status={s} />)}</div> : null}</div>
          ) },
          { key: 'currentAvatarSales', header: 'Avatar', align: 'right', render: (r) => inr(r.currentAvatarSales) },
          { key: 'currentWholesaleSales', header: 'Wholesale', align: 'right', render: (r) => inr(r.currentWholesaleSales) },
          { key: 'missingRetailers', header: 'Missing', align: 'right', render: (r) => r.missingRetailers ?? '—' },
          { key: 'estimatedPotential', header: 'Est. Potential', align: 'right', render: (r) => (
            <button className="font-semibold text-violet-600 underline decoration-dotted decoration-1 underline-offset-2 hover:decoration-solid dark:text-violet-300"
              title="Show how this estimate was worked out"
              onClick={(event) => { event.stopPropagation(); setExplain(r); }}>
              {r.estimatedPotential ? inr(r.estimatedPotential) : 'No estimate'}
            </button>
          ) },
          { key: 'opportunityScore', header: 'Score', align: 'right', render: (r) => <ScoreCell score={r.opportunityScore} factors={r.opportunityFactors} /> },
          { key: 'pushAllowed', header: 'Push', render: (r) => <PushTag value={r.pushAllowed} /> },
          { key: 'suggestedAction', header: 'Suggested Action', render: (r) => <span className="text-xs text-[var(--text-2)] max-w-[240px] inline-block">{r.suggestedAction}</span> },
        ]}
      />
      <PotentialExplainSheet row={explain} onClose={() => setExplain(null)} />
    </div>
  );
}
