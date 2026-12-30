import { ownOr } from '../../app/company';
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../../app/store';
import { shop360Href } from '../../components/tasks/AssignTaskModal';
import { useAsync } from '../../app/useAsync';
import { miRepo } from '../../data/repositories/marketIntelligenceRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { DataTable } from '../../components/tables/DataTable';
import { DrilldownDrawer, type DrillRequest } from '../../components/drilldown/DrilldownDrawer';
import { IconClose, IconArrow } from '../../components/ui/Icons';
import { inr, numFmt, ymdToShort } from '../../utils/format';
import { StatusBadge } from './MIComponents';
import type { MIDrilldownRetailerRow, MIDrilldownProductRow } from '../../types/marketIntelligence';

export function MarketDrilldownDrawer({ market, onClose }: { market: string | null; onClose: () => void }) {
  const { firm, range } = useApp();
  const [retailer, setRetailer] = useState<string | null>(null);
  const [voucherRequest, setVoucherRequest] = useState<DrillRequest | null>(null);

  React.useEffect(() => { setRetailer(null); setVoucherRequest(null); }, [market]);

  if (!market) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={onClose} />
      <div className="relative flex h-full w-full max-w-2xl flex-col bg-[var(--surface)] shadow-pop">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3">
          <div>
            <p className="label">Market Drilldown</p>
            <h3 className="font-semibold text-[var(--text)]">
              {market}{retailer ? ` › ${retailer}` : ''}
            </h3>
          </div>
          <div className="flex items-center gap-2">
            {retailer && <button className="btn-outline text-xs" onClick={() => setRetailer(null)}>← Back to Retailers</button>}
            <button className="btn-ghost" onClick={onClose}><IconClose /></button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-5">
          {!retailer
            ? <RetailerList firm={firm} range={range} market={market} onPick={setRetailer} />
            : <ProductList firm={firm} range={range} market={market} retailer={retailer}
                onPickProduct={(product) => setVoucherRequest({
                  title: `${retailer} — ${product}`,
                  fact: 'salesNet', dim: 'stockItem', value: product,
                  filters: [{ field: 'ledger', values: [retailer] }],
                })} />}
        </div>
      </div>
      <DrilldownDrawer request={voucherRequest} onClose={() => setVoucherRequest(null)} />
    </div>
  );
}

function RetailerList({ firm, range, market, onPick }: { firm: string; range: any; market: string; onPick: (r: string) => void }) {
  const { data, loading, error, reload } = useAsync(
    () => miRepo.drilldownRetailers({ firm, from: range?.from, to: range?.to, market }),
    [firm, range, market],
  );
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const rows: MIDrilldownRetailerRow[] = data?.rows || [];
  return (
    <>
      <p className="mb-3 text-sm text-[var(--text-3)]">{rows.length} retailer{rows.length === 1 ? '' : 's'} buying {ownOr('Avatar ')}in {market}</p>
      <DataTable<MIDrilldownRetailerRow>
        exportName={`market-${market}-retailers`}
        onRowClick={(r) => onPick(r.retailer)}
        columns={[
          { key: 'retailer', header: 'Retailer' },
          { key: 'sales', header: 'Sales', align: 'right', render: (r) => <span className="font-medium">{inr(r.sales)}</span> },
          { key: 'qty', header: 'Qty', align: 'right', render: (r) => numFmt(r.qty) },
          { key: 'voucherCount', header: 'Vouchers', align: 'right' },
          { key: 'lastSaleDate', header: 'Last Sale', render: (r) => ymdToShort(r.lastSaleDate) },
          ...(firm !== '__combined__' ? [{ key: 'shop360', header: '', sortable: false, csv: () => '', render: (r: MIDrilldownRetailerRow) => (
            <Link to={shop360Href(firm, r.retailer)} onClick={(e) => e.stopPropagation()} className="btn-outline whitespace-nowrap px-2 py-1 text-xs">Open shop</Link>
          ) }] : []),
          { key: 'open', header: '', width: 36, sortable: false, render: () => <IconArrow className="text-[var(--text-4)]" width={15} height={15} /> },
        ]}
        rows={rows}
      />
    </>
  );
}

function ProductList({ firm, range, market, retailer, onPickProduct }: { firm: string; range: any; market: string; retailer: string; onPickProduct: (p: string) => void }) {
  const { data, loading, error, reload } = useAsync(
    () => miRepo.drilldownProducts({ firm, from: range?.from, to: range?.to, market, retailer }),
    [firm, range, market, retailer],
  );
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const rows: MIDrilldownProductRow[] = data?.rows || [];
  return (
    <>
      <p className="mb-3 text-sm text-[var(--text-3)]">{rows.length} {ownOr('Avatar ')}product{rows.length === 1 ? '' : 's'} sold to {retailer}</p>
      <DataTable<MIDrilldownProductRow>
        exportName={`market-${market}-${retailer}-products`}
        onRowClick={(r) => onPickProduct(r.product)}
        columns={[
          { key: 'product', header: 'Product' },
          { key: 'statuses', header: 'Status', sortable: false, render: (r) => <div className="flex flex-wrap gap-1">{r.statuses.slice(0, 2).map((s) => <StatusBadge key={s} status={s} />)}</div> },
          { key: 'sales', header: 'Sales', align: 'right', render: (r) => <span className="font-medium">{inr(r.sales)}</span> },
          { key: 'qty', header: 'Qty', align: 'right', render: (r) => numFmt(r.qty) },
          { key: 'lastSaleDate', header: 'Last Sale', render: (r) => ymdToShort(r.lastSaleDate) },
          { key: 'open', header: '', width: 36, sortable: false, render: () => <IconArrow className="text-[var(--text-4)]" width={15} height={15} /> },
        ]}
        rows={rows}
      />
    </>
  );
}
