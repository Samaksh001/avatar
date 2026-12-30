import { searched } from '../../utils/downloadName';
import React, { useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { miRepo } from '../../data/repositories/marketIntelligenceRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { DataTable } from '../../components/tables/DataTable';
import { SearchBox } from '../../components/filters/Filters';
import { inr, numFmt } from '../../utils/format';
import type { MIRiskRow } from '../../types/marketIntelligence';
import { GiveTaskButton } from '../geo-distribution/ShopActions';

export default function MarketRiskTab() {
  const { firm, range } = useApp();
  const [search, setSearch] = useState('');
  const { data, loading, error, reload } = useAsync(() => miRepo.marketRisk({ firm, from: range?.from, to: range?.to }), [firm, range]);

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  const all = data?.rows || [];
  const q = search.toLowerCase();
  const rows = q ? all.filter((r) => r.market.toLowerCase().includes(q) || r.product.toLowerCase().includes(q)) : all;

  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50/50 dark:bg-red-950/20 px-3 py-2 text-xs text-red-700 dark:text-red-300">
        Products under Complaint Issue, Severe Product Issue, or Do Not Push status that still carry sales exposure in a market — these must never be recommended for aggressive expansion.
      </div>
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-[var(--text-3)]">{rows.length} risk exposure{rows.length === 1 ? '' : 's'}</p>
        <div className="w-64"><SearchBox value={search} onChange={setSearch} placeholder="Search…" /></div>
      </div>
      <DataTable<MIRiskRow>
        exportFilter={searched(search)}
        exportName="market-risk-report"
        initialSort={[{ id: 'sales', desc: true }]}
        rowKey={(r, i) => `${r.market}::${r.product}::${i}`}
        rows={rows}
        columns={[
          { key: 'market', header: 'Market' },
          { key: 'product', header: 'Product', render: (r) => <span className="max-w-[280px] break-words inline-block">{r.product}</span> },
          { key: 'status', header: 'Status', render: (r) => <span className="chip text-[10px] bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300">{r.status}</span> },
          { key: 'sales', header: 'Sales', align: 'right', render: (r) => inr(r.sales) },
          { key: 'qty', header: 'Qty', align: 'right', render: (r) => numFmt(r.qty) },
          { key: 'retailerCount', header: 'Retailers', align: 'right' },
          { key: 'riskReason', header: 'Risk Reason', render: (r) => <span className="text-xs text-red-700 dark:text-red-300">{r.riskReason}</span> },
          { key: 'action', header: 'Action', render: (r) => <span className="text-xs font-medium text-[var(--text-2)]">{r.action}</span> },
          { key: 'give', header: '', sortable: false, csv: () => '', render: (r) => r.product ? (
            <GiveTaskButton label="Tell salesman" spec={{ title: `Do not push ${r.product} in ${r.market}`, taskType: 'Avoid Complaint Issue product', product: r.product, notes: `${r.status}: ${r.riskReason}. ${r.action}`.trim() }} />
          ) : null },
        ]}
      />
    </div>
  );
}
