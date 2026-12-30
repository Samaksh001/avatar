
import { profile } from '../companyProfileCore.mjs';

const DOW = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// Letters and digits of every language, so a town in Hindi stays.
export const normTown = (s) => String(s ?? '').normalize('NFC').toUpperCase().replace(/[^\p{L}\p{M}\p{N}/ ]+/gu, ' ').replace(/\s+/g, ' ').trim();

export function dayKind(town) {
  const t = normTown(town);
  if (!t) return 'blank';
  if (/^(OFF|SUNDAY|WEEKLY OFF|W O)$/.test(t)) return 'off';
  if (/^(A|ABSENT|LEAVE|L|DISCONTINUE|DISCOUNTINUE)$/.test(t)) return 'absent';
  if (/^OFFICE\b/.test(t)) return 'office';
  if (/HOLIDAY|JAYANTI|DIWALI|DEEPAWALI|DUSSEHRA|DASHEHRA|HOLI\b|BHAI DOOJ|GOVARDHAN|CHHATH|EID|CHRISTMAS|REPUBLIC|INDEPENDENCE/.test(t)) return 'holiday';
  if (/^LOCAL\b/.test(t)) return 'local';
  return 'tour';
}

// The company's own short town names, from Company settings.
const fullTown = (t) => { const hit = Object.entries(profile().field.townShorts).find(([short]) => normTown(short) === t); return hit ? normTown(hit[1]) : t; };
export function fareFor(fares, town) {
  const t = normTown(town);
  if (!t) return null;
  const list = (fares || []).map((f) => ({ ...f, key: normTown(f.town) })).filter((f) => f.key);
  const exact = list.find((f) => f.key === t);
  if (exact) return exact;
  const parts = t.split(/\s*\/\s*|\s+-\s+|\s*,\s*/).filter(Boolean);
  const byPart = parts.map((p) => list.find((f) => f.key === p)).filter(Boolean).sort((a, b) => (b.ta + b.da + b.hotel) - (a.ta + a.da + a.hotel));
  if (byPart.length) return byPart[0];
  const same = list.find((f) => fullTown(f.key) === fullTown(t));
  if (same) return same;
  const inside = list.filter((f) => f.key.length >= 3 && (t.includes(f.key) || f.key.includes(t))).sort((a, b) => b.key.length - a.key.length);
  return inside[0] || null;
}

export function townOfDay(shops, fares) {
  const votes = new Map();
  for (const s of shops || []) {
    const names = [...(s.candidates || []), s.town].filter(Boolean);
    const hit = names.map((n) => fareFor(fares, n)).find(Boolean);
    const word = hit ? normTown(hit.town) : normTown(names[0]);
    if (!word) continue;
    const v = votes.get(word) || { town: word, n: 0, listed: !!hit };
    v.n += 1; votes.set(word, v);
  }
  const best = [...votes.values()].sort((a, b) => (b.n - a.n) || (Number(b.listed) - Number(a.listed)))[0];
  return best ? { town: best.town, shops: best.n, listed: best.listed, others: [...votes.values()].filter((v) => v !== best).map((v) => v.town) } : null;
}

