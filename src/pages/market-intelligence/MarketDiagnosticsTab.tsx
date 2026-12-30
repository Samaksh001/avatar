import React from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { miRepo } from '../../data/repositories/marketIntelligenceRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { DataTable } from '../../components/tables/DataTable';
import { inr } from '../../utils/format';
import { SourceBadge } from './MIComponents';
import { SOURCE_LABELS } from './miConstants';
import type { MarketSource } from '../../types/marketIntelligence';

export default function MarketDiagnosticsTab() {
  const { firm, range } = useApp();
  const { data, loading, error, reload } = useAsync(() => miRepo.diagnostics({ firm, from: range?.from, to: range?.to }), [firm, range]);

  if (loading) return <Loading />;
  if (error || !data) return <ErrorState error={error || 'Failed'} onRetry={reload} />;

  const sourceEntries = Object.entries(data.bySource || {}) as [MarketSource, number][];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Kpi label="Total Retailers" value={data.totalRetailers} />
        <Kpi label="Resolved via City" value={data.withCity} />
        <Kpi label="Resolved via District" value={data.withDistrict} />
        <Kpi label="Resolved via Address Parsing" value={data.withAddressParsing} />
        <Kpi label="Route Fallback" value={data.withRouteFallback} warn={data.withRouteFallback > 0} />
        <Kpi label="Manual Overrides" value={data.withManualOverride} />
        <Kpi label="Unknown Market" value={data.unknownRetailers} warn={data.unknownRetailers > 0} />
        <Kpi label="Unknown Market Sales" value={inr(data.unknownMarketSales)} warn={data.unknownMarketSales > 0} isText />
      </div>

      <div className="card p-4">
        <p className="label mb-3">Resolution by Source</p>
        <div className="space-y-2">
          {sourceEntries.map(([source, count]) => {
            const pctOf = data.totalRetailers ? Math.round((count / data.totalRetailers) * 100) : 0;
            return (
              <div key={source} className="flex items-center gap-3">
                <div className="w-36"><SourceBadge value={source} /></div>
                <div className="flex-1 h-2 rounded-full bg-[var(--surface-3)] overflow-hidden">
                  <div className="h-full bg-[var(--accent)]" style={{ width: `${pctOf}%` }} />
                </div>
                <span className="w-20 text-right text-xs text-[var(--text-3)]">{count} ({pctOf}%)</span>
              </div>
            );
          })}
        </div>
      </div>

      <div>
        <p className="label mb-2">Top Unresolved / Low-Confidence Retailers by Sales</p>
        <p className="text-xs text-[var(--text-4)] mb-3">Includes Unknown, Route Group, and Salesperson Route sources — all low-confidence resolutions worth a manual override.</p>
        <DataTable
          exportName="market-diagnostics-unresolved"
          rowKey={(r: any, i: number) => `${r.retailer}::${i}`}
          rows={data.topUnresolvedBySales}
          columns={[
            { key: 'retailer', header: 'Retailer' },
            { key: 'sales', header: 'Sales', align: 'right', render: (r: any) => <span className="font-semibold">{inr(r.sales)}</span> },
            { key: 'source', header: 'Source', render: (r: any) => <SourceBadge value={r.source} /> },
          ]}
        />
      </div>
    </div>
  );
}

function Kpi({ label, value, warn, isText }: { label: string; value: number | string; warn?: boolean; isText?: boolean }) {
  return (
    <div className={`rounded-xl border p-3.5 ${warn ? 'border-amber-200 dark:border-amber-900 bg-amber-50/50 dark:bg-amber-950/20' : 'border-[var(--border)]'}`}>
      <p className="text-[11px] font-semibold text-[var(--text-3)] mb-1 leading-tight">{label}</p>
      <p className={`text-xl font-bold ${warn ? 'text-amber-600 dark:text-amber-400' : 'text-[var(--text)]'}`}>{isText ? value : value.toLocaleString('en-IN')}</p>
    </div>
  );
}
