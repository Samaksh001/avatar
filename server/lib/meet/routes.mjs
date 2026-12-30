import * as Store from './store.mjs';
import {
  groupList, REGIONS, REGION_NAMES, VISIT_OUTCOMES, CALL_OUTCOMES, EARNERS, SITE_STAGES, sortQueue, planVsDone, statement, statementWorkbook,
  dashboard, monthRange, isMonth, isDate, addDays, normPhone,
} from './engine.mjs';
import { todayIndiaYmd } from '../util.mjs';
import * as Iam from '../iamStore.mjs';

const err = (message, status = 400) => Object.assign(new Error(message), { status });
const send = (fn) => async (req, res) => {
  try {
    if (!req.user) throw err('Please sign in again.', 401);
    res.json(await fn(req));
  } catch (e) { if (!e?.status) console.error(e); res.status(e?.status || 500).json({ ok: false, error: String(e?.message || e) }); }
};
const todayIso = () => { const t = todayIndiaYmd(); return `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}`; };
const by = (req) => req.user?.name || 'admin';

export function whoIs(user) {
  const roles = Store.rolesOfUser(user?.id);
  return {
    admin: user?.role === 'Admin',
    staff: roles.find((r) => r.kind === 'meet') || null,
    caller: roles.find((r) => r.kind === 'caller') || null,
  };
}
const needAdmin = (w) => { if (!w.admin) throw err('Only the owner (Admin) can do this.', 403); };
const needStaffOrAdmin = (w) => { if (!w.admin && !w.staff) throw err('Only the meet team can do this. Ask the owner to link your login on the Team page.', 403); };
const needCallerOrAdmin = (w) => { if (!w.admin && !w.caller) throw err('Only the office caller can do this. Ask the owner to link your login as caller.', 403); };
const actingStaffId = (w, asked) => (w.admin ? (asked ? Number(asked) : null) : w.staff?.id || null);
const elecShort = (e) => ({ id: e.id, name: e.name, phone: e.phone, staffName: e.staffName, registeredAt: e.registeredAt, meetCity: e.meetCity || e.town });

