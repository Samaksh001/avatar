import * as Retailer from './retailer360.mjs';
import * as Assignment from './retailerAssignment.mjs';
import * as Perm from './permissions.mjs';
import * as FieldForce from './fieldForce.mjs';
import { normName, todayIndiaYmd } from './util.mjs';

const DAYS = [
  ['Sunday', /\bsunday\b/i],
  ['Monday', /\bmon(day)?\b/i],
  ['Tuesday', /\btue(s|sday)?\b/i],
  ['Wednesday', /\bwed(nesday)?\b|wendesday|wednsday/i],
  ['Thursday', /\bthu(r|rs|rsday)?\b|thursday/i],
  ['Friday', /\bfri(day)?\b/i],
  ['Saturday', /\bsat(urday)?\b/i],
];
export function weekdayOf(ymd) {
  const d = new Date(Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(4, 6)) - 1, Number(ymd.slice(6, 8))));
  return d.getUTCDay();
}
export function routeDayOf(groupNames) {
  for (const name of groupNames) {
    if (!name) continue;
    const text = String(name).replace(/[^A-Za-z]+/g, ' ');
    for (let i = 0; i < DAYS.length; i++) if (DAYS[i][1].test(text)) return i;
  }
  return null;
}
function daysBetween(fromYmd, toYmd) {
  if (!fromYmd || String(fromYmd).length < 8) return null;
  const a = Date.UTC(+fromYmd.slice(0, 4), +fromYmd.slice(4, 6) - 1, +fromYmd.slice(6, 8));
  const b = Date.UTC(+toYmd.slice(0, 4), +toYmd.slice(4, 6) - 1, +toYmd.slice(6, 8));
  return Math.round((b - a) / 86400000);
}

export function todayShops({ user, firm, limit = 40, today = todayIndiaYmd() }) {
  const ids = user ? Perm.visibleSalesmanUserIds(user) : [];
  const dayIdx = weekdayOf(today);
  const dayName = DAYS[dayIdx][0];
  if (ids === null) return { day: dayName, rows: [], note: 'This list is for salesmen: it shows their own shops.' };
  const all = (Retailer.listRetailers({ firm: firm || '__combined__', limit: 100000, offset: 0 }).rows || []).filter((r) => !r.deletedInTally);
  const mine = Assignment.filterRowsBySalesmanScope(all, ids);
  const lastVisit = new Map();
  for (const v of FieldForce.listVisits({ firm: firm || '__combined__' })) {
    const k = `${v.firm}::${normName(v.retailer_ledger_name)}`;
    const d = String(v.visit_date || '');
    if (!lastVisit.has(k) || d > lastVisit.get(k)) lastVisit.set(k, d);
  }
  const rows = [];
  for (const r of mine) {
    const k = `${r.firm}::${normName(r.ledgerName)}`;
    const visit = lastVisit.get(k) || '';
    const sinceVisit = visit ? daysBetween(visit, today) : null;
    const lastBill = String(r.lastSaleDate || '').replace(/-/g, '');
    const sinceBill = lastBill ? daysBetween(lastBill, today) : null;
    const route = routeDayOf([r.directLedgerGroup, r.parentLedgerGroup, r.salesman]);
    const due = Math.max(0, Number(r.outstanding) || 0);
    let reason = null, rank = 9;
    if (route === dayIdx) { reason = `${dayName} route`; rank = 1; }
    else if (due >= 1 && (sinceVisit == null || sinceVisit >= 7)) { reason = 'Money due, not visited for a week'; rank = 2; }
    else if (sinceBill != null && sinceBill >= 30 && (sinceVisit == null || sinceVisit >= 14)) { reason = 'No bill for a month'; rank = 3; }
    if (!reason) continue;
    rows.push({
      id: r.id, firm: r.firm, ledgerName: r.ledgerName, route: r.directLedgerGroup || '', reason, rank,
      outstanding: due, lastBillDate: lastBill || null, lastVisitDate: visit || null,
      daysSinceVisit: sinceVisit, daysSinceBill: sinceBill, visitedToday: visit === today,
    });
  }
  rows.sort((a, b) => Number(a.visitedToday) - Number(b.visitedToday) || a.rank - b.rank || b.outstanding - a.outstanding || String(a.ledgerName).localeCompare(b.ledgerName));
  return { day: dayName, total: rows.length, rows: rows.slice(0, Math.max(1, Math.min(200, Number(limit) || 40))), shops: mine.length };
}
