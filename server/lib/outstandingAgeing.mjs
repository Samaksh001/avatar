import { partyAgeing } from './creditControl.mjs';
import { normName, round2, todayIndiaYmd as todayYmd } from './util.mjs';

function daysSince(ymd, asOf = todayYmd()) {
  if (!ymd || ymd.length < 8) return null;
  const a = new Date(+asOf.slice(0, 4), +asOf.slice(4, 6) - 1, +asOf.slice(6, 8));
  const b = new Date(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8));
  return Math.round((a - b) / 86400000);
}

function cleanNumber(d) {
  if (d.length === 12 && d.startsWith('91')) return '+' + d;
  if (d.length === 11 && d[0] === '0' && /[6-9]/.test(d[1])) return d.slice(1); 
  if (d.length === 10 || d.length === 11) return d; 
  return '';
}
export function firstPhone(...values) {
  for (const value of values) {
    let acc = '';
    for (const token of String(value || '').split(/[^\d+]+/).filter(Boolean)) {
      const digits = token.replace(/\D/g, '');
      if (digits.length >= 10) { const n = cleanNumber(digits); if (n) return n; acc = ''; continue; }
      acc += digits;
      if (acc.length > 12) acc = digits;
      if (acc.length >= 10) { const n = cleanNumber(acc); if (n) return n; }
    }
  }
  return '';
}

export function ageingFigures(ag, asOf = todayYmd()) {
  if (!ag) return { overdue: 0, overdueDays: 0, age0to30: 0, age31to60: 0, age61to90: 0, age90plus: 0, ageOnAccount: 0, notDue: 0, billsOpen: 0, oldestBillDate: '', oldestBillDays: null, hasBills: false };
  const b = ag.buckets || {};
  const overdueDays = (ag.bills || []).reduce((m, x) => (x.overdue && x.overdueDays > m ? x.overdueDays : m), 0);
  return {
    overdue: round2(ag.overdueTotal || 0), overdueDays,
    age0to30: round2(b['0-30'] || 0), age31to60: round2(b['31-60'] || 0), age61to90: round2(b['61-90'] || 0), age90plus: round2((b['90+'] || 0) + (b.Unknown || 0)),
    ageOnAccount: round2(b['On account'] || 0), notDue: round2(ag.notDue || 0),
    billsOpen: round2(ag.openTotal || 0), oldestBillDate: ag.oldestBillDate || '', oldestBillDays: daysSince(ag.oldestBillDate, asOf), hasBills: true,
  };
}

export function withAgeing(result, firm, whs = []) {
  let ageing;
  // Counted to today, as on the Dashboard, Credit Control and Payment Reminders, so every page says the same days and amount.
  const asOf = todayYmd();
  try { ageing = partyAgeing(firm || '__combined__', asOf); } catch (e) { return { ...result, ageing: { hasBills: false, asOf, error: String(e?.message || e) } }; }
  const ledgersOf = new Map(whs.map((wh) => [wh.name, wh.ledgers]));
  const rows = (result.rows || []).map((r) => {
    const led = ledgersOf.get(r.firm)?.get?.(normName(r.name));
    const fig = ageingFigures(ageing.get(r.firm + '::' + normName(r.name)), asOf);
    if (!fig.hasBills) fig.ageOnAccount = round2(r.amount || 0);
    fig.overdue = Math.min(fig.overdue, round2(r.amount || 0));
    return { ...r, phone: firstPhone(r.mobile, led?.phone), ...fig };
  });
  return { ...result, rows, ageing: { hasBills: ageing.hasBills, asOf, asOfNote: 'Bill ages are counted to today.', latestBillDate: ageing.latestBillDate || '', books: booksDates(whs, ageing).map((b) => ({ ...b, asOf })) } };
}

export function booksDates(whs = [], ageing = new Map()) {
  const newestOpen = new Map();
  for (const pa of ageing.values()) {
    for (const b of pa.bills || []) if (b.billDate && b.billDate > (newestOpen.get(pa.firm) || '')) newestOpen.set(pa.firm, b.billDate);
  }
  return whs.map((wh) => ({ firm: wh.name, newestBill: wh.voucherMaxDate || '', newestOpenBill: newestOpen.get(wh.name) || '' }));
}
