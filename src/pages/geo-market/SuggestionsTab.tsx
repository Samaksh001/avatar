import { searched } from '../../utils/downloadName';
import React, { useMemo, useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { geoRepo } from '../../data/repositories/geoMarketRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { DataTable } from '../../components/tables/DataTable';
import { SearchBox } from '../../components/filters/Filters';
import { SUGGESTION_COLORS } from './geoConstants';
import type { GeoSuggestionRow } from '../../types/geoMarket';

const ACTIONS = ['', 'Push', 'Avoid', 'Caution', 'Liquidate', 'Configure'] as const;

export default function SuggestionsTab() {
  const { firm, range } = useApp();
  const [search, setSearch] = useState('');
  const [action, setAction] = useState('');
  const { data, loading, error, reload } = useAsync(() => geoRepo.suggestions({ firm, from: range?.from, to: range?.to }), [firm, range]);

  const rows = useMemo(() => {
    let all = data?.rows || [];
    if (action) all = all.filter((r) => r.action === action);
    if (search.trim()) { const q = search.toLowerCase(); all = all.filter((r) => r.product.toLowerCase().includes(q) || r.market.toLowerCase().includes(q)); }
    return all;
  }, [data, action, search]);

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-3)]">
        Deterministic, evidence-backed recommendations driven by Product Intelligence status + geo sales. Complaint Issue / Do Not Push products are flagged <b>Avoid</b> and never recommended for expansion.
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1">
          {ACTIONS.map((a) => (
            <button key={a} onClick={() => setAction(a)} className={`chip cursor-pointer text-xs ${action === a ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>{a || 'All'}</button>
          ))}
        </div>
        <div className="w-64"><SearchBox value={search} onChange={setSearch} placeholder="Search product or market…" /></div>
      </div>
      <DataTable<GeoSuggestionRow>
        exportFilter={searched(search)}
        exportName="geo-suggestions"
        compareLabel="Geo Suggestions"
        rowKey={(r, i) => `${r.product}::${r.market}::${i}`}
        rows={rows}
        columns={[
          { key: 'action', header: 'Action', render: (r) => <span className={`chip text-[10px] font-semibold ${SUGGESTION_COLORS[r.action] || ''}`}>{r.action}</span> },
          { key: 'product', header: 'Product', render: (r) => <span className="font-medium max-w-[280px] break-words inline-block">{r.product}</span> },
          { key: 'status', header: 'Status', render: (r) => <span className="text-xs">{r.status}</span> },
          { key: 'market', header: 'Market', render: (r) => <span className="text-xs">{r.market}</span> },
          { key: 'suggestedAction', header: 'Suggested Action', render: (r) => <span className="text-xs text-[var(--text-2)] max-w-[260px] inline-block">{r.suggestedAction}</span> },
          { key: 'evidence', header: 'Evidence', render: (r) => <span className="text-[11px] text-[var(--text-4)] max-w-[180px] inline-block">{r.evidence}</span> },
          { key: 'confidence', header: 'Conf.', render: (r) => <span className="text-xs">{r.confidence}</span> },
        ]}
      />
    </div>
  );
}
