import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { accountsRepo, type PlGroup, type PlLedger, type ProfitLossReply } from '../../data/repositories/accountsRepo';
import { PageHeader } from '../../components/filters/Filters';
import { DataTable } from '../../components/tables/DataTable';
import { Loading, ErrorState } from '../../components/common/States';
import { pct } from '../../utils/format';
import { AllFirms, BookPicker, Note, OutsideBookNote, Stat, periodText, rs, useBook } from './accountsCommon';

interface Line { key: string; label: string; amount: number | null; group?: PlGroup; strong?: boolean; hint?: string }

function statement(d: ProfitLossReply): Line[] {
  const g = (name: string) => d.groups.find((x) => x.group === name);
  const lines: Line[] = [
    { key: 'sales', label: 'Sales', amount: d.sales, group: g('Sales Accounts') },
    { key: 'directIncomes', label: 'Direct incomes', amount: d.directIncomes, group: g('Direct Incomes') },
  ];
  if (d.stockKnown) lines.push({ key: 'openingStock', label: 'Less: opening stock', amount: -d.openingStock, hint: "Tally's stock at the book's start" });
  lines.push(
    { key: 'purchases', label: 'Less: purchases', amount: -d.purchases, group: g('Purchase Accounts') },
    { key: 'directExpenses', label: 'Less: direct expenses', amount: -d.directExpenses, group: g('Direct Expenses') },
  );
  if (d.stockKnown) lines.push({ key: 'closingStock', label: 'Add: closing stock', amount: d.closingStock, hint: "Tally's stock at the last sync" });
  lines.push(
    { key: 'gross', label: d.stockKnown ? 'Gross profit' : 'Gross profit before the stock change', amount: d.gross, strong: true },
    { key: 'indirectIncomes', label: 'Add: indirect incomes', amount: d.indirectIncomes, group: g('Indirect Incomes') },
    { key: 'indirectExpenses', label: 'Less: indirect expenses', amount: -d.indirectExpenses, group: g('Indirect Expenses') },
    { key: 'net', label: d.stockKnown ? 'Net profit' : 'Net profit before the stock change', amount: d.net, strong: true },
  );
  return lines;
}

