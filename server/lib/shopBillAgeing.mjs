import { listFirmDbs } from './sourceDbRuntime.mjs';
import { periodBooks } from './warehouseRuntime.mjs';
import { ledgerStatement } from './reports.mjs';
import { billRowPosts } from './creditControl.mjs';
import { movedName, todayNorm } from './ledgerIdentity.mjs';
import { copyClosing, notCarried } from './carriedBills.mjs';
import { shopFor } from './shopFieldExtras.mjs';
import { round2, normName, todayIndiaYmd } from './util.mjs';

const toDate = (s) => Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8));
const toYmd = (t) => new Date(t).toISOString().slice(0, 10).replace(/-/g, '');
export const daysBetween = (from, to) => Math.round((toDate(to) - toDate(from)) / 86400000);
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export function dueDateOf(billDate, period) {
  const s = String(period || '').trim();
  const d = /^(\d{1,2})-([A-Za-z]{3})[a-z]*-(\d{2}|\d{4})$/.exec(s);
  if (d) {
    const m = MONTHS.indexOf(d[2].toLowerCase());
    if (m >= 0) return `${d[3].length === 2 ? '20' + d[3] : d[3]}${String(m + 1).padStart(2, '0')}${d[1].padStart(2, '0')}`;
  }
  const n = /^(\d+)\s*(day|week|month|year)?/i.exec(s);
  if (!n) return billDate;
  const unit = (n[2] || 'day').toLowerCase();
  if (unit === 'day' || unit === 'week') return toYmd(toDate(billDate) + +n[1] * (unit === 'week' ? 7 : 1) * 86400000);
  const at = new Date(toDate(billDate)); const day = at.getUTCDate();
  at.setUTCDate(1); at.setUTCMonth(at.getUTCMonth() + +n[1] * (unit === 'year' ? 12 : 1));
  at.setUTCDate(Math.min(day, new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 0)).getUTCDate()));
  return toYmd(at.getTime());
}

export function openBills(rows, change = null) {
  const bills = new Map();
  let unknown = 0; let settledUnknown = 0;
  const list = rows.filter((r) => r.bill && (r.type === 'New Ref' || r.type === 'Agst Ref' || r.type === 'Advance'))
    .map((r, i) => ({ ...r, i })).sort((a, b) => (!!b.old - !!a.old) || (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.type === 'Agst Ref') - (b.type === 'Agst Ref') || a.i - b.i));
  let carried = false;
  for (const r of list) {
    if (!carried && !r.old) { carried = true; for (const b of bills.values()) { b.opening = b.pending; b.parts = []; } }
    const key = normName(r.bill); const amount = -r.amount;
    let b = bills.get(key);
    if (r.type !== 'Agst Ref') {
      if (!b || !b.known || Math.abs(b.pending) < 0.005) { b = { bill: r.bill, date: r.date, period: r.period, opening: 0, pending: 0, known: true, old: !!r.old, firm: r.firm || '', voucherId: r.voucherId || 0, narration: r.narration || '', parts: [] }; bills.set(key, b); }
      b.opening += amount; b.pending += amount;
    } else if (b) {
      b.pending += amount;
      if (!r.old && b.old) b.touched = true;
      if (!r.old && !b.known) settledUnknown -= amount;
      if (b.known) b.parts.push({ date: r.date, amount: round2(-amount), firm: r.firm || '', voucherId: r.voucherId || 0, type: r.voucherType || '', no: r.voucherNo || '', narration: r.narration || '' });
    } else { if (!r.old) settledUnknown -= amount; bills.set(key, { bill: r.bill, date: r.date, period: r.period, opening: 0, pending: amount, known: false }); }
  }
  if (!carried) for (const b of bills.values()) { b.opening = b.pending; b.parts = []; }
  const open = [];
  const paid = change ? notCarried({ ...change, settledUnknown, bills: [...bills.values()].filter((b) => b.known && b.old) }) : [];
  const paidBefore = { bills: paid.length, amount: round2(paid.reduce((a, b) => a + b.pending, 0)) };
  for (const b of paid) b.pending = 0;
  for (const b of bills.values()) {
    if (!b.known) { unknown++; continue; }
    if (Math.abs(b.pending) < 0.005) continue;
    open.push({ bill: b.bill, date: b.date, dueDate: dueDateOf(b.date, b.period), opening: round2(b.opening), pending: round2(b.pending), firm: b.firm, voucherId: b.voucherId, narration: b.narration, parts: b.parts });
  }
  open.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.date.localeCompare(b.date) || a.bill.localeCompare(b.bill));
  return { open, unknown, paidBefore };
}

