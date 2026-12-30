const NOON = 12;
const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

export function cleanCell(value) {
  if (value == null) return '';
  return String(value.text ?? value.result ?? value).replace(/\s+/g, ' ').trim();
}

const dayOf = (y, m, d) => { const at = new Date(y, m, d, NOON); return at.getFullYear() === y && at.getMonth() === m && at.getDate() === d ? at : null; };
/** The pickup date in a register cell. `error` is set when it cannot be a pickup date: no such day, too old or still to come. */
export function parsePickedDate(raw, fallback = new Date()) {
  const found = readDate(raw, fallback);
  if (found.error || found.approximate) return found;
  if (found.at.getFullYear() < 2000) return { ...found, error: 'is too old' };
  const end = new Date(fallback); end.setHours(23, 59, 59, 999);
  return found.at > end ? { ...found, error: 'is in the future' } : found;
}
function readDate(raw, fallback) {
  const noSuchDay = { at: fallback, approximate: true, reason: 'no such day', error: 'is not a real date' };
  const text = cleanCell(raw);
  if (!text) return { at: fallback, approximate: true, reason: 'no date in register' };
  if (/^\d+(\.\d+)?$/.test(text)) {
    const serial = Number(text);
    if (serial > 20000 && serial < 60000) {
      const utc = new Date(Date.UTC(1899, 11, 30) + Math.round(serial) * 86400000);
      return { at: new Date(utc.getUTCFullYear(), utc.getUTCMonth(), utc.getUTCDate(), NOON), approximate: false, reason: '' };
    }
    return { at: fallback, approximate: true, reason: `"${text}" is a bare number, not a date` };
  }
  const fy = text.match(/^(\d{4})\s*-\s*(\d{2,4})$/);
  if (fy) return { at: new Date(Number(fy[1]), 3, 1, NOON), approximate: true, reason: `financial year ${text}` };
  const dmy = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/);
  if (dmy) { const at = dayOf(Number(dmy[3]) + (dmy[3].length === 2 ? 2000 : 0), Number(dmy[2]) - 1, Number(dmy[1])); return at ? { at, approximate: false, reason: '' } : noSuchDay; }
  const ymd = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?=$|[T\s])/);
  if (ymd) { const at = dayOf(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3])); return at ? { at, approximate: false, reason: '' } : noSuchDay; }
  const dMonY = text.match(/^(\d{1,2})[-/. ]+([A-Za-z]{3})[a-z]*[-/., ]+(\d{4}|\d{2})$/);
  if (dMonY && MONTHS[dMonY[2].toLowerCase()] !== undefined) {
    const at = dayOf(Number(dMonY[3]) + (dMonY[3].length === 2 ? 2000 : 0), MONTHS[dMonY[2].toLowerCase()], Number(dMonY[1]));
    return at ? { at, approximate: false, reason: '' } : noSuchDay;
  }
  const named = text.match(/\b([A-Za-z]{3})\s+(\d{1,2})\s+(\d{4})\b/);
  if (named && MONTHS[named[1].toLowerCase()] !== undefined) {
    const at = dayOf(Number(named[3]), MONTHS[named[1].toLowerCase()], Number(named[2]));
    return at ? { at, approximate: false, reason: '' } : noSuchDay;
  }
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime()) && /^\d{1,4}\s*[-/. ]\s*\w{1,9}\s*[-/. ,]\s*\d{1,4}$/.test(text)) return noSuchDay;
  if (!Number.isNaN(parsed.getTime())) return { at: parsed, approximate: false, reason: '' };
  return { at: fallback, approximate: true, reason: `unrecognised date "${text}"` };
}

