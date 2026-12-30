import { openMetaDb, ensureSchemaOnce } from '../metaDbRuntime.mjs';
import {
  DEFAULT_SETTINGS, cleanSettings, useGroupNames, cleanRegistration, cleanPlan, cleanGroups, planClash, normPhone, isDate, siteKey,
  GROUP_KEYS, REGIONS, VISIT_OUTCOMES, CALL_OUTCOMES, CLOSED_CALLS, nextFollowUp, addDays,
} from './engine.mjs';
import { getUser } from '../iamDirectory.mjs';

let cached;
const hasColumn = (d, table, col) => d.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col);
function ensureSchema(d) {
  d.exec(`CREATE TABLE IF NOT EXISTS meet_staff (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'meet',
      grp TEXT,
      region TEXT,
      user_id INTEGER,
      mobile TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      updated_by TEXT,
      updated_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_meet_staff_user ON meet_staff(user_id);
    CREATE TABLE IF NOT EXISTS meet_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      staff_id INTEGER NOT NULL,
      city TEXT NOT NULL,
      district TEXT,
      venue TEXT,
      meet_date TEXT NOT NULL,
      visit_days INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'planned',
      note TEXT,
      updated_by TEXT,
      updated_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_meet_plans_staff ON meet_plans(staff_id, meet_date);
    CREATE INDEX IF NOT EXISTS idx_meet_plans_date ON meet_plans(meet_date);
    CREATE TABLE IF NOT EXISTS meet_leads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_id TEXT,
      phone TEXT NOT NULL,
      name TEXT NOT NULL,
      town TEXT,
      area TEXT,
      sites INTEGER,
      groups TEXT NOT NULL DEFAULT '[]',
      note TEXT,
      plan_id INTEGER,
      staff_id INTEGER,
      registered_at TEXT NOT NULL,
      registered_by TEXT,
      visit_status TEXT NOT NULL DEFAULT 'pending',
      visit_note TEXT,
      visited_at TEXT,
      visited_by TEXT,
      call_status TEXT NOT NULL DEFAULT 'new',
      call_note TEXT,
      call_count INTEGER NOT NULL DEFAULT 0,
      last_called_at TEXT,
      called_by TEXT,
      follow_up TEXT,
      updated_at TEXT NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_meet_leads_phone ON meet_leads(phone);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_meet_leads_client ON meet_leads(client_id);
    CREATE TABLE IF NOT EXISTS meet_calls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lead_id INTEGER NOT NULL,
      at TEXT NOT NULL,
      by_name TEXT,
      outcome TEXT NOT NULL,
      note TEXT,
      follow_up TEXT);
    CREATE TABLE IF NOT EXISTS meet_sales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lead_id INTEGER NOT NULL,
      site TEXT,
      groups TEXT NOT NULL,
      per_group REAL NOT NULL,
      sale_date TEXT NOT NULL,
      proof TEXT,
      marked_by TEXT,
      marked_by_id INTEGER,
      created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS meet_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_by TEXT,
      updated_at TEXT NOT NULL);

    CREATE TABLE IF NOT EXISTS meet_electricians (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_id TEXT,
      phone TEXT NOT NULL,
      name TEXT NOT NULL,
      town TEXT,
      app_downloaded INTEGER NOT NULL DEFAULT 0,
      note TEXT,
      staff_id INTEGER,
      first_plan_id INTEGER,
      registered_at TEXT NOT NULL,
      registered_by TEXT,
      legacy_lead_id INTEGER,
      updated_at TEXT NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_meet_elec_phone ON meet_electricians(phone);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_meet_elec_client ON meet_electricians(client_id);
    CREATE INDEX IF NOT EXISTS idx_meet_elec_reg ON meet_electricians(registered_at);
    CREATE TABLE IF NOT EXISTS meet_attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plan_id INTEGER NOT NULL,
      electrician_id INTEGER NOT NULL,
      app_downloaded INTEGER NOT NULL DEFAULT 0,
      at TEXT NOT NULL,
      by_name TEXT);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_meet_att_pair ON meet_attendance(plan_id, electrician_id);
    CREATE INDEX IF NOT EXISTS idx_meet_att_elec ON meet_attendance(electrician_id);
    CREATE TABLE IF NOT EXISTS meet_sites (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_id TEXT,
      electrician_id INTEGER NOT NULL,
      site_name TEXT NOT NULL,
      owner_phone TEXT,
      address TEXT,
      town TEXT,
      stage TEXT,
      groups TEXT NOT NULL DEFAULT '[]',
      note TEXT,
      plan_id INTEGER,
      staff_id INTEGER,
      registered_at TEXT NOT NULL,
      registered_by TEXT,
      visit_status TEXT NOT NULL DEFAULT 'pending',
      visit_note TEXT,
      visited_at TEXT,
      visited_by TEXT,
      call_status TEXT NOT NULL DEFAULT 'new',
      call_note TEXT,
      call_count INTEGER NOT NULL DEFAULT 0,
      last_called_at TEXT,
      called_by TEXT,
      follow_up TEXT,
      legacy_lead_id INTEGER,
      updated_at TEXT NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_meet_sites_client ON meet_sites(client_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_meet_sites_legacy ON meet_sites(legacy_lead_id);
    CREATE INDEX IF NOT EXISTS idx_meet_sites_elec ON meet_sites(electrician_id);
    CREATE INDEX IF NOT EXISTS idx_meet_sites_plan ON meet_sites(plan_id);
    CREATE INDEX IF NOT EXISTS idx_meet_sites_staff ON meet_sites(staff_id, registered_at);
    CREATE INDEX IF NOT EXISTS idx_meet_sites_reg ON meet_sites(registered_at);
    CREATE INDEX IF NOT EXISTS idx_meet_sites_call ON meet_sites(call_status, follow_up);
    CREATE INDEX IF NOT EXISTS idx_meet_sites_follow ON meet_sites(follow_up);
    CREATE TABLE IF NOT EXISTS meet_site_calls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      site_id INTEGER NOT NULL,
      at TEXT NOT NULL,
      by_name TEXT,
      outcome TEXT NOT NULL,
      note TEXT,
      follow_up TEXT,
      legacy_id INTEGER);
    CREATE INDEX IF NOT EXISTS idx_meet_site_calls_site ON meet_site_calls(site_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_meet_site_calls_legacy ON meet_site_calls(legacy_id);
    CREATE TABLE IF NOT EXISTS meet_site_sales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      site_id INTEGER NOT NULL,
      groups TEXT NOT NULL,
      per_group REAL NOT NULL,
      sale_date TEXT NOT NULL,
      note TEXT,
      marked_by TEXT,
      marked_by_id INTEGER,
      created_at TEXT NOT NULL,
      legacy_id INTEGER);
    CREATE INDEX IF NOT EXISTS idx_meet_site_sales_date ON meet_site_sales(sale_date);
    CREATE INDEX IF NOT EXISTS idx_meet_site_sales_site ON meet_site_sales(site_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_meet_site_sales_legacy ON meet_site_sales(legacy_id);`);
  if (!hasColumn(d, 'meet_plans', 'spend')) d.exec('ALTER TABLE meet_plans ADD COLUMN spend REAL');
  migrateLegacy(d);
}
function migrateLegacy(d) {
  if (!d.prepare('SELECT 1 FROM meet_leads LIMIT 1').get()) return;
  d.transaction(() => {
    d.exec(`INSERT OR IGNORE INTO meet_electricians (client_id, phone, name, town, app_downloaded, note, staff_id, first_plan_id, registered_at, registered_by, legacy_lead_id, updated_at)
      SELECT NULL, l.phone, l.name, l.town, 0, l.note, l.staff_id, l.plan_id, l.registered_at, l.registered_by, l.id, l.updated_at FROM meet_leads l;
    INSERT OR IGNORE INTO meet_attendance (plan_id, electrician_id, app_downloaded, at, by_name)
      SELECT l.plan_id, e.id, 0, l.registered_at, l.registered_by FROM meet_leads l JOIN meet_electricians e ON e.phone = l.phone WHERE l.plan_id IS NOT NULL;
    INSERT OR IGNORE INTO meet_sites (client_id, electrician_id, site_name, owner_phone, address, town, stage, groups, note, plan_id, staff_id, registered_at, registered_by,
        visit_status, visit_note, visited_at, visited_by, call_status, call_note, call_count, last_called_at, called_by, follow_up, legacy_lead_id, updated_at)
      SELECT NULL, e.id, CASE WHEN COALESCE(l.area, '') <> '' THEN 'Site at ' || l.area ELSE l.name || '''s site' END, NULL, l.area, l.town, NULL, l.groups,
        CASE WHEN l.sites IS NOT NULL THEN TRIM(COALESCE(l.note, '') || ' (said ' || l.sites || ' sites running)') ELSE l.note END,
        l.plan_id, l.staff_id, l.registered_at, l.registered_by, l.visit_status, l.visit_note, l.visited_at, l.visited_by, l.call_status, l.call_note, l.call_count,
        l.last_called_at, l.called_by, l.follow_up, l.id, l.updated_at
      FROM meet_leads l JOIN meet_electricians e ON e.phone = l.phone;
    INSERT OR IGNORE INTO meet_site_calls (site_id, at, by_name, outcome, note, follow_up, legacy_id)
      SELECT s.id, c.at, c.by_name, c.outcome, c.note, c.follow_up, c.id FROM meet_calls c JOIN meet_sites s ON s.legacy_lead_id = c.lead_id;
    INSERT OR IGNORE INTO meet_site_sales (site_id, groups, per_group, sale_date, note, marked_by, marked_by_id, created_at, legacy_id)
      SELECT s.id, x.groups, x.per_group, x.sale_date, TRIM(COALESCE(x.site, '') || ' ' || COALESCE(x.proof, '')), x.marked_by, x.marked_by_id, x.created_at, x.id
      FROM meet_sales x JOIN meet_sites s ON s.legacy_lead_id = x.lead_id;`);
  })();
}
function db() { if (!cached) cached = openMetaDb(); ensureSchemaOnce(cached, ensureSchema); return cached; }
export function _useDb(d) { cached = d; ensureSchema(d); }

