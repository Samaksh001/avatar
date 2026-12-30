import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { accountsRepo, type GstAmounts, type GstBill, type GstParty, type GstRateRow, type GstSummaryReply, type HsnRow } from '../../data/repositories/accountsRepo';
import { PageHeader } from '../../components/filters/Filters';
import { DataTable } from '../../components/tables/DataTable';
import { Loading, ErrorState, EmptyState } from '../../components/common/States';
import { ymdToShort } from '../../utils/format';
import { AllFirms, BookPicker, Note, Stat, Tabs, monthLabel, periodText, rs, useBook } from './accountsCommon';
import { narrationColumn } from '../../components/records/Narration';

type Tab = 'summary' | 'months' | 'hsn' | 'parties' | 'bills';
const TABS: Tab[] = ['summary', 'months', 'hsn', 'parties', 'bills'];
type Side = 'out' | 'in';

const taxCols = <T extends { taxable: number; cgst: number; sgst: number; igst: number; cess: number; tax: number }>() => [
  { key: 'taxable', header: 'Taxable value', align: 'right' as const, render: (r: T) => rs(r.taxable) },
  { key: 'cgst', header: 'CGST', align: 'right' as const, render: (r: T) => rs(r.cgst) },
  { key: 'sgst', header: 'SGST', align: 'right' as const, render: (r: T) => rs(r.sgst) },
  { key: 'igst', header: 'IGST', align: 'right' as const, render: (r: T) => rs(r.igst) },
  { key: 'cess', header: 'Cess', align: 'right' as const, render: (r: T) => rs(r.cess) },
  { key: 'tax', header: 'Total tax', align: 'right' as const, render: (r: T) => <b>{rs(r.tax)}</b> },
];
const totalOf = (label: string, t: GstAmounts, key = 'label') => ({ [key]: label, taxable: rs(t.taxable), cgst: rs(t.cgst), sgst: rs(t.sgst), igst: rs(t.igst), cess: rs(t.cess), tax: rs(t.tax), value: rs(t.value) });

function SideToggle({ value, onChange }: { value: Side; onChange: (s: Side) => void }) {
  return (
    <div className="flex gap-1">
      {(['out', 'in'] as Side[]).map((s) => (
        <button key={s} type="button" className={value === s ? 'btn-primary text-xs' : 'btn-outline text-xs'} onClick={() => onChange(s)}>
          {s === 'out' ? 'Sales side (output GST)' : 'Purchase side (input GST)'}
        </button>
      ))}
    </div>
  );
}

export default function GstPage() {
  const { firm, range } = useApp();
  const [book, setBook] = useBook(firm);
  const [query, setQuery] = useSearchParams();
  const tab = TABS.find((t) => t === query.get('tab')) || 'summary';
  const setTab = (t: Tab) => setQuery((q) => { const n = new URLSearchParams(q); if (t === 'summary') n.delete('tab'); else n.set('tab', t); return n; }, { replace: true });
  const [party, setParty] = useState('');
  const summary = useAsync(() => accountsRepo.gst(firm, book, range), [firm, book, range]);
  const data = summary.data;
  const openParty = (name: string) => { setParty(name); setTab('bills'); };

  return (
    <div className="space-y-4">
      <PageHeader title="GST" subtitle="Output and input GST from the Tally vouchers, by rate, month, HSN and party. Read only; a check before filing."
        right={<BookPicker books={data?.books} value={book || data?.key || ''} onChange={setBook} />} />
      <Tabs<Tab> value={tab} onChange={setTab} options={[
        { id: 'summary', label: 'Summary' },
        { id: 'months', label: 'By month' },
        { id: 'hsn', label: 'HSN summary' },
        { id: 'parties', label: 'Parties (GSTR-1 check)' },
        { id: 'bills', label: 'Bill by bill' },
      ]} />
      {summary.loading && <Loading />}
      {summary.error && <ErrorState error={summary.error} onRetry={summary.reload} />}
      {data && !summary.loading && tab === 'summary' && <SummaryTab d={data} onOpen={setBook} />}
      {data && !summary.loading && tab === 'months' && <MonthsTab d={data} />}
      {data && tab === 'hsn' && <HsnTab firm={firm} book={book || data.key} />}
      {data && tab === 'parties' && <PartiesTab firm={firm} book={book || data.key} onParty={openParty} />}
      {data && tab === 'bills' && <BillsTab firm={firm} book={book || data.key} party={party} onClearParty={() => setParty('')} />}
    </div>
  );
}