export function parseStatus(raw) {
  const text = cleanCell(raw).toUpperCase();
  if (!text) return { received: false, missing: false, pendingCases: null, note: '' };
  const missing = /MISSING|NO CHAT ENTRY|NO .* ENTRY FOUND/.test(text);
  const received = /\bREC[DE]?\b|\bRCD\b|\bRECD\b/.test(text);
  const pendingMatch = text.match(/(\d+)\s*CS(?!\s*RE?C)/);
  const explicitPending = /PENDING/.test(text);
  const pendingCases = pendingMatch ? Number(pendingMatch[1]) : null;
  return {
    received: received && !explicitPending,
    missing,
    pendingCases,
    note: cleanCell(raw),
  };
}

export function parseLocation(raw) {
  const text = cleanCell(raw);
  const upper = text.toUpperCase();
  if (!text) return { holdingLocation: 'WITH_PICKUP', transportName: '', details: '' };
  if (/^OFFICE\b|\bOFFICE$|GODOWN/.test(upper)) return { holdingLocation: 'AT_OFFICE', transportName: '', details: text };
  if (/TRANSPORT|ROAD LINE|BY HAND/.test(upper)) {
    return { holdingLocation: /BY HAND/.test(upper) ? 'AT_OFFICE' : 'AT_TRANSPORT', transportName: text, details: text };
  }
  return { holdingLocation: 'AT_RETAILER', transportName: '', details: text };
}

export function normaliseCode(raw) {
  const text = cleanCell(raw);
  if (!text) return '';
  return text
    .replace(/(?<=\d)\s*to\s*(?=\d)|\s+to\s+/gi, '-')
    .replace(/\s*&\s*/g, ' & ')
    .replace(/-{2,}/g, '-')
    .replace(/\s*-\s*/g, '-')
    .toUpperCase();
}

/** The row with parcel codes taken out of the code itself and out of every text that repeats it. */
export function withoutCodes(row, codes) {
  const esc = (c) => String(c).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const find = new RegExp(`(?<![\\p{L}\\p{N}])(?:${codes.filter(Boolean).map(esc).join('|') || '(?!)'})(?![\\p{L}\\p{N}])`, 'giu');
  const out = { ...row };
  for (const key of ['notes', 'note', 'reason', 'requested_item_name', 'item_names']) {
    if (typeof out[key] === 'string') out[key] = out[key].replace(/(replacement register) \(CN [^)]*\)/g, '$1').replace(find, '••••').replace(/ {2,}/g, ' ').replace(/ \./g, '.').trim();
  }
  if ('code' in out) Object.assign(out, { code: '', code_hidden: true });
  return out;
}

export function mapRegisterRows(rows, { now = new Date() } = {}) {
  const entries = [];
  const skipped = [];
  let lastDateCell = '';
  let first = true;
  for (const [index, row] of rows.entries()) {
    const cells = Array.isArray(row) ? row : [];
    const party = cleanCell(cells[1]);
    const codeRaw = cleanCell(cells[2]);
    const code = normaliseCode(codeRaw);
    const heading = first && cells.some((c) => cleanCell(c));
    if (heading) first = false;
    if (!party || !code) { if (party || codeRaw) skipped.push({ line: index + 1, reason: 'no party name and CN pair', party, code: codeRaw }); continue; }
    // The top row is a heading when its date cell holds words, whatever the columns are called.
    const dateCell = cleanCell(cells[0]);
    if (/^CN\s*NO\.?$/i.test(codeRaw) || (heading && (/^(cn|code|cn number|parcel code|bill no\.?)$/i.test(codeRaw) || (/\p{L}/u.test(dateCell) && parsePickedDate(dateCell, now).reason.startsWith('unrecognised'))))) { skipped.push({ line: index + 1, reason: 'header row', party, code: codeRaw }); continue; }
    const ownDateCell = cleanCell(cells[0]);
    if (ownDateCell) lastDateCell = ownDateCell;
    const date = parsePickedDate(ownDateCell || lastDateCell, now);
    if (date.error) { skipped.push({ line: index + 1, reason: `the date ${ownDateCell || lastDateCell} ${date.error}`, party, code: codeRaw, bad: true }); continue; }
    const status = parseStatus(cells[3]);
    const location = parseLocation(cells[4]);
    const noteParts = [
      'Imported from the replacement register.', // the code itself is kept off the notes: the office must read it on the parcel
      status.note ? `Register status: ${status.note}.` : '',
      location.details ? `Register location: ${location.details}.` : '',
      date.approximate ? `Pickup date is approximate — ${date.reason}.` : '',
      status.missing ? 'Register marks this lot as MISSING / no entry found.' : '',
    ].filter(Boolean);
    entries.push({
      line: index + 1,
      code,
      partyName: party,
      pickedAt: date.at,
      pickedAtApproximate: date.approximate,
      received: status.received,
      missing: status.missing,
      pendingCases: status.pendingCases,
      holdingLocation: location.holdingLocation,
      transportName: location.transportName,
      locationDetails: location.details,
      notes: noteParts.join(' '),
    });
  }
  return { entries, skipped };
}

