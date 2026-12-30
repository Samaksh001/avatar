import type { ProductSalesGroup, ProductSalesResponse } from '../../data/repositories/reportRepo';
import { inrFull, ymdToDisplay } from '../../utils/format';
import { BOLD, exportMultiSheetXlsx } from '../../utils/xlsxExport';
import { pdfMoney, tablePdf, type PdfSection } from '../export/tablePdf';
import { fileSafe } from '../export/SendButtons';
import { monthName } from '../retailer/shopAccountFiles';

export interface SalesShown { d: ProductSalesResponse; when: string; what: string; firmName: string }
export const num = (n: number) => (Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
export const inr = (n: number) => inrFull(Math.round(n));
export const monthLabel = (k: string) => `${monthName(k)} ${k.slice(0, 4)}`;
const byName = (r: ProductSalesGroup) => r.name;

export const salesPdf = ({ d, when, what, firmName }: SalesShown) => {
  const table = (title: string, first: string, rows: ProductSalesGroup[], name: (r: ProductSalesGroup) => string): PdfSection => ({
    title,
    columns: [{ label: first, width: 5 }, { label: 'Bills', width: 1, right: true }, { label: d.unit ? `Qty (${d.unit})` : 'Qty', width: 1.6, right: true }, { label: 'Sales (Rs.)', width: 2, right: true }],
    rows: rows.map((r) => [name(r), num(r.bills), num(r.qty), pdfMoney(r.value)]),
    total: ['Total', '', num(d.total.qty), pdfMoney(d.total.value)],
  });
  return tablePdf({
    firmName, kind: what ? `Product sales · ${what}` : 'Product sales', when, name: d.item,
    sums: [['Sold', `${num(d.total.qty)} ${d.unit}`], ['Sales', `Rs. ${pdfMoney(d.total.value)}`], ['Parties', num(d.total.shops)], ['Bills', num(d.total.bills)]],
    sections: [
      table('Month wise', 'Month', d.months, (r) => monthLabel(r.key)),
      table('City wise', 'City', d.towns, byName),
      table('Party wise', 'Party', d.shops, (r) => (r.town && r.town !== 'Town not known' ? `${r.name}, ${r.town}` : r.name)),
      table('Salesman wise', 'Salesman', d.salesmen, byName),
      {
        title: 'Bills', note: d.bills.length >= 200 ? 'Latest 200' : undefined,
        columns: [{ label: 'Date', width: 1.7 }, { label: 'Bill', width: 2.4 }, { label: 'Party', width: 4 }, { label: 'Qty', width: 1.1, right: true }, { label: 'Sales (Rs.)', width: 1.7, right: true }],
        rows: d.bills.map((b) => [ymdToDisplay(b.date), b.isReturn ? `${b.no} (return)` : b.no, b.party, num(b.qty), pdfMoney(b.value)]),
      },
    ],
    foot: 'Before GST, less returns.',
  });
};

export const salesText = ({ d, when, what }: SalesShown) => {
  const unit = d.unit ? ` ${d.unit}` : '';
  const top = (title: string, rows: ProductSalesGroup[], name: (r: ProductSalesGroup) => string, n: number) => (rows.length
    ? ['', `*${title}*`, ...rows.slice(0, n).map((r) => `${name(r)}: ${num(r.qty)}${unit} · ${inr(r.value)}`), ...(rows.length > n ? [`and ${rows.length - n} more`] : [])] : []);
  return [
    `*${d.item}*`, what ? `${when} · ${what}` : when, `Sold ${num(d.total.qty)}${unit} · ${inr(d.total.value)} · ${num(d.total.shops)} ${d.total.shops === 1 ? 'party' : 'parties'}`,
    ...top('Month wise', d.months, (r) => monthLabel(r.key), 12), ...top('City wise', d.towns, byName, 10), ...top('Party wise', d.shops, byName, 15),
    '', 'Before GST, less returns.',
  ].join('\n');
};

export const salesExcel = ({ d, when, what }: SalesShown) => {
  const title = `${d.item} · ${when}${what ? ` · ${what}` : ''} · before GST, less returns`;
  const sheet = (name: string, rows: ProductSalesGroup[], label: (r: ProductSalesGroup) => string, town = false) => ({
    name, title,
    columns: [{ key: 'name', header: name }, ...(town ? [{ key: 'town', header: 'City' }, { key: 'last', header: 'Last sold' }] : []), { key: 'bills', header: 'Bills' }, { key: 'qty', header: 'Qty' }, { key: 'value', header: 'Sales' }],
    rows: rows.map((r) => ({ name: label(r), town: r.town || '', last: r.last || '', bills: r.bills, qty: r.qty, value: r.value })).concat({ [BOLD]: true, name: 'Total', town: '', last: '', bills: d.total.bills, qty: d.total.qty, value: d.total.value } as any),
  });
  exportMultiSheetXlsx(`Sales ${fileSafe(d.item)}`, [
    sheet('Month', d.months, (r) => monthLabel(r.key)), sheet('Party', d.shops, byName, true), sheet('City', d.towns, byName), sheet('Salesman', d.salesmen, byName),
    {
      name: 'Bills', title,
      columns: [{ key: 'date', header: 'Date' }, { key: 'no', header: 'Bill' }, { key: 'party', header: 'Party' }, { key: 'qty', header: 'Qty' }, { key: 'value', header: 'Sales' }],
      rows: d.bills.map((b) => ({ date: b.date, no: b.no, party: b.party, qty: b.qty, value: b.value })),
    },
  ]);
};