function SummaryTab({ d, onOpen }: { d: GstSummaryReply; onOpen: (book: string) => void }) {
  const net = d.net;
  const netText = (n: number) => (Math.abs(n) < 0.005 ? '—' : n > 0 ? `${rs(n)} to pay` : `${rs(-n)} credit left`);
  return (
    <div className="space-y-4">
      <AllFirms rows={d.all?.companies} open={d.key} onOpen={onOpen} name="GST of each company" period={periodText(d.period)}
        columns={[
          { key: 'outTaxable', header: 'Sales taxable', align: 'right', render: (r) => rs(r.outTaxable) },
          { key: 'output', header: 'Output GST', align: 'right', render: (r) => rs(r.output) },
          { key: 'input', header: 'Input GST', align: 'right', render: (r) => rs(r.input) },
          { key: 'net', header: 'Net GST', align: 'right', render: (r) => <b>{netText(r.net)}</b> },
        ]}
        note="Each company files its own GST return, so the companies are not added together." />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Period" value={periodText(d.period)} sub={`Book ${d.firm}`} />
        <Stat label="Output GST (sales side)" value={rs(d.output.tax)} sub={`on ${rs(d.output.taxable)} taxable`} />
        <Stat label="Input GST (purchase side)" value={rs(d.input.tax)} sub={`on ${rs(d.input.taxable)} taxable`} />
        <Stat label="Net GST" value={netText(net.tax)} tone={net.tax > 0 ? 'bad' : 'good'} sub="output less input, before set-off rules" />
      </div>
      <DataTable
        exportName="GST summary"
        exportFirm={d.firm} exportPeriod={periodText(d.period)}
        rows={[
          ...d.rows,
          { kind: 'net', label: 'Net (output less input)', side: 'out' as const, count: 0, taxable: 0, value: 0, ...net },
        ]}
        rowKey={(r) => r.kind}
        columns={[
          { key: 'label', header: 'Vouchers', render: (r) => <span className={r.kind === 'net' ? 'font-semibold' : ''}>{r.label}</span> },
          { key: 'side', header: 'Side', width: 90, render: (r) => (r.kind === 'net' ? '' : r.side === 'out' ? 'Output' : 'Input'), csv: (r) => (r.kind === 'net' ? '' : r.side === 'out' ? 'Output' : 'Input') },
          { key: 'count', header: 'Count', align: 'right', width: 80, render: (r) => (r.kind === 'net' ? '' : r.count.toLocaleString('en-IN')) },
          ...taxCols<GstAmounts & { kind: string }>().map((c) => (c.key === 'taxable' ? { ...c, render: (r: GstAmounts & { kind: string }) => (r.kind === 'net' ? '' : rs(r.taxable)) } : c)),
          { key: 'value', header: 'Bill value', align: 'right', render: (r) => (r.kind === 'net' ? '' : rs(r.value)) },
        ]}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <RateTable title="Output GST by rate" rows={d.byRate.out} name="GST output by rate" firm={d.firm} period={periodText(d.period)} />
        <RateTable title="Input GST by rate" rows={d.byRate.in} name="GST input by rate" firm={d.firm} period={periodText(d.period)} />
      </div>
      <Note>
        Credit notes and debit notes come out minus on their side. Net is output GST less input GST, head by head (CGST, SGST, IGST),
        before the portal's set-off order and before any balance already in the GST cash or credit ledger.
        {d.notClear > 0 && <> {d.notClear.toLocaleString('en-IN')} bill line(s) are under "Rate not clear": the rate could not be read from the sales or purchase ledger name and the tax charged.</>}
        {d.setoffs > 0 && <> {d.setoffs.toLocaleString('en-IN')} set-off journal line(s) (output tax against input tax) are in the "other vouchers" rows.</>}
        {d.interFirm.count > 0 && <> Bills to your own other firms are in, as in Tally: {d.interFirm.count.toLocaleString('en-IN')} bill(s), {rs(d.interFirm.tax)} GST.</>}
      </Note>
    </div>
  );
}

