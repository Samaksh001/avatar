import React, { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { outstandingService } from '../../services';
import { PageHeader, SearchBox } from '../../components/filters/Filters';
import { DataTable } from '../../components/tables/DataTable';
import { ChartCard, BarSeries } from '../../components/charts/Charts';
import { Loading, ErrorState, WarningBanner } from '../../components/common/States';
import { DrilldownDrawer, DrillRequest } from '../../components/drilldown/DrilldownDrawer';
import { AssignTaskModal, telHref, waHref, shop360Href } from '../../components/tasks/AssignTaskModal';
import { inr } from '../../utils/format';
import { IconArrow } from '../../components/ui/Icons';
import { receivableWithAgeing, type BooksDate, type ReceivableRow } from './outstandingApi';
import { asOnLabel, lastSyncLabel, searched } from '../../utils/downloadName';
import { indiaDateLabel, indiaDaysAgo } from '../../utils/indiaDate';

const OWES_TAB = 'Outstanding & Promises';
const overdueOf = (r: ReceivableRow) => Math.max(0, Math.min(r.overdue || 0, r.amount || 0));
const reminderText = (r: ReceivableRow) => `Namaste ${r.name} ji. A gentle reminder: ${inr(r.amount)} is due on your account${overdueOf(r) > 0 ? `, ${inr(overdueOf(r))} of it past its due date` : ''}. Please arrange the payment when you can. Thank you.`;
const stop = (e: React.MouseEvent) => e.stopPropagation();

const TINY = 10;
type Row = ReceivableRow & { tiny?: number };
const AMOUNTS = ['amount', 'overdue', 'age0to30', 'age31to60', 'age61to90', 'age90plus'] as const;
function tinyLine(rows: ReceivableRow[]): Row {
  const line: Row = { name: `${rows.length} shops owing under ₹${TINY} each`, group: '', amount: 0, firm: '', tiny: rows.length, overdueDays: 0 };
  for (const k of AMOUNTS) line[k] = Math.round(rows.reduce((a, r) => a + (Number(r[k]) || 0), 0) * 100) / 100;
  return line;
}

export default function OutstandingPage() {
  const { type } = useParams();
  const isPayable = type === 'payable';
  const { firm } = useApp();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [drill, setDrill] = useState<DrillRequest | null>(null);
  const [taskFor, setTaskFor] = useState<ReceivableRow | null>(null);
  const [notice, setNotice] = useState('');
  const [showTiny, setShowTiny] = useState(false);
  const { data, loading, error, reload } = useAsync<any>(
    () => (isPayable ? outstandingService.payable(firm) : receivableWithAgeing(firm)),
    [firm, isPayable],
  );

  const title = isPayable ? 'Outstanding Payable' : 'Outstanding Receivable';
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  const found = (data?.rows || []).filter((r: any) => r.name.toLowerCase().includes(search.toLowerCase()));
  const tiny: ReceivableRow[] = isPayable ? [] : (data?.rows || []).filter((r: ReceivableRow) => r.amount < TINY);
  const tinySum = tiny.reduce((a, r) => a + r.amount, 0);
  const parties = Math.max(0, (data?.total?.count || 0) - tiny.length);
  const folded = tiny.length > 1 && !showTiny && !search.trim();
  const rows = folded ? [...found.filter((r: any) => r.amount >= TINY), tinyLine(tiny)] : found;
  const chart = rows.slice(0, 12).map((r: any) => ({ name: r.name, value: r.amount }));
  const hasAgeing = !isPayable && !!data?.ageing?.hasBills;
  const openOwes = (r: ReceivableRow) => navigate(shop360Href(r.firm, r.name, OWES_TAB));
  const openRow = (r: any) => (r.tiny ? setShowTiny(true) : isPayable ? setDrill({ title: r.name, fact: 'purchaseGross', dim: 'ledger', value: r.name }) : openOwes(r));
  const overdueTotal = hasAgeing ? (data?.rows || []).reduce((a: number, r: ReceivableRow) => a + overdueOf(r), 0) : 0;
  const overdueShops = hasAgeing ? (data?.rows || []).filter((r: ReceivableRow) => overdueOf(r) > 0).length : 0;
  const ownFirmNotes: string[] = [];
  if (!isPayable && (data?.ownFirms?.receivable || 0) > 0) ownFirmNotes.push(`Not counted: ${inr(data.ownFirms.receivable)} due from your own other firms.`);
  if (isPayable && (data?.ownFirms?.payable || 0) > 0) ownFirmNotes.push(`Not counted: ${inr(data.ownFirms.payable)} owed to your own other firms.`);
  if (isPayable && (data?.loans?.amount || 0) > 0) ownFirmNotes.push(`Not counted: ${inr(data.loans.amount)} of loans.`);
  const full = (n: number | undefined) => inr(n || 0, { compact: false });
  const ageCol = (key: keyof ReceivableRow, header: string) => ({ key, header, align: 'right' as const, render: (r: ReceivableRow) => (Number(r[key]) > 0 ? <span className="whitespace-nowrap">{full(Number(r[key]))}</span> : <span className="text-[var(--text-4)]">—</span>) });

  const payableColumns = [
    { key: 'name', header: 'Party Ledger', minWidth: 220, sticky: true },
    { key: 'group', header: 'Group' },
    { key: 'mobile', header: 'Mobile' },
    { key: 'amount', header: 'Payable', align: 'right' as const, render: (r: any) => <span className="whitespace-nowrap font-medium">{full(r.amount)}</span> },
    { key: 'firm', header: 'Firm', exportOnly: firm !== '__combined__' },
    { key: 'd', header: '', width: 34, sortable: false, render: () => <IconArrow className="text-[var(--text-4)]" width={15} height={15} /> },
  ];
  const receivableColumns = [
    { key: 'name', header: 'Party Ledger', minWidth: 220, sticky: true, render: (r: Row) => r.tiny ? <span className="text-[var(--text-3)]">{r.name}</span> : <div><Link className="font-medium hover:underline" to={shop360Href(r.firm, r.name, OWES_TAB)} onClick={stop} title="Open what this shop owes">{r.name}</Link><div className="text-xs text-[var(--text-4)]">{r.group}</div></div> },
    { key: 'salesman', header: 'Salesman', render: (r: ReceivableRow) => r.salesman || '—' },
    { key: 'phone', header: 'Phone', csv: (r: ReceivableRow) => r.phone || r.mobile || '', render: (r: Row) => { if (r.tiny) return <span className="text-[var(--text-4)]">—</span>; const phone = r.phone || ''; const tel = telHref(phone); return tel ? <a className="whitespace-nowrap hover:underline" href={tel} onClick={stop} title="Dials from this phone or computer">{phone}</a> : <span className="text-[var(--text-4)]">{r.mobile || 'No phone'}</span>; } },
    { key: 'amount', header: 'Receivable', align: 'right' as const, render: (r: ReceivableRow) => <span className="whitespace-nowrap font-medium">{full(r.amount)}</span> },
    ...(hasAgeing ? [
      { key: 'overdue', header: 'Overdue', align: 'right' as const, render: (r: ReceivableRow) => (overdueOf(r) > 0 ? <span className="whitespace-nowrap font-medium text-[var(--bad)]">{full(overdueOf(r))}</span> : <span className="text-[var(--text-4)]">—</span>) },
      { key: 'overdueDays', header: 'Days overdue', align: 'right' as const, render: (r: ReceivableRow) => ((r.overdueDays || 0) > 0 ? `${r.overdueDays} days` : <span className="text-[var(--text-4)]">—</span>) },
      ageCol('age0to30', '0–30 days'), ageCol('age31to60', '31–60'), ageCol('age61to90', '61–90'), ageCol('age90plus', '90+'), ageCol('ageOnAccount', 'On account'),
    ] : []),
    { key: 'firm', header: 'Firm', exportOnly: firm !== '__combined__' },
    { key: 'actions', header: '', sortable: false, csv: () => '', render: (r: Row) => { if (r.tiny) return <div className="flex justify-end" onClick={stop}><button className="btn-outline text-xs" onClick={() => setShowTiny(true)}>Show them</button></div>; const tel = telHref(r.phone); const wa = waHref(r.phone, reminderText(r)); return <div className="flex justify-end gap-1.5 whitespace-nowrap" onClick={stop}>
      {tel ? <a className="btn-primary text-xs" href={tel} title="Dials from this phone or computer. Nobody is called automatically.">Call</a> : null}
      {wa ? <a className="btn-outline text-xs" href={wa} target="_blank" rel="noreferrer" title="Opens WhatsApp with a polite reminder. You press send.">WhatsApp</a> : null}
      <button className="btn-outline text-xs" onClick={() => setTaskFor(r)}>Give to salesman</button>
      <button className="btn-outline text-xs" onClick={() => setDrill({ title: r.name, fact: 'salesNet', dim: 'ledger', value: r.name })} title="What this shop bought">Sales</button>
    </div>; } },
  ];

  return (
    <div className="space-y-4">
      <PageHeader title={title}
        subtitle={`${isPayable ? 'Suppliers you owe' : 'Customers who owe you'} · derived from ledger closing balances`}
        right={<SearchBox value={search} onChange={setSearch} placeholder="Search party…" />} />

      <WarningBanner warnings={[
        isPayable || !hasAgeing
          ? `Bill-wise breakup is limited in this export. ${title} is derived from closing balances of ${isPayable ? 'supplier' : 'customer'} ledgers (classified from ${isPayable ? 'purchase' : 'sales'} activity). ${isPayable ? 'Click a supplier to see what you bought (with GST).' : 'Click a customer to open what they owe.'}`
          : 'Receivable is each shop\'s balance in the books (opening plus every entry). Overdue, days overdue and the age columns come from Tally\'s bill-wise details, fitted to that balance; "On account" is money not tied to a bill. Click a customer to open what they owe.',
        ...ownFirmNotes,
      ]} />
      {notice ? <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{notice}</div> : null}

      <div className={`grid grid-cols-2 gap-3 ${hasAgeing ? 'sm:grid-cols-4' : 'sm:grid-cols-3'}`}>
        <Stat label={`Total ${isPayable ? 'Payable' : 'Receivable'}`} value={inr(data?.total?.amount || 0)} sub={!isPayable && (data?.total?.advances || 0) > 0 ? `Shops owe ${inr(data?.total?.gross || 0)} · paid ahead ${inr(data?.total?.advances || 0)}` : undefined} />
        <Stat label="Parties" value={parties.toLocaleString('en-IN')}
          note={tiny.length ? <>and {tiny.length} owing under ₹{TINY} each ({full(tinySum)} together){tiny.length > 1 && !search.trim() ? <> · <button type="button" className="underline" onClick={() => setShowTiny(!showTiny)}>{showTiny ? 'show as one line' : 'show them'}</button></> : null}</> : null} />
        <Stat label="Average / Party" value={inr(((data?.total?.gross ?? data?.total?.amount ?? 0) - tinySum) / Math.max(1, parties))} />
        {hasAgeing ? <Stat label="Overdue" value={`${inr(overdueTotal)} · ${overdueShops.toLocaleString('en-IN')} shops`} /> : null}
      </div>

      {hasAgeing && <BooksDateNote books={data?.ageing?.books || []} rows={data?.rows || []} asOf={data?.ageing?.asOf} />}

      { }
      <DataTable
        exportFilter={searched(search)}
        exportName={`outstanding-${type}`}
        exportTitle={title}
        exportPeriod={isPayable ? lastSyncLabel(data?.asOf) : booksAsOn(data?.ageing?.books || [], data?.ageing?.asOf)}
        compareLabel={`Outstanding ${type === 'receivable' ? 'Receivable' : 'Payable'}`}
        rows={rows}
        onRowClick={openRow}
        initialSort={[{ id: 'amount', desc: true }]}
        totalRow={{ name: 'TOTAL', amount: full(data?.total?.amount), ...(hasAgeing ? { overdue: full(overdueTotal) } : {}) }}
        columns={(isPayable ? payableColumns : receivableColumns) as any}
      />
      <ChartCard title={`Top parties`} height={420}><BarSeries data={chart} horizontal onClick={(name) => { const r = rows.find((x: any) => x.name === name); if (r) openRow(r); else setDrill({ title: name, dim: 'ledger', value: name }); }} /></ChartCard>
      <DrilldownDrawer request={drill} onClose={() => setDrill(null)} />
      {taskFor ? <AssignTaskModal firm={firm} heading={`Give to salesman — ${taskFor.name}`} defaultTitle={`Collect ${inr(overdueOf(taskFor) > 0 ? overdueOf(taskFor) : taskFor.amount)} from ${taskFor.name}`} defaultTaskType="Collect payment" targetRetailerLedgerName={taskFor.name}
        defaultNotes={`${inr(taskFor.amount)} owed${overdueOf(taskFor) > 0 ? `, ${inr(overdueOf(taskFor))} overdue` : ''}${(taskFor.overdueDays || 0) > 0 ? `, oldest bill ${taskFor.overdueDays} days past due` : ''}. Phone: ${taskFor.phone || taskFor.mobile || 'not in Tally'}.`} dueInDays={2}
        onClose={() => setTaskFor(null)} onCreated={() => setNotice(`Task given for ${taskFor.name}. The salesman sees it in Tasks and on the phone.`)} /> : null}
    </div>
  );
}

function Stat({ label, value, note, sub }: { label: string; value: string; note?: React.ReactNode; sub?: string }) {
  return <div className="card p-4"><p className="label">{label}</p><p className="mt-1 text-lg font-bold text-[var(--text)]">{value}</p>{sub ? <p className="text-xs text-[var(--text-4)]">{sub}</p> : null}{note ? <p className="mt-0.5 text-xs text-[var(--text-3)]">{note}</p> : null}</div>;
}

function booksAsOn(books: BooksDate[], asOf?: string): string {
  const dated = books.filter((b) => b.newestBill);
  return dated.length ? `${asOnLabel(asOf)} (newest bill in the books: ${dated.map((b) => `${dated.length > 1 ? `${b.firm} ` : ''}${indiaDateLabel(b.newestBill)}`).join(', ')})` : asOnLabel(asOf);
}

function BooksDateNote({ books, rows, asOf }: { books: BooksDate[]; rows: ReceivableRow[]; asOf?: string }) {
  const dated = books.filter((b) => b.newestBill);
  if (!dated.length) return null;
  const sum = (k: keyof ReceivableRow) => rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);
  const cols = [['0–30', sum('age0to30')], ['31–60', sum('age31to60')], ['61–90', sum('age61to90')]] as const;
  const empty = cols.filter(([, v]) => v < 0.5).map(([label]) => label);
  const newest = dated.map((b) => b.newestBill).sort().pop() || '';
  const daysOld = indiaDaysAgo(newest);
  const openNewest = dated.map((b) => b.newestOpenBill).filter(Boolean).sort().pop() || '';
  const stale = daysOld != null && daysOld > 3;
  return (
    <div className={`rounded-lg border px-3 py-2 text-sm ${stale ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-2)]'}`}>
      <b>Newest bill in the books: {dated.map((b, i) => <span key={b.firm}>{i > 0 ? ' · ' : ''}{dated.length > 1 ? `${b.firm} ` : ''}{indiaDateLabel(b.newestBill)}</span>)}</b>
      {daysOld != null && daysOld > 0 ? ` (${daysOld} day${daysOld === 1 ? '' : 's'} ago).` : '.'}
      {stale && <> Nothing billed after that has reached the app yet: the books have not been synced from Tally since.</>}
      <> Bill ages are counted to today, {indiaDateLabel(asOf || new Date())}.</>
      {empty.length > 0 && <> So the {empty.join(', ')} days column{empty.length > 1 ? 's are' : ' is'} empty for every shop{stale ? ' until the books are synced again' : ''}.</>}
      {openNewest && openNewest < newest && empty.length > 0 && <> The newest bill still unpaid in Tally's bill-wise details is from {indiaDateLabel(openNewest)}.</>}
    </div>
  );
}
