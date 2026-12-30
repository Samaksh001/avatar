import { BOLD } from '../../utils/xlsxExport';
import type { GridColumn, GridSheet } from '../../utils/gridXlsx';
import type { AttendanceDay, DayPerson } from '../../types/fieldForce';

const DOW = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const ymd = (d: string) => String(d).replace(/\D/g, '').slice(0, 8);
export const dowOf = (d: string) => { const s = ymd(d); return DOW[new Date(Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8))).getUTCDay()] || ''; };
const add = (rows: any[], k: string) => rows.reduce((n, r) => n + (Number(r[k]) || 0), 0);
const hours = (min: number) => (min > 0 ? `${Math.floor(min / 60)}h ${String(Math.round(min % 60)).padStart(2, '0')}m` : '');
const total = (rows: any[], label: string, keys: string[], extra: any = {}) => ({ [BOLD]: true, ...Object.fromEntries(keys.map((k) => [k, add(rows, k)])), ...extra, ...{ [label]: 'TOTAL' } });

export interface VisitLine {
  person: string; company: string; date: string; shop: string; in: string; out: string;
  minutes: number | null; state: string; order: boolean; orderRef: string; reason: string; distance: string; flag: string; map: string; note: string;
}
export function visitSheets(lines: VisitLine[]): GridSheet[] {
  const names = [...new Set(lines.map((l) => l.person))].sort((a, b) => a.localeCompare(b));
  const summary: any[] = [], sheets: GridSheet[] = [];
  const columns: GridColumn[] = [
    { key: 'date', header: 'DATE', width: 12, kind: 'date' }, { key: 'day', header: 'DAY', width: 7 }, { key: 'shop', header: 'SHOP', width: 42 },
    { key: 'in', header: 'IN', width: 10 }, { key: 'out', header: 'OUT', width: 10 }, { key: 'minutes', header: 'MINUTES', width: 14 },
    { key: 'order', header: 'ORDER', width: 9 }, { key: 'orderRef', header: 'ORDER NO.', width: 12 }, { key: 'reason', header: 'REASON', width: 22 }, { key: 'distance', header: 'FROM SHOP', width: 11 },
    { key: 'flag', header: 'TO CHECK', width: 24 }, { key: 'map', header: 'MAP', width: 7, kind: 'link' }, { key: 'note', header: 'NOTE', width: 46 },
  ];
  for (const name of names) {
    const mine = lines.filter((l) => l.person === name).sort((a, b) => ymd(a.date).localeCompare(ymd(b.date)));
    const timed = mine.filter((l) => l.minutes != null);
    const minutes = add(timed, 'minutes'), orders = mine.filter((l) => l.order).length, days = new Set(mine.map((l) => ymd(l.date))).size;
    summary.push({ name, company: mine[0].company, days, visits: mine.length, shops: new Set(mine.map((l) => l.shop)).size, orders, rate: Math.round((orders / mine.length) * 100), time: hours(minutes), minutes, avg: timed.length ? Math.round(minutes / timed.length) : 0 });
    sheets.push({ name, columns, rows: [
      ...mine.map((l) => ({ ...l, date: ymd(l.date), day: dowOf(l.date), minutes: l.minutes ?? l.state, order: l.order ? 'Yes' : 'No' })),
      { [BOLD]: true, date: 'TOTAL', shop: `${mine.length} visits`, minutes, order: orders },
    ] });
  }
  const all = add(summary, 'minutes');
  return [{ name: 'Summary', columns: [
    { key: 'name', header: 'SALESMAN', width: 24 }, { key: 'company', header: 'COMPANY', width: 12 }, { key: 'days', header: 'DAYS', width: 8 }, { key: 'visits', header: 'VISITS', width: 9 },
    { key: 'shops', header: 'SHOPS', width: 9 }, { key: 'orders', header: 'ORDERS', width: 9 }, { key: 'rate', header: 'ORDER %', width: 10 }, { key: 'time', header: 'TIME AT SHOPS', width: 16 }, { key: 'avg', header: 'MINUTES A VISIT', width: 17 },
  ], rows: [...summary, total(summary, 'name', ['days', 'visits', 'shops', 'orders'], { time: hours(all), rate: add(summary, 'visits') ? Math.round((add(summary, 'orders') / add(summary, 'visits')) * 100) : 0 })] }, ...sheets];
}

