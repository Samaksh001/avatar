/**
 * The period to compare with. From the 1st of a month: the same days of the month(s) before, so 1-29 December is
 * compared with 1-29 November. Any other dates: the same number of days just before.
 * A period that is not over yet is cut at today first.
 */
export function periodBefore(range, today) {
  const from = String(range?.from || ''), to = String(range?.to || '');
  if (!/^\d{8}$/.test(from) || !/^\d{8}$/.test(to) || from === '00000000' || to === '99999999' || from > to) return null;
  const fmt = (d) => `${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}`;
  const day = (s) => new Date(+s.slice(0,4), +s.slice(4,6)-1, +s.slice(6,8));
  const f = day(from), t = day(to);
  const running = from <= today && today < to;
  const lastDay = running ? day(today) : t;
  if (f.getDate() === 1) {
    const monthsTo = (d) => (d.getFullYear() - f.getFullYear()) * 12 + (d.getMonth() - f.getMonth()) + 1;
    // A quarter, half year or year is compared with the one before it. Other running dates only count the months so far.
    const months = [3, 6, 12].includes(monthsTo(t)) && f.getMonth() % 3 === 0 ? monthsTo(t) : monthsTo(lastDay);
    const monthEnd = (y, m) => new Date(y, m + 1, 0).getDate();
    const y = lastDay.getFullYear(), m = lastDay.getMonth() - months;
    const endsMonth = !running && lastDay.getDate() === monthEnd(y, lastDay.getMonth());
    const last = monthEnd(y, m);
    return { from: fmt(new Date(f.getFullYear(), f.getMonth() - months, 1)), to: fmt(new Date(y, m, endsMonth ? last : Math.min(lastDay.getDate(), last))) };
  }
  // A running week goes back a whole week, so the same weekdays are compared.
  const week = Math.round((t - f) / 86400000) === 6;
  const lenDays = week ? 7 : Math.round((lastDay - f) / 86400000) + 1;
  const pf = new Date(f); pf.setDate(pf.getDate() - lenDays);
  const pt = new Date(lastDay); pt.setDate(pt.getDate() - lenDays);
  return { from: fmt(pf), to: fmt(pt) };
}
