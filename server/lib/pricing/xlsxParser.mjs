import zlib from 'node:zlib';

function readZipEntries(buf) {
  const EOCD_SIG = 0x06054b50;
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= 0; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) { eocdOffset = i; break; }
  }
  if (eocdOffset === -1) throw new Error('Not a valid .xlsx file (zip End Of Central Directory record not found).');
  const cdEntryCount = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);

  const entries = new Map();
  const CDFH_SIG = 0x02014b50;
  let p = cdOffset;
  for (let i = 0; i < cdEntryCount; i++) {
    if (buf.readUInt32LE(p) !== CDFH_SIG) break;
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localHeaderOffset = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    entries.set(name, { localHeaderOffset, compSize, method });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function readZipEntry(buf, entry) {
  const LFH_SIG = 0x04034b50;
  const p = entry.localHeaderOffset;
  if (buf.readUInt32LE(p) !== LFH_SIG) throw new Error('Corrupt .xlsx file (bad zip local file header).');
  const nameLen = buf.readUInt16LE(p + 26);
  const extraLen = buf.readUInt16LE(p + 28);
  const dataStart = p + 30 + nameLen + extraLen;
  const compData = buf.subarray(dataStart, dataStart + entry.compSize);
  if (entry.method === 0) return compData;
  if (entry.method === 8) return zlib.inflateRawSync(compData);
  throw new Error(`Unsupported .xlsx internal compression method (${entry.method}) — only stored/deflate are supported.`);
}

function readZipText(buf, entries, name) {
  const entry = entries.get(name);
  if (!entry) return null;
  return readZipEntry(buf, entry).toString('utf8');
}

function unescapeXml(s) {
  return s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");
}
function colToIndex(ref) {
  const letters = ref.match(/^[A-Z]+/)[0];
  let col = 0;
  for (const ch of letters) col = col * 26 + (ch.charCodeAt(0) - 64);
  return col - 1;
}

function parseSharedStrings(xml) {
  if (!xml) return [];
  const items = [];
  const siRe = /<si>([\s\S]*?)<\/si>/g;
  let m;
  while ((m = siRe.exec(xml))) {
    const texts = [...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]);
    items.push(unescapeXml(texts.join('')));
  }
  return items;
}

function cellValue(blob, sst) {
  const typeM = blob.match(/\bt="([a-zA-Z]+)"/);
  const type = typeM ? typeM[1] : null;
  if (type === 's') {
    const v = blob.match(/<v>([\s\S]*?)<\/v>/);
    return v ? (sst[parseInt(v[1], 10)] ?? '') : '';
  }
  if (type === 'inlineStr') {
    const t = blob.match(/<t[^>]*>([\s\S]*?)<\/t>/);
    return t ? unescapeXml(t[1]) : '';
  }
  if (type === 'b') {
    const v = blob.match(/<v>([\s\S]*?)<\/v>/);
    return v ? (v[1] === '1' ? 'TRUE' : 'FALSE') : '';
  }
  const v = blob.match(/<v>([\s\S]*?)<\/v>/);
  if (!v) return '';
  if (type === 'str' || type === 'e') return unescapeXml(v[1]);
  const n = parseFloat(v[1]);
  return Number.isFinite(n) ? n : unescapeXml(v[1]);
}

export function listSheets(buffer) {
  const entries = readZipEntries(buffer);
  const workbookXml = readZipText(buffer, entries, 'xl/workbook.xml');
  const relsXml = readZipText(buffer, entries, 'xl/_rels/workbook.xml.rels');
  if (!workbookXml || !relsXml) throw new Error('Not a valid .xlsx file (missing xl/workbook.xml).');

  const relMap = new Map();
  for (const m of relsXml.matchAll(/<Relationship\b[^>]*\/>/g)) {
    const blob = m[0];
    const idM = blob.match(/\bId="([^"]+)"/);
    const targetM = blob.match(/\bTarget="([^"]+)"/);
    if (idM && targetM) relMap.set(idM[1], targetM[1]);
  }

  const sheets = [];
  for (const m of workbookXml.matchAll(/<sheet\b[^>]*\/>/g)) {
    const blob = m[0];
    const nameM = blob.match(/\bname="([^"]+)"/);
    const ridM = blob.match(/\br:id="([^"]+)"/);
    if (!nameM || !ridM) continue;
    let target = relMap.get(ridM[1]);
    if (!target) continue;
    target = target.replace(/^\/?/, '');
    if (!target.startsWith('xl/')) target = `xl/${target}`;
    sheets.push({ name: unescapeXml(nameM[1]), file: target });
  }
  if (sheets.length === 0) throw new Error('No sheets found in this workbook.');
  return sheets;
}