export default function ProfitLossPage() {
  const { firm, range } = useApp();
  const navigate = useNavigate();
  const [book, setBook] = useBook(firm);
  const { data, loading, error, reload } = useAsync(() => accountsRepo.profitLoss(firm, book, range), [firm, book, range]);
  const openLedger = (name: string) => navigate(`/ledger?ledger=${encodeURIComponent(name)}`);

  return (
    <div className="space-y-4">
      <PageHeader title="Profit & Loss" subtitle="From the Tally books, read only. Open a line to see its ledgers, click a ledger for its statement."
        right={<BookPicker books={data?.books} value={book || data?.key || ''} onChange={setBook} />} />
      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && !loading && (
        <>
          <AllFirms rows={data.all?.companies} open={data.key} onOpen={setBook} name="Profit and loss of each company" period={periodText(data.period)}
            columns={[
              { key: 'sales', header: 'Sales', align: 'right', render: (r) => rs(r.sales) },
              { key: 'purchases', header: 'Purchases', align: 'right', render: (r) => rs(r.purchases) },
              { key: 'gross', header: 'Gross profit', align: 'right', render: (r) => rs(r.gross) },
              { key: 'indirectExpenses', header: 'Indirect expenses', align: 'right', render: (r) => rs(r.indirectExpenses) },
              { key: 'net', header: 'Net profit', align: 'right', render: (r) => <b>{rs(r.net)}</b> },
              { key: 'netPct', header: 'Net %', align: 'right', render: (r) => (r.netPct === null ? '—' : pct(r.netPct)) },
              { key: 'stockKnown', header: 'Stock counted', render: (r) => (r.stockKnown ? 'Yes' : 'No'), csv: (r) => (r.stockKnown ? 'Yes' : 'No') },
            ]}
            totalRow={data.all && { firm: 'All firms', sales: rs(data.all.total.sales), purchases: rs(data.all.total.purchases), gross: data.all.total.gross === null ? 'Not known' : rs(data.all.total.gross), indirectExpenses: rs(data.all.total.indirectExpenses), net: data.all.total.net === null ? 'Not known' : rs(data.all.total.net), netPct: data.all.total.netPct === null ? '—' : pct(data.all.total.netPct) }}
            note={data.all?.total.stockMixed ? <><b>No profit for all firms together.</b> For these dates Tally's stock value is not known for {data.all.companies.filter((c) => !c.stockKnown).map((c) => c.firm).join(', ')}. Its profit is shown before the stock change, so it cannot be added to the others.</> : data.all?.total.interFirmSales ? <>Bills between your own firms ({rs(data.all.total.interFirmSales)}) are left out of the total sales and purchases. They stay in each company's own row, as in Tally.</> : 'Click a company to open its book below.'} />
          <OutsideBookNote period={data.period} bookFrom={data.bookFrom} bookTo={data.bookTo} />
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Period" value={periodText(data.period)} sub={`Book ${data.firm}`} />
            <Stat label="Sales" value={rs(data.sales)} sub={data.interFirmSales ? `of which ${rs(data.interFirmSales)} to your other firm` : undefined} />
            <Stat label={data.stockKnown ? 'Gross profit' : 'Gross profit (before stock change)'} value={rs(data.gross)} sub={data.grossPct === null ? undefined : `${pct(data.grossPct)} of sales`} tone={data.gross < 0 ? 'bad' : undefined} />
            <Stat label={data.stockKnown ? 'Net profit' : 'Net profit (before stock change)'} value={rs(data.net)} sub={data.netPct === null ? undefined : `${pct(data.netPct)} of sales`} tone={data.net < 0 ? 'bad' : 'good'} />
          </div>
          <DataTable<Line>
            exportName={`profit-and-loss-${data.firm}`}
            exportFirm={data.firm} exportPeriod={periodText(data.period)}
            rows={statement(data)}
            rowKey={(r) => r.key}
            renderExpansion={(r) => (r.group
              ? <LedgerTable group={r.group} onOpen={openLedger} firm={data.firm} period={periodText(data.period)} />
              : <p className="p-3 text-xs text-[var(--text-3)]">{r.hint || 'Worked out from the lines above.'}</p>)}
            columns={[
              { key: 'label', header: 'Line', sortable: false, render: (r) => <span className={r.strong ? 'font-semibold' : ''}>{r.label}</span> },
              { key: 'ledgers', header: 'Ledgers', align: 'right', width: 80, sortable: false, render: (r) => (r.group ? r.group.count : ''), csv: (r) => (r.group ? r.group.count : '') },
              { key: 'amount', header: 'Amount', align: 'right', sortable: false, render: (r) => <span className={r.strong ? 'font-semibold' : ''}>{r.amount === null ? '—' : rs(r.amount)}</span>, csv: (r) => r.amount ?? '' },
            ]}
          />
          <Note>
            {data.stockKnown
              ? <>Stock is Tally's own value: {rs(data.openingStock)} at the book's start and {rs(data.closingStock)} at the last sync.</>
              : <>Tally's stock value is known only at the book's start ({rs(data.stockAtBookStart)}) and at the last sync ({rs(data.stockAtLastSync)}), so for part of the year the profit is shown before the stock change. Choose the whole book period at the top to include stock.</>}
            {' '}Every purchase ledger is counted, including ones kept in sub-groups (for example Inter State Purchase).
            {' '}Bills between your own firms are in, as in Tally{data.interFirmSales ? ` (${rs(data.interFirmSales)} of sales)` : ''}.
          </Note>
        </>
      )}
    </div>
  );
}

function LedgerTable({ group, onOpen, firm, period }: { group: PlGroup; onOpen: (name: string) => void; firm: string; period: string }) {
  return (
    <div className="p-2">
      <DataTable<PlLedger>
        exportName={`profit-and-loss-${group.group}`}
        exportFirm={firm} exportPeriod={period}
        totalRow={{ name: 'Total', amount: rs(group.ledgers.reduce((a, l) => a + l.amount, 0)) }}
        rows={group.ledgers}
        rowKey={(r) => r.name}
        onRowClick={(r) => onOpen(r.name)}
        columns={[
          { key: 'name', header: 'Ledger', render: (r) => <span className="text-[var(--accent-text)]">{r.name}</span> },
          { key: 'group', header: 'Tally group' },
          { key: 'debit', header: 'Debit', align: 'right', render: (r) => rs(r.debit) },
          { key: 'credit', header: 'Credit', align: 'right', render: (r) => rs(r.credit) },
          { key: 'amount', header: group.side === 'income' ? 'Income' : 'Cost', align: 'right', render: (r) => rs(r.amount) },
        ]}
      />
    </div>
  );
}
