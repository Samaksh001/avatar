import { searched } from '../../utils/downloadName';
import React, { useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { stockService } from '../../services';
import { warehouseRepo } from '../../data/repositories';
import { PageHeader, SearchBox } from '../../components/filters/Filters';
import { lastSyncLabel } from '../../utils/downloadName';
import { useAdvancedFilters, AdvancedFilterBuilder, AdvancedFiltersButton, FilterChips } from '../../components/filters/AdvancedFilters';
import { DataTable } from '../../components/tables/DataTable';
import { ChartCard, BarSeries } from '../../components/charts/Charts';
import { Loading, ErrorState } from '../../components/common/States';
import { inr, numFmt } from '../../utils/format';
import { DrilldownDrawer, type DrillRequest } from '../../components/drilldown/DrilldownDrawer';

const GROUPS = [
  { v: 'stockItem', l: 'Stock Item' }, { v: 'directStockGroup', l: 'Direct Stock Group' },
  { v: 'parentStockGroup', l: 'Parent Stock Group' }, { v: 'rootStockGroup', l: 'Root Stock Group' },
  { v: 'stockGroupPath', l: 'Stock Group Path' }, { v: 'stockCategory', l: 'Stock Category' }, { v: 'firm', l: 'Firm' },
];

export default function StockPage() {
  const { firm, godown, setGodown } = useApp();
  const [groupBy, setGroupBy] = useState('stockItem');
  const [search, setSearch] = useState('');
  const fc = useAdvancedFilters();

  const { data: godownData } = useAsync(
    () => firm === '__combined__' ? Promise.resolve({ rows: [] }) : warehouseRepo.godowns(firm),
    [firm],
  );
  const godowns: { name: string; stockKnown?: boolean }[] = godownData?.rows || [];
  const godownOptions = godowns.length > 1 ? godowns.filter((g) => g.stockKnown) : [];
  const godownScope = godownOptions.some((g) => g.name === godown) ? godown : '';

  const { data, loading, error, reload } = useAsync(
    () => stockService.summary(firm, groupBy, search, fc.filters, godownScope || undefined, null),
    [firm, groupBy, search, fc.filters, godownScope],
  );
  const [drill, setDrill] = useState<DrillRequest | null>(null);
  const groupLabel = GROUPS.find((g) => g.v === groupBy)?.l || groupBy;
  const noValue = !!data?.valuesHidden;

  return (
    <div className="space-y-4">
      <PageHeader title="Stock Report" subtitle={`${noValue ? 'Closing quantity from stock summary' : 'Closing quantity and value from stock summary'} · ${lastSyncLabel(data?.asOf)}`}
        right={<>
          <label className="flex items-center gap-2 text-sm"><span className="label">Group by</span>
            <select className="input" value={groupBy} onChange={(e) => setGroupBy(e.target.value)}>{GROUPS.map((g) => <option key={g.v} value={g.v}>{g.l}</option>)}</select>
          </label>
          {godowns.length > 1 && !godownOptions.length && <span className="text-xs text-[var(--text-3)]">Godown-wise stock is not in the books yet</span>}
          {godownOptions.length > 0 && (
            <select className="input text-sm" value={godownScope} onChange={(e) => setGodown(e.target.value)}
              title="Filter stock-on-hand to a single Tally godown/location">
              <option value="">All Godowns</option>
              {godownOptions.map((g) => <option key={g.name} value={g.name}>{g.name}</option>)}
            </select>
          )}
          <SearchBox value={search} onChange={setSearch} placeholder="Search item…" />
          <AdvancedFiltersButton ctrl={fc} />
        </>} />
      {fc.filters.length > 0 && <div className="card p-3"><FilterChips ctrl={fc} /></div>}
      <AdvancedFilterBuilder ctrl={fc} />

      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && !loading && data.total?.valueOnly && (
        <div className="card border-[var(--warn-line)] bg-[var(--warn-bg)] p-3 text-sm text-[var(--text-2)]">
          {data.total.valueOnly.items} {data.total.valueOnly.items === 1 ? 'line has' : 'lines have'} stock value but no quantity ({inr(data.total.valueOnly.value)} in all
          {data.total.valueOnly.names?.length ? `: ${data.total.valueOnly.names.map((n: any) => `${n.name} ${inr(n.value)}`).join(', ')}` : ''}).
          {' '}The value is in the books with no pieces behind it: it is counted in the total, as in Tally, and left out of the chart.
        </div>
      )}
      {data && !loading && (
        <div className="grid gap-4 lg:grid-cols-5">
          {!noValue && <div className="lg:col-span-2">
            <ChartCard title="Top by closing value" height={420}>
              <BarSeries horizontal data={(data.rows || []).filter((r: any) => !r.valueOnly).slice(0, 12).map((r: any) => ({ name: r.name, value: r.closingVal }))}
                onClick={(name) => setDrill({ title: `${groupLabel}: ${name}`, fact: 'all', inOut: true, dim: groupBy, value: name })} />
            </ChartCard>
          </div>}
          <div className={noValue ? 'lg:col-span-5' : 'lg:col-span-3'}>
            <DataTable
              exportFilter={searched(search)}
              exportName="stock-report"
              exportPeriod={lastSyncLabel(data.asOf)}
              compareLabel="Stock Report"
              rows={data.rows}
              key={noValue ? 'qty' : 'value'}
              initialSort={[{ id: noValue ? 'closingQty' : 'closingVal', desc: true }]}
              totalRow={{ name: 'TOTAL', ...(noValue ? {} : { closingVal: inr(data.total.closingVal) }), closingQty: numFmt(data.total.closingQty) }}
              onRowClick={noValue ? undefined : (r: any) => setDrill({ title: `${groupLabel}: ${r.name}`, fact: 'all', inOut: true, dim: groupBy, value: r.name })}
              columns={[
                { key: 'name', header: groupBy === 'stockItem' ? 'Item' : 'Group', render: (r: any) => (
                  <span>{r.name}{r.valueOnly
                    ? <span className="ml-2 rounded bg-[var(--warn-bg)] px-1.5 py-0.5 text-[11px] text-[var(--warn)]" title="Stock value in the books with no pieces behind it">value, no quantity</span>
                    : r.valueOnlyVal ? <span className="ml-2 text-[11px] text-[var(--text-4)]">includes {inr(r.valueOnlyVal)} with no quantity</span> : null}</span>
                ) },
                ...(godownScope ? [] : [
                  { key: 'inwardQty', header: 'Inward Qty', align: 'right' as const, render: (r: any) => numFmt(r.inwardQty) },
                  { key: 'outwardQty', header: 'Outward Qty', align: 'right' as const, render: (r: any) => numFmt(r.outwardQty) },
                ]),
                { key: 'closingQty', header: godownScope ? `Closing Qty (${godownScope})` : 'Closing Qty', align: 'right', render: (r: any) => numFmt(r.closingQty) },
                ...(noValue ? [] : [{ key: 'closingVal', header: 'Closing Value', align: 'right' as const, render: (r: any) => <span className="font-medium">{inr(r.closingVal)}</span> }]),
              ]}
            />
          </div>
        </div>
      )}
      <DrilldownDrawer request={drill} onClose={() => setDrill(null)} />
    </div>
  );
}
