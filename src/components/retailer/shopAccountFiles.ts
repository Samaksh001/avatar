import type { ShopAccountResponse } from '../../data/repositories/retailerRepo';
import { inrFull as inr, ymdToDisplay } from '../../utils/format';
import { BOLD, exportMultiSheetXlsx } from '../../utils/xlsxExport';
import { pdfMoney, tablePdf } from '../export/tablePdf';
import { fileSafe } from '../export/SendButtons';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthName = (key: string, short = false) => { const n = MONTHS[Number(key.slice(4, 6)) - 1] || key; return short ? n.slice(0, 3) : n; };
export const side = (n: number) => (Math.abs(n) < 0.5 ? '' : n > 0 ? ' Dr' : ' Cr');
export const days = (n: number) => `${n.toLocaleString('en-IN')} day${n === 1 ? '' : 's'}`;
export const monthRows = (d: ShopAccountResponse) => d.months.rows.filter((r) => r.closing != null || r.debit || r.credit);

const agesOf = (d: ShopAccountResponse): [string, number | null, number][] => [
  ['Not due yet', null, d.byDue.notDue], ['Under 30 days', d.byBill.d0, d.byDue.d0], ['30 to 60 days', d.byBill.d30, d.byDue.d30],
  ['60 to 90 days', d.byBill.d60, d.byDue.d60], ['Over 90 days', d.byBill.d90, d.byDue.d90], ['On account', d.onAccount, d.onAccount],
];
const balanceOf = (n: number) => `${pdfMoney(Math.abs(n))}${side(n)}`;

export type AccountPart = 'ageing' | 'bills' | 'months';
const PART_NAME: Record<AccountPart, string> = { ageing: 'Ageing', bills: 'Bill to bill', months: 'Monthly' };

export const isCredit = (b: { pending: number }) => b.pending < 0;

export const accountFileName = (d: ShopAccountResponse, part: AccountPart = 'ageing') => `${PART_NAME[part]} ${fileSafe(d.ledgerName)} ${ymdToDisplay(d.asOf)}`;

/** Overdue as the Outstanding list counts it: money the shop has paid on account comes off its oldest bills first. */
export const overdueNow = (d: ShopAccountResponse) => Math.max(0, Math.round((d.overdueTotal + Math.min(0, d.onAccount)) * 100) / 100);
export const overdueLabel = (d: ShopAccountResponse) => (d.onAccount < 0 && d.overdueTotal > 0 ? 'Overdue, less on account' : 'Overdue');

const sumsOf = (d: ShopAccountResponse): [string, string][] => [['Balance', `Rs. ${balanceOf(d.total)}`], ['Bills pending', `Rs. ${pdfMoney(d.pendingTotal)}`], [overdueLabel(d), `Rs. ${pdfMoney(overdueNow(d))}`], ['On account', `Rs. ${pdfMoney(d.onAccount)}`]];

const sectionOf = (d: ShopAccountResponse, part: AccountPart) => {
  if (part === 'ageing') return {
    title: 'Ageing',
    columns: [{ label: 'Age', width: 3 }, { label: 'By bill date', width: 2, right: true }, { label: 'By due date', width: 2, right: true }],
    rows: agesOf(d).map(([k, a, b]) => [k, a == null ? '-' : pdfMoney(a), pdfMoney(b)]),
    total: ['Total', pdfMoney(d.total), pdfMoney(d.total)],
  };
  if (part === 'bills') return {
    title: 'Bill to bill', note: `${d.bills.length} pending`,
    columns: [{ label: 'Date', width: 2 }, { label: 'Bill', width: 3 }, { label: 'Opening', width: 2, right: true }, { label: 'Pending', width: 2, right: true }, { label: 'Due on', width: 2, right: true }, { label: 'Overdue', width: 1.6, right: true }],
    rows: d.bills.map((b) => [ymdToDisplay(b.date), b.bill, pdfMoney(b.opening), pdfMoney(b.pending), isCredit(b) ? '-' : ymdToDisplay(b.dueDate), isCredit(b) ? 'Credit' : b.overdueDays > 0 ? days(b.overdueDays) : '-']),
    total: ['Total', '', pdfMoney(d.openingTotal), pdfMoney(d.pendingTotal), '', ''],
  };
  return {
    title: `Month by month, ${d.months.year}`, note: `Opening balance ${balanceOf(d.months.opening)}`,
    columns: [{ label: 'Month', width: 3 }, { label: 'Debit', width: 2, right: true }, { label: 'Credit', width: 2, right: true }, { label: 'Closing', width: 2.4, right: true }],
    rows: monthRows(d).map((r) => [monthName(r.month), r.debit ? pdfMoney(r.debit) : '', r.credit ? pdfMoney(r.credit) : '', r.closing == null ? '' : balanceOf(r.closing)]),
    total: ['Total', pdfMoney(d.months.debit), pdfMoney(d.months.credit), balanceOf(d.months.closing)],
  };
};

const KIND: Record<AccountPart, string> = { ageing: 'Ageing', bills: 'Bill to bill - bills pending', months: 'Month by month account' };

export const accountPdf = (d: ShopAccountResponse, part: AccountPart = 'ageing') => tablePdf({
  firmName: d.firm, kind: KIND[part], when: `As on ${ymdToDisplay(d.asOf)}`, name: d.ledgerName,
  sums: part === 'months' ? [['Balance', `Rs. ${balanceOf(d.total)}`]] : sumsOf(d),
  sections: [sectionOf(d, part)],
  foot: 'Please check and confirm. Thank you.',
});