export const slabOf = (days) => (days < 30 ? 'd0' : days < 60 ? 'd30' : days < 90 ? 'd60' : 'd90');
export function ageBills(open, asOf, closing) {
  const zero = () => ({ notDue: 0, d0: 0, d30: 0, d60: 0, d90: 0 });
  const byBill = zero(); const byDue = zero();
  let opening = 0; let pending = 0; let overdue = 0;
  const bills = open.map((b) => {
    const ageDays = Math.max(0, daysBetween(b.date, asOf)); const overdueDays = Math.max(0, daysBetween(b.dueDate, asOf));
    byBill[slabOf(ageDays)] += b.pending;
    byDue[overdueDays > 0 ? slabOf(overdueDays) : 'notDue'] += b.pending;
    opening += b.opening; pending += b.pending; if (overdueDays > 0) overdue += b.pending;
    return { ...b, ageDays, overdueDays };
  });
  for (const o of [byBill, byDue]) for (const k of Object.keys(o)) o[k] = round2(o[k]);
  const onAccount = round2(closing - pending);
  return { bills, byBill, byDue, onAccount, openingTotal: round2(opening), pendingTotal: round2(pending), overdueTotal: round2(overdue), total: round2(closing) };
}

export function monthlySummary(statement, asOf) {
  const y = +asOf.slice(0, 4) - (+asOf.slice(4, 6) < 4 ? 1 : 0);
  const keys = Array.from({ length: 12 }, (_, i) => `${i < 9 ? y : y + 1}${String(((i + 3) % 12) + 1).padStart(2, '0')}`);
  const at = new Map(keys.map((k) => [k, { month: k, debit: 0, credit: 0 }]));
  let opening = -statement.opening;
  for (const l of statement.lines) {
    if (l.date < `${keys[0]}01`) { opening += l.debit - l.credit; continue; }
    const m = at.get(l.date.slice(0, 6));
    if (m) { m.debit += l.debit; m.credit += l.credit; }
  }
  let run = opening; const now = asOf.slice(0, 6);
  const rows = keys.map((k) => {
    const m = at.get(k); run += m.debit - m.credit;
    return { month: k, debit: round2(m.debit), credit: round2(m.credit), closing: k > now ? null : round2(run) };
  });
  return { year: `${y}-${String((y + 1) % 100).padStart(2, '0')}`, opening: round2(opening), rows, debit: round2(rows.reduce((a, r) => a + r.debit, 0)), credit: round2(rows.reduce((a, r) => a + r.credit, 0)), closing: round2(run) };
}