function RateTable({ title, rows, name, firm, period }: { title: string; rows: GstRateRow[]; name: string; firm: string; period: string }) {
  const total = rows.reduce((a, r) => ({ taxable: a.taxable + r.taxable, cgst: a.cgst + r.cgst, sgst: a.sgst + r.sgst, igst: a.igst + r.igst, cess: a.cess + r.cess, tax: a.tax + r.tax }), { taxable: 0, cgst: 0, sgst: 0, igst: 0, cess: 0, tax: 0 });
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      {!rows.length ? <EmptyState title="Nothing" message="No bills on this side in the period." /> : (
        <DataTable<GstRateRow>
          exportName={name}
          exportFirm={firm} exportPeriod={period}
          rows={rows}
          rowKey={(r) => r.label}
          columns={[{ key: 'label', header: 'Rate' }, ...taxCols<GstRateRow>().filter((c) => c.key !== 'cess' || total.cess)]}
          totalRow={{ label: 'Total', taxable: rs(total.taxable), cgst: rs(total.cgst), sgst: rs(total.sgst), igst: rs(total.igst), cess: rs(total.cess), tax: rs(total.tax) }}
        />
      )}
    </div>
  );
}

function MonthsTab({ d }: { d: GstSummaryReply }) {
  if (!d.months.length) return <EmptyState title="No GST in this period" message="No vouchers with GST in the chosen period." />;
  const sum = (k: keyof (typeof d.months)[number]) => d.months.reduce((a, m) => a + (Number(m[k]) || 0), 0);
  return (
    <DataTable
      exportName="GST by month"
      exportFirm={d.firm} exportPeriod={periodText(d.period)}
      rows={d.months}
      rowKey={(r) => r.month}
      columns={[
        { key: 'month', header: 'Month', render: (r) => monthLabel(r.month), csv: (r) => monthLabel(r.month) },
        { key: 'outTaxable', header: 'Sales taxable', align: 'right', render: (r) => rs(r.outTaxable) },
        { key: 'outCgst', header: 'Output CGST', align: 'right', render: (r) => rs(r.outCgst) },
        { key: 'outSgst', header: 'Output SGST', align: 'right', render: (r) => rs(r.outSgst) },
        { key: 'outIgst', header: 'Output IGST', align: 'right', render: (r) => rs(r.outIgst) },
        { key: 'outTax', header: 'Output GST', align: 'right', render: (r) => <b>{rs(r.outTax)}</b> },
        { key: 'inTaxable', header: 'Purchase taxable', align: 'right', render: (r) => rs(r.inTaxable) },
        { key: 'inCgst', header: 'Input CGST', align: 'right', render: (r) => rs(r.inCgst) },
        { key: 'inSgst', header: 'Input SGST', align: 'right', render: (r) => rs(r.inSgst) },
        { key: 'inIgst', header: 'Input IGST', align: 'right', render: (r) => rs(r.inIgst) },
        { key: 'inTax', header: 'Input GST', align: 'right', render: (r) => <b>{rs(r.inTax)}</b> },
        { key: 'net', header: 'Net (output less input)', align: 'right', render: (r) => <b>{rs(r.net)}</b> },
      ]}
      totalRow={{
        month: 'Total', outTaxable: rs(sum('outTaxable')), outCgst: rs(sum('outCgst')), outSgst: rs(sum('outSgst')), outIgst: rs(sum('outIgst')), outTax: rs(sum('outTax')),
        inTaxable: rs(sum('inTaxable')), inCgst: rs(sum('inCgst')), inSgst: rs(sum('inSgst')), inIgst: rs(sum('inIgst')), inTax: rs(sum('inTax')), net: rs(sum('net')),
      }}
    />
  );
}

const SOURCE: Record<HsnRow['source'], string> = { master: 'Item master', bills: 'Bill line', none: 'Not found' };

