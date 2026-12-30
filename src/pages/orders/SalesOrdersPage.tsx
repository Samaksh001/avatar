import { searched } from '../../utils/downloadName';
import React, { useMemo, useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { orderService } from '../../services';
import { billsFor } from '../../data/repositories/dispatchShortageRepo';
import { PageHeader, SearchBox } from '../../components/filters/Filters';
import { DataTable } from '../../components/tables/DataTable';
import { Loading, ErrorState } from '../../components/common/States';
import { inr, ymdToShort } from '../../utils/format';
import { RecordSheet, type RecordRequest } from '../../components/records/RecordSheet';
import { narrationColumn } from '../../components/records/Narration';
import type { BillRow, BillDispatchStatus, TallyOrdersResponse, WaitingOrderRow } from '../../types/dispatchShortage';

type View = 'waiting' | 'billed' | 'vouchers';
const STATUS_WORD: Record<BillDispatchStatus, string> = { to_send: 'To send', sent: 'Sent', not_sent: 'Not sent' };
const STATUS_COLOR: Record<BillDispatchStatus, string> = { to_send: 'var(--warn)', sent: 'var(--ok)', not_sent: 'var(--bad)' };

export function DispatchState({ row }: { row: BillRow }) {
  return (
    <span className="whitespace-nowrap">
      <b style={{ color: STATUS_COLOR[row.status] }}>{STATUS_WORD[row.status]}</b>
      {row.assumed && <span style={{ color: 'var(--text-4)' }}> · not marked</span>}
      {row.status === 'not_sent' && row.reason && <span style={{ color: 'var(--text-3)' }}> · {row.reason}</span>}
    </span>
  );
}

export default function SalesOrdersPage() {
  const { firm, range, companies } = useApp();
  const [search, setSearch] = useState('');
  const [view, setView] = useState<View>('waiting');
  const [billFilter, setBillFilter] = useState<'all' | BillDispatchStatus>('all');
  const [record, setRecord] = useState<RecordRequest | null>(null);
  const firms = useMemo(() => (firm === '__combined__' ? companies.map((c) => c.key).filter((k) => k !== '__combined__') : [String(firm)]), [firm, companies]);

  const orders = useAsync<TallyOrdersResponse>(() => orderService.salesOrders(firm, range, search), [firm, range, search]);
  const bills = useAsync(() => billsFor(firms), [firms.join('|')]);

  const waiting = useMemo(() => [...(orders.data?.rows || [])].sort((a, b) => String(b.date).localeCompare(String(a.date))), [orders.data]);
  const vouchers = orders.data?.salesOrders || [];
  const q = search.trim().toLowerCase();
  const billRows = useMemo(() => (bills.data?.rows || [])
    .filter((r) => billFilter === 'all' || r.status === billFilter)
    .filter((r) => !q || r.party.toLowerCase().includes(q) || r.no.toLowerCase().includes(q)), [bills.data, billFilter, q]);
  const c = bills.data?.counts;
  const total = orders.data?.total;
  const upcoming = waiting.filter((r) => r.upcoming).length;

  const companyKeyFor = (name: string) => companies.find((co) => co.name === name || co.key === name)?.key || name;
  const openBill = (row: { firm: string; key: string; type: string; no: string }) =>
    setRecord({ kind: 'tallyBill', firm: firm === '__combined__' ? companyKeyFor(row.firm) : String(firm), billKey: row.key, label: `${row.type} ${row.no}`, onChanged: bills.reload });

  const tab = (key: View, label: string, value: React.ReactNode, sub: string) => (
    <button onClick={() => setView(key)} aria-pressed={view === key}
      className="min-w-0 p-4 text-left transition-colors hover:bg-[var(--surface-3)]"
      style={{ background: view === key ? 'var(--accent-soft)' : undefined, boxShadow: view === key ? 'inset 0 -2px 0 var(--accent)' : undefined }}>
      <div className="text-[length:var(--t-xs)]" style={{ color: 'var(--text-3)' }}>{label}</div>
      <div className="mt-1 truncate text-[length:var(--t-2xl)] font-semibold tabular-nums" style={{ fontFamily: 'var(--f-display)', color: 'var(--text)' }}>{value}</div>
      <div className="mt-0.5 break-words text-[length:var(--t-tiny)]" style={{ color: 'var(--text-4)' }}>{sub}</div>
    </button>
  );

  return (
    <div className="space-y-4">
      <PageHeader title="Tally Orders"
        subtitle={`${orders.data?.ownShopsOnly ? 'Your shops only. ' : ''}An order is an optional bill in Tally. When it is made a regular bill it goes to the dispatcher; if the dispatcher marks nothing, it counts as sent after its day.`}
        right={<SearchBox value={search} onChange={setSearch} placeholder="Search party or bill number…" />} />

      <div className="grid grid-cols-1 divide-y divide-[var(--border-soft)] overflow-hidden rounded-[var(--r-lg)] border sm:grid-cols-3 sm:divide-x sm:divide-y-0"
        style={{ borderColor: 'var(--border)', background: 'var(--surface)', boxShadow: 'var(--sh-1)' }}>
        {tab('waiting', 'Waiting in Tally', orders.loading ? '…' : orders.error ? '—' : (total?.count || 0).toLocaleString('en-IN'),
          orders.data ? `${inr(total?.amount || 0)} · last 10 days${upcoming ? ` · ${upcoming} dated ahead` : ''}` : 'optional bills')}
        {tab('billed', 'Billed, with dispatch', bills.loading ? '…' : bills.error ? '—' : (c ? c.toSend + c.notSent + c.sent : 0).toLocaleString('en-IN'),
          c ? `${c.toSend} to send today · ${c.notSent} not sent · ${c.sent} sent` : 'last 10 days')}
        {tab('vouchers', 'Sales Order vouchers', orders.loading ? '…' : vouchers.length.toLocaleString('en-IN'),
          orders.data ? `${inr(orders.data.salesOrderTotal?.amount || 0)} · top-bar dates` : 'top-bar dates')}
      </div>

      {view === 'waiting' && (orders.loading ? <Loading /> : orders.error ? <ErrorState error={orders.error} onRetry={orders.reload} /> : <>
        {Object.keys(orders.data?.byType || {}).length > 1 && (
          <div className="flex flex-wrap gap-2 text-[length:var(--t-xs)]">
            {Object.entries(orders.data!.byType).sort((a, b) => b[1].count - a[1].count).map(([type, t]) => (
              <span key={type} className="rounded-full px-2.5 py-1" style={{ background: 'var(--surface-3)', color: 'var(--text-2)' }}>{type} <b>{t.count}</b> · {inr(t.amount)}</span>
            ))}
          </div>
        )}
        <DataTable<WaitingOrderRow>
          onRowClick={openBill}
          exportFilter={searched(search)}
          exportName="tally-orders-waiting"
          compareLabel="Tally Orders"
          rows={waiting}
          totalRow={{ no: 'TOTAL', amount: inr(total?.amount || 0) } as any}
          columns={[
            { key: 'date', header: 'Bill date', width: 150, render: (r: WaitingOrderRow) => <span className="whitespace-nowrap">{ymdToShort(r.date)}{r.upcoming && <span className="ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold" style={{ background: 'var(--accent-soft)', color: 'var(--accent-text)' }}>ahead</span>}</span> },
            { key: 'type', header: 'Type', width: 180 },
            { key: 'no', header: 'Bill #', width: 110 },
            { key: 'party', header: 'Party' },
            { key: 'salesman', header: 'Salesman', width: 150 },
            { key: 'itemCount', header: 'Items', align: 'right', width: 70 },
            { key: 'amount', header: 'Value', align: 'right', render: (r: WaitingOrderRow) => <span className="font-medium">{inr(r.amount)}</span> },
            narrationColumn,
            ...(firm === '__combined__' ? [{ key: 'firm', header: 'Firm' }] : []),
          ] as any}
        />
      </>)}

      {view === 'billed' && (bills.loading ? <Loading /> : bills.error ? <ErrorState error={bills.error} onRetry={bills.reload} /> : <>
        <div className="flex flex-wrap gap-2">
          {([['all', 'All'], ['to_send', `To send · ${c?.toSend ?? 0}`], ['not_sent', `Not sent · ${c?.notSent ?? 0}`], ['sent', `Sent · ${c?.sent ?? 0}`]] as const).map(([key, label]) => (
            <button key={key} onClick={() => setBillFilter(key)} aria-pressed={billFilter === key}
              className="rounded-full border px-3 py-1 text-[length:var(--t-xs)] font-semibold"
              style={{ borderColor: billFilter === key ? 'var(--accent)' : 'var(--border)', background: billFilter === key ? 'var(--accent-soft)' : 'var(--surface)', color: billFilter === key ? 'var(--accent-text)' : 'var(--text-2)' }}>{label}</button>
          ))}
        </div>
        <DataTable<BillRow>
          onRowClick={openBill}
          exportFilter={searched(search)}
          exportName="tally-bills-dispatch"
          compareLabel="Billed, with dispatch"
          rows={billRows}
          columns={[
            { key: 'date', header: 'Bill date', width: 110, render: (r: BillRow) => ymdToShort(r.date) },
            { key: 'no', header: 'Bill #', width: 110 },
            { key: 'party', header: 'Party' },
            { key: 'salesman', header: 'Salesman', width: 150 },
            { key: 'amount', header: 'Value', align: 'right', width: 120, render: (r: BillRow) => <span className="font-medium">{inr(r.amount)}</span> },
            narrationColumn,
            { key: 'status', header: 'Dispatch', render: (r: BillRow) => <DispatchState row={r} /> },
            { key: 'vehicleNumber', header: 'Vehicle', width: 130 },
            ...(firm === '__combined__' ? [{ key: 'firm', header: 'Firm' }] : []),
          ] as any}
        />
      </>)}

      {view === 'vouchers' && (orders.loading ? <Loading /> : orders.error ? <ErrorState error={orders.error} onRetry={orders.reload} /> : (
        <DataTable
          onRowClick={(row: any) => setRecord({ kind: 'order', firm: row.firm || String(firm), orderNumber: row.no, label: `Sales order ${row.no} · ${ymdToShort(row.date)}`, party: row.party, date: row.date, orderKey: row.key || undefined })}
          exportFilter={searched(search)}
          exportName="tally-sales-order-vouchers"
          compareLabel="Sales Order vouchers"
          rows={vouchers}
          columns={[
            { key: 'date', header: 'Order date', render: (r: any) => ymdToShort(r.date), width: 120 },
            { key: 'no', header: 'Order #', width: 120 },
            { key: 'party', header: 'Party' },
            { key: 'itemCount', header: 'Items', align: 'right', width: 90 },
            { key: 'amount', header: 'Order value', align: 'right', render: (r: any) => <span className="font-medium">{inr(r.amount)}</span> },
            { key: 'firm', header: 'Firm' },
          ]}
        />
      ))}
      <RecordSheet request={record} onClose={() => setRecord(null)} />
    </div>
  );
}