function namesOf(wh, key, name) {
  const names = new Set([key, String(name).toLowerCase().trim()]);
  for (const src of [wh.ledgers?.aliases, wh.ownBook?.ledgers?.aliases]) for (const [k, v] of src || []) if (v === key || names.has(v)) names.add(k);
  for (const [k, v] of wh.ledgerMoved || []) if (normName(v) === key) names.add(k.slice(k.indexOf('|') + 1));
  return [...names];
}
const voucherMaps = new WeakMap();
function voucherOf(book, key) {
  let m = voucherMaps.get(book);
  if (!m) { m = new Map(); for (const v of book.vouchers || []) if (v.externalKey) m.set(v.externalKey, v); voucherMaps.set(book, m); }
  return (key && m.get(key)) || null;
}
export function billRowsNamed(db, names) {
  const spelt = db.prepare('SELECT DISTINCT ledger_name FROM bill_references WHERE lower(trim(ledger_name)) IN (SELECT value FROM json_each(?))').all(JSON.stringify(names)).map((r) => r.ledger_name);
  if (!spelt.length) return [];
  return db.prepare('SELECT ledger_name, voucher_date, bill_name, bill_type, amount, credit_period, voucher_type, voucher_external_key FROM bill_references WHERE ledger_name IN (SELECT value FROM json_each(?)) ORDER BY rowid').all(JSON.stringify(spelt));
}
function billRowsOf(wh, key, name) {
  const book = wh.isPeriodView ? wh.ownBook : wh;
  const out = [];
  for (const { firm, db } of listFirmDbs(book.name)) {
    if (firm !== book.name) continue;
    const rows = billRowsNamed(db, namesOf(wh, key, name));
    for (const r of rows) {
      if (todayNorm(wh, movedName(wh, r.ledger_name, r.voucher_external_key)) !== key || !billRowPosts(r, wh)) continue;
      const v = voucherOf(book, r.voucher_external_key);
      out.push({ firm: v ? book.name : '', voucherId: v?.id || 0, voucherType: v?.type || r.voucher_type || '', voucherNo: v?.no || '', old: !!wh.isPeriodView, bill: String(r.bill_name || '').trim(), type: r.bill_type, date: String(r.voucher_date || '').replace(/-/g, '').slice(0, 8), amount: Number(String(r.amount ?? '').replace(/,/g, '')) || 0, period: r.credit_period || '', narration: v?.narration || '' });
    }
  }
  return out;
}

export function shopAccount({ firm, ledgerName, asOf = '' }) {
  const books = periodBooks(firm);
  const wh = books.find((b) => !b.isPeriodView);
  const day = asOf || todayIndiaYmd(); // counted to today, like every other page
  const key = todayNorm(wh, ledgerName);
  const rows = [];
  for (const b of [...books.filter((x) => x.isPeriodView).sort((a, c) => String(a.periodFrom).localeCompare(String(c.periodFrom))), wh]) {
    for (const r of billRowsOf(b, key, ledgerName)) if (r.date.length === 8 && r.date <= day) rows.push(r);
  }
  const statement = ledgerStatement([wh], { ledger: ledgerName, range: { from: '', to: day }, notes: true });
  const months = monthlySummary(statement, day);
  const before = books.filter((b) => b.isPeriodView).sort((a, c) => String(a.periodFrom).localeCompare(String(c.periodFrom))).pop();
  const closing = before && !(day <= before.periodTo) ? copyClosing(before, wh)?.get(key) : null;
  const led = wh.ledgerByName?.get(key) || wh.ledgers?.get(key);
  const { open, unknown, paidBefore } = openBills(rows, closing != null && led ? { closing, opening: -(Number(led.opening) || 0) } : null);
  const from = `${months.rows[0].month}01`;
  const entries = statement.lines.filter((l) => l.date >= from).map((l) => ({ date: l.date, no: l.voucherNo, type: l.voucherType, debit: l.debit, credit: l.credit, balance: l.balance, firm: l.firm || wh.name, voucherId: l.voucherId || 0, narration: l.narration || '' }));
  return { asOf: day, months, entries, ...ageBills(open, day, months.closing), hasBills: rows.length > 0, unknownBills: unknown, paidBefore };
}

export function shopAccountFor({ user, id, asOf }) {
  const shop = shopFor(user, id);
  if (shop.error) return { ok: false, ...shop };
  return { ok: true, firm: shop.firm, ledgerName: shop.ledgerName, ...shopAccount({ ...shop, asOf: /^\d{8}$/.test(String(asOf || '')) ? String(asOf) : '' }) };
}
