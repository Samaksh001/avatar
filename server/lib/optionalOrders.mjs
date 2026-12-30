import { round2, normName, todayIndiaYmd } from './util.mjs';

export const WINDOW_DAYS = 10;

export const MIN_AMOUNT = 10;

export function addDays(yyyymmdd, days) {
  const s = String(yyyymmdd || '');
  if (!/^\d{8}$/.test(s)) return s;
  const d = new Date(Date.UTC(Number(s.slice(0, 4)), Number(s.slice(4, 6)) - 1, Number(s.slice(6, 8))));
  d.setUTCDate(d.getUTCDate() + Number(days || 0));
  return d.toISOString().slice(0, 10).replace(/-/g, '');
}

export function windowFor(asOf) {
  const today = /^\d{8}$/.test(String(asOf || '')) ? String(asOf) : todayIndiaYmd();
  return { today, from: addDays(today, -(WINDOW_DAYS - 1)) };
}

export function salesmanLookup(whs) {
  const m = new Map();
  for (const wh of whs) for (const l of (wh.ledgersArr || [])) m.set(wh.name + '::' + l.norm, l.salesmen);
  return (firm, party) => m.get(firm + '::' + normName(party)) || '';
}

export function matchesSearch(search, ...fields) {
  const q = String(search || '').trim().toLowerCase();
  return !q || fields.some((f) => String(f || '').toLowerCase().includes(q));
}

export const qtyOf = (items) => round2((items || []).reduce((a, it) => a + (Number(it.qty) || 0), 0));

export function listWaitingOrders(whs, { asOf, search = '', days = null } = {}) {
  const { today, from: tenDays } = windowFor(asOf);
  const from = days?.from || tenDays;
  const to = days?.from ? (days.to || days.from) : '99999999';
  const salesmanOf = salesmanLookup(whs);
  const rows = [];
  for (const wh of whs) for (const b of (wh.optionalBills || [])) {
    if (b.amount < MIN_AMOUNT || !b.date || b.date < from || b.date > to) continue;
    if (!matchesSearch(search, b.party, b.no, b.type)) continue;
    rows.push({
      firm: wh.name, key: b.externalKey, no: b.no, type: b.type, date: b.date, party: b.party,
      salesman: salesmanOf(wh.name, b.party),
      amount: b.amount, itemCount: b.items.length, qty: qtyOf(b.items), upcoming: b.date > today,
      narration: b.narration || '',
    });
  }
  rows.sort((a, b) => (a.date === b.date ? a.party.localeCompare(b.party) : a.date < b.date ? 1 : -1));
  const byType = {};
  for (const r of rows) { const t = byType[r.type] || (byType[r.type] = { count: 0, amount: 0 }); t.count += 1; t.amount = round2(t.amount + r.amount); }
  return {
    today, from, rows, byType,
    total: { count: rows.length, amount: round2(rows.reduce((a, r) => a + r.amount, 0)) },
  };
}
