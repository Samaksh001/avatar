import * as Store from './store.mjs';
import { summariseMonth, expenseWorkbook, isMonth, STATUSES, STAFF_KINDS, SALARY_HEAD } from './engine.mjs';
import { tallyStaff, companyShort } from './tally.mjs';
import { todayIndiaYmd, normName } from '../util.mjs';
import * as Tours from './toursStore.mjs';
import { tourMonth, toursWorkbook } from './toursEngine.mjs';
import { getWarehouse } from '../warehouseRuntime.mjs';
import { loadLocationMaster } from '../geoMarket/locationMaster.mjs';
import { loadOverridesByFirm } from '../geoMarket/geoStore.mjs';
import { resolveShopTown } from '../townOfShop.mjs';
import * as FieldForce from '../fieldForce.mjs';
import * as Perm from '../permissions.mjs';
import * as Iam from '../iamDirectory.mjs';
import { homeCompanies, companyTag } from '../companyFamily.mjs';
import { dayView } from './dayView.mjs';

const by = (req) => req.user?.name || 'admin';
const err = (message, status = 400) => Object.assign(new Error(message), { status });
const send = (fn) => async (req, res) => {
  try { res.json(await fn(req)); }
  catch (e) { if (!e?.status) console.error(e); res.status(e?.status || 500).json({ ok: false, error: String(e?.message || e) }); }
};
const todayIso = () => { const t = todayIndiaYmd(); return `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}`; };

const OFFICE_ROLES = new Set(['Admin', 'Accountant']);
const office = (req, res, next) => {
  if (!req.user) return res.status(401).json({ ok: false, error: 'Please sign in again.' });
  if (!OFFICE_ROLES.has(req.user.role)) return res.status(403).json({ ok: false, error: 'Only the office (Admin or Accountant) can open Attendance.' });
  next();
};
export const canSeePay = (user, rules) => user?.role === 'Admin' || (user?.role === 'Accountant' && !!rules?.accountantsSeePay);
const admin = (req) => { if (req.user?.role !== 'Admin') throw err('Only the owner (Admin) can change this.', 403); };

const PAY_FIELDS = ['monthlySalary', 'daPerTourDay', 'conveyancePerDay'];
const hidePay = (s) => { const o = { ...s }; for (const k of PAY_FIELDS) delete o[k]; return o; };
const MONEY_KEYS = ['perDay', 'monthlySalary', 'salaryFull', 'deduction', 'salaryPayable', 'da', 'conveyance', 'totalExpense'];
const hideMoney = (sum) => { const o = { ...sum }; for (const k of MONEY_KEYS) delete o[k]; return o; };

export function monthView(month, { today = todayIso(), withPay = true } = {}) {
  if (!isMonth(month)) throw err('Month must be YYYY-MM.');
  const { rules, confirmed } = Store.rules();
  const marks = Store.marksForMonth(month);
  const holidays = Store.holidaysForMonth(month);
  const first = `${month}-01`;
  const staff = Store.listStaff({ includeInactive: true })
    .filter((s) => s.active || (s.leaveDate && s.leaveDate >= first) || marks.some((m) => m.staffId === s.id));
  const byStaff = new Map();
  for (const m of marks) { const l = byStaff.get(m.staffId) || []; l.push(m); byStaff.set(m.staffId, l); }
  const people = staff.map((s) => ({
    staff: s,
    summary: summariseMonth({ staff: s, marks: byStaff.get(s.id) || [], month, rules, holidays: holidays.map((h) => h.date), today }),
  }));
  const book = withPay ? expenseWorkbook({ month, people }) : null;
  return {
    month, today, rules, rulesConfirmed: confirmed, holidays,
    statuses: Object.entries(STATUSES).map(([code, s]) => ({ code, label: s.label })),
    kinds: STAFF_KINDS, salaryHeads: SALARY_HEAD,
    people: people.map(({ staff: s, summary }) => ({
      staff: withPay ? s : hidePay(s),
      summary: withPay ? summary : hideMoney(summary),
      marks: byStaff.get(s.id) || [],
    })),
    totals: book?.totals || null,
    workbook: book?.sheets || null,
    seePay: withPay,
  };
}

