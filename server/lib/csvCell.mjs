/** One cell of a CSV file. Text that Excel would run as a formula gets a quote mark in front, so it stays text. */
export function csvCell(v) {
  let s = v === null || v === undefined ? '' : String(v);
  if (typeof v !== 'number' && /^[\s]*[=+\-@\t\r]/.test(s) && !/^\s*[-+]?[\d\s,.]*%?$/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
