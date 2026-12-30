import { BOLD } from '../../utils/xlsxExport';
import type { GridColumn, GridSheet } from '../../utils/gridXlsx';

export const SHEET_COLUMNS: GridColumn[] = [
  { key: 'day', header: 'Date', kind: 'date' }, { key: 'party', header: 'Particulars', width: 41 }, { key: 'ref', header: 'Vch No.', width: 18 },
  { key: 'value', header: 'Amount', kind: 'money' }, { key: 'purNo', header: 'Pur. No.', width: 9 }, { key: 'sNo', header: 'S.No', width: 7 }, { key: 'nag', header: 'Nag', width: 7 }, { key: 'lr', header: 'GR No', width: 16 },
  { key: 'transporter', header: 'Transporter', width: 20 }, { key: 'freight', header: 'Freight', width: 10 }, { key: 'statusLabel', header: 'Status', width: 12 }, { key: 'pct', header: '%', width: 8 },
];
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
export const sheetMonth = (m: string) => `${MONTHS[Number(m.slice(4, 6)) - 1]}${m.slice(0, 4)}`;

export function purchaseSheets(d: Record<string, any>): GridSheet[] {
  const rows = (d.rows as Record<string, any>[]).filter((r) => !r.older);
  const sum = (list: Record<string, any>[], k: string) => Math.round(list.reduce((t, r) => t + (Number(r[k]) || 0), 0) * 100) / 100;
  const ours = (list: Record<string, any>[]) => sum(list.filter((r) => r.payer === 'we'), 'freight');
  const line = (r: Record<string, any>) => ({
    ...r, ref: r.ref || r.no, purNo: /^\d+$/.test(r.purNo || '') ? Number(r.purNo) : r.purNo,
    lr: r.sharedWith ? '' : r.lr, freight: r.freight || null,
  });
  const hidden = rows.some((r) => r.value == null); 
  const total = { party: 'Total', value: hidden ? null : sum(rows, 'value'), nag: sum(rows, 'nag'), freight: ours(rows), [BOLD]: true };
  const by = new Map<string, Record<string, any>[]>();
  for (const r of rows) { const k = String(r.transporter || '').trim().toLowerCase(); if (!by.has(k)) by.set(k, []); by.get(k)!.push(r); }
  const wise = [...by.values()].map((l) => ({ name: l[0].transporter || '(not filled in)', bills: l.length, nag: sum(l, 'nag'), paid: l.filter((r) => r.payer === 'party').length, topay: l.filter((r) => r.payer === 'we').length, freight: ours(l) }))
    .sort((a, b) => b.freight - a.freight || b.nag - a.nag);
  return [
    { name: `${sheetMonth(d.month)} ${d.company}`, columns: SHEET_COLUMNS, rows: [...rows.map(line), total] },
    {
      name: 'Transporter wise',
      columns: [{ key: 'name', header: 'Transporter', width: 28 }, { key: 'bills', header: 'Bills' }, { key: 'nag', header: 'Nag' }, { key: 'paid', header: 'Paid bills' }, { key: 'topay', header: 'To pay bills' }, { key: 'freight', header: 'Freight we pay', width: 16 }],
      rows: [...wise, { name: 'Total', bills: rows.length, nag: sum(rows, 'nag'), paid: sum(wise, 'paid'), topay: sum(wise, 'topay'), freight: ours(rows), [BOLD]: true }],
    },
  ];
}
