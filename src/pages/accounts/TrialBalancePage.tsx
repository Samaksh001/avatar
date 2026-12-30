import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { accountsRepo, type TbGroup, type TbLedger } from '../../data/repositories/accountsRepo';
import { PageHeader } from '../../components/filters/Filters';
import { DataTable } from '../../components/tables/DataTable';
import { Loading, ErrorState, EmptyState } from '../../components/common/States';
import { ymdToShort } from '../../utils/format';
import { AllFirms, BookPicker, Note, OutsideBookNote, Stat, drcr, periodText, rs, useBook } from './accountsCommon';
import { narrationColumn } from '../../components/records/Narration';

/** In files the opening balance is two plain columns, like the closing one. A minus amount is a debit in the books. */
const openingFile = <T extends { opening: number }>() => [
  { key: 'openingDr', header: 'Opening Dr', align: 'right' as const, exportOnly: true, csv: (r: T) => (r.opening < 0 ? -r.opening : 0) },
  { key: 'openingCr', header: 'Opening Cr', align: 'right' as const, exportOnly: true, csv: (r: T) => (r.opening > 0 ? r.opening : 0) },
];

type Row = TbGroup & { note?: string; line?: boolean };

export default function TrialBalancePage() {
  const { firm, range } = useApp();
  const navigate = useNavigate();
  const [book, setBook] = useBook(firm);
  const { data, loading, error, reload } = useAsync(() => accountsRepo.trialBalance(firm, book, range), [firm, book, range]);
  const openLedger = (name: string) => navigate(`/ledger?ledger=${encodeURIComponent(name)}`);

  const rows: Row[] = data ? [
    ...data.groups,
    ...data.lines.map((l) => ({ ...l, opening: 0, debit: 0, credit: 0, count: 0, tally: null, ledgers: [], line: true })),
  ] : [];

  const hasTally = rows.some((r) => r.tally !== null && r.tally !== undefined);

  return (
    <div className="space-y-4">
      <PageHeader title="Trial Balance" subtitle="From the Tally books, read only. Groups as in Tally; open a group to see its ledgers, click a ledger for its statement."
        right={<BookPicker books={data?.books} value={book || data?.key || ''} onChange={setBook} />} />
      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && !loading && (
        <>
          <AllFirms rows={data.all?.companies} open={data.key} onOpen={setBook} name="Trial balance of each company" period={periodText(data.period)}
            columns={[
              { key: 'dr', header: 'Total debit balances', align: 'right', render: (r) => rs(r.dr) },
              { key: 'cr', header: 'Total credit balances', align: 'right', render: (r) => rs(r.cr) },
              { key: 'balanced', header: 'Do they match?', render: (r) => (r.balanced ? 'Yes' : 'No'), csv: (r) => (r.balanced ? 'Yes' : 'No') },
              { key: 'stockClosing', header: 'Stock at the last sync', align: 'right', render: (r) => rs(r.stockClosing) },
            ]}
            note="Each company balances on its own in Tally, so the companies are not added together." />
          <OutsideBookNote period={data.period} bookFrom={data.bookFrom} bookTo={data.bookTo} />
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Period" value={periodText(data.period)} sub={`Book ${data.firm}`} />
            <Stat label="Total debit balances" value={rs(data.totals.dr)} />
            <Stat label="Total credit balances" value={rs(data.totals.cr)} />
            <Stat label="Debits = credits?" value={data.balanced ? 'Yes, they match' : `No, off by ${rs(Math.abs(data.totals.dr - data.totals.cr))}`} tone={data.balanced ? 'good' : 'bad'} />
          </div>
          {!rows.length ? <EmptyState title="No balances" message="This book has no ledger balances for the period." /> : (
            <DataTable<Row>
              exportName={`trial-balance-${data.firm}`}
              exportFirm={data.firm} exportPeriod={periodText(data.period)}
              rows={rows}
              rowKey={(r) => r.group}
              renderExpansion={(r) => (r.line
                ? <p className="p-3 text-xs text-[var(--text-3)]">{r.note}</p>
                : <LedgerTable group={r.group} ledgers={r.ledgers} onOpen={openLedger} asOf={data.tally.asOf} firm={data.firm} period={periodText(data.period)} />)}
              columns={[
                { key: 'group', header: 'Group', render: (r) => <span className={r.line ? 'italic' : 'font-medium'}>{r.group}</span> },
                { key: 'count', header: 'Ledgers', align: 'right', width: 80, render: (r) => (r.line ? '' : r.count) },
                { key: 'opening', header: 'Opening', align: 'right', render: (r) => (r.line ? '' : drcr(r.opening)), csv: (r) => r.opening, screenOnly: true },
                ...openingFile<Row>(),
                { key: 'debit', header: 'Debit in period', align: 'right', render: (r) => (r.line ? '' : rs(r.debit)) },
                { key: 'credit', header: 'Credit in period', align: 'right', render: (r) => (r.line ? '' : rs(r.credit)) },
                { key: 'dr', header: 'Closing Dr', align: 'right', render: (r) => rs(r.dr) },
                { key: 'cr', header: 'Closing Cr', align: 'right', render: (r) => rs(r.cr) },
                ...(hasTally ? [{ key: 'tally', header: data.tally.asOf ? `Tally at ${ymdToShort(data.tally.asOf)}` : 'Tally', align: 'right' as const, render: (r: Row) => drcr(r.tally), csv: (r: Row) => (typeof r.tally === 'number' ? drcr(r.tally) : '') }] : []),
              ]}
              totalRow={{ group: 'Total', debit: rs(data.totals.debit), credit: rs(data.totals.credit), dr: rs(data.totals.dr), cr: rs(data.totals.cr) }}
            />
          )}
          <Note>
            Closing stock is not a ledger, so it is not in the rows above. Stock at the book's start: <b>{rs(data.stock.opening)}</b>; at the last sync: <b>{rs(data.stock.closing)}</b> (Tally's stock summary).
            {' '}"Difference in opening balances" is the gap Tally itself shows when the ledger openings do not add up to zero.
            {hasTally && <>{' '}The "Tally at" column is Tally's own group total as Sync last read it{data.tally.asOf ? ` (${ymdToShort(data.tally.asOf)})` : ''}; it matches the closing columns only when the period ends on that date.</>}
            {' '}Bills between your own firms are in, as in Tally.
          </Note>
          {data.unbalanced.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold">Vouchers whose two sides do not match ({data.unbalanced.length})</h3>
              <DataTable
                exportName={`trial-balance-unbalanced-${data.firm}`}
                exportFirm={data.firm} exportPeriod={periodText(data.period)}
                rows={data.unbalanced}
                columns={[
                  { key: 'date', header: 'Date', width: 100, render: (r) => ymdToShort(r.date) },
                  { key: 'voucherType', header: 'Voucher type' },
                  { key: 'voucherNo', header: 'Number' },
                  { key: 'party', header: 'Party' },
                  narrationColumn,
                  { key: 'difference', header: 'Difference', align: 'right', render: (r) => drcr(r.difference), csv: (r) => r.difference },
                ]}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}

function LedgerTable({ group, ledgers, onOpen, asOf, firm, period }: { group: string; ledgers: TbLedger[]; onOpen: (name: string) => void; asOf: string; firm: string; period: string }) {
  const sum = (k: 'debit' | 'credit' | 'dr' | 'cr') => rs(ledgers.reduce((a, l) => a + l[k], 0));
  const hasTally = ledgers.some((l) => l.tally !== null && l.tally !== undefined);
  return (
    <div className="p-2">
      <DataTable<TbLedger>
        exportName={`trial-balance-${group}`}
        exportFirm={firm} exportPeriod={period}
        totalRow={{ name: 'Total', debit: sum('debit'), credit: sum('credit'), dr: sum('dr'), cr: sum('cr') }}
        rows={ledgers}
        rowKey={(r) => r.name}
        onRowClick={(r) => onOpen(r.name)}
        columns={[
          { key: 'name', header: 'Ledger', render: (r) => <span className="text-[var(--accent-text)]">{r.name}</span> },
          { key: 'group', header: 'Tally group' },
          { key: 'opening', header: 'Opening', align: 'right', render: (r) => drcr(r.opening), csv: (r) => r.opening, screenOnly: true },
          ...openingFile<TbLedger>(),
          { key: 'debit', header: 'Debit in period', align: 'right', render: (r) => rs(r.debit) },
          { key: 'credit', header: 'Credit in period', align: 'right', render: (r) => rs(r.credit) },
          { key: 'dr', header: 'Closing Dr', align: 'right', render: (r) => rs(r.dr) },
          { key: 'cr', header: 'Closing Cr', align: 'right', render: (r) => rs(r.cr) },
          ...(hasTally ? [{ key: 'tally', header: asOf ? `Tally at ${ymdToShort(asOf)}` : 'Tally', align: 'right' as const, render: (r: TbLedger) => drcr(r.tally), csv: (r: TbLedger) => (typeof r.tally === 'number' ? drcr(r.tally) : '') }] : []),
        ]}
      />
    </div>
  );
}