export function registerMeetRoutes(app) {
  app.get('/api/meet/me', send((req) => {
    const w = whoIs(req.user);
    const today = todayIso();
    const out = {
      ok: true, today, admin: w.admin, staff: w.staff, caller: w.caller,
      settings: Store.settings(), groups: groupList(), regions: REGIONS, regionNames: REGION_NAMES, stages: SITE_STAGES,
      visitOutcomes: VISIT_OUTCOMES, callOutcomes: CALL_OUTCOMES, earners: EARNERS,
    };
    if (w.admin || w.caller) out.overdue = Store.overdueCount(today);
    if (w.staff) out.myPlans = Store.listPlans({ from: addDays(today, -45), to: addDays(today, 60), staffId: w.staff.id });
    return out;
  }));

  app.get('/api/meet/users', send((req) => {
    needAdmin(whoIs(req.user));
    return { ok: true, users: Iam.listUsers().filter((u) => u.active).map((u) => ({ id: u.id, name: u.name, username: u.username, role: u.role })) };
  }));
  app.get('/api/meet/staff', send((req) => { needAdmin(whoIs(req.user)); return { ok: true, staff: Store.listStaff() }; }));
  app.post('/api/meet/staff', send((req) => { needAdmin(whoIs(req.user)); return { ok: true, person: Store.saveStaff(req.body || {}, { by: by(req) }) }; }));

  app.get('/api/meet/plans', send((req) => {
    const w = whoIs(req.user); needStaffOrAdmin(w);
    let from = String(req.query.from || ''), to = String(req.query.to || '');
    if (isMonth(req.query.month)) ({ from, to } = monthRange(req.query.month));
    if (!isDate(from) || !isDate(to)) throw err('Send month=YYYY-MM or from/to dates.');
    if (to < from || (Date.parse(to) - Date.parse(from)) > 400 * 86400000) throw err('Pick at most about a year.');
    const staffId = actingStaffId(w, req.query.staffId);
    const plans = Store.listPlans({ from, to, staffId });
    const settings = Store.settings();
    const staff = w.admin ? Store.listStaff() : [w.staff];
    const inRange = plans.filter((p) => p.meetDate >= from && p.meetDate <= to);
    return { ok: true, from, to, plans, summary: planVsDone(inRange, staff, settings) };
  }));
  app.post('/api/meet/plans', send((req) => {
    const w = whoIs(req.user); needStaffOrAdmin(w);
    const body = { ...(req.body || {}) };
    if (!w.admin) {
      body.staffId = w.staff.id;
      if (body.id) { const old = Store.getPlan(body.id); if (!old || old.staffId !== w.staff.id) throw err('That meet belongs to someone else.', 403); }
    }
    return { ok: true, plan: Store.savePlan(body, { by: by(req) }) };
  }));
  app.post('/api/meet/plans/:id/status', send((req) => {
    const w = whoIs(req.user); needStaffOrAdmin(w);
    const p = Store.getPlan(req.params.id);
    if (!p) throw err('That meet is not on the plan.', 404);
    if (!w.admin && p.staffId !== w.staff.id) throw err('That meet belongs to someone else.', 403);
    return { ok: true, plan: Store.setPlanStatus(p.id, String(req.body?.status || ''), { by: by(req) }) };
  }));
  app.get('/api/meet/plans/:id/electricians', send((req) => {
    const w = whoIs(req.user); needStaffOrAdmin(w);
    const p = Store.getPlan(req.params.id);
    if (!p) throw err('That meet is not on the plan.', 404);
    if (!w.admin && p.staffId !== w.staff.id) throw err('That meet belongs to someone else.', 403);
    return { ok: true, plan: p, electricians: Store.electriciansForPlan(p.id) };
  }));

  const check = send((req) => {
    const w = whoIs(req.user);
    if (!w.admin && !w.staff && !w.caller) throw err('Only the meet team can do this.', 403);
    if (!normPhone(req.query.phone)) return { ok: true, valid: false, exists: false };
    const e = Store.electricianByPhone(req.query.phone);
    if (!e) return { ok: true, valid: true, exists: false };
    const mine = w.admin || w.caller || e.staffId === w.staff?.id;
    return { ok: true, valid: true, exists: true, electrician: { id: e.id, name: mine ? e.name : e.name.split(' ')[0], town: mine ? e.town : '', appDownloaded: e.appDownloaded, siteCount: e.siteCount, registeredBy: e.staffName || e.registeredBy, registeredAt: e.registeredAt, city: e.meetCity || e.town, mine: e.staffId === w.staff?.id } };
  });
  app.get('/api/meet/electricians/check', check);
  app.get('/api/meet/leads/check', check); 
  const register = send((req) => {
    const w = whoIs(req.user); needStaffOrAdmin(w);
    const body = req.body || {};
    const r = Store.registerElectrician(body, { staffId: actingStaffId(w, body.staffId), by: by(req) });
    if (r.status === 'duplicate' && !w.admin && r.electrician.staffId !== w.staff?.id) {
      return { ok: true, status: r.status, added: r.added, skipped: r.skipped, electrician: elecShort(r.electrician), sites: r.sites.filter((s) => s.staffId === w.staff?.id) };
    }
    return { ok: true, ...r };
  });
  app.post('/api/meet/electricians', register);
  app.post('/api/meet/leads', register);

  app.get('/api/meet/sites', send((req) => {
    const w = whoIs(req.user); needStaffOrAdmin(w);
    const planId = req.query.planId ? Number(req.query.planId) : null;
    if (w.admin) {
      if (planId) return { ok: true, sites: Store.sitesForPlan(planId) };
      if (req.query.staffId) return { ok: true, sites: Store.sitesForStaff(req.query.staffId) };
      throw err('Pick a meet or a person.');
    }
    return { ok: true, sites: Store.sitesForStaff(w.staff.id, { planId }) };
  }));
  app.post('/api/meet/sites/:id/visit', send((req) => {
    const w = whoIs(req.user); needStaffOrAdmin(w);
    return { ok: true, site: Store.markVisit(req.params.id, req.body || {}, { by: by(req), staffId: w.admin ? null : w.staff.id }) };
  }));
  app.get('/api/meet/sites/:id', send((req) => {
    const w = whoIs(req.user);
    const s = Store.getSite(req.params.id);
    if (!s) throw err('That site is not on the list.', 404);
    if (!w.admin && !w.caller && !(w.staff && s.staffId === w.staff.id)) throw err('That site belongs to someone else.', 403);
    const others = Store.sitesOfElectrician(s.electricianId).filter((x) => x.id !== s.id).map((x) => ({ id: x.id, siteName: x.siteName, town: x.town, callStatus: x.callStatus }));
    return { ok: true, site: s, otherSites: others, calls: Store.callsOf(s.id), sales: Store.salesOf(s.id) };
  }));

  app.get('/api/meet/queue', send((req) => {
    const w = whoIs(req.user); needCallerOrAdmin(w);
    const today = todayIso();
    const sites = sortQueue(Store.queueSites({ includeClosed: req.query.closed === '1' }), today);
    const count = (b) => sites.filter((l) => l.bucket === b).length;
    return { ok: true, today, sites, counts: { overdue: count('overdue'), today: count('today'), new: count('new'), later: count('later'), done: count('done'), closed: count('closed') } };
  }));
  app.post('/api/meet/sites/:id/call', send((req) => {
    const w = whoIs(req.user); needCallerOrAdmin(w);
    const today = todayIso();
    const body = req.body || {};
    if (!body.outcome || body.outcome === 'new') throw err('Pick how the call went.');
    const wantsSale = body.outcome === 'converted' && Array.isArray(body.groups) && body.groups.length;
    const sale = wantsSale ? Store.saleWithCall(req.params.id, body, { by: by(req), byId: req.user.id, today }) : null;
    if (!sale) Store.logCall(req.params.id, body, { by: by(req), today });
    return { ok: true, site: Store.getSite(req.params.id), sale };
  }));
  app.post('/api/meet/sites/:id/sale', send((req) => {
    const w = whoIs(req.user); needCallerOrAdmin(w);
    return { ok: true, sale: Store.addSale(req.params.id, req.body || {}, { by: by(req), byId: req.user.id, today: todayIso() }), site: Store.getSite(req.params.id) };
  }));
  app.post('/api/meet/sales/:id/delete', send((req) => { needAdmin(whoIs(req.user)); return { ok: true, removed: Store.removeSale(req.params.id, { today: todayIso() }) }; }));

  app.get('/api/meet/commission', send((req) => {
    needAdmin(whoIs(req.user));
    const month = String(req.query.month || todayIso().slice(0, 7));
    const { from, to } = monthRange(month);
    const settings = Store.settings();
    const sales = Store.salesBetween(from, to);
    const st = statement(sales, Store.sitesByIds(sales.map((s) => s.siteId)), settings);
    return { ok: true, month, earner: settings.earner, perGroup: settings.commissionPerGroup, ...st, workbook: statementWorkbook(month, st) };
  }));
  app.get('/api/meet/dashboard', send((req) => {
    needAdmin(whoIs(req.user));
    const fromM = isMonth(req.query.from) ? req.query.from : todayIso().slice(0, 7);
    const toM = isMonth(req.query.to) ? req.query.to : fromM;
    if (toM < fromM) throw err('The end month is before the start month.');
    const from = monthRange(fromM).from, to = monthRange(toM).to;
    if ((Date.parse(to) - Date.parse(from)) > 800 * 86400000) throw err('Pick at most two years.');
    const settings = Store.settings();
    const staff = Store.listStaff();
    const plans = Store.plansBetween(from, to);
    const sites = Store.sitesRegisteredBetween(from, to);
    const sales = Store.salesBetween(from, to);
    const salesSites = Store.sitesByIds(sales.map((s) => s.siteId));
    const out = dashboard({ plans, sites, sales: sales.map((s) => ({ ...s, site: salesSites.get(s.siteId) })), staff, settings });
    return { ok: true, from, to, ...out, allTime: Store.totalCounts(), planSummary: planVsDone(plans, staff, settings) };
  }));
  app.get('/api/meet/settings', send(() => ({ ok: true, settings: Store.settings() })));
  app.post('/api/meet/settings', send((req) => { needAdmin(whoIs(req.user)); return { ok: true, settings: Store.saveSettings(req.body || {}, { by: by(req) }) }; }));
}