function shopInfoReader() {
  let master = null, overrides = null;
  const whs = new Map();
  const read = (firm, party) => {
    if (!whs.has(firm)) { let wh = null; try { wh = getWarehouse(firm); } catch (e) { wh = null; if (e?.code === 'BOOKS_LOADING') read.loading = true; } whs.set(firm, wh); }
    const wh = whs.get(firm);
    const ledger = wh?.ledgerByName?.get(normName(party));
    if (!ledger) return null;
    master ??= loadLocationMaster();
    overrides ??= loadOverridesByFirm();
    let town = '';
    try { const loc = resolveShopTown(ledger, master, overrides.get(firm)?.get(normName(ledger.name))); town = loc.city || loc.district || ''; } catch { town = ''; }
    return { town, group: ledger.directLedgerGroup || '' };
  };
  return read;
}
export function toursView(month, { today = todayIso(), withPay = true, shopInfo = shopInfoReader() } = {}) {
  if (!isMonth(month)) throw err('Month must be YYYY-MM.');
  const { rules } = Store.rules();
  const holidays = Store.holidaysForMonth(month);
  const first = `${month}-01`;
  const tours = Tours.toursForMonth(month);
  const fares = Tours.faresByStaff();
  const staff = Store.listStaff({ includeInactive: true })
    .filter((s) => s.kind === 'sales' && (s.active || (s.leaveDate && s.leaveDate >= first) || tours.some((t) => t.staffId === s.id)));
  const people = staff.map((s) => {
    const myFares = fares.get(s.id) || [];
    const visits = Tours.visitTownsForMonth({ name: s.name, user_id: s.userId }, month, myFares, { shopInfo });
    const m = tourMonth({ month, fares: myFares, tours: tours.filter((t) => t.staffId === s.id), visits, holidays, weeklyOff: rules.weeklyOff, today });
    return { staff: { id: s.id, name: s.name, company: s.company, userId: s.userId, active: s.active }, fareCount: myFares.length, towns: myFares.map((f) => f.town), ...m };
  });
  const strip = (p) => ({ ...p, rows: p.rows.map(({ ta, hotel, da, total, ...r }) => r), totals: { ...p.totals, ta: undefined, hotel: undefined, da: undefined, total: undefined } });
  return {
    month, today, seePay: withPay,
    people: withPay ? people : people.map(strip),
    workbook: withPay ? toursWorkbook({ month, people: people.map((p) => ({ name: p.staff.name, rows: p.rows, totals: p.totals })) }) : null,
  };
}

const isoYmd = (d) => d.replace(/-/g, '');
const FIELD_ROLES = new Set(['Salesman', 'Senior Salesman']);
export function daysView({ from, to, today = todayIso(), withPay = true, userIds = null, shopInfo = shopInfoReader() }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || Number.isNaN(Date.parse(from)) || Number.isNaN(Date.parse(to))) throw err('Pick a from and a to date.');
  if (from > to) throw err('The from date is after the to date.');
  if ((Date.parse(to) - Date.parse(from)) / 864e5 > 92) throw err('Pick up to three months at a time.');
  const seen = new Map();
  const info = (firm, party) => { const k = `${firm}|${party}`; if (!seen.has(k)) { let v = null; try { v = shopInfo(firm, party); } catch { v = null; } seen.set(k, v); } return seen.get(k); };
  const mine = userIds ? new Set(userIds.map(Number)) : null;
  const allowed = (id) => !mine || mine.has(Number(id));
  const since = isoYmd(new Date(Date.parse(from) - 30 * 864e5).toISOString().slice(0, 10)), until = isoYmd(to), first = isoYmd(from);
  const attendance = FieldForce.listAttendance({}).filter((a) => a.date >= since && a.date <= until && allowed(a.user_id));
  const visits = FieldForce.listVisits({ firm: '__combined__', from: since, to: until }).filter((v) => allowed(v.user_id));

  const home = homeCompanies([...visits, ...attendance.filter((a) => !a.from_visits)]);

  const users = new Map(Iam.listUsers().map((u) => [Number(u.id), u]));
  const active = new Set([...attendance, ...visits].map((r) => Number(r.user_id)).filter((id) => FIELD_ROLES.has(users.get(id)?.role)));
  const months = []; for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 1)).toISOString().slice(0, 7)) months.push(m);
  const { rules } = Store.rules();
  const people = new Map();
  for (const month of months) {
    for (const p of toursView(month, { today, shopInfo: info }).people) {
      if (mine && !(p.staff.userId && allowed(p.staff.userId))) continue;
      const key = `s${p.staff.id}`;
      const one = people.get(key) || { key, name: p.staff.name, company: home.get(Number(p.staff.userId)) || companyTag(p.staff.company), userId: p.staff.userId || null, fareCount: p.fareCount, rows: new Map(), cities: new Map() };
      for (const r of p.rows) one.rows.set(r.date, r);
      for (const [d, c] of Tours.shopCitiesForMonth({ user_id: one.userId }, month, { shopInfo: info })) one.cities.set(d, c);
      people.set(key, one);
    }
    const onStaff = new Set([...people.values()].map((p) => Number(p.userId)).filter(Boolean));
    for (const id of active) {
      if (onStaff.has(id)) continue;
      const key = `u${id}`;
      const one = people.get(key) || { key, name: users.get(id).name, company: home.get(id) || '', userId: id, fareCount: 0, rows: new Map(), cities: new Map() };
      const towns = Tours.visitTownsForMonth({ name: one.name, user_id: id }, month, [], { shopInfo: info });
      for (const r of tourMonth({ month, visits: towns, holidays: Store.holidaysForMonth(month), weeklyOff: rules.weeklyOff, today }).rows) one.rows.set(r.date, r);
      for (const [d, c] of Tours.shopCitiesForMonth({ user_id: id }, month, { shopInfo: info })) one.cities.set(d, c);
      people.set(key, one);
    }
  }
  const view = dayView({
    from, to, today, withPay, people: [...people.values()],
    attendance: attendance.filter((a) => a.date >= first), visits: visits.filter((v) => v.visit_date >= first),
    townOf: (firm, party) => info(firm, party)?.town || '',
  });
  return { ...view, booksLoading: !!shopInfo.loading };
}