const now = () => new Date().toISOString();
const err = (message, status = 400) => Object.assign(new Error(message), { status });
const isActiveUser = (id) => { const u = id ? getUser(id) : null; return !!u && u.active !== false && u.active !== 0; };
const indiaDay = (iso) => new Date(Date.parse(iso) + 330 * 60000).toISOString().slice(0, 10);
const json = (s, dflt) => { try { return JSON.parse(s); } catch { return dflt; } };
const text = (v, max = 120) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const inList = (n) => Array.from({ length: n }, () => '?').join(',');
function chunked(ids, fn) {
  const list = [...new Set(ids.map(Number))];
  for (let i = 0; i < list.length; i += 400) fn(list.slice(i, i + 400));
}

export function settings() {
  const row = db().prepare("SELECT value, updated_by, updated_at FROM meet_settings WHERE key = 'settings'").get();
  const saved = row ? json(row.value, {}) : {};
  useGroupNames(saved.groupNames);
  return { ...cleanSettings({}, { ...DEFAULT_SETTINGS, ...saved, viewerUrls: { ...DEFAULT_SETTINGS.viewerUrls, ...(saved.viewerUrls || {}) } }), savedBy: row?.updated_by || '', savedAt: row?.updated_at || '' };
}
export function saveSettings(input, { by = 'admin' } = {}) {
  const { savedBy, savedAt, ...base } = settings();
  const next = cleanSettings(input || {}, base);
  db().prepare("INSERT INTO meet_settings (key, value, updated_by, updated_at) VALUES ('settings', ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at")
    .run(JSON.stringify(next), by, now());
  return settings();
}

