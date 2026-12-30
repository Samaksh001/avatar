import { CSV_BOM, csvCell, dateColumns, dayText } from '../../utils/csvCell';

export function exportCsv(filename: string, columns: { key: string; header: string }[], rows: any[], title?: string) {
  const days = dateColumns(columns, rows);
  const head = columns.map((c) => csvCell(c.header)).join(',');
  const body = rows.map((r) => columns.map((c) => csvCell(days.has(c.key) ? dayText(r[c.key]) : r[c.key])).join(',')).join('\n');
  const blob = new Blob([`${CSV_BOM}${title ? `${csvCell(title)}\n` : ''}${head}\n${body}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export interface PrintTable { title: string; columns: { key: string; header: string; align?: string }[]; rows: any[]; note?: string }

const PRINT_CSS = `
#print-sheet { display: none; }
@media print {
  body > *:not(#print-sheet) { display: none !important; }
  #print-sheet { display: block; color: #000; background: #fff; font: 10pt/1.35 system-ui, sans-serif; }
  #print-sheet h1 { font-size: 13pt; margin: 0 0 2mm; }
  #print-sheet p { margin: 0 0 3mm; font-size: 9pt; }
  #print-sheet table { width: 100%; border-collapse: collapse; }
  #print-sheet thead { display: table-header-group; }
  #print-sheet tr { break-inside: avoid; }
  #print-sheet th, #print-sheet td { border: 0.2mm solid #999; padding: 1mm 1.6mm; text-align: left; vertical-align: top; }
  #print-sheet .r { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  #print-sheet .b td { font-weight: 700; }
  @page { margin: 12mm; }
}`;

/** Prints one table on clean paper: its title, firm and dates on top, every row, the total, and the headings again on each page. */
export function printReport(t?: PrintTable) {
  if (!t) { window.print(); return; }
  document.getElementById('print-sheet')?.remove();
  const el = (tag: string, text = '', cls = '') => { const n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; };
  const days = dateColumns(t.columns, t.rows);
  const paise = new Set(t.columns.filter((c) => t.rows.some((r) => typeof r[c.key] === 'number' && !Number.isInteger(r[c.key]))).map((c) => c.key));
  const show = (c: { key: string; align?: string }, v: any) => {
    if (v === null || v === undefined) return '';
    if (days.has(c.key)) return dayText(v);
    if (typeof v === 'number' && c.align === 'right') return v.toLocaleString('en-IN', { minimumFractionDigits: paise.has(c.key) ? 2 : 0, maximumFractionDigits: 2 });
    return String(v);
  };
  const sheet = el('div'); sheet.id = 'print-sheet';
  const style = el('style', PRINT_CSS);
  const table = el('table'), head = el('thead'), body = el('tbody'), top = el('tr');
  for (const c of t.columns) top.append(el('th', c.header, c.align === 'right' ? 'r' : ''));
  head.append(top);
  for (const r of t.rows) {
    const tr = el('tr', '', r.__bold ? 'b' : '');
    for (const c of t.columns) tr.append(el('td', show(c, r[c.key]), c.align === 'right' ? 'r' : ''));
    body.append(tr);
  }
  table.append(head, body);
  sheet.append(style, el('h1', t.title));
  if (t.note) sheet.append(el('p', t.note));
  sheet.append(table);
  document.body.append(sheet);
  const done = () => { sheet.remove(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
}

export function exportPdfPlaceholder() {
  alert('PDF export is planned. For now use Print → "Save as PDF".');
}