export function monthDays(month) {
  const [y, m] = month.split('-').map(Number);
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

export function tourMonth({ month, fares = [], tours = [], visits = new Map(), holidays = [], weeklyOff = [0], today = '9999-12-31' }) {
  const saved = new Map(tours.map((t) => [t.date, t]));
  const hol = new Map((holidays || []).map((h) => [h.date, h.name || 'HOLIDAY']));
  const rows = [];
  for (const date of monthDays(month)) {
    const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
    const s = saved.get(date);
    const v = visits.get(date);
    let town = '', source = '';
    if (s && s.town) { town = normTown(s.town); source = s.source || 'office'; }
    else if (v) { town = v.town; source = 'visits'; }
    else if (hol.has(date)) { town = normTown(hol.get(date)); source = 'holiday'; }
    else if (weeklyOff.includes(dow)) { town = 'OFF.'; source = 'weekly off'; }
    const kind = dayKind(town);
    const fare = kind === 'tour' || kind === 'local' ? fareFor(fares, town) : null;
    const pick = (k) => (s && s[k] !== null && s[k] !== undefined && s[k] !== '' ? Number(s[k]) : (fare ? Number(fare[k]) || 0 : 0));
    const ta = r2(pick('ta')), hotel = r2(pick('hotel')), da = r2(pick('da'));
    const unpriced = (kind === 'tour' || kind === 'local') && !fare && !(s && (s.ta != null || s.da != null));
    rows.push({
      date, day: Number(date.slice(8)), dow: DOW[dow], town, kind, source,
      ta, hotel, da, total: r2(ta + hotel + da),
      unpriced, future: date > today, note: s?.note || '',
      visitTown: v?.town || '', visitShops: v?.shops || 0, otherTowns: v?.others || [],
    });
  }
  const sum = (k) => r2(rows.reduce((a, r) => a + r[k], 0));
  const count = (...k) => rows.filter((r) => k.includes(r.kind)).length;
  return {
    rows,
    totals: {
      ta: sum('ta'), hotel: sum('hotel'), da: sum('da'), total: sum('total'),
      tourDays: count('tour'), localDays: count('local'), officeDays: count('office'),
      offDays: count('off', 'holiday'), absentDays: count('absent'),
      blankDays: rows.filter((r) => r.kind === 'blank' && !r.future).length,
      unpriced: rows.filter((r) => r.unpriced).length,
      fromVisits: rows.filter((r) => r.source === 'visits').length,
    },
  };
}

export function toursWorkbook({ month, people }) {
  const label = new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const summary = {
    name: 'Summary',
    title: `Salesman tour expense - ${label}`,
    columns: [
      { key: 'name', header: 'SALESMAN' }, { key: 'tour', header: 'TOUR DAYS' }, { key: 'local', header: 'LOCAL' },
      { key: 'office', header: 'OFFICE' }, { key: 'off', header: 'OFF / HOLIDAY' }, { key: 'absent', header: 'ABSENT' },
      { key: 'blank', header: 'NOT FILLED' }, { key: 'ta', header: 'T.A.' }, { key: 'hotel', header: 'HOTEL' },
      { key: 'da', header: 'D.A.' }, { key: 'total', header: 'TOTAL' },
    ],
    rows: [],
  };
  const sheets = [];
  const grand = { ta: 0, hotel: 0, da: 0, total: 0 };
  for (const p of people) {
    const t = p.totals;
    summary.rows.push({ name: p.name, tour: t.tourDays, local: t.localDays, office: t.officeDays, off: t.offDays, absent: t.absentDays, blank: t.blankDays, ta: t.ta, hotel: t.hotel, da: t.da, total: t.total });
    for (const k of Object.keys(grand)) grand[k] = r2(grand[k] + t[k]);
    const hotel = t.hotel > 0;
    const columns = [
      { key: 'date', header: 'DATE' }, { key: 'days', header: 'DAYS' }, { key: 'tour', header: 'TOUR' }, { key: 'ta', header: 'T.A.' },
      ...(hotel ? [{ key: 'hotel', header: 'HOTEL' }] : []), { key: 'da', header: 'D.A.' }, { key: 'total', header: 'TOTAL' },
    ];
    const rows = p.rows.map((r) => ({ date: r.day, days: r.dow, tour: r.town, ta: r.ta, ...(hotel ? { hotel: r.hotel } : {}), da: r.da, total: r.total }));
    rows.push({ __bold: true, date: 'TOTAL', days: 'TOTAL', tour: 'TOTAL', ta: t.ta, ...(hotel ? { hotel: t.hotel } : {}), da: t.da, total: t.total });
    sheets.push({ name: String(p.name).toUpperCase().slice(0, 31), columns, rows });
  }
  summary.rows.push({ __bold: true, name: 'TOTAL', ...grand });
  return [summary, ...sheets];
}