function HsnTab({ firm, book }: { firm: string; book: string }) {
  const { range } = useApp();
  const [side, setSide] = useState<Side>('out');
  const { data, loading, error, reload, stale } = useAsync(() => accountsRepo.gstHsn(firm, book, range, side), [firm, book, range, side]);
  const reading = !!data?.hsnReading && !stale;
  useEffect(() => {
    if (!reading || loading || error) return;
    const t = setTimeout(reload, 4000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, reading, loading, error]);
  const show = data && !stale ? data : null;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SideToggle value={side} onChange={setSide} />
        {show && show.hsnStillToRead > 0 && (reading
          ? <span className="text-xs text-[var(--text-3)]">Reading {show.hsnStillToRead.toLocaleString('en-IN')} more HSN codes from the bills…</span>
          : <button type="button" className="btn-outline text-xs" onClick={reload}>Read {show.hsnStillToRead.toLocaleString('en-IN')} more HSN codes</button>)}
      </div>
      {loading && !show && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && show && (
        <>
          <Note>
            HSN comes from the item master where Tally keeps it there, otherwise from Tally's own copy of a bill line (items that take the HSN from their stock group).
            {' '}{rs(data.withHsnTaxable)} of {rs(data.total.taxable)} taxable value has an HSN.
            {data.hsnStillToRead > 0 && <> {data.hsnStillToRead.toLocaleString('en-IN')} items are still to be read, so wait before you download it.</>}
            {' '}Item values are spread over each bill's taxable value, so a bill-level discount is shared across its items.
          </Note>
          <DataTable<HsnRow>
            exportName={`GST HSN summary, ${side === 'out' ? 'sales' : 'purchases'}`}
            exportFirm={data.firm} exportPeriod={periodText(data.period)}
            rows={data.rows}
            rowKey={(r) => `${r.hsn}|${r.description}`}
            columns={[
              { key: 'hsn', header: 'HSN', width: 100, render: (r) => r.hsn || '—' },
              { key: 'description', header: 'Description' },
              { key: 'source', header: 'HSN from', width: 110, render: (r) => SOURCE[r.source] || r.source, csv: (r) => SOURCE[r.source] || r.source },
              { key: 'quantity', header: 'Quantity' },
              { key: 'rate', header: 'Rate', width: 80 },
              { key: 'items', header: 'Items', align: 'right', width: 70 },
              { key: 'bills', header: 'Bills', align: 'right', width: 70 },
              ...taxCols<HsnRow>(),
              { key: 'value', header: 'Total value', align: 'right', render: (r) => rs(r.value) },
            ]}
            totalRow={totalOf('Total', data.total, 'hsn')}
          />
        </>
      )}
    </div>
  );
}

