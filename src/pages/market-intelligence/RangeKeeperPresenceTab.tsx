import { searched } from '../../utils/downloadName';
import React, { useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { miRepo } from '../../data/repositories/marketIntelligenceRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { DataTable } from '../../components/tables/DataTable';
import { SearchBox } from '../../components/filters/Filters';
import { inr, numFmt } from '../../utils/format';
import { FormulaPanel } from './MIComponents';
import { scoreColor } from './miConstants';
import type { MIRangeKeeperRow } from '../../types/marketIntelligence';

export default function RangeKeeperPresenceTab() {
  const { firm, range } = useApp();
  const [search, setSearch] = useState('');
  const { data, loading, error, reload } = useAsync(() => miRepo.rangeKeeperPresence({ firm, from: range?.from, to: range?.to }), [firm, range]);

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  const all = data?.rows || [];
  const q = search.toLowerCase();
  const rows = q ? all.filter((r) => r.market.toLowerCase().includes(q) || r.product.toLowerCase().includes(q)) : all;

  return (
    <div className="space-y-3">
      {data?.formula && <FormulaPanel formula={data.formula} />}
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-[var(--text-3)]">{rows.length} Range Keeper × market combination{rows.length === 1 ? '' : 's'}</p>
        <div className="w-64"><SearchBox value={search} onChange={setSearch} placeholder="Search…" /></div>
      </div>
      <DataTable<MIRangeKeeperRow>
        exportFilter={searched(search)}
        exportName="range-keeper-presence"
        initialSort={[{ id: 'presencePercent', desc: false }]}
        rowKey={(r, i) => `${r.product}::${r.market}::${i}`}
        rows={rows}
        columns={[
          { key: 'product', header: 'Range Keeper Product', render: (r) => <span className="max-w-[280px] break-words inline-block font-medium">{r.product}</span> },
          { key: 'market', header: 'Market' },
          { key: 'eligibleRetailerCount', header: 'Eligible Retailers', align: 'right' },
          { key: 'retailersBuying', header: 'Buying', align: 'right' },
          { key: 'missingRetailers', header: 'Missing', align: 'right', render: (r) => <span className="font-semibold text-amber-600">{r.missingRetailers}</span> },
          { key: 'presencePercent', header: 'Presence %', align: 'right', render: (r) => <span className={`font-semibold ${scoreColor(r.presencePercent)}`}>{r.presencePercent}%</span> },
          { key: 'sales', header: 'Sales', align: 'right', render: (r) => inr(r.sales) },
          { key: 'qty', header: 'Qty', align: 'right', render: (r) => numFmt(r.qty) },
          { key: 'recommendation', header: 'Recommendation', render: (r) => <span className="text-xs text-[var(--text-2)]">{r.recommendation}</span> },
        ]}
      />
    </div>
  );
}
