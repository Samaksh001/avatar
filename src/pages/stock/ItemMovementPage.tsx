import { searched } from '../../utils/downloadName';
import React, { useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { useDebouncedValue } from '../../app/useDebouncedValue';
import { stockService } from '../../services';
import { PageHeader, SearchBox } from '../../components/filters/Filters';
import { useAdvancedFilters, AdvancedFilterBuilder, AdvancedFiltersButton, FilterChips } from '../../components/filters/AdvancedFilters';
import { DataTable } from '../../components/tables/DataTable';
import { Loading, ErrorState, WarningBanner } from '../../components/common/States';
import { inr, numFmt } from '../../utils/format';

export default function ItemMovementPage() {
  const { firm, range } = useApp();
  const [search, setSearch] = useState('');
  const fc = useAdvancedFilters();
  const asked = useDebouncedValue(search); 
  const { data, loading, error, reload } = useAsync(() => stockService.movement(firm, range, asked, fc.filters), [firm, range, asked, fc.filters]);
  return (
    <div className="space-y-4">
      <PageHeader title="Item Movement Report" subtitle="Inward / outward / net movement from voucher items"
        right={<><SearchBox value={search} onChange={setSearch} placeholder="Search item…" /><AdvancedFiltersButton ctrl={fc} /></>} />
      {fc.filters.length > 0 && <div className="card p-3"><FilterChips ctrl={fc} /></div>}
      <AdvancedFilterBuilder ctrl={fc} />
      <WarningBanner warnings={['Movement is computed from sales/purchase voucher item lines within the selected date range. Opening quantities are shown in the Stock Report.']} />
      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && !loading && (
        <DataTable
          exportFilter={searched(search)}
          exportName="item-movement"
          compareLabel="Item Movement"
          rows={data.rows}
          initialSort={[{ id: 'value', desc: true }]}
          totalRow={{ name: 'TOTAL', value: inr(data.total.value) }}
          columns={[
            { key: 'name', header: 'Item' },
            { key: 'group', header: 'Group' },
            { key: 'purchaseQty', header: 'Purchase Qty', align: 'right', render: (r: any) => numFmt(r.purchaseQty) },
            { key: 'salesQty', header: 'Sales Qty', align: 'right', render: (r: any) => numFmt(r.salesQty) },
            { key: 'netMovement', header: 'Net Movement', align: 'right', render: (r: any) => <span className={r.netMovement < 0 ? 'text-red-500' : 'text-emerald-600'}>{numFmt(r.netMovement)}</span> },
            { key: 'value', header: 'Sales Value', align: 'right', render: (r: any) => <span className="font-medium">{inr(r.value)}</span> },
            { key: 'firm', header: 'Firm' },
          ]}
        />
      )}
    </div>
  );
}
