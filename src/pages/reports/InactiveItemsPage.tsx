import React, { useState } from 'react';
import { useCompany } from '../../app/company';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { analyticsService } from '../../services';
import { PageHeader } from '../../components/filters/Filters';
import { useAdvancedFilters, AdvancedFilterBuilder, AdvancedFiltersButton, FilterChips } from '../../components/filters/AdvancedFilters';
import { DataTable } from '../../components/tables/DataTable';
import { asOnLabel } from '../../utils/downloadName';
import { Loading, ErrorState } from '../../components/common/States';
import { numFmt, ymdToShort } from '../../utils/format';

const SINCE = [30, 60, 90, 180, 365];

export default function InactiveItemsPage() {
  const { firm } = useApp();
  const usual = useCompany((s) => s.profile.money.inactiveDays);
  const [since, setSince] = useState(usual);
  const fc = useAdvancedFilters();
  const { data, loading, error, reload } = useAsync(() => analyticsService.inactiveItems(firm, since, fc.filters), [firm, since, fc.filters]);

  return (
    <div className="space-y-4">
      <PageHeader title="Inactive Items" subtitle="Stock items not sold in the selected window"
        right={<>
          <label className="flex items-center gap-2 text-sm"><span className="label">Inactive since</span>
            <select className="input" value={since} onChange={(e) => setSince(Number(e.target.value))}>{[...new Set([...SINCE, usual])].sort((a, b) => a - b).map((d) => <option key={d} value={d}>{d} days</option>)}</select>
          </label>
          <AdvancedFiltersButton ctrl={fc} />
        </>} />
      {fc.filters.length > 0 && <div className="card p-3"><FilterChips ctrl={fc} /></div>}
      <AdvancedFilterBuilder ctrl={fc} />
      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && !loading && (
        <DataTable
          exportName="inactive-items"
          exportPeriod={asOnLabel()}
          compareLabel="Inactive Items"
          rows={data.rows}
          initialSort={[{ id: 'inactiveDays', desc: true }]}
          columns={[
            { key: 'name', header: 'Item' },
            { key: 'group', header: 'Stock Group' },
            { key: 'category', header: 'Category' },
            { key: 'lastSaleDate', header: 'Last Sale', render: (r: any) => ymdToShort(r.lastSaleDate) },
            { key: 'lastQty', header: 'Last Qty', align: 'right', render: (r: any) => numFmt(r.lastQty) },
            { key: 'inactiveDays', header: 'Inactive Days', align: 'right', render: (r: any) => r.inactiveDays ?? 'Never sold' },
            { key: 'firm', header: 'Firm' },
          ]}
        />
      )}
    </div>
  );
}