function PartiesTab({ firm, book, onParty }: { firm: string; book: string; onParty: (name: string) => void }) {
  const { range } = useApp();
  const [onlyProblems, setOnlyProblems] = useState(false);
  const { data, loading, error, reload } = useAsync(() => accountsRepo.gstParties(firm, book, range), [firm, book, range]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const b2b = onlyProblems ? data.b2b.filter((r) => r.checks.some((c) => c !== 'Bill to our other firm')) : data.b2b;
  const cols = [
    { key: 'party', header: 'Party', render: (r: GstParty) => <span className="text-[var(--accent-text)]">{r.party}</span> },
    { key: 'gstin', header: 'GSTIN', render: (r: GstParty) => r.gstin || '—' },
    { key: 'stateCode', header: 'State code', width: 80 },
    { key: 'bills', header: 'Bills', align: 'right' as const, width: 70 },
    { key: 'notes', header: 'Credit notes', align: 'right' as const, width: 90 },
    ...taxCols<GstParty>(),
    { key: 'value', header: 'Bill value', align: 'right' as const, render: (r: GstParty) => rs(r.value) },
    { key: 'checks', header: 'Check', render: (r: GstParty) => (r.checks.length ? <span className={r.checks.some((c) => c !== 'Bill to our other firm') ? 'text-[var(--danger,#b91c1c)]' : 'text-[var(--text-3)]'}>{r.checks.join('; ')}</span> : 'OK'), csv: (r: GstParty) => r.checks.join('; ') || 'OK' },
  ];
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="B2B (with GSTIN)" value={rs(data.totals.b2b.taxable)} sub={`${data.b2b.length.toLocaleString('en-IN')} parties, ${rs(data.totals.b2b.tax)} GST`} />
        <Stat label="B2C (no GSTIN)" value={rs(data.totals.b2c.taxable)} sub={`${data.b2c.length.toLocaleString('en-IN')} parties, ${rs(data.totals.b2c.tax)} GST`} />
        <Stat label="Parties to check" value={data.problems.toLocaleString('en-IN')} tone={data.problems ? 'bad' : 'good'} sub="GSTIN or state does not fit the tax charged" />
        <Stat label="Our state code" value={data.homeStateCode || 'Not clear'} sub="most common on CGST + SGST bills" />
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} /> Only parties to check</label>
      <h3 className="text-sm font-semibold">B2B: sales and credit notes to parties with a GSTIN</h3>
      <DataTable<GstParty> exportName="GST parties with GSTIN (B2B)" exportFirm={data.firm} exportPeriod={periodText(data.period)} rows={b2b} rowKey={(r) => r.party} onRowClick={(r) => onParty(r.party)} columns={cols}
        totalRow={totalOf('Total', data.totals.b2b, 'party')} />
      <h3 className="text-sm font-semibold">B2C: parties with no GSTIN in Tally</h3>
      <DataTable<GstParty> exportName="GST parties without GSTIN (B2C)" exportFirm={data.firm} exportPeriod={periodText(data.period)} rows={data.b2c} rowKey={(r) => r.party} onRowClick={(r) => onParty(r.party)} columns={cols.filter((c) => c.key !== 'gstin' && c.key !== 'stateCode')}
        totalRow={totalOf('Total', data.totals.b2c, 'party')} />
      <Note>GSTIN and state come from the party's ledger in Tally. Click a party to see its bills. Bills to your own other firms are listed, as in Tally, and marked.</Note>
    </div>
  );
}

function BillsTab({ firm, book, party, onClearParty }: { firm: string; book: string; party: string; onClearParty: () => void }) {
  const { range } = useApp();
  const [side, setSide] = useState<Side>('out');
  const { data, loading, error, reload } = useAsync(() => accountsRepo.gstBills(firm, book, range, side, party), [firm, book, range, side, party]);
  const t = (data?.rows || []).reduce((a, r) => ({ taxable: a.taxable + r.taxable, cgst: a.cgst + r.cgst, sgst: a.sgst + r.sgst, igst: a.igst + r.igst, cess: a.cess + r.cess, tax: a.tax + r.tax, value: a.value + r.value }), { taxable: 0, cgst: 0, sgst: 0, igst: 0, cess: 0, tax: 0, value: 0 });
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <SideToggle value={side} onChange={setSide} />
        {party && <span className="text-sm">Party: <b>{party}</b> <button type="button" className="btn-outline ml-1 text-xs" onClick={onClearParty}>Show all parties</button></span>}
      </div>
      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && !loading && (
        <DataTable<GstBill>
          exportName={`GST bills, ${side === 'out' ? 'sales' : 'purchases'}`}
          exportFirm={data.firm} exportPeriod={periodText(data.period)}
          rows={data.rows}
          rowKey={(r, i) => `${r.voucherId}-${r.kind}-${i}`}
          columns={[
            { key: 'date', header: 'Date', width: 100, render: (r) => ymdToShort(r.date) },
            { key: 'voucherNo', header: 'Number' },
            { key: 'voucherType', header: 'Voucher type' },
            { key: 'kind', header: 'Kind' },
            { key: 'party', header: 'Party' },
            narrationColumn,
            { key: 'gstin', header: 'GSTIN', render: (r) => r.gstin || '—' },
            { key: 'rate', header: 'Rate', width: 80 },
            ...taxCols<GstBill>(),
            { key: 'value', header: 'Bill value', align: 'right', render: (r) => rs(r.value) },
          ]}
          totalRow={{ date: 'Total', ...Object.fromEntries(Object.entries(t).map(([k, v]) => [k, rs(v)])) }}
        />
      )}
    </div>
  );
}
