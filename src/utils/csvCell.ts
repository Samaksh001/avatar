/** Text that Excel would run as a formula (a shop called "=HYPERLINK(...)") gets a quote mark in front, so it stays text. Numbers and phones are left alone. */
export function csvSafe(v: any): string {
  const s = v === null || v === undefined ? '' : String(v);
  if (typeof v === 'number' || !/^[\s]*[=+\-@\t\r]/.test(s) || /^\s*[-+]?[\d\s,.]*%?$/.test(s)) return s;
  return `'${s}`;
}
/** One cell of a CSV file: safe text, quoted when it has a comma, a quote mark or a new line. */
export function csvCell(v: any): string {
  const s = csvSafe(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
/** Tells Excel that the file is UTF-8, so ₹ and Hindi names read correctly. */
export const CSV_BOM = String.fromCharCode(0xfeff);

const DAY = /^(\d{4})-?(\d{2})-?(\d{2})$/;
const DAY_SHOWN = /^(\d{2})-(\d{2})-(\d{4})$/;
/** "20261224", "2026-12-24" or "24-12-2026" as its parts, or null when it is not a day. */
export function dayParts(v: any): [string, string, string] | null {
  const s = String(v ?? ''); const shown = s.match(DAY_SHOWN);
  const m = shown ? [s, shown[3], shown[2], shown[1]] : s.match(DAY);
  return m && +m[1] >= 1900 && +m[1] < 2200 && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31 ? [m[1], m[2], m[3]] : null;
}
/** The columns that hold days: named as a date (or as "Last sale", "Due on"), and nothing in them but days and blanks. */
export function dateColumns(columns: { key: string; header: string }[], rows: any[]): Set<string> {
  const out = new Set<string>();
  for (const c of columns) {
    const named = /date|day/i.test(`${c.key} ${c.header}`);
    if (!named && !/\b(last|due|sold|bought|resolved|since|on)\b/i.test(`${c.key} ${c.header}`)) continue;
    let some = false;
    const all = rows.every((r) => { if (r?.__bold) return true; const v = r?.[c.key]; if (v === null || v === undefined || v === '') return true; if ((named || typeof v === 'string') && dayParts(v)) { some = true; return true; } return false; });
    if (all && some) out.add(c.key);
  }
  return out;
}
export const dayText = (v: any): string => { const p = dayParts(v); return p ? `${p[2]}-${p[1]}-${p[0]}` : v ?? ''; };
