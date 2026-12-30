
import { dateColumns, dayParts } from './csvCell';

const enc = new TextEncoder();

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf: Uint8Array): number {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.length; }
  return out;
}

class ByteWriter {
  private parts: number[] = [];
  u8(v: number) { this.parts.push(v & 0xff); }
  u16(v: number) { this.parts.push(v & 0xff, (v >>> 8) & 0xff); }
  u32(v: number) { this.parts.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff); }
  bytes(b: Uint8Array) { for (let i = 0; i < b.length; i++) this.parts.push(b[i]); }
  toBytes(): Uint8Array { return new Uint8Array(this.parts); }
  get length() { return this.parts.length; }
}

function escapeXml(s: string): string {
  // Excel refuses a file with control characters, and takes at most 32,767 characters in one cell.
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').slice(0, 32767).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]!));
}

function colLetter(n: number): string {
  let s = '';
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

interface ZipEntry { name: string; data: Uint8Array }

function buildZip(entries: ZipEntry[]): Uint8Array {
  const w = new ByteWriter();
  const centralRecords: { name: Uint8Array; crc: number; size: number; offset: number }[] = [];

  for (const entry of entries) {
    const nameBytes = enc.encode(entry.name);
    const crc = crc32(entry.data);
    const offset = w.length;
    w.u32(0x04034b50); w.u16(20); w.u16(0); w.u16(0); w.u16(0); w.u16(0x21);
    w.u32(crc); w.u32(entry.data.length); w.u32(entry.data.length);
    w.u16(nameBytes.length); w.u16(0);
    w.bytes(nameBytes); w.bytes(entry.data);
    centralRecords.push({ name: nameBytes, crc, size: entry.data.length, offset });
  }

  const centralStart = w.length;
  for (const rec of centralRecords) {
    w.u32(0x02014b50); w.u16(20); w.u16(20); w.u16(0); w.u16(0); w.u16(0); w.u16(0x21);
    w.u32(rec.crc); w.u32(rec.size); w.u32(rec.size);
    w.u16(rec.name.length); w.u16(0); w.u16(0); w.u16(0); w.u16(0); w.u32(0); w.u32(rec.offset);
    w.bytes(rec.name);
  }
  const centralSize = w.length - centralStart;

  w.u32(0x06054b50); w.u16(0); w.u16(0);
  w.u16(centralRecords.length); w.u16(centralRecords.length);
  w.u32(centralSize); w.u32(centralStart); w.u16(0);

  return w.toBytes();
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`;

const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;

const WORKBOOK_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`;

function workbookXml(sheetName: string): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${escapeXml(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`;
}

function cellXml(colIdx: number, rowIdx: number, value: any, bold = false): string {
  if (value === null || value === undefined || value === '') return '';
  const ref = `${colLetter(colIdx + 1)}${rowIdx + 1}`;
  const s = bold ? ' s="1"' : '';
  if (typeof value === 'number' && Number.isFinite(value)) return `<c r="${ref}"${s}><v>${value}</v></c>`;
  if (typeof value === 'boolean') return `<c r="${ref}"${s} t="b"><v>${value ? 1 : 0}</v></c>`;
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${escapeXml(String(value))}</t></is></c>`;
}

export const BOLD = '__bold';
const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd\\-mm\\-yyyy"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
const DATE_STYLE = 2;
/** A real Excel day, so the sheet can sort and filter by date. */
function dayCellXml(colIdx: number, rowIdx: number, value: any): string {
  const p = dayParts(value);
  if (!p) return cellXml(colIdx, rowIdx, value);
  const serial = Math.round((Date.UTC(+p[0], +p[1] - 1, +p[2]) - Date.UTC(1899, 11, 30)) / 864e5);
  return `<c r="${colLetter(colIdx + 1)}${rowIdx + 1}" s="${DATE_STYLE}"><v>${serial}</v></c>`;
}
/** Wide enough for the longest value, so no column shows #### or cut names. */
function widthOf(c: { key: string; header: string }, rows: any[], isDay: boolean): number {
  let n = String(c.header || '').length + 2;
  for (const r of rows) { const v = r?.[c.key]; if (v != null) n = Math.max(n, isDay ? 11 : String(v).length + 2); }
  return Math.min(50, Math.max(9, n));
}

function sheetXml(columns: { key: string; header: string }[], rows: any[], title?: string, styled = false): string {
  const top = title ? 1 : 0;
  const titleRow = title ? `<row r="1">${cellXml(0, 0, title, styled)}</row>` : '';
  const headerRow = `<row r="${top + 1}">${columns.map((c, ci) => cellXml(ci, top, c.header, styled)).join('')}</row>`;
  const days = dateColumns(columns, rows);
  const cols = `<cols>${columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${widthOf(c, rows, days.has(c.key))}" customWidth="1"/>`).join('')}</cols>`;
  const dataRows = rows.map((r, ri) => `<row r="${ri + top + 2}">${columns.map((c, ci) => (days.has(c.key) ? dayCellXml(ci, ri + top + 1, r[c.key]) : cellXml(ci, ri + top + 1, r[c.key], styled && !!r[BOLD]))).join('')}</row>`).join('');
  const lastCol = colLetter(columns.length || 1);
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:${lastCol}${rows.length + top + 1}"/>${columns.length ? cols : ''}<sheetData>${titleRow}${headerRow}${dataRows}</sheetData></worksheet>`;
}

export function exportXlsx(filename: string, columns: { key: string; header: string }[], rows: any[], sheetName = 'Sheet1', title?: string) {
  exportMultiSheetXlsx(filename, [{ name: sheetName, columns, rows, title }]);
}

function sanitizeSheetName(raw: string, used: Set<string>): string {
  let name = (raw || 'Sheet').replace(/[:\\/?*[\]]/g, ' ').trim().slice(0, 31) || 'Sheet';
  let n = name, i = 2;
  while (used.has(n.toLowerCase())) { const suffix = ` (${i++})`; n = name.slice(0, 31 - suffix.length) + suffix; }
  used.add(n.toLowerCase());
  return n;
}

function contentTypesXml(count: number, styled = false): string {
  const overrides = Array.from({ length: count }, (_, i) =>
    `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')
    + (styled ? '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' : '');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${overrides}</Types>`;
}
function multiWorkbookXml(names: string[]): string {
  const sheets = names.map((n, i) => `<sheet name="${escapeXml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets}</sheets></workbook>`;
}
function multiWorkbookRels(count: number, styled = false): string {
  const rels = Array.from({ length: count }, (_, i) =>
    `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')
    + (styled ? `<Relationship Id="rId${count + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` : '');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`;
}

export interface XlsxSheet { name: string; columns: { key: string; header: string }[]; rows: any[]; title?: string }

export function exportMultiSheetXlsx(filename: string, sheets: XlsxSheet[]) {
  const used = new Set<string>();
  const names = sheets.map((s) => sanitizeSheetName(s.name, used));
  const styled = true;
  const entries: ZipEntry[] = [
    { name: '[Content_Types].xml', data: enc.encode(contentTypesXml(sheets.length, styled)) },
    { name: '_rels/.rels', data: enc.encode(ROOT_RELS) },
    { name: 'xl/workbook.xml', data: enc.encode(multiWorkbookXml(names)) },
    { name: 'xl/_rels/workbook.xml.rels', data: enc.encode(multiWorkbookRels(sheets.length, styled)) },
    ...(styled ? [{ name: 'xl/styles.xml', data: enc.encode(STYLES_XML) }] : []),
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: enc.encode(sheetXml(s.columns, s.rows, s.title, styled)) })),
  ];
  const zipBytes = buildZip(entries);
  const blob = new Blob([zipBytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}

export const xlsxParts = {
  colLetter, escapeXml,
  workbook(sheets: { name: string; xml: string }[], stylesXml: string): Uint8Array {
    const used = new Set<string>();
    const names = sheets.map((s) => sanitizeSheetName(s.name, used));
    return buildZip([
      { name: '[Content_Types].xml', data: enc.encode(contentTypesXml(sheets.length, true)) },
      { name: '_rels/.rels', data: enc.encode(ROOT_RELS) },
      { name: 'xl/workbook.xml', data: enc.encode(multiWorkbookXml(names)) },
      { name: 'xl/_rels/workbook.xml.rels', data: enc.encode(multiWorkbookRels(sheets.length, true)) },
      { name: 'xl/styles.xml', data: enc.encode(stylesXml) },
      ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: enc.encode(s.xml) })),
    ]);
  },
};

export function parseCsvText(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cell = ''; let quoted = false;
  const src = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && src[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c !== ''));
}
const NUMBER = /^-?\d+(\.\d+)?$/;
export function exportCsvTextAsXlsx(filename: string, csvText: string, sheetName = 'Sheet1', title?: string) {
  const [head = [], ...body] = parseCsvText(csvText);
  const columns = head.map((h, i) => ({ key: String(i), header: h }));
  const plain = (s: string) => s.replace(/^'(?=\s*[=+\-@])/, ''); // the quote mark that keeps a CSV cell from running as a formula is not needed here
  const value = (s: string) => (NUMBER.test(s) && s.replace(/^-/, '').replace(/\..*/, '').length <= 9 &&!/^-?0\d/.test(s) ? Number(s) : s);
  const texts: Record<string, any>[] = body.map((r) => Object.fromEntries(columns.map((c, i) => [c.key, plain(r[i] ?? '')])));
  const days = dateColumns(columns, texts); // a day like 20261224 must not become a number
  const rows = texts.map((r) => Object.fromEntries(columns.map((c) => [c.key, days.has(c.key) ? r[c.key] : value(r[c.key])])));
  exportXlsx(filename.replace(/\.csv$/i, ''), columns, rows, sheetName, title);
}