const MESSAGE_BILLS = 30;
export function accountText(d: ShopAccountResponse, part: AccountPart = 'bills'): string {
  const top = [`*${d.ledgerName}*`, `${d.firm} · as on ${ymdToDisplay(d.asOf)}`, '', `Balance: *${inr(Math.abs(d.total))}${side(d.total)}*`];
  const end = ['', 'Please check and confirm. Thank you.'];
  if (part === 'ageing') {
    return [...top, `${overdueLabel(d)}: ${inr(overdueNow(d))}`, '', 'Ageing (by due date):', ...agesOf(d).filter(([, , due]) => Math.abs(due) >= 0.5).map(([k, , due]) => `${k}: ${inr(due)}`), ...end].join('\n');
  }
  if (part === 'months') {
    return [...top, '', `Month by month, ${d.months.year} (opening ${inr(Math.abs(d.months.opening))}${side(d.months.opening)}):`,
      ...monthRows(d).filter((r) => r.debit || r.credit).map((r) => `${monthName(r.month)}: billed ${inr(r.debit)}, paid ${inr(r.credit)}${r.closing == null ? '' : `, balance ${inr(Math.abs(r.closing))}${side(r.closing)}`}`), ...end].join('\n');
  }
  const late = d.bills.filter((b) => !isCredit(b) && b.overdueDays > 0);
  const credits = d.bills.filter(isCredit);
  const list = late.length ? late : d.bills.filter((b) => !isCredit(b));
  const shown = list.slice(0, MESSAGE_BILLS);
  return [
    ...top, `${overdueLabel(d)}: ${inr(overdueNow(d))}`, `On account: ${inr(d.onAccount)}`,
    ...(shown.length ? ['', late.length ? 'Overdue bills:' : 'Pending bills:'] : []),
    ...shown.map((b) => `${b.bill} · ${ymdToDisplay(b.date)} · ${inr(b.pending)}${b.overdueDays > 0 ? ` · ${days(b.overdueDays)} late` : ` · due ${ymdToDisplay(b.dueDate)}`}`),
    ...(list.length > shown.length ? [`and ${list.length - shown.length} more`] : []),
    ...(credits.length ? ['', 'Credits not yet set against a bill:', ...credits.map((b) => `${b.bill} · ${ymdToDisplay(b.date)} · ${inr(-b.pending)}`)] : []),
    ...end,
  ].join('\n');
}

const sumOf = (list: number[]) => Math.round(list.reduce((a, n) => a + (Number(n) || 0), 0) * 100) / 100;
export function accountExcel(d: ShopAccountResponse, part: AccountPart = 'ageing') {
  const title = `${d.firm} · ${d.ledgerName} · as on ${ymdToDisplay(d.asOf)}`;
  const want: Record<string, AccountPart> = { Ageing: 'ageing', 'Bill to bill': 'bills', 'Month by month': 'months', Entries: 'months' };
  exportMultiSheetXlsx(accountFileName(d, part), ([
    {
      name: 'Ageing', title, columns: [{ key: 'age', header: 'Age' }, { key: 'bill', header: 'By bill date' }, { key: 'due', header: 'By due date' }],
      rows: [...agesOf(d).map(([age, bill, due]) => ({ age, bill: bill ?? '', due })), { [BOLD]: true, age: 'Total', bill: d.total, due: d.total }],
    },
    {
      name: 'Bill to bill', title,
      columns: [{ key: 'date', header: 'Date' }, { key: 'bill', header: 'Bill' }, { key: 'opening', header: 'Opening amount' }, { key: 'pending', header: 'Pending amount' }, { key: 'due', header: 'Due date' }, { key: 'late', header: 'Overdue days' }],
      rows: [...d.bills.map((b) => ({ date: b.date, bill: b.bill, opening: b.opening, pending: b.pending, due: isCredit(b) ? '' : b.dueDate, late: isCredit(b) ? 'Credit' : b.overdueDays })), { [BOLD]: true, bill: 'Total', opening: d.openingTotal, pending: d.pendingTotal }],
    },
    {
      name: 'Month by month', title,
      columns: [{ key: 'month', header: 'Month' }, { key: 'debit', header: 'Debit' }, { key: 'credit', header: 'Credit' }, { key: 'closing', header: 'Closing (Dr +, Cr -)' }],
      rows: [{ month: 'Opening balance', debit: '', credit: '', closing: d.months.opening }, ...monthRows(d).map((r) => ({ month: `${monthName(r.month)} ${r.month.slice(0, 4)}`, debit: r.debit, credit: r.credit, closing: r.closing ?? '' })), { [BOLD]: true, month: 'Total', debit: d.months.debit, credit: d.months.credit, closing: d.months.closing }],
    },
    {
      name: 'Entries', title,
      columns: [{ key: 'date', header: 'Date' }, { key: 'type', header: 'Type' }, { key: 'no', header: 'Number' }, { key: 'debit', header: 'Debit' }, { key: 'credit', header: 'Credit' }],
      rows: [...d.entries.map((e) => ({ date: e.date, type: e.type, no: e.no, debit: e.debit || '', credit: e.credit || '' })), { [BOLD]: true, type: 'Total', debit: sumOf(d.entries.map((e) => e.debit)), credit: sumOf(d.entries.map((e) => e.credit)) }],
    },
  ] as any[]).filter((sh) => want[sh.name] === part));
}