export function registerAttendanceRoutes(app) {
  app.get('/api/attendance/days', send((req) => {
    if (!req.user) throw err('Please sign in again.', 401);
    const field = FIELD_ROLES.has(req.user.role);
    if (!field && !OFFICE_ROLES.has(req.user.role)) throw err('Only the office and salesmen can open this.', 403);
    const { rules } = Store.rules();
    const to = String(req.query.to || todayIso()), from = String(req.query.from || to);
    return { ok: true, ...daysView({ from, to, withPay: canSeePay(req.user, rules), userIds: field ? (Perm.visibleSalesmanUserIds(req.user) ?? [req.user.id]) : null }) };
  }));
  app.get('/api/attendance/month', office, send((req) => {
    const month = String(req.query.month || todayIso().slice(0, 7));
    const { rules } = Store.rules();
    return { ok: true, isAdmin: req.user.role === 'Admin', ...monthView(month, { withPay: canSeePay(req.user, rules) }) };
  }));
  app.post('/api/attendance/marks', office, send((req) => ({ ok: true, ...Store.saveMarks(req.body?.marks, { by: by(req) }) })));
  app.post('/api/attendance/holiday', office, send((req) => Store.saveHoliday(req.body || {}, { by: by(req) })));

  app.get('/api/attendance/staff', office, send((req) => {
    const { rules } = Store.rules();
    const list = Store.listStaff({ includeInactive: true });
    return { ok: true, seePay: canSeePay(req.user, rules), staff: canSeePay(req.user, rules) ? list : list.map(hidePay) };
  }));
  app.post('/api/attendance/staff', office, send((req) => {
    const body = { ...(req.body || {}) };
    const { rules } = Store.rules();
    if (!canSeePay(req.user, rules)) {
      const old = body.id ? Store.getStaff(body.id) : null;
      for (const k of PAY_FIELDS) body[k] = old ? old[k] : 0;
    }
    return { ok: true, staff: Store.saveStaff(body, { by: by(req) }) };
  }));
  app.post('/api/attendance/staff/add-many', office, send((req) => {
    const { rules } = Store.rules();
    const seePay = canSeePay(req.user, rules);
    const list = (req.body?.people || []).map((p) => (seePay ? p : hidePay(p)));
    return { ok: true, ...Store.addStaffMany(list, { by: by(req) }) };
  }));

  app.get('/api/attendance/from-tally', office, send((req) => {
    const { rules } = Store.rules();
    const seePay = canSeePay(req.user, rules);
    const staff = tallyStaff(todayIso(), { fresh: req.query.fresh === '1' });
    const books = staff.books.filter((b) => Perm.canViewFirm(req.user, b)), open = new Set(books.map(companyShort));
    const people = staff.people.filter((p) => open.has(p.company));
    const have = new Set(Store.listStaff({ includeInactive: true }).map((s) => (s.salaryLedger || `${s.name}|${s.company}`).toLowerCase()));
    return {
      ok: true, books, seePay,
      people: people.map((p) => {
        const row = { ...p, onList: have.has(p.salaryLedger.toLowerCase()) };
        if (!seePay) { delete row.salaryPaid; delete row.tourPaid; delete row.monthlySalary; delete row.tourMonthly; }
        return row;
      }),
    };
  }));

  app.get('/api/attendance/tours', office, send((req) => {
    const month = String(req.query.month || todayIso().slice(0, 7));
    const { rules } = Store.rules();
    return { ok: true, isAdmin: req.user.role === 'Admin', ...toursView(month, { withPay: canSeePay(req.user, rules) }) };
  }));
  app.post('/api/attendance/tours', office, send((req) => ({ ok: true, ...Tours.saveTours(req.body?.tours, { by: by(req) }) })));
  app.get('/api/attendance/fares', office, send((req) => {
    const { rules } = Store.rules();
    const fares = Tours.listFares(req.query.staffId);
    return { ok: true, seePay: canSeePay(req.user, rules), fares: canSeePay(req.user, rules) ? fares : fares.map((f) => ({ town: f.town })) };
  }));
  app.post('/api/attendance/fares', office, send((req) => {
    const { rules } = Store.rules();
    if (!canSeePay(req.user, rules)) throw err('Only the owner (or an Accountant he allows to see pay) can change fares.', 403);
    return { ok: true, ...Tours.saveFares(req.body?.staffId, req.body?.fares, { by: by(req) }) };
  }));

  app.get('/api/attendance/rules', office, send(() => ({ ok: true, ...Store.rules() })));
  app.post('/api/attendance/rules', office, send((req) => { admin(req); return { ok: true, ...Store.saveRules(req.body || {}, { by: by(req) }) }; }));
}
