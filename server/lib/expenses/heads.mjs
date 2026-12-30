
export const HEADS = [
  { key: 'sales_staff', label: 'Sales staff salary', group: 'Sales team', salesman: 'salary', match: /^sales\s*staff/ },
  { key: 'sales_tour', label: 'Tour expenses of sales staff', group: 'Sales team', salesman: 'tour', match: /tour/ },
  { key: 'travelling', label: 'Travelling', group: 'Sales team', salesman: 'travel', match: /travel/ },
  { key: 'dispatch_staff', label: 'Dispatch staff', group: 'Dispatch & delivery', perFirm: true, match: /dispatch/ },
  { key: 'sales_freight', label: 'Sales freight', group: 'Dispatch & delivery', match: /sales\s*fr[ie]{1,2}ght/ },
  { key: 'local_tempo', label: 'Local tempo', group: 'Dispatch & delivery', match: /local\s*tempo/ },
  { key: 'trans_tempo', label: 'Transport tempo', group: 'Dispatch & delivery', match: /trans\s*tempo/ },
  { key: 'packing', label: 'Packing', group: 'Dispatch & delivery', match: /pack/ },
  { key: 'courier', label: 'Courier', group: 'Dispatch & delivery', match: /courier/ },
  { key: 'account_staff', label: 'Accounts staff', group: 'Office', match: /account/ },
  { key: 'home', label: 'Home expenses', group: 'Office', match: /^home/ },
  { key: 'electricity', label: 'Electricity', group: 'Office', match: /electri?ci?ty|electrity/ },
  { key: 'phone', label: 'Phone', group: 'Office', match: /phone/ },
  { key: 'print', label: 'Printing', group: 'Office', match: /print/ },
  { key: 'tea', label: 'Tea', group: 'Office', match: /^tea/ },
  { key: 'repair', label: 'Repairs (office)', group: 'Office', match: /^rep[a-z]*ier|^repair/ },
  { key: 'misc', label: 'Miscellaneous', group: 'Office', match: /^misc/ },
  { key: 'service_centre', label: 'Service centre', group: 'Service & replacement', service: true, match: /service/ },
  { key: 'repl_freight', label: 'Replacement freight', group: 'Service & replacement', service: true, match: /repl/ },
  { key: 'advertisement', label: 'Advertisement', group: 'Marketing', match: /advert/ },
  { key: 'electrician_meet', label: 'Electrician meet', group: 'Marketing', match: /electr?ci?ian|electrician/ },
  { key: 'bank_interest', label: 'Bank interest', group: 'Finance', match: /bank|interest|intrest/ },
  { key: 'other_staff', label: 'Other staff (office, accounts)', group: 'Office', match: /staff/ },
  { key: 'left_sales_staff', label: 'Sales staff who left', group: 'Sales team', match: /(?!)/ },
  { key: 'repl_staff', label: 'Replacement staff', group: 'Service & replacement', service: true, match: /replacement staff/ },
  { key: 'labour', label: 'Labour', group: 'Dispatch & delivery', match: /labour/ },
  { key: 'godown', label: 'Godown & rent', group: 'Office', match: /godown|rent/ },
  { key: 'scheme', label: 'Schemes', group: 'Marketing', match: /scheme|coupon/ },
  { key: 'discount', label: 'Discounts', group: 'Marketing', match: /discount/ },
  { key: 'bank_charges', label: 'Bank charges', group: 'Finance', match: /charges/ },
  { key: 'insurance', label: 'Insurance', group: 'Finance', match: /insurance/ },
  { key: 'bad_debts', label: 'Bad debts', group: 'Finance', match: /bad debt/ },
  { key: 'legal', label: 'Legal & fees', group: 'Office', match: /legal|fees/ },
  { key: 'taxes', label: 'Taxes', group: 'Office', match: /tax/ },
  { key: 'round_off', label: 'Round off', group: 'Other', match: /r\/off|round off/ },
  { key: 'other', label: 'Other', group: 'Other', match: /(?!)/ },
];
export const GROUP_ORDER = ['Sales team', 'Dispatch & delivery', 'Office', 'Service & replacement', 'Marketing', 'Finance', 'Other'];
const HEAD_BY_KEY = new Map(HEADS.map((h) => [h.key, h]));
/** A head the sheet brought itself ("other:...") has no label of ours, so the sheet's own words are passed in. */
export const headOf = (key, sheetLabel = '') => HEAD_BY_KEY.get(key) || { key, label: sheetLabel || String(key).replace(/^other:/, '').replace(/_/g, ' ').trim() || 'Other', group: 'Other' };

const ORDERED = ['electrician_meet', 'sales_tour', 'sales_staff', 'travelling', 'dispatch_staff', 'account_staff', 'repl_freight', 'sales_freight', 'local_tempo', 'trans_tempo', 'service_centre']
  .map((k) => HEAD_BY_KEY.get(k)).concat(HEADS.filter((h) => !['electrician_meet', 'sales_tour', 'sales_staff', 'travelling', 'dispatch_staff', 'account_staff', 'repl_freight', 'sales_freight', 'local_tempo', 'trans_tempo', 'service_centre'].includes(h.key)));
