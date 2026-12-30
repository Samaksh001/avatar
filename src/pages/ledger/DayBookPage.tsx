import { searched } from '../../utils/downloadName';
import { BillDetails } from '../../components/records/BillDetails';
import React, { useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { useDebouncedValue } from '../../app/useDebouncedValue';
import { ledgerService, reportService } from '../../services';
import { PageHeader, SearchBox } from '../../components/filters/Filters';
import { DataTable } from '../../components/tables/DataTable';
import { Loading, ErrorState } from '../../components/common/States';
import { inrExact, ymdToShort } from '../../utils/format';
import { KindTotals } from '../../components/report/KindTotals';
import { IconArrow } from '../../components/ui/Icons';
import { narrationColumn } from '../../components/records/Narration';

export default function DayBookPage() {
  const { firm, range } = useApp();
  const [search, setSearch] = useState('');
  const [vtype, setVtype] = useState('');
  const [picked, setPicked] = useState<{ firm: string; id: number } | null>(null);
  const asked = useDebouncedValue(search); 
  const { data, loading, error, reload } = useAsync(() => ledgerService.daybook(firm, range, vtype, asked), [firm, range, vtype, asked]);

  const types = useAsync(() => ledgerService.voucherTypes(firm), [firm]);
  const typeRows = types.data?.rows || [];
  React.useEffect(() => { setVtype(''); }, [firm]);

  return (
    <div className="space-y-4">
      <PageHeader title="Day Book" subtitle="All vouchers by date, newest first"
        right={<>
          <select className="input" value={vtype} onChange={(e) => setVtype(e.target.value)} aria-label="Voucher type">
            <option value="">All voucher types</option>
            {typeRows.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <SearchBox value={search} onChange={setSearch} placeholder="Search party / number / narration…" />
        </>} />

      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && !loading && (
        <>
          <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
            <div><p className="label">Vouchers</p><p className="text-lg font-bold">{(data.total.count || 0).toLocaleString('en-IN')}</p></div>
            <KindTotals rows={data.byKind} />
          </div>
          <DataTable
            exportFilter={searched(search)}
            exportName="daybook"
            exportTitle="Day Book"
            compareLabel="Day Book Vouchers"
            rows={data.rows}
            onRowClick={(r: any) => setPicked({ firm: r.firm, id: r.voucherId })}
            columns={[
              { key: 'date', header: 'Date', render: (r: any) => ymdToShort(r.date), width: 100 },
              { key: 'voucherType', header: 'Voucher Type' },
              { key: 'cls', header: 'Class', width: 110 },
              { key: 'voucherNo', header: 'Number', width: 110 },
              { key: 'party', header: 'Party Ledger' },
              narrationColumn,
              { key: 'amount', header: 'Amount', align: 'right', render: (r: any) => <span className="whitespace-nowrap font-medium">{inrExact(r.amount)}</span> },
              { key: 'firm', header: 'Firm' },
              { key: 'd', header: '', width: 34, sortable: false, render: () => <IconArrow className="text-[var(--text-4)]" width={15} height={15} /> },
            ]}
          />
        </>
      )}
      {picked && <VoucherModal firm={picked.firm} id={picked.id} onClose={() => setPicked(null)} />}
    </div>
  );
}

function VoucherModal({ firm, id, onClose }: { firm: string; id: number; onClose: () => void }) {
  const { data, loading } = useAsync(() => reportService.voucherDetail(firm, id), [firm, id]);
  return (
    <div className="fixed inset-0 z-50 flex justify-end" onClick={onClose}>
      <div className="absolute inset-0 bg-black/30" />
      <div className="relative h-full w-full max-w-xl overflow-y-auto bg-[var(--surface)] p-5 shadow-pop" onClick={(e) => e.stopPropagation()}>
        {loading || !data ? <Loading /> : (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold">{data.voucher.type} · {data.voucher.no}</h3>
              <button className="btn-ghost" onClick={onClose}>✕</button>
            </div>
            <div className="card p-3 text-sm"><b>{data.voucher.party}</b> · {ymdToShort(data.voucher.date)} · {inrExact(data.voucher.mag)}<br /><span className="text-[var(--text-4)]">{data.voucher.narration}</span></div>
            {data.bill ? <BillDetails detail={data} /> : null}
            {!data.bill && data.items.length > 0 && <DataTable exportName={`${data.voucher.type} ${data.voucher.no} items`} columns={[{ key: 'name', header: 'Item' }, { key: 'qty', header: 'Qty', align: 'right' }, { key: 'amount', header: 'Amount', align: 'right', render: (r: any) => inrExact(r.amount) }]} rows={data.items} />}
            <DataTable exportName={`${data.voucher.type} ${data.voucher.no} entries`} columns={[{ key: 'ledger', header: 'Ledger Entry' }, { key: 'type', header: 'Dr/Cr', align: 'center' }, { key: 'amount', header: 'Amount', align: 'right', render: (r: any) => inrExact(Math.abs(r.amount)) }]} rows={data.ledgerEntries} />
          </div>
        )}
      </div>
    </div>
  );
}