const staffOut = (r) => r && ({ id: r.id, name: r.name, kind: r.kind, grp: r.grp || null, region: r.region || null, userId: r.user_id || null, mobile: r.mobile || '', active: !!r.active, updatedBy: r.updated_by || '', updatedAt: r.updated_at });
export function listStaff() { return db().prepare('SELECT * FROM meet_staff ORDER BY kind DESC, active DESC, name').all().map(staffOut); }
export function getStaff(id) { return staffOut(db().prepare('SELECT * FROM meet_staff WHERE id = ?').get(Number(id))); }
export function rolesOfUser(userId) {
  if (!userId) return [];
  return db().prepare('SELECT * FROM meet_staff WHERE user_id = ? AND active = 1').all(Number(userId)).map(staffOut);
}
export function saveStaff(body = {}, { by = 'admin' } = {}) {
  const name = text(body.name, 80);
  if (!name) throw err('Write the person\'s name.');
  const kind = body.kind === 'caller' ? 'caller' : 'meet';
  const grp = kind === 'meet' ? String(body.grp || '') : null;
  if (kind === 'meet' && !GROUP_KEYS.includes(grp)) throw err('Pick the product group this person shows.');
  const region = kind === 'meet' ? String(body.region || '') : null;
  if (kind === 'meet' && !REGIONS.includes(region)) throw err('Pick the state this person works in from the list.');
  const userId = body.userId ? Number(body.userId) || null : null;
  const mobile = body.mobile ? (normPhone(body.mobile) || (() => { throw err('Mobile must be 10 digits.'); })()) : null;
  const active = body.active === undefined ? 1 : (body.active ? 1 : 0);
  if (body.userId && active && !isActiveUser(userId)) throw err('That login is not on the user list, or it is switched off.');
  if (userId) {
    const clash = db().prepare('SELECT id, name, kind FROM meet_staff WHERE user_id = ? AND kind = ? AND active = 1').get(userId, kind);
    if (clash && clash.id !== Number(body.id || 0) && active) throw err(`That login is already linked to ${clash.name}.`);
  }
  const ts = now();
  if (body.id) {
    if (!getStaff(body.id)) throw err('That person is not on the meet team.', 404);
    db().prepare('UPDATE meet_staff SET name=?, kind=?, grp=?, region=?, user_id=?, mobile=?, active=?, updated_by=?, updated_at=? WHERE id=?')
      .run(name, kind, grp, region, userId, mobile, active, by, ts, Number(body.id));
    return getStaff(body.id);
  }
  const r = db().prepare('INSERT INTO meet_staff (name, kind, grp, region, user_id, mobile, active, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(name, kind, grp, region, userId, mobile, active, by, ts);
  return getStaff(r.lastInsertRowid);
}

const planOut = (r) => r && ({ id: r.id, staffId: r.staff_id, city: r.city, district: r.district || '', venue: r.venue || '', meetDate: r.meet_date, visitDays: r.visit_days, spend: r.spend == null ? null : Number(r.spend), status: r.status, note: r.note || '', updatedBy: r.updated_by || '', updatedAt: r.updated_at });
export function getPlan(id) { return withCounts([planOut(db().prepare('SELECT * FROM meet_plans WHERE id = ?').get(Number(id)))].filter(Boolean))[0] || null; }
function withCounts(plans) {
  if (!plans.length) return plans;
  const att = new Map(), site = new Map();
  chunked(plans.map((p) => p.id), (part) => {
    for (const r of db().prepare(`SELECT plan_id, COUNT(*) AS n, SUM(app_downloaded) AS a FROM meet_attendance WHERE plan_id IN (${inList(part.length)}) GROUP BY plan_id`).all(...part)) att.set(r.plan_id, r);
    for (const r of db().prepare(`SELECT plan_id, COUNT(*) AS n, SUM(CASE WHEN visit_status <> 'pending' THEN 1 ELSE 0 END) AS v FROM meet_sites WHERE plan_id IN (${inList(part.length)}) GROUP BY plan_id`).all(...part)) site.set(r.plan_id, r);
  });
  return plans.map((p) => ({ ...p, attended: att.get(p.id)?.n || 0, downloads: att.get(p.id)?.a || 0, siteCount: site.get(p.id)?.n || 0, visitedCount: site.get(p.id)?.v || 0 }));
}
export function listPlans({ from, to, staffId } = {}) {
  if (!isDate(from) || !isDate(to)) throw err('Dates must be YYYY-MM-DD.');
  const lo = new Date(Date.parse(`${from}T00:00:00Z`) - 2 * 86400000).toISOString().slice(0, 10);
  const rows = staffId
    ? db().prepare('SELECT * FROM meet_plans WHERE staff_id = ? AND meet_date BETWEEN ? AND ? ORDER BY meet_date').all(Number(staffId), lo, to)
    : db().prepare('SELECT * FROM meet_plans WHERE meet_date BETWEEN ? AND ? ORDER BY meet_date, staff_id').all(lo, to);
  const endOf = (p) => new Date(Date.parse(`${p.meetDate}T00:00:00Z`) + (p.visitDays || 0) * 86400000).toISOString().slice(0, 10);
  return withCounts(rows.map(planOut).filter((p) => endOf(p) >= from));
}
/** One person cannot hold two meets at once: checked on save and on restoring a cancelled meet. */
function refuseClash(plan, staff) {
  const near = db().prepare('SELECT * FROM meet_plans WHERE staff_id = ? AND meet_date BETWEEN ? AND ?')
    .all(plan.staffId, addDays(plan.meetDate, -3), addDays(plan.meetDate, 3)).map(planOut);
  const clash = planClash(plan, near);
  if (clash) throw err(`${staff?.name || 'This person'} is in ${clash.city} from ${clash.meetDate} (${clash.visitDays} visit day${clash.visitDays === 1 ? '' : 's'}). The next city starts after that.`);
}
/** Once a site of a meet took products, the meet happened: it cannot be cancelled any more. */
function refuseCancelWithSales(planId) {
  const n = db().prepare('SELECT COUNT(*) AS n FROM meet_site_sales s JOIN meet_sites t ON t.id = s.site_id WHERE t.plan_id = ?').get(Number(planId)).n;
  if (n) throw err(`This meet already has ${n} sale${n === 1 ? '' : 's'}, so it cannot be cancelled. Mark it done, or remove the sale first.`);
}
function refuseCancelledSite(site) {
  if (site.meetStatus === 'cancelled') throw err(`The ${site.meetCity || ''} meet of this site is cancelled. Restore the meet first.`.replace('  ', ' '));
}
export function savePlan(body = {},{ by = 'admin', settings: st = settings() } = {}) {
  const staff = getStaff(body.staffId);
  if (!staff || staff.kind !== 'meet') throw err('Pick a meet staff person.');
  const clean = cleanPlan(body, st);
  const status = ['planned', 'done', 'cancelled'].includes(body.status) ? body.status : 'planned';
  const plan = { ...clean, id: body.id ? Number(body.id) : null, staffId: staff.id, status };
  if (status !== 'cancelled') refuseClash(plan, staff);
  const ts = now();
  if (plan.id) {
    const old = getPlan(plan.id);
    if (!old) throw err('That meet is not on the plan.', 404);
    if (status === 'cancelled' && old.status !== 'cancelled') refuseCancelWithSales(old.id);
    db().prepare('UPDATE meet_plans SET staff_id=?, city=?, district=?, venue=?, meet_date=?, visit_days=?, spend=?, status=?, note=?, updated_by=?, updated_at=? WHERE id=?')
      .run(plan.staffId, plan.city, plan.district, plan.venue, plan.meetDate, plan.visitDays, plan.spend, status, plan.note, by, ts, plan.id);
    return getPlan(plan.id);
  }
  const r = db().prepare('INSERT INTO meet_plans (staff_id, city, district, venue, meet_date, visit_days, spend, status, note, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(plan.staffId, plan.city, plan.district, plan.venue, plan.meetDate, plan.visitDays, plan.spend, status, plan.note, by, ts);
  return getPlan(r.lastInsertRowid);
}
export function setPlanStatus(id, status, { by = 'admin' } = {}) {
  if (!['planned', 'done', 'cancelled'].includes(status)) throw err('Status is planned, done or cancelled.');
  const p = getPlan(id);
  if (!p) throw err('That meet is not on the plan.', 404);
  if (p.status === 'cancelled' && status !== 'cancelled') refuseClash(p, getStaff(p.staffId));
  if (status === 'cancelled' && p.status !== 'cancelled') refuseCancelWithSales(p.id);
  db().prepare('UPDATE meet_plans SET status = ?, updated_by = ?, updated_at = ? WHERE id = ?').run(status, by, now(), p.id);
  return getPlan(p.id);
}
export function plansBetween(from, to) { return withCounts(db().prepare('SELECT * FROM meet_plans WHERE meet_date BETWEEN ? AND ? ORDER BY meet_date').all(from, to).map(planOut)); }

const elecOut = (r) => r && ({
  id: r.id, phone: r.phone, name: r.name, town: r.town || '', appDownloaded: !!r.app_downloaded, note: r.note || '',
  staffId: r.staff_id || null, firstPlanId: r.first_plan_id || null, registeredAt: r.registered_at, registeredBy: r.registered_by || '',
  ...(r.staff_name !== undefined ? { staffName: r.staff_name || '' } : {}),
  ...(r.meet_city !== undefined ? { meetCity: r.meet_city || '' } : {}),
  ...(r.site_count !== undefined ? { siteCount: r.site_count || 0 } : {}),
});
const ELEC_SELECT = `SELECT e.*, s.name AS staff_name, p.city AS meet_city, (SELECT COUNT(*) FROM meet_sites x WHERE x.electrician_id = e.id) AS site_count
  FROM meet_electricians e LEFT JOIN meet_staff s ON s.id = e.staff_id LEFT JOIN meet_plans p ON p.id = e.first_plan_id`;
export function getElectrician(id) { return elecOut(db().prepare(`${ELEC_SELECT} WHERE e.id = ?`).get(Number(id))); }
export function electricianByPhone(phone) {
  const p = normPhone(phone);
  return p ? elecOut(db().prepare(`${ELEC_SELECT} WHERE e.phone = ?`).get(p)) : null;
}
export function electriciansForPlan(planId) {
  return db().prepare(`SELECT e.*, a.app_downloaded AS app_here, a.at AS came_at, s.name AS staff_name,
      (SELECT COUNT(*) FROM meet_sites x WHERE x.electrician_id = e.id AND x.plan_id = a.plan_id) AS site_count
    FROM meet_attendance a JOIN meet_electricians e ON e.id = a.electrician_id LEFT JOIN meet_staff s ON s.id = e.staff_id
    WHERE a.plan_id = ? ORDER BY a.at DESC`).all(Number(planId))
    .map((r) => ({ ...elecOut(r), appHere: !!r.app_here, cameAt: r.came_at }));
}

const siteOut = (r) => r && ({
  id: r.id, electricianId: r.electrician_id, siteName: r.site_name, ownerPhone: r.owner_phone || '', address: r.address || '', town: r.town || '', stage: r.stage || null,
  groups: json(r.groups, []), note: r.note || '', planId: r.plan_id || null, staffId: r.staff_id || null, registeredAt: r.registered_at, registeredBy: r.registered_by || '',
  visitStatus: r.visit_status, visitNote: r.visit_note || '', visitedAt: r.visited_at || null, visitedBy: r.visited_by || '',
  callStatus: r.call_status, callNote: r.call_note || '', callCount: r.call_count || 0, lastCalledAt: r.last_called_at || null, calledBy: r.called_by || '', followUp: r.follow_up || null,
  electricianName: r.elec_name || '', electricianPhone: r.elec_phone || '', appDownloaded: !!r.elec_app,
  staffName: r.staff_name || '', meetCity: r.meet_city || '', meetDate: r.meet_date || null, meetStatus: r.meet_status || null,
});
const SITE_SELECT = `SELECT t.*, e.name AS elec_name, e.phone AS elec_phone, e.app_downloaded AS elec_app, s.name AS staff_name, p.city AS meet_city, p.meet_date AS meet_date, p.status AS meet_status
  FROM meet_sites t JOIN meet_electricians e ON e.id = t.electrician_id LEFT JOIN meet_staff s ON s.id = t.staff_id LEFT JOIN meet_plans p ON p.id = t.plan_id`;
export function getSite(id) { return siteOut(db().prepare(`${SITE_SELECT} WHERE t.id = ?`).get(Number(id))); }
export function sitesOfElectrician(electricianId) { return db().prepare(`${SITE_SELECT} WHERE t.electrician_id = ? ORDER BY t.registered_at DESC`).all(Number(electricianId)).map(siteOut); }

function whenTaken(raw, nowIso) {
  const t = Date.parse(String(raw || ''));
  const n = Date.parse(nowIso);
  return Number.isFinite(t) && t <= n + 3600e3 && t >= n - 30 * 86400e3 ? new Date(t).toISOString() : nowIso;
}
export function registerElectrician(body = {}, { staffId, by = 'admin', nowIso = now() } = {}) {
  const { electrician: el, sites } = cleanRegistration(body);
  const d = db();
  if (el.clientId) {
    const again = d.prepare('SELECT id FROM meet_electricians WHERE client_id = ?').get(el.clientId);
    const againSite = !again && sites[0]?.clientId ? d.prepare('SELECT electrician_id AS id FROM meet_sites WHERE client_id = ?').get(sites[0].clientId) : null;
    const hit = again || againSite;
    if (hit) return { status: 'saved', repeat: true, electrician: getElectrician(hit.id), sites: sitesOfElectrician(hit.id), added: 0 };
  }
  let plan = null;
  if (body.planId) {
    plan = getPlan(body.planId);
    if (!plan) throw err('That meet is not on the plan.', 404);
    if (staffId && plan.staffId !== Number(staffId)) throw err('That meet belongs to someone else.', 403);
    if (plan.status === 'cancelled') throw err(`The ${plan.city} meet is cancelled. Restore it first, or pick another meet.`);
  }
  const owner = staffId ? Number(staffId) : plan?.staffId || null;
  const ts = nowIso;
  const taken = whenTaken(body.registeredAt, ts);
  let out;
  d.transaction(() => {
    let elecId;
    let status = 'saved';
    const old = d.prepare('SELECT * FROM meet_electricians WHERE phone = ?').get(el.phone);
    if (old) {
      status = 'duplicate';
      elecId = old.id;
      const seen = `Seen again ${ts.slice(0, 10)}${plan ? ` at ${plan.city}` : ''} by ${by}.`;
      d.prepare('UPDATE meet_electricians SET app_downloaded = MAX(app_downloaded, ?), town = COALESCE(NULLIF(town, \'\'), ?), note = ?, updated_at = ? WHERE id = ?')
        .run(el.appDownloaded ? 1 : 0, el.town || plan?.city || '', text([old.note, seen].filter(Boolean).join(' '), 1000), ts, old.id);
    } else {
      elecId = d.prepare(`INSERT INTO meet_electricians (client_id, phone, name, town, app_downloaded, note, staff_id, first_plan_id, registered_at, registered_by, updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(el.clientId, el.phone, el.name, el.town || plan?.city || '', el.appDownloaded ? 1 : 0, el.note, owner, plan?.id || null, taken, by, ts).lastInsertRowid;
    }
    if (plan) {
      d.prepare('INSERT INTO meet_attendance (plan_id, electrician_id, app_downloaded, at, by_name) VALUES (?,?,?,?,?) ON CONFLICT(plan_id, electrician_id) DO UPDATE SET app_downloaded = MAX(app_downloaded, excluded.app_downloaded)')
        .run(plan.id, elecId, el.appDownloaded ? 1 : 0, taken, by);
      if (plan.status === 'planned') d.prepare("UPDATE meet_plans SET status = 'done', updated_at = ? WHERE id = ?").run(ts, plan.id);
    }
    const have = new Set(d.prepare('SELECT site_name, town FROM meet_sites WHERE electrician_id = ?').all(elecId).map((r) => siteKey({ siteName: r.site_name, town: r.town })));
    let added = 0, skipped = 0;
    const ins = d.prepare(`INSERT INTO meet_sites (client_id, electrician_id, site_name, owner_phone, address, town, stage, groups, note, plan_id, staff_id, registered_at, registered_by, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    for (const s of sites) {
      const town = s.town || el.town || plan?.city || '';
      const k = siteKey({ siteName: s.siteName, town });
      if ((k && have.has(k)) || (s.clientId && d.prepare('SELECT 1 FROM meet_sites WHERE client_id = ?').get(s.clientId))) { skipped++; continue; }
      have.add(k);
      ins.run(s.clientId, elecId, s.siteName, s.ownerPhone, s.address, town, s.stage, JSON.stringify(s.groups), s.note, plan?.id || null, owner, taken, by, ts);
      added++;
    }
    out = { status, electrician: getElectrician(elecId), sites: sitesOfElectrician(elecId), added, skipped };
  })();
  return out;
}
export function sitesForStaff(staffId, { planId, limit = 500 } = {}) {
  if (planId) return db().prepare(`${SITE_SELECT} WHERE t.plan_id = ? AND t.staff_id = ? ORDER BY t.visit_status = 'pending' DESC, t.registered_at DESC`).all(Number(planId), Number(staffId)).map(siteOut);
  return db().prepare(`${SITE_SELECT} WHERE t.staff_id = ? ORDER BY t.registered_at DESC LIMIT ?`).all(Number(staffId), limit).map(siteOut);
}
export function sitesForPlan(planId) {
  return db().prepare(`${SITE_SELECT} WHERE t.plan_id = ? ORDER BY t.visit_status = 'pending' DESC, t.registered_at DESC`).all(Number(planId)).map(siteOut);
}
export function markVisit(id, { outcome, note } = {}, { by = 'admin', staffId } = {}) {
  if (!VISIT_OUTCOMES[outcome]) throw err('Pick how the visit went.');
  const l = getSite(id);
  if (!l) throw err('That site is not on the list.', 404);
  if (staffId && l.staffId !== Number(staffId)) throw err('That site belongs to someone else.', 403);
  refuseCancelledSite(l);
  db().prepare('UPDATE meet_sites SET visit_status = ?, visit_note = ?, visited_at = ?, visited_by = ?, updated_at = ? WHERE id = ?')
    .run(outcome, text(note, 500), outcome === 'pending' ? null : now(), outcome === 'pending' ? null : by, now(), l.id);
  return getSite(l.id);
}

const OPEN_CALLS = Object.keys(CALL_OUTCOMES).filter((k) => !CLOSED_CALLS.has(k));
export function queueSites({ includeClosed = false, limit = 3000 } = {}) {
  const statuses = includeClosed ? Object.keys(CALL_OUTCOMES) : OPEN_CALLS;
  return db().prepare(`${SITE_SELECT} WHERE t.call_status IN (${inList(statuses.length)}) AND COALESCE(p.status, '') <> 'cancelled' ORDER BY t.registered_at DESC LIMIT ?`).all(...statuses, limit).map(siteOut);
}
export function overdueCount(today) {
  return db().prepare(`SELECT COUNT(*) AS n FROM meet_sites t LEFT JOIN meet_plans p ON p.id = t.plan_id WHERE t.follow_up < ? AND t.call_status IN (${inList(OPEN_CALLS.length)}) AND COALESCE(p.status, '') <> 'cancelled'`).get(today, ...OPEN_CALLS).n;
}
export function logCall(id, { outcome, note, followUp } = {}, { by = 'admin', today, settings: st = settings() } = {}) {
  if (!CALL_OUTCOMES[outcome] || outcome === 'new') throw err('Pick how the call went.');
  const l = getSite(id);
  if (!l) throw err('That site is not on the list.', 404);
  refuseCancelledSite(l);
  const fu = nextFollowUp(outcome, today, st, followUp || null);
  const ts = now();
  const n = text(note, 500);
  db().transaction(() => {
    db().prepare('INSERT INTO meet_site_calls (site_id, at, by_name, outcome, note, follow_up) VALUES (?,?,?,?,?,?)').run(l.id, ts, by, outcome, n, fu);
    db().prepare('UPDATE meet_sites SET call_status = ?, call_note = ?, call_count = call_count + 1, last_called_at = ?, called_by = ?, follow_up = ?, updated_at = ? WHERE id = ?')
      .run(outcome, n, ts, by, fu, ts, l.id);
  })();
  return getSite(l.id);
}
export function callsOf(siteId) {
  return db().prepare('SELECT * FROM meet_site_calls WHERE site_id = ? ORDER BY at DESC, id DESC').all(Number(siteId))
    .map((r) => ({ id: r.id, at: r.at, by: r.by_name || '', outcome: r.outcome, note: r.note || '', followUp: r.follow_up || null }));
}

const saleOut = (r) => r && ({ id: r.id, siteId: r.site_id, groups: json(r.groups, []), perGroup: r.per_group, saleDate: r.sale_date, note: r.note || '', markedBy: r.marked_by || '', markedById: r.marked_by_id || null, createdAt: r.created_at });
export function addSale(siteId, body = {}, { by = 'admin', byId = null, today, settings: st = settings() } = {}) {
  const l = getSite(siteId);
  if (!l) throw err('That site is not on the list.', 404);
  refuseCancelledSite(l);
  const groups = cleanGroups(body.groups, { required: true });
  const saleDate = body.saleDate || today;
  if (!isDate(saleDate)) throw err('Sale date must be a date.');
  if (saleDate > today) throw err('The sale date cannot be in the future.');
  const since = indiaDay(l.registeredAt);
  if (saleDate < since) throw err(`This site was registered on ${since}. The sale date cannot be before that.`);
  const already = new Set(salesOf(l.id).flatMap((s) => s.groups));
  const again = groups.filter((g) => already.has(g));
  if (again.length) throw err(`This site is already marked for ${again.join(', ').replace(/_/g, ' ')}. A group counts once per site.`);
  const ts = now();
  let id;
  db().transaction(() => {
    id = db().prepare('INSERT INTO meet_site_sales (site_id, groups, per_group, sale_date, note, marked_by, marked_by_id, created_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(l.id, JSON.stringify(groups), st.commissionPerGroup, saleDate, text(body.note, 200), by, byId, ts).lastInsertRowid;
    if (l.callStatus !== 'converted' || l.followUp) db().prepare("UPDATE meet_sites SET call_status = 'converted', follow_up = NULL, updated_at = ? WHERE id = ?").run(ts, l.id);
  })();
  return saleOut(db().prepare('SELECT * FROM meet_site_sales WHERE id = ?').get(id));
}
/** Took products: the sale and the call are saved together, or neither is. */
export function saleWithCall(siteId, body = {}, { by = 'admin', byId = null, today, settings: st = settings() } = {}) {
  let sale = null;
  db().transaction(() => {
    sale = addSale(siteId, body, { by, byId, today, settings: st });
    logCall(siteId, body, { by, today, settings: st });
  })();
  return sale;
}
/** When the last sale of a site goes, the site returns to the caller's list, to be called the next day. */
export function removeSale(id, { today = indiaDay(now()) } = {}) {
  const d = db();
  const r = d.prepare('SELECT * FROM meet_site_sales WHERE id = ?').get(Number(id));
  if (!r) throw err('That sale is not on the list.', 404);
  d.transaction(() => {
    d.prepare('DELETE FROM meet_site_sales WHERE id = ?').run(r.id);
    if (d.prepare('SELECT 1 FROM meet_site_sales WHERE site_id = ? LIMIT 1').get(r.site_id)) return;
    const last = d.prepare("SELECT outcome FROM meet_site_calls WHERE site_id = ? AND outcome <> 'converted' ORDER BY at DESC, id DESC LIMIT 1").get(r.site_id)?.outcome;
    const back = !last ? 'new' : CLOSED_CALLS.has(last) ? 'call_back' : last;
    d.prepare("UPDATE meet_sites SET call_status = ?, follow_up = ?, updated_at = ? WHERE id = ? AND call_status = 'converted'").run(back, addDays(today, 1), now(), r.site_id);
  })();
  return saleOut(r);
}
export function salesOf(siteId) { return db().prepare('SELECT * FROM meet_site_sales WHERE site_id = ? ORDER BY sale_date DESC, id DESC').all(Number(siteId)).map(saleOut); }
export function salesBetween(from, to) { return db().prepare('SELECT * FROM meet_site_sales WHERE sale_date BETWEEN ? AND ? ORDER BY sale_date, id').all(from, to).map(saleOut); }
export function sitesByIds(ids) {
  const out = new Map();
  chunked(ids, (part) => { for (const r of db().prepare(`${SITE_SELECT} WHERE t.id IN (${inList(part.length)})`).all(...part)) out.set(r.id, siteOut(r)); });
  return out;
}
export function sitesRegisteredBetween(from, to) {
  return db().prepare(`${SITE_SELECT} WHERE t.registered_at >= ? AND t.registered_at < ? ORDER BY t.registered_at`).all(from, `${to}~`).map(siteOut);
}
export function totalCounts() {
  return {
    electricians: db().prepare('SELECT COUNT(*) AS n FROM meet_electricians').get().n,
    appDownloads: db().prepare('SELECT COUNT(*) AS n FROM meet_electricians WHERE app_downloaded = 1').get().n,
    sites: db().prepare("SELECT COUNT(*) AS n FROM meet_sites t LEFT JOIN meet_plans p ON p.id = t.plan_id WHERE COALESCE(p.status, '') <> 'cancelled'").get().n,
    meets: db().prepare("SELECT COUNT(*) AS n FROM meet_plans WHERE status <> 'cancelled'").get().n,
  };
}
