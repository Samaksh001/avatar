import { searched } from '../../utils/downloadName';
import React, { useMemo, useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { geoDistRepo } from '../../data/repositories/geoDistributionRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { DataTable } from '../../components/tables/DataTable';
import { DrilldownDrawer, type DrillRequest } from '../../components/drilldown/DrilldownDrawer';
import { SearchBox } from '../../components/filters/Filters';
import { GroupTreePicker } from '../../components/filters/GroupTreePicker';
import { IconClose } from '../../components/ui/Icons';
import { inr, numFmt, ymdToShort } from '../../utils/format';
import { StatusBadge } from '../geo-market/GeoComponents';
import { PushTag } from '../geo-market/MarketViews';
import { ALL_STATUSES } from '../product-intelligence/piConstants';
import type { ProductDistRow, ProductCityRow } from '../../types/geoDistribution';

export default function ProductDistributionTab() {
  const { firm, range } = useApp();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [ledgerGroups, setLedgerGroups] = useState<string[]>([]);
  const [openProduct, setOpenProduct] = useState<ProductDistRow | null>(null);
  const { data, loading, error, reload } = useAsync(
    () => geoDistRepo.productDistribution({ firm, from: range?.from, to: range?.to, status: status || undefined, ledgerGroups }),
    [firm, range, status, ledgerGroups],
  );

  const rows = useMemo(() => {
    const all = data?.rows || [];
    if (!search.trim()) return all;
    const q = search.toLowerCase();
    return all.filter((r) => r.product.toLowerCase().includes(q));
  }, [data, search]);

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <p className="text-sm text-[var(--text-3)]">{rows.length} Avatar product{rows.length === 1 ? '' : 's'} — click for city distribution</p>
          <select className="input text-sm" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            {ALL_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div className="w-64"><SearchBox value={search} onChange={setSearch} placeholder="Search product…" /></div>
      </div>
      <div className="w-full sm:max-w-sm">
        <GroupTreePicker field="ledgerGroupAny" label="Filter by Ledger Group (retailers)" selected={ledgerGroups} onChange={setLedgerGroups} />
      </div>
      <DataTable<ProductDistRow>
        exportFilter={searched(search)}
        exportName="product-distribution"
        compareLabel={`Geo Distribution — Products${ledgerGroups.length ? ` — ${ledgerGroups.join(', ')}` : ''}`}
        rowKey={(r) => r.product}
        onRowClick={(r) => setOpenProduct(r)}
        rows={rows}
        initialSort={[{ id: 'totalSales', desc: true }]}
        columns={[
          { key: 'product', header: 'Product', render: (r) => (
            <div><div className="font-medium max-w-[280px] break-words">{r.product}{r.isRolledUp && <span className="chip ml-1.5 bg-violet-100 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300 text-[10px] align-middle">{r.skuCount} SKUs</span>}</div>
            <div className="mt-0.5 flex flex-wrap gap-1">{r.statuses.slice(0, 2).map((s) => <StatusBadge key={s} status={s} />)}</div></div>
          ) },
          { key: 'citiesSoldIn', header: 'Cities', align: 'right' },
          { key: 'districtsSoldIn', header: 'Districts', align: 'right' },
          { key: 'retailersBuying', header: 'Retailers', align: 'right' },
          { key: 'totalSales', header: 'Sales', align: 'right', render: (r) => <span className="font-medium">{inr(r.totalSales)}</span> },
          { key: 'totalQuantity', header: 'Qty', align: 'right', render: (r) => numFmt(r.totalQuantity, 0) },
          { key: 'strongestCity', header: 'Strongest', render: (r) => <span className="text-xs text-emerald-700 dark:text-emerald-300">{r.strongestCity || '—'}</span> },
          { key: 'absentHighValueCities', header: 'Absent in (top cities)', sortable: false, render: (r) => (
            r.absentHighValueCities.length ? <span className="text-xs text-amber-600">{r.absentHighValueCities.slice(0, 3).join(', ')}</span> : <span className="text-[var(--text-4)]">—</span>
          ) },
          { key: 'pushAllowed', header: 'Push', render: (r) => <PushTag value={r.pushAllowed} /> },
        ]}
      />
      {openProduct && <ProductCityDrawer row={openProduct} onClose={() => setOpenProduct(null)} />}
    </div>
  );
}

function ProductCityDrawer({ row, onClose }: { row: ProductDistRow; onClose: () => void }) {
  const { product, isRolledUp, matchedStockGroup } = row;
  const { firm, range } = useApp();
  const [drill, setDrill] = useState<DrillRequest | null>(null);
  const { data, loading, error, reload } = useAsync(() => geoDistRepo.productCityDistribution({ firm, from: range?.from, to: range?.to, product }), [firm, range, product]);
  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={onClose} />
      <div className="relative flex h-full w-full max-w-2xl flex-col bg-[var(--surface)] shadow-pop">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3">
          <div><p className="label">Product Distribution by City</p><h3 className="font-semibold text-[var(--text)] max-w-[420px] break-words">{product}</h3></div>
          <button className="btn-ghost" onClick={onClose}><IconClose /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">
          {loading ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : (
            <DataTable<ProductCityRow>
              exportName={`product-cities-${product}`}
              compareLabel={`Geo Distribution — ${product} — Cities`}
              rowKey={(r) => r.city}
              onRowClick={(r) => setDrill(isRolledUp
                ? { title: `${product} — ${r.city}`, fact: 'salesNet', filters: [{ field: 'stockGroupAny', values: [matchedStockGroup || product] }] }
                : { title: `${product} — ${r.city}`, fact: 'salesNet', dim: 'stockItem', value: product, filters: [] })}
              rows={data?.rows || []}
              initialSort={[{ id: 'sales', desc: true }]}
              columns={[
                { key: 'city', header: 'City', render: (r) => <div><div className="font-medium">{r.city}</div><div className="text-[11px] text-[var(--text-4)]">{r.district}</div></div> },
                { key: 'retailersBuying', header: 'Retailers', align: 'right' },
                { key: 'sales', header: 'Sales', align: 'right', render: (r) => <span className="font-medium">{inr(r.sales)}</span> },
                { key: 'qty', header: 'Qty', align: 'right', render: (r) => numFmt(r.qty, 0) },
                { key: 'lastSaleDate', header: 'Last Sale', render: (r) => ymdToShort(r.lastSaleDate) },
              ]}
            />
          )}
        </div>
      </div>
      <DrilldownDrawer request={drill} onClose={() => setDrill(null)} />
    </div>
  );
}