export function headKeyOf(label) {
  const s = String(label || '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!s) return null;
  const h = ORDERED.find((x) => x.match.test(s));
  if (h) return h.key;
  return `other:${s.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]+/gu, '_').replace(/^_|_$/g, '')}`;
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const ymdOf = (v) => {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10).replace(/-/g, '');
  const m = /^(\d{1,2})[-./](\d{1,2})[-./](\d{4})$/.exec(String(v || '').trim());
  if (m) return `${m[3]}${m[2].padStart(2, '0')}${m[1].padStart(2, '0')}`;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || ''));
  return iso ? `${iso[1]}${iso[2]}${iso[3]}` : null;
};
export const fyStartOf = (ymd) => { const y = Number(ymd.slice(0, 4)); const m = Number(ymd.slice(4, 6)); return `${m >= 4 ? y : y - 1}0401`; };

export function readExpenseGrid(grid) {
  const rows = (grid || []).map((r) => (Array.isArray(r) ? r : []));
  const val = (c) => (c && typeof c === 'object' && !(c instanceof Date) ? c.value : c);
  const bad = (c) => !!(c && typeof c === 'object' && !(c instanceof Date) && c.error);
  const blocks = [];
  for (let r = 0; r < rows.length && !blocks.length; r++) {
    rows[r].forEach((c, k) => { if (/^\s*as\s*on\s*$/i.test(String(val(c) ?? ''))) { const d = ymdOf(val(rows[r][k + 1])); if (d) blocks.push({ headerRow: r, amountCol: k + 1, pctCol: k + 2, salesCol: k + 3, asOn: d }); } });
  }
  if (!blocks.length) throw Object.assign(new Error('This sheet has no "AS ON <date>" heading. Use the expense-ratio sheet layout: head, amount, %, sales.'), { status: 400 });
  const statements = blocks.map((b) => ({ asOn: b.asOn, from: fyStartOf(b.asOn), sales: null, lines: [] }));
  for (let r = blocks[0].headerRow + 1; r < rows.length; r++) {
    const row = rows[r];
    const label = String(val(row[blocks[0].amountCol - 2] ?? row[0]) ?? '').trim() || String(val(row[0]) ?? '').trim();
    blocks.forEach((b, i) => {
      const headLabel = String(val(row[b.amountCol - 1]) ?? '').trim() || label;
      if (!headLabel || /^total/i.test(headLabel)) return;
      const amountCell = row[b.amountCol]; const pctCell = row[b.pctCol]; const salesCell = val(row[b.salesCol]);
      if (isNum(salesCell) && salesCell > 0 && statements[i].sales == null) statements[i].sales = salesCell;
      const amount = val(amountCell);
      const unknown = !isNum(amount) || bad(amountCell) || (bad(pctCell) && isNum(amount) && amount === 0);
      statements[i].lines.push({ head: headKeyOf(headLabel), sheetLabel: headLabel, amount: unknown ? null : amount, unknown, firm: 'combined' });
    });
  }
  for (const s of statements) {
    if (!(s.sales > 0)) throw Object.assign(new Error(`The block "AS ON ${s.asOn}" has no sales figure in its last column.`), { status: 400 });
    s.lines = s.lines.filter((l) => l.head);
  }
  return statements;
}

export async function readExpenseWorkbook(buffer) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buffer); } catch { throw Object.assign(new Error('This Excel file is damaged or cut off. Open it in Excel, save it again and load that copy.'), { status: 400 }); }
  let lastError = null;
  for (const ws of wb.worksheets) {
    const grid = [];
    ws.eachRow({ includeEmpty: true }, (row, n) => {
      const cells = [];
      for (let c = 1; c <= Math.max(ws.columnCount, 1); c++) {
        const v = row.getCell(c).value;
        if (v && typeof v === 'object' && !(v instanceof Date)) {
          if ('formula' in v || 'sharedFormula' in v) {
            const res = v.result;
            cells.push(res && typeof res === 'object' && 'error' in res ? { value: null, error: res.error } : res === undefined ? { value: null, error: '#NO RESULT' } : res);
          } else if ('error' in v) cells.push({ value: null, error: v.error });
          else cells.push(v.text ?? (Array.isArray(v.richText) ? v.richText.map((t) => t.text).join('') : v.result ?? null));
        } else cells.push(v ?? null);
      }
      grid[n - 1] = cells;
    });
    try { return { sheet: ws.name, statements: readExpenseGrid([...grid].map((r) => r || [])) }; } catch (e) { lastError = e; }
  }
  throw lastError || Object.assign(new Error('The workbook is empty.'), { status: 400 });
}
