import ExcelJS from 'exceljs';
import { brandText } from './companyProfileCore.mjs';
import * as Bulk from './bulkFormulaEditor.mjs';
import { COLUMNS, HISTORY_COLUMNS, importRowsOf } from './formulaImportCore.mjs';

function coerceCsvCell(raw) {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const asNumber = Number(trimmed);
  return Number.isFinite(asNumber) ? asNumber : raw;
}
function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const pushField = () => { row.push(coerceCsvCell(field)); field = ''; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += c;
      continue;
    }
    if (c === '"') inQuotes = true;
    else if (c === ',') pushField();
    else if (c === '\r') {  }
    else if (c === '\n') { pushField(); rows.push(row); row = []; }
    else field += c;
  }
  if (field !== '' || row.length) { pushField(); rows.push(row); }
  return rows;
}

export async function parseImportBufferCore(bytes, filename) {
  const isCsv = /\.csv$/i.test(filename || '');
  if (isCsv) {
    const text = new TextDecoder('utf-8').decode(bytes);
    return importRowsOf(parseCsvRows(text));
  }
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes);
  const sheet = wb.worksheets[0];
  if (!sheet) return [];
  const rowArrays = [];
  sheet.eachRow({ includeEmpty: true }, (row) => { rowArrays.push((row.values || []).slice(1)); });
  return importRowsOf(rowArrays);
}

export async function buildExportWorkbook({ field, rows, label }) {
  const wb = new ExcelJS.Workbook();
  wb.creator = brandText('Avatar BI');
  wb.created = new Date();
  const sheet = wb.addWorksheet(`${label} export`);
  sheet.columns = COLUMNS.map((c) => ({ header: c.header, key: c.key, width: c.width }));
  sheet.getRow(1).font = { bold: true };
  sheet.getRow(1).alignment = { vertical: 'middle', wrapText: true };
  for (const r of rows) sheet.addRow(r);
  const numericCols = ['computedValue', 'effectiveValue', 'overrideValue'];
  for (const key of numericCols) {
    const col = sheet.getColumn(COLUMNS.findIndex((c) => c.key === key) + 1);
    col.numFmt = '#,##0.00';
  }
  sheet.autoFilter = { from: 'A1', to: `${String.fromCharCode(64 + COLUMNS.length)}1` };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  return wb;
}

export async function buildTemplateWorkbook({ field }) {
  const cfg = Bulk.FIELD_MAP[field];
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet(`${cfg?.label || field} import template`);
  const templateCols = [
    { key: 'firm', header: 'Firm (must match exactly)', width: 24 },
    { key: 'ledgerName', header: 'Retailer (Ledger Name, must match exactly)', width: 34 },
    { key: 'overrideValue', header: `Override Value${cfg?.max != null ? ` (${cfg.min}-${cfg.max})` : cfg?.min != null ? ` (>= ${cfg.min})` : ''} -- blank clears the override`, width: 40 },
    { key: 'reason', header: 'Reason (optional)', width: 30 },
  ];
  sheet.columns = templateCols;
  sheet.getRow(1).font = { bold: true };
  sheet.getRow(1).alignment = { wrapText: true };
  sheet.addRow({ firm: 'Example Firm Name', ledgerName: 'Example Retailer Ledger Name', overrideValue: cfg?.min ?? 0, reason: 'Example reason -- delete this row' });
  const notes = wb.addWorksheet('Instructions');
  notes.columns = [{ key: 'text', width: 100 }];
  [
    `Import template for: ${cfg?.label || field}`,
    'Firm and Retailer (Ledger Name) must match an EXISTING retailer exactly -- unknown retailers are rejected, not created.',
    'Leave Override Value blank to CLEAR an existing override (reverts to the computed value).',
    cfg?.max != null ? `Override Value must be between ${cfg.min} and ${cfg.max}.` : cfg?.min != null ? `Override Value must be >= ${cfg.min}.` : '',
    'Duplicate (Firm, Retailer) rows in the same file are rejected -- fix the file and re-upload.',
    'Upload this file on the Bulk Formula Editor page -- you will see a validation preview with row-level errors before anything is applied.',
    'The entire import is applied atomically: if any row fails validation, NOTHING is applied until the file is corrected and re-validated.',
    'Every import creates a rollback-able batch, exactly like a bulk edit.',
  ].filter(Boolean).forEach((t) => notes.addRow([t]));
  return wb;
}

export async function buildHistoryWorkbook(rows) {
  const wb = new ExcelJS.Workbook();
  wb.creator = brandText('Avatar BI');
  wb.created = new Date();
  const sheet = wb.addWorksheet('Formula history');
  sheet.columns = HISTORY_COLUMNS.map((c) => ({ header: c.header, key: c.key, width: c.width }));
  sheet.getRow(1).font = { bold: true };
  for (const r of rows) sheet.addRow(r);
  sheet.autoFilter = { from: 'A1', to: `${String.fromCharCode(64 + HISTORY_COLUMNS.length)}1` };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  return wb;
}
