import React, { useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { geoRepo } from '../../data/repositories/geoMarketRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { DataTable } from '../../components/tables/DataTable';
import { IconClose } from '../../components/ui/Icons';
import {
  MarketSummaryView, MarketLedgersView, MarketProductsView, MarketAvatarView, MarketWholesaleView,
  useRangeOverride, RangeOverridePicker,
} from './MarketViews';
import { SUGGESTION_COLORS } from './geoConstants';
import type { GeoLevel, GeoSuggestionRow } from '../../types/geoMarket';
import type { DateRange } from '../../types';

const TABS = [
  { id: 'summary', label: 'Summary' },
  { id: 'ledgers', label: 'Ledgers' },
  { id: 'products', label: 'Products Sold' },
  { id: 'avatar', label: 'Avatar Products' },
  { id: 'wholesale', label: 'Wholesale Products' },
  { id: 'suggestions', label: 'Suggestions' },
] as const;
type Tab = typeof TABS[number]['id'];

export function MarketDetailDrawer({ market, level, onClose }: { market: string | null; level: GeoLevel; onClose: () => void }) {
  const { range: globalRange } = useApp();
  const [tab, setTab] = useState<Tab>('summary');
  React.useEffect(() => { setTab('summary'); }, [market]);
  const { range, isCustom, setCustomRange, reset } = useRangeOverride(market, globalRange);
  if (!market) return null;
  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={onClose} />
      <div className="relative flex h-full w-full max-w-5xl flex-col bg-[var(--surface)] shadow-pop">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3">
          <div>
            <p className="label">{level === 'district' ? 'District' : level === 'state' ? 'State' : 'City'} Detail</p>
            <h3 className="text-lg font-semibold text-[var(--text)]">{market}</h3>
          </div>
          <button className="btn-ghost" onClick={onClose}><IconClose /></button>
        </div>
        <div className="border-b border-[var(--border)] px-5 py-2">
          <RangeOverridePicker range={range} isCustom={isCustom} globalRange={globalRange} onSetRange={setCustomRange} onReset={reset} />
        </div>
        <div className="flex gap-0.5 overflow-x-auto border-b border-[var(--border)] px-3">
          {TABS.map((t) => (
            <button key={t.id} onClick={() => setTab(t.id)}
              className={`shrink-0 px-3.5 py-2.5 text-sm font-medium transition-colors ${tab === t.id ? 'border-b-2 border-[var(--accent)] text-[var(--accent-text)]' : 'text-[var(--text-3)] hover:text-[var(--text)]'}`}>
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex-1 overflow-y-auto p-5">
          {tab === 'summary' && <MarketSummaryView market={market} level={level} range={range} />}
          {tab === 'ledgers' && <MarketLedgersView market={market} level={level} range={range} />}
          {tab === 'products' && <MarketProductsView market={market} level={level} range={range} />}
          {tab === 'avatar' && <MarketAvatarView market={market} level={level} range={range} />}
          {tab === 'wholesale' && <MarketWholesaleView market={market} level={level} range={range} />}
          {tab === 'suggestions' && <MarketSuggestionsView market={market} level={level} range={range} />}
        </div>
      </div>
    </div>
  );
}

function MarketSuggestionsView({ market, level, range }: { market: string; level: GeoLevel; range: DateRange }) {
  const { firm } = useApp();
  const { data, loading, error, reload } = useAsync(() => geoRepo.suggestions({ firm, from: range?.from, to: range?.to, market, level }), [firm, range, market, level]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const rows = data?.rows || [];
  return (
    <DataTable<GeoSuggestionRow>
      exportName={`geo-${market}-suggestions`}
      rowKey={(r, i) => `${r.product}::${i}`}
      rows={rows}
      columns={[
        { key: 'action', header: 'Action', render: (r) => <span className={`chip text-[10px] font-semibold ${SUGGESTION_COLORS[r.action] || ''}`}>{r.action}</span> },
        { key: 'product', header: 'Product', render: (r) => <span className="font-medium max-w-[280px] break-words inline-block">{r.product}</span> },
        { key: 'status', header: 'Status', render: (r) => <span className="text-xs">{r.status}</span> },
        { key: 'suggestedAction', header: 'Suggested Action', render: (r) => <span className="text-xs text-[var(--text-2)]">{r.suggestedAction}</span> },
        { key: 'evidence', header: 'Evidence', render: (r) => <span className="text-[11px] text-[var(--text-4)]">{r.evidence}</span> },
        { key: 'confidence', header: 'Conf.', render: (r) => <span className="text-xs">{r.confidence}</span> },
      ]}
    />
  );
}