export function parseSheetGrid(buffer, sheetFile) {
  const entries = readZipEntries(buffer);
  const sheetXml = readZipText(buffer, entries, sheetFile);
  if (!sheetXml) throw new Error(`Sheet part "${sheetFile}" not found in this workbook.`);
  const sst = parseSharedStrings(readZipText(buffer, entries, 'xl/sharedStrings.xml'));

  const rows = new Map();
  const rowRe = /<row\b[^>]*\br="(\d+)"[^>]*>([\s\S]*?)<\/row>/g;
  let rm;
  while ((rm = rowRe.exec(sheetXml))) {
    const rowNum = parseInt(rm[1], 10);
    const cellBlobRe = /<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g;
    const cells = [];
    let cm;
    while ((cm = cellBlobRe.exec(rm[2]))) {
      const blob = cm[0];
      const refM = blob.match(/\br="([A-Z]+\d+)"/);
      if (!refM) continue;
      cells[colToIndex(refM[1])] = cellValue(blob, sst);
    }
    rows.set(rowNum, cells);
  }
  const maxRow = rows.size ? Math.max(...rows.keys()) : 0;
  const grid = [];
  for (let r = 1; r <= maxRow; r++) grid.push(rows.get(r) || []);
  return grid;
}

export function detectHeaderRow(grid, maxScan = 15) {
  const isTextish = (v) => typeof v === 'string' && v.trim() !== '' && Number.isNaN(Number(v));
  let best = 0, bestScore = -1;
  for (let r = 0; r < Math.min(maxScan, grid.length); r++) {
    const row = grid[r] || [];
    const nonEmpty = row.filter((c) => c !== undefined && String(c).trim() !== '').length;
    if (nonEmpty < 2) continue;
    const textCount = row.filter(isTextish).length;
    const next = grid[r + 1] || [];
    const nextNonEmpty = next.filter((c) => c !== undefined && String(c).trim() !== '').length;
    const score = textCount * 2 + nonEmpty + (nextNonEmpty >= nonEmpty * 0.5 ? 5 : 0);
    if (score > bestScore) { bestScore = score; best = r; }
  }
  return best;
}

function lastMeaningfulCol(rows) {
  let last = -1;
  for (const r of rows) {
    for (let i = r.length - 1; i > last; i--) {
      if (r[i] !== undefined && String(r[i]).trim() !== '') { last = Math.max(last, i); break; }
    }
  }
  return last;
}

export function dedupeHeaders(names) {
  const seen = new Map();
  return names.map((raw) => {
    const name = raw;
    const count = (seen.get(name) || 0) + 1;
    seen.set(name, count);
    return count > 1 ? `${name} (${count})` : name;
  });
}

export function gridToColumnsAndRows(grid, headerRowIndex) {
  const headerRow = grid[headerRowIndex] || [];
  const rawDataRows = grid.slice(headerRowIndex + 1);
  const width = Math.max(lastMeaningfulCol([headerRow]), lastMeaningfulCol(rawDataRows)) + 1;
  const rawNames = [];
  for (let c = 0; c < width; c++) {
    const h = headerRow[c];
    rawNames.push(h !== undefined && String(h).trim() !== '' ? String(h).trim() : `Column ${c + 1}`);
  }
  const columns = dedupeHeaders(rawNames);
  const dataRows = rawDataRows
    .filter((r) => r.some((c) => c !== undefined && String(c).trim() !== ''))
    .map((r) => columns.map((_, i) => (r[i] === undefined || r[i] === null ? '' : String(r[i]).trim())));
  return { columns, rows: dataRows };
}

function rowsAboveHeaderWarning(grid, headerRowIndex) {
  if (headerRowIndex <= 0) return null;
  const above = grid.slice(0, headerRowIndex);
  const nonEmptyRows = above.filter((r) => r.some((c) => c !== undefined && String(c).trim() !== ''));
  if (nonEmptyRows.length < 2) return null; 
  return `${nonEmptyRows.length} non-blank row(s) exist above the header row used for this import and will NOT be imported — this sheet may contain more than one table stacked vertically. Review rows 1-${headerRowIndex} in the original file.`;
}

export function parseXlsxSheet(buffer, sheetFile, headerRowIndex) {
  const grid = parseSheetGrid(buffer, sheetFile);
  const headerRow = headerRowIndex != null ? headerRowIndex : detectHeaderRow(grid);
  const { columns, rows } = gridToColumnsAndRows(grid, headerRow);
  return {
    columns, rows, grid, headerRowIndex: headerRow, totalGridRows: grid.length,
    warning: rowsAboveHeaderWarning(grid, headerRow),
  };
}