/** `mine` keeps the parcels of the company this register belongs to: the same CN in another company is another parcel. */
export function importRegisterEntries({ entries, firm, author, CustomerOps, onCreated, mine = (rows) => rows }) {
  const inCompany = mine(CustomerOps.listReplacementBundles(firm).rows || []);
  const ids = new Set(inCompany.map((r) => Number(r.id)));
  const existing = new Set(inCompany.map((r) => String(r.code || '').toUpperCase()));
  const created = [];
  const duplicates = [];
  const failed = [];
  for (const entry of entries) {
    if (existing.has(entry.code)) { duplicates.push({ line: entry.line, code: entry.code, party: entry.partyName }); continue; }
    const caseResult = CustomerOps.createReplacementCase({
      firm,
      customerName: entry.partyName,
      requestedItemName: `Replacement lot CN ${entry.code}`,
      reason: entry.notes,
      author,
    });
    if (!caseResult?.ok) { failed.push({ line: entry.line, code: entry.code, error: caseResult?.error || 'could not create the case' }); continue; }
    const bundleResult = CustomerOps.createReplacementBundle({
      firm,
      replacementId: caseResult.id,
      code: entry.code,
      partyName: entry.partyName,
      holdingLocation: entry.holdingLocation,
      statusFromPlace: true,
      transportName: entry.transportName,
      locationDetails: entry.locationDetails,
      notes: entry.notes,
      author,
      otherCompany: (id) => !ids.has(Number(id)),
    });
    if (!bundleResult?.ok) {
      // Do not leave a case behind without its parcel.
      try { CustomerOps.deleteReplacementCase?.({ firm, replacementId: caseResult.id, author }); } catch {}
      failed.push({ line: entry.line, code: entry.code, error: bundleResult?.error || 'could not create the parcel' }); continue;
    }
    CustomerOps.setReplacementBundlePickedAt({ firm, bundleId: bundleResult.id, pickedAt: entry.pickedAt.toISOString(), received: entry.received });
    onCreated?.(caseResult.id);
    ids.add(Number(bundleResult.id));
    existing.add(entry.code);
    created.push(entry.code);
  }
  return { ok: true, created: created.length, duplicates: duplicates.length, duplicateRows: duplicates, failed, createdCodes: created };
}

/** CSV rows. A cell in quotes may hold commas, quotes (written twice) and new lines. */
export function parseCsv(text) {
  const rows = []; let row = []; let cell = ''; let quoted = false;
  const s = String(text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) { if (ch !== '"') cell += ch; else if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (ch === '"' && !cell.trim()) { quoted = true; cell = ''; }
    else if (ch === ',') { row.push(cell.trim()); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; row.push(cell.trim()); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
  return rows;
}

export async function parseRegisterBuffer(bytes, filename, ExcelJS) {
  if (/\.csv$/i.test(filename || '')) {
    const text = new TextDecoder('utf-8').decode(bytes);
    return parseCsv(text);
  }
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes);
  const sheet = wb.worksheets[0];
  if (!sheet) return [];
  const rows = [];
  sheet.eachRow({ includeEmpty: true }, (row) => { rows.push((row.values || []).slice(1, 6)); });
  return rows;
}