const STATUS: Record<DayPerson['status'], string> = { present: 'Present', orders: 'Orders, no visit', office: 'Office', off: 'Off', absent: 'Absent', unmarked: 'Not marked' };
export const FARE: Record<string, string> = { 'no-list': 'No fare list yet', 'not-listed': 'Town not on fare list' };
const WORKED = new Set(['present', 'orders', 'office']);
export function attendanceSheets(days: AttendanceDay[], fmt: { clock: (at: string | null) => string; title: (t: string) => string }): GridSheet[] {
  const inOrder = [...days].sort((a, b) => a.date.localeCompare(b.date));
  const people = new Map<string, { name: string; company: string; rows: any[]; shops: any[] }>();
  const away: any[] = [];
  const some = (n?: number) => n || '';
  for (const d of inOrder) for (const p of d.people) {
    const name = fmt.title(p.name), date = ymd(d.date), day = dowOf(d.date);
    if (!WORKED.has(p.status)) { away.push({ date, day, name, company: p.company || '', status: p.noLogin && p.status === 'unmarked' ? 'No app login' : p.status === 'unmarked' ? 'No check-in or visit' : STATUS[p.status] }); continue; }
    const one = people.get(p.key) || { name, company: p.company || '', rows: [], shops: [] };
    const city = [p.city, ...p.otherCities].filter(Boolean).map((c) => fmt.title(c || '')).join(', ') || (p.status === 'office' ? 'Office' : p.visits ? 'Not known' : '');
    one.rows.push({
      name, company: one.company, date, day, city, in: fmt.clock(p.inTime), out: fmt.clock(p.outTime) || fmt.clock(p.lastShopLeft), visits: p.visits, orders: p.orders, late: some(p.lateMinutes),
      note: [p.status === 'orders' ? 'Orders, no visit' : '', p.fromVisits ? 'No check-in, from visits' : '', p.note].filter(Boolean).join(' · '),
    });
    if (!p.list.length) one.shops.push({ date, day, city, shop: p.status === 'office' ? 'Office' : 'No shop visit' });
    for (const v of p.list) one.shops.push({ date, day, city: fmt.title(v.city || '') || 'Not known', shop: v.shop, in: fmt.clock(v.timeIn), out: fmt.clock(v.timeOut), min: v.minutes ?? '', order: v.order ? 'Yes' : 'No', reason: v.order ? '' : v.reason || '', visit: 1, ordered: v.order ? 1 : 0 });
    people.set(p.key, one);
  }
  const list = [...people.values()].sort((a, b) => a.name.localeCompare(b.name));
  const every = list.flatMap((x) => x.rows);
  const sums = ['visits', 'orders'];
  const manyDays = inOrder.length > 1;
  return [
    { name: 'Day by day', columns: [
      { key: 'name', header: 'SALESMAN', width: 24 }, { key: 'company', header: 'COMPANY', width: 11 }, { key: 'date', header: 'DATE', width: 12, kind: 'date' }, { key: 'day', header: 'DAY', width: 7 }, { key: 'city', header: 'CITY', width: 32 },
      { key: 'in', header: 'IN', width: 10 }, { key: 'out', header: 'OUT', width: 10 }, { key: 'visits', header: 'VISITS', width: 9 }, { key: 'orders', header: 'ORDERS', width: 9 }, { key: 'late', header: 'LATE (MIN)', width: 12 }, { key: 'note', header: 'NOTE', width: 44 },
    ], rows: [
      ...list.flatMap((x) => (manyDays ? [...x.rows, total(x.rows, 'name', sums, { city: `${x.rows.length} day${x.rows.length === 1 ? '' : 's'}` })].map((r, i) => (i === x.rows.length ? { ...r, name: `${x.name} total` } : r)) : x.rows)),
      total(every, 'name', sums),
    ] },
    ...list.map((x) => ({ name: x.name, columns: [
      { key: 'date', header: 'DATE', width: 12, kind: 'date' as const }, { key: 'day', header: 'DAY', width: 7 }, { key: 'city', header: 'CITY', width: 20 }, { key: 'shop', header: 'SHOP', width: 44 },
      { key: 'in', header: 'IN', width: 10 }, { key: 'out', header: 'OUT', width: 10 }, { key: 'min', header: 'MINUTES', width: 10 }, { key: 'order', header: 'ORDER', width: 9 }, { key: 'reason', header: 'WHY NO ORDER', width: 26 },
    ], rows: [...x.shops, { [BOLD]: true, date: 'TOTAL', shop: `${add(x.shops, 'visit')} visits`, min: add(x.shops, 'min'), order: add(x.shops, 'ordered') }] })),
    ...(away.length ? [{ name: 'Not at work', columns: [{ key: 'date', header: 'DATE', width: 12, kind: 'date' as const }, { key: 'day', header: 'DAY', width: 7 }, { key: 'name', header: 'SALESMAN', width: 24 }, { key: 'company', header: 'COMPANY', width: 11 }, { key: 'status', header: 'WHY', width: 22 }], rows: away }] : []),
  ];
}
