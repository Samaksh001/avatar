import { openMetaDb, ensureSchemaOnce } from './metaDbRuntime.mjs';
import { resolveWarehouses } from './warehouseRuntime.mjs';
import * as Perm from './permissions.mjs';
import * as Assignment from './retailerAssignment.mjs';
import * as BillAccess from './billAccess.mjs';
import * as Iam from './iamDirectory.mjs';
import { indiaYmdOf, normName, todayIndiaYmd } from './util.mjs';
import { RUNNING_AFTER_START_MS } from './visitRunning.mjs';

const FIELD_ROLES = new Set(['Salesman', 'Senior Salesman']);

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS visit_party_access (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      firm TEXT NOT NULL,
      retailer_ledger_name TEXT NOT NULL,
      day TEXT NOT NULL,
      source TEXT NOT NULL,
      visit_id INTEGER,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_vpa_user_day ON visit_party_access(user_id, day);
  `);
}
let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }

export const isFieldUser = (user) => !!user && FIELD_ROLES.has(user.role);
function scopeIds(user) {
  if (!isFieldUser(user)) return null;
  return Perm.visibleSalesmanUserIds(user);
}

function booksOf(firm) {
  try { return resolveWarehouses(firm || '__combined__') || []; } catch (e) { if (e?.code === 'BOOKS_LOADING') throw e; return []; }
}
export function findShop(firm, ledger) {
  const key = normName(ledger);
  if (!key) return null;
  for (const wh of booksOf(firm)) {
    const l = wh?.ledgers?.get?.(key);
    if (l && l.isCustomer !== false) return { firm: wh.name, ledgerName: l.name, salesman: l.salesmen || '' };
  }
  return null;
}

export function seeAllShopsSetting() {
  try {
    const s = Iam.getSecuritySettings();
    if (!s || s.salesmen_see_all_shops == null) return true;
    return Number(s.salesmen_see_all_shops) !== 0;
  } catch { return false; } 
}
export function seesAllShops(user) {
  return isFieldUser(user) && scopeIds(user) !== null && seeAllShopsSetting();
}

function ownerLabelOf(ownerIds, row, cache) {
  const names = [];
  for (const id of ownerIds) {
    if (!cache.has(id)) {
      let n = '';
      try { n = Iam.getSalesmanProfileByUserId(Number(id))?.salesmanName || ''; } catch { n = ''; }
      cache.set(id, n);
    }
    const n = cache.get(id);
    if (n && !names.includes(n)) names.push(n);
  }
  if (names.length) return names.slice(0, 2).join(', ');
  return row?.salesman ? String(row.salesman) : 'no salesman';
}

export function scopeShopRows(user, rows, { scope = 'mine' } = {}) {
  const ids = scopeIds(user);
  if (ids === null || !Array.isArray(rows)) return { rows, all: false };
  if (scope !== 'all' || !seeAllShopsSetting()) return { rows: ownShopRows(user, rows), all: false };
  const ctx = Assignment.scopeContext();
  const idSet = new Set(ids.map(Number));
  const names = new Map();
  const out = [];
  for (const r of rows) {
    if (!r || !Perm.canViewFirm(user, r.firm)) continue;
    const owners = Assignment.rowOwnerIds(r, ctx);
    if (owners.some((id) => idSet.has(Number(id)))) { out.push(r); continue; }
    out.push({ ...r, notMine: true, ownerLabel: ownerLabelOf(owners, r, names) });
  }
  return { rows: out, all: true };
}

export function ownShopRows(user, rows) {
  const ids = scopeIds(user);
  if (ids === null || !Array.isArray(rows)) return rows;
  const open = new Map();
  const opens = (firm) => {
    if (!firm) return true;
    if (!open.has(firm)) open.set(firm, BillAccess.companyOpen(user, [firm]));
    return open.get(firm);
  };
  return Assignment.filterRowsBySalesmanScope(rows.filter((r) => opens(r?.firm)), ids);
}

/** Says if a field man (or one of his team) made this order himself. A name that two logins share proves nothing. */
function makerCheck(user) {
  const ids = scopeIds(user);
  if (ids === null) return () => false;
  const team = new Set([Number(user.id), ...ids.map(Number)]);
  const byName = new Map();
  for (const u of Iam.listUsers() || []) { const k = normName(u.name); byName.set(k, byName.has(k) ? null : Number(u.id)); }
  return (order) => { const k = normName(order?.created_by); return !!k && team.has(byName.get(k)); };
}
/** Orders a field man may see: those of his shops, and those he made for another man's shop. What such a shop owes is left out unless he may open it. */
export function ownOrderRows(user, rows) {
  if (scopeIds(user) === null || !Array.isArray(rows)) return rows;
  const mine = new Set(ownShopRows(user, rows));
  const made = makerCheck(user);
  const known = new Map();
  const opensShop = (r) => { const k = offerKey(r.firm, r.retailer_ledger_name); if (!known.has(k)) known.set(k, !!accessTo(user, r.firm, r.retailer_ledger_name)); return known.get(k); };
  return rows.filter((r) => mine.has(r) || (made(r) && BillAccess.companyOpen(user, [r.firm])))
    .map((r) => (opensShop(r) ? r : { ...r, outstanding_amount: null, ...(r.hold ? { hold: { ...r.hold, amount: 0 } } : {}) }));
}

export function inScope(user, shop) {
  const ids = scopeIds(user);
  if (ids === null) return true;
  if (!shop) return false;
  const own = { byGroup: Assignment.groupOwnersIndex(), manualOf: Assignment.manualOwnerLookup(), chainOf: Assignment.groupChainLookup(booksOf(shop.firm)) };
  return Assignment.rowOwnerIds(shop, own).some((id) => ids.map(Number).includes(id));
}

const OFFER_MS = 2 * 60 * 60 * 1000;
const offered = new Map(); 
const offerKey = (firm, name) => `${firm}::${normName(name)}`;
export function recordOffered(user, rows) {
  if (!isFieldUser(user) || !Array.isArray(rows) || !rows.length) return;
  const uid = Number(user.id);
  let m = offered.get(uid);
  if (!m) { m = new Map(); offered.set(uid, m); }
  const until = Date.now() + OFFER_MS;
  for (const r of rows.slice(0, 200)) if (r?.firm && r?.ledgerName) m.set(offerKey(r.firm, r.ledgerName), until);
  if (m.size > 2000) { const t = Date.now(); for (const [k, v] of m) if (v < t || m.size > 1500) m.delete(k); }
}
function wasOffered(user, firm, name) {
  const until = offered.get(Number(user?.id))?.get(offerKey(firm, name));
  return !!until && until > Date.now();
}

function grantRow(user, firm, name, day) {
  return db().prepare('SELECT * FROM visit_party_access WHERE user_id = ? AND firm = ? AND retailer_ledger_name = ? AND day = ? ORDER BY id DESC LIMIT 1')
    .get(Number(user.id), firm, name, day) || null;
}
function addGrant(user, shop, source, visitId = null) {
  const day = todayIndiaYmd();
  const cur = grantRow(user, shop.firm, shop.ledgerName, day);
  if (cur && (cur.source === source || !visitId)) return cur.id;
  const r = db().prepare('INSERT INTO visit_party_access (user_id, firm, retailer_ledger_name, day, source, visit_id, created_at) VALUES (?,?,?,?,?,?,?)')
    .run(Number(user.id), shop.firm, shop.ledgerName, day, source, visitId, new Date().toISOString());
  return Number(r.lastInsertRowid);
}

export function grantFromSearch({ user, firm, ledger, source = 'search' }) {
  if (!isFieldUser(user)) return { ok: true, inScope: true };
  const shop = findShop(firm, ledger);
  if (!shop) return { ok: false, error: 'This shop is not in the books of this company.' };
  if (!Perm.canViewFirm(user, shop.firm)) return { ok: false, error: 'Your login does not open this company.' };
  if (inScope(user, shop)) return { ok: true, inScope: true, firm: shop.firm, ledgerName: shop.ledgerName };
  if (seesAllShops(user)) return { ok: true, inScope: false, firm: shop.firm, ledgerName: shop.ledgerName, underSalesman: shop.salesman || null };
  if (!wasOffered(user, shop.firm, shop.ledgerName)) return { ok: false, error: 'Search for the shop by its name first, then pick it from the list.' };
  addGrant(user, shop, source === 'visit-search' ? 'visit-search' : 'search');
  return { ok: true, inScope: false, firm: shop.firm, ledgerName: shop.ledgerName, underSalesman: shop.salesman || null };
}

export function grantFromVisit({ user, firm, ledger, visitId }) {
  try {
    if (!isFieldUser(user)) return;
    const shop = findShop(firm, ledger) || (firm && ledger ? { firm, ledgerName: ledger, salesman: '' } : null);
    if (!shop || inScope(user, shop)) return;
    addGrant(user, shop, 'visit', visitId ?? null);
  } catch {  }
}

function visitOn(user, firm, name, days, since = null) {
  try {
    const runningSince = new Date(Date.now() - RUNNING_AFTER_START_MS).toISOString();
    return !!db().prepare(`SELECT 1 FROM retailer_visits WHERE user_id = ? AND firm = ? AND retailer_ledger_name = ?
      AND (visit_date IN (${days.map(() => '?').join(',')}) OR (time_out IS NULL AND COALESCE(time_in, created_at) >= ?) OR created_at >= ?) LIMIT 1`).get(Number(user.id), firm, name, ...days, runningSince, since || '9999');
  } catch { return false; }
}

export function accessTo(user, firm, ledger, queued = null) {
  if (!isFieldUser(user) || scopeIds(user) === null) return 'scope';
  const shop = findShop(firm, ledger);
  if (!shop) return null;
  if (inScope(user, shop)) return 'scope';
  if (seesAllShops(user) && Perm.canViewFirm(user, shop.firm)) return 'all';
  const days = [...new Set([todayIndiaYmd(), queued?.madeAt ? indiaYmdOf(queued.madeAt) : ''])].filter(Boolean);
  if (visitOn(user, shop.firm, shop.ledgerName, days, queued ? new Date(Date.now() - 86400e3).toISOString() : null)) return 'visit';
  const g = days.map((day) => grantRow(user, shop.firm, shop.ledgerName, day)).find(Boolean);
  if (g) return g.source === 'visit' || g.visit_id ? 'visit' : 'search';
  return null; // a shop he only saw in a search stays shut until he picks it (grantFromSearch)
}

export const NOT_YOUR_SHOP = 'This shop is not one of your parties. Find it in the visit search (or the search at the top) and pick it, or start a visit there, then try again.';
export function mayActOnShop(user, firm, ledger, queued = null) {
  if (!isFieldUser(user)) return { ok: true, access: 'office' };
  if (!ledger) return { ok: false, error: 'Choose the shop first.' };
  const access = accessTo(user, firm, ledger, queued);
  return access ? { ok: true, access } : { ok: false, error: NOT_YOUR_SHOP };
}

const CHECK_FAILED = 'Could not check if this shop is yours. Try again in a minute.';
export function shopAccessMiddleware(pick) {
  return (req, res, next) => {
    const user = req.user;
    if (!isFieldUser(user)) return next();
    let target = null, r;
    try {
      target = pick(req);
      if (!target || !target.ledger) return next();
      r = mayActOnShop(user, target.firm, target.ledger);
    } catch (e) {
      if (e?.code === 'BOOKS_LOADING' || e?.status === 503) return res.status(503).json({ ok: false, code: 'BOOKS_LOADING', error: 'The books are still loading. Try again in a minute.' });
      console.warn(`  Shop access check failed: ${e?.message || e}`);
      return res.status(503).json({ ok: false, error: CHECK_FAILED });
    }
    if (r.ok) return next();
    return res.status(403).json({ ok: false, notYourParty: true, error: r.error });
  };
}
export function shopAccessRefusal(ctx, firm, ledger) {
  const user = ctx && { id: ctx.userId, role: ctx.role, name: ctx.userName, firmAccess: ctx.firmAccess };
  if (!isFieldUser(user) || !ledger || ctx.byOffice || ctx.oldApp) return null;
  try {
    if (!user.firmAccess) user.firmAccess = Iam.getUser(user.id)?.firmAccess || [];
    const r = mayActOnShop(user, firm, ledger, { madeAt: ctx.madeAt || null }); return r.ok ? null : { ok: false, notYourParty: true, error: r.error }; }
  catch (e) { if (e?.code === 'BOOKS_LOADING') throw e; return { ok: false, error: CHECK_FAILED }; }
}

export function promiseTakenBy(user, body) {
  const b = { ...(body || {}) };
  if (!user) return b;
  if (isFieldUser(user)) {
    let name = user.name || '';
    try { name = Iam.getSalesmanProfileByUserId(Number(user.id))?.salesmanName || name; } catch {  }
    return { ...b, salesmanUserId: Number(user.id), salesman: name || b.salesman || null, requestedBy: user.name || b.requestedBy };
  }
  return { ...b, requestedBy: b.requestedBy || user.name };
}

export function listGrants({ day } = {}) {
  return db().prepare('SELECT * FROM visit_party_access WHERE day = ? ORDER BY id DESC LIMIT 500').all(day || todayIndiaYmd());
}
