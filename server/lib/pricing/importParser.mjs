import { listSheets as listXlsxSheets, parseXlsxSheet, dedupeHeaders } from './xlsxParser.mjs';
export * from './importParserCore.mjs';

export function parseCsv(text) {
  const rows = [];
  let row = [], field = '', inQuotes = false;
  const src = text.replace(/^﻿/, ''); 
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; } else { inQuotes = false; }
      } else field += c;
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      row.push(field); field = '';
    } else if (c === '\n') {
      row.push(field); field = '';
      rows.push(row); row = [];
    } else if (c === '\r') {
    } else field += c;
  }
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
  const nonEmpty = rows.filter((r) => r.some((c) => c.trim() !== ''));
  if (nonEmpty.length === 0) return { columns: [], rows: [] };
  const columns = dedupeHeaders(nonEmpty[0].map((c) => c.trim()));
  const dataRows = nonEmpty.slice(1).map((r) => columns.map((_, i) => (r[i] ?? '').trim()));
  return { columns, rows: dataRows };
}

function isXlsxFile(filename = '', mimeType = '') {
  const lower = filename.toLowerCase();
  return lower.endsWith('.xlsx') || lower.endsWith('.xls') || mimeType.includes('spreadsheet') || mimeType.includes('excel');
}

export function listWorkbookSheets(buffer, { filename = '', mimeType = '' } = {}) {
  if (isXlsxFile(filename, mimeType)) {
    return { format: 'xlsx', sheets: listXlsxSheets(buffer).map((s, i) => ({ name: s.name, index: i })) };
  }
  return { format: 'csv', sheets: [{ name: filename || 'CSV file', index: 0 }] };
}

export function parseWorkbookSheet(buffer, { filename = '', mimeType = '', sheetIndex = 0, headerRowIndex } = {}) {
  if (isXlsxFile(filename, mimeType)) {
    const sheets = listXlsxSheets(buffer);
    const sheet = sheets[sheetIndex];
    if (!sheet) throw new Error('Sheet not found in this workbook.');
    const parsed = parseXlsxSheet(buffer, sheet.file, headerRowIndex);
    if (parsed.columns.length === 0) throw new Error(`Sheet "${sheet.name}" appears to be empty.`);
    return { ...parsed, format: 'xlsx', sheetName: sheet.name, rowCount: parsed.rows.length };
  }
  const text = buffer.toString('utf8');
  const { columns, rows } = parseCsv(text);
  if (columns.length === 0) throw new Error('Could not read this file as CSV. Please check the file and try again.');
  return { columns, rows, format: 'csv', sheetName: filename || 'CSV file', rowCount: rows.length, headerRowIndex: 0, totalGridRows: rows.length + 1, warning: null, grid: null };
}
