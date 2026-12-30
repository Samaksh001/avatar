/** True only for a day that is on the calendar: 2026-02-31 is not. */
export function isRealDate(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v ?? ''));
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return +m[1] >= 2000 && +m[1] <= 2100 && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}
/** YYYY-MM-DD or YYYYMMDD in, YYYYMMDD out. Empty text when it is not a real day. */
export function realYmd(v) {
  const s = String(v ?? '').trim();
  const iso = /^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}` : s.slice(0, 10);
  return (s.length === 8 || s.length === 10) && isRealDate(iso) ? iso.replace(/-/g, '') : '';
}
