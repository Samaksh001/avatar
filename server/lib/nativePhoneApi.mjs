import express from 'express';
import crypto from 'node:crypto';
import './metaDb.mjs';
import * as Iam from './iamStore.mjs';
import * as Perm from './permissions.mjs';
import * as RateLimit from './rateLimit.mjs';
import * as CustomerOps from './customerOperationsStore.mjs';
import * as Tokens from './nativePhoneTokens.mjs';
import { SERVICE_COMMON_FIRM, LEGACY_SERVICE_FIRM, codeFirm } from './serviceFirm.mjs';
import { weakPasswordError } from './passwordRules.mjs';
import { companyFamily } from './companyFamily.mjs';
import { firmList, firmShort, firmTag, profile } from './companyProfile.mjs';
import { combinedCompanyNames } from './companySuccession.mjs';
import { withScopedMetaDb } from './metaDbRuntime.mjs';
import { loadSettings } from '../config.mjs';
import {
  processMobileSyncBatch, readReplacementBundles, ensureMobileSyncSchema, ensureBundleOwnerSchema,
} from '../../cloud/native/src/mobileSyncAdapter.mjs';
import { readServiceMe, readServiceState, serviceCentreScope, SERVICE_ROLES } from '../../cloud/native/src/serviceMobileAdapter.mjs';
import * as CentreVisits from './centreVisits.mjs';
import * as Pickup from './replacementPickup.mjs';
import * as Collector from './repCollector.mjs';
import { withoutCodes } from './replacementImport.mjs';
import { mountServiceComplaintPhotos } from './serviceComplaintPhotoRoutes.mjs';

export { Tokens };


export const NATIVE_SERVICE_NAME = 'avatar-office-native';

export const DEFAULT_APP_FIRM = 'alphademo2';

export const DEFAULT_FIRM_MAP = Object.freeze({
  alphademo2: SERVICE_COMMON_FIRM, // the shared service book, whatever the companies are called
  betademo2: 'Beta Pipes Testing',
  'beta-pipes': 'Beta Pipes',
  'alpha-electricals-from-15-sep': 'Alpha Electricals From 15-Sep',
  'alpha-electricals-15': 'Alpha Electricals 15',
});

export const CLOUD_COMPANY_ALIASES = Object.freeze({
  alphademo2: 'alpha-electricals-from-15-sep',
  betademo2: 'beta-pipes',
});

export const PUBLIC_NATIVE_PATHS = Object.freeze([
  '/native/health',
  '/native/auth/login',
  '/native/auth/refresh',
  '/native/auth/logout',
]);
export const SELF_AUTHENTICATED_NATIVE_PATHS = Object.freeze(['/native/mobile', '/native/iam']);

export const PHONE_ROLE_MAP = Object.freeze({
  ADMIN: { officeRole: 'Admin', nativeRole: 'admin', replacementRole: 'ADMIN' },
  PICKUP: { officeRole: 'Salesman', nativeRole: 'member', replacementRole: 'PICKUP' },
  OFFICE: { officeRole: 'Dispatcher', nativeRole: 'member', replacementRole: 'OFFICE' },
  VIEWER: { officeRole: 'Salesman', nativeRole: 'viewer', replacementRole: 'VIEWER' },
  admin: { officeRole: 'Admin', nativeRole: 'admin', replacementRole: null },
  member: { officeRole: 'Salesman', nativeRole: 'member', replacementRole: null },
  viewer: { officeRole: 'Salesman', nativeRole: 'viewer', replacementRole: null },
});
const REPLACEMENT_ROLES = ['ADMIN', 'PICKUP', 'OFFICE', 'VIEWER'];

const LOGIN_ID_MESSAGE = 'Enter an email address or a username (letters, numbers, dots)';
const MAX_BODY = '20mb';

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

export function effectiveFirmMap(settings = {}) {
  const map = { ...DEFAULT_FIRM_MAP };
  const override = settings?.nativePhoneFirmMap;
  if (override && typeof override === 'object' && !Array.isArray(override)) {
    for (const [key, value] of Object.entries(override)) {
      const appFirm = String(key).trim();
      if (!appFirm || appFirm === '__proto__' || appFirm === '__combined__') continue;
      if (value === null || value === '' || value === undefined) delete map[appFirm];
      else map[appFirm] = String(value).trim() === LEGACY_SERVICE_FIRM ? SERVICE_COMMON_FIRM : String(value).trim();
    }
  }
  return map;
}

export function resolveAppFirm(firmMap, appFirm) {
  const text = typeof appFirm === 'string' ? appFirm.trim() : '';
  if (!text || text === '__combined__') return null;
  if (hasOwn(firmMap, text)) return { appFirm: text, officeFirm: firmMap[text] };
  const lower = text.toLowerCase();
  const key = Object.keys(firmMap).find((candidate) => candidate.toLowerCase() === lower);
  if (key) return { appFirm: key, officeFirm: firmMap[key] };
  const named = text === LEGACY_SERVICE_FIRM ? SERVICE_COMMON_FIRM : text; // an older phone may still send the old name
  if (Object.values(firmMap).includes(named)) return { appFirm: text, officeFirm: named };
  return null;
}

export function officeFirmFor(appFirm, firmMap = DEFAULT_FIRM_MAP) {
  return resolveAppFirm(firmMap, appFirm)?.officeFirm || null;
}

const DEMO_IDS = { alphademo2: 'Alpha', betademo2: 'BETA' };
const DEMO_KEYS = Object.values(DEMO_IDS);
/** The demo ids stay for the two made-up firms. Every other company uses its lasting firm key as its id. */
export function appFirmsFor(map, names = [], currentNames = []) {
  const out = { ...map };
  for (const f of firmList(names)) {
    if (f.hidden || DEMO_KEYS.includes(f.key) || hasOwn(out, f.key)) continue;
    out[f.key] = currentNames.find((n) => firmTag(n) === f.key && !/\btesting\b/i.test(n)) || f.name;
  }
  return out;
}
/** The companies people can pick in the Replacement app. */
export function replacementIds(map, names = []) {
  const keys = firmList(names).filter((f) => !f.hidden).map((f) => f.key);
  const demo = Object.keys(map).filter((k) => /demo2$/.test(k));
  if (!keys.length) return demo;
  return [...demo.filter((k) => !DEMO_IDS[k] || keys.includes(DEMO_IDS[k])), ...keys.filter((k) => !DEMO_KEYS.includes(k) && hasOwn(map, k))];
}

export function buildCompanyAliases(firmMap = DEFAULT_FIRM_MAP, names = []) {
  const aliases = new Map();
  const ids = replacementIds(firmMap, names);
  for (const name of names) if (!DEMO_KEYS.includes(firmTag(name))) aliases.set(name, firmTag(name));
  // Parcels saved before anybody named a company belong to the first company of this business.
  if (ids.length && !ids.includes('alphademo2')) aliases.set(SERVICE_COMMON_FIRM, ids[0]);
  for (const [oldId, newId] of Object.entries(CLOUD_COMPANY_ALIASES)) {
    aliases.set(oldId, newId);
    if (firmMap[oldId] && !aliases.has(firmMap[oldId])) aliases.set(firmMap[oldId], newId);
  }
  return aliases;
}

const ensuredDatabases = new WeakSet();

export function ensureSchema(db = Iam.db(), { warmCustomerOps = true, firmMap = DEFAULT_FIRM_MAP } = {}) {
  if (!db.prepare('PRAGMA table_info(users)').all().some((column) => column.name === 'cloud_user_id')) {
    db.exec('ALTER TABLE users ADD COLUMN cloud_user_id TEXT');
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_cloud_user_id ON users(cloud_user_id) WHERE cloud_user_id IS NOT NULL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS native_phone_user_profiles (
      user_id INTEGER PRIMARY KEY,
      native_role TEXT CHECK(native_role IS NULL OR native_role IN ('member','viewer')),
      replacement_role TEXT CHECK(replacement_role IS NULL OR replacement_role IN ('ADMIN','PICKUP','OFFICE','VIEWER')),
      replacement_company TEXT,
      service_role TEXT CHECK(service_role IS NULL OR service_role IN ('ADMIN','REGISTRAR','SERVICE_CENTRE')),
      service_centre_id INTEGER,
      updated_at TEXT NOT NULL
    );
  `);
  Tokens.ensureTokenSchema(db);
  ensureMobileSyncSchema(db);
  ensureBundleOwnerSchema(db);
  rekeyCloudLedger(db, firmMap);
  if (warmCustomerOps) CustomerOps.initialize();
  ensuredDatabases.add(db);
}
const ensureOnce = (db) => { if (!ensuredDatabases.has(db)) ensureSchema(db); };

export function setPhoneProfile(db, userId, fields = {}, nowMs = Date.now()) {
  const current = db.prepare('SELECT * FROM native_phone_user_profiles WHERE user_id = ?').get(userId) || {};
  const pick = (key, column) => (hasOwn(fields, key) ? fields[key] : current[column]) ?? null;
  const next = {
    native_role: pick('nativeRole', 'native_role'),
    replacement_role: pick('replacementRole', 'replacement_role'),
    replacement_company: pick('replacementCompany', 'replacement_company'),
    service_role: pick('serviceRole', 'service_role'),
    service_centre_id: pick('serviceCentreId', 'service_centre_id'),
  };
  db.prepare(`INSERT INTO native_phone_user_profiles (user_id, native_role, replacement_role, replacement_company, service_role, service_centre_id, updated_at)
    VALUES (@user_id, @native_role, @replacement_role, @replacement_company, @service_role, @service_centre_id, @updated_at)
    ON CONFLICT(user_id) DO UPDATE SET native_role=excluded.native_role, replacement_role=excluded.replacement_role,
      replacement_company=excluded.replacement_company, service_role=excluded.service_role,
      service_centre_id=excluded.service_centre_id, updated_at=excluded.updated_at`)
    .run({ user_id: userId, ...next, updated_at: new Date(nowMs).toISOString() });
}

export function rekeyCloudLedger(db, firmMap = DEFAULT_FIRM_MAP) {
  ensureMobileSyncSchema(db);
  let moved = 0; let dropped = 0;
  db.transaction(() => {
    for (const [cloudId, officeFirm] of Object.entries(firmMap)) {
      if (!officeFirm || officeFirm === cloudId) continue;
      moved += db.prepare('UPDATE OR IGNORE native_mobile_sync_ledger SET company_id = ? WHERE company_id = ?').run(officeFirm, cloudId).changes;
      dropped += db.prepare('DELETE FROM native_mobile_sync_ledger WHERE company_id = ?').run(cloudId).changes;
    }
  })();
  return { moved, dropped };
}

export function importCloudLedgerRows(db, rows, { firmMap = DEFAULT_FIRM_MAP } = {}) {
  ensureMobileSyncSchema(db);
  const insert = db.prepare(`INSERT OR IGNORE INTO native_mobile_sync_ledger
    (company_id, idempotency_key, entity_type, canonical_ref, last_applied_updated_at, created_at) VALUES (?,?,?,?,?,?)`);
  let inserted = 0; let skipped = 0;
  db.transaction(() => {
    for (const row of rows) {
      const firm = officeFirmFor(row.company_id, firmMap) || String(row.company_id);
      const changes = insert.run(
        firm, String(row.idempotency_key), String(row.entity_type),
        row.canonical_ref == null || row.canonical_ref === '' ? null : String(row.canonical_ref),
        row.last_applied_updated_at == null || row.last_applied_updated_at === '' ? null : Number(row.last_applied_updated_at),
        row.created_at || new Date().toISOString(),
      ).changes;
      if (changes) inserted += 1; else skipped += 1;
    }
  })();
  return { inserted, skipped };
}

const SAFE_USER_COLUMNS = 'id, name, email, mobile, username, role, active, created_at, last_login_at, cloud_user_id';

export const phoneIdOf = (row) => row.cloud_user_id || `office-${row.id}`;

const tableSeen = new WeakMap();
function hasTable(db, name) {
  let seen = tableSeen.get(db);
  if (!seen) { seen = new Map(); tableSeen.set(db, seen); }
  const hit = seen.get(name); const t = Date.now();
  if (hit && (hit.has || t - hit.at < 30_000)) return hit.has;
  const has = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
  seen.set(name, { has, at: t });
  return has;
}

function userRowByPhoneId(db, phoneId, columns = SAFE_USER_COLUMNS) {
  const text = String(phoneId ?? '');
  if (!/^[A-Za-z0-9_-]{1,160}$/.test(text)) return null;
  const office = /^office-(\d{1,12})$/.exec(text);
  if (office) return db.prepare(`SELECT ${columns} FROM users WHERE id = ?`).get(Number(office[1])) || null;
  const direct = db.prepare(`SELECT ${columns} FROM users WHERE cloud_user_id = ?`).get(text);
  if (direct) return direct;
  if (hasTable(db, 'cloud_user_map')) {
    const mapped = db.prepare('SELECT office_user_id FROM cloud_user_map WHERE cloud_user_id = ?').get(text);
    if (mapped) return db.prepare(`SELECT ${columns} FROM users WHERE id = ?`).get(mapped.office_user_id) || null;
  }
  return null;
}

function profileOf(db, userId) {
  const own = db.prepare('SELECT * FROM native_phone_user_profiles WHERE user_id = ?').get(userId);
  if (own) return own;
  if (!hasTable(db, 'cloud_user_map')) return null;
  const rows = db.prepare('SELECT native_role, replacement_role, replacement_company, service_role, service_centre_id FROM cloud_user_map WHERE office_user_id = ? ORDER BY is_primary DESC, cloud_user_id').all(userId);
  if (!rows.length) return null;
  const first = (key) => rows.map((r) => r[key]).find((v) => v !== null && v !== undefined && v !== '') ?? null;
  const upper = (value, allowed) => { const v = String(value ?? '').toUpperCase(); return allowed.includes(v) ? v : null; };
  const nativeRole = String(first('native_role') ?? '').toLowerCase();
  const centre = Number(first('service_centre_id'));
  return {
    user_id: userId,
    native_role: nativeRole === 'member' || nativeRole === 'viewer' ? nativeRole : null, 
    replacement_role: upper(first('replacement_role'), REPLACEMENT_ROLES),
    replacement_company: first('replacement_company'),
    service_role: upper(first('service_role'), SERVICE_ROLES),
    service_centre_id: centre > 0 ? Math.trunc(centre) : null,
  };
}

export function deriveIdentity(row, profile) {
  let nativeRole;
  if (row.role === 'Admin') nativeRole = 'admin';
  else if (profile?.native_role === 'member' || profile?.native_role === 'viewer') nativeRole = profile.native_role;
  else if ((profile?.replacement_role && profile.replacement_role !== 'VIEWER') || profile?.service_role) nativeRole = 'member';
  else nativeRole = 'viewer';
  return {
    id: phoneIdOf(row),
    officeUserId: row.id,
    officeRole: row.role,
    loginId: String(row.username || '').toLowerCase(),
    name: row.name,
    mobile: row.mobile || '',
    nativeRole,
    replacementRole: profile?.replacement_role || null,
    replacementCompany: profile?.replacement_company || null,
    serviceRole: profile?.service_role || null,
    serviceCentreId: profile?.service_centre_id ?? null,
  };
}

export const actorOf = (identity) => ({
  id: identity.id,
  name: identity.name,
  email: identity.loginId,
  role: identity.nativeRole,
  replacementRole: identity.replacementRole,
  replacementCompany: identity.replacementCompany,
  serviceRole: identity.serviceRole,
  serviceCentreId: identity.serviceCentreId,
});

const mobileRoleOf = (identity, client) => (client === 'replacement-android' || client === 'replacement-web'
  ? (identity.nativeRole === 'admin' ? 'ADMIN' : (identity.replacementRole || (client === 'replacement-web' && Collector.isCollector(identity) ? 'COLLECT' : 'VIEWER')))
  : identity.nativeRole);

const permissionsFor = (nativeRole) => {
  if (nativeRole === 'owner' || nativeRole === 'admin') return ['manage_users', 'manage_devices', 'view_audit', 'create_tickets', 'update_tickets', 'approve_replacements'];
  if (nativeRole === 'member') return ['create_tickets', 'update_tickets'];
  return ['view_only'];
};

function mayOpenFirm(db, row, identity, officeFirm, firmMap) {
  if (!officeFirm) return false;
  if (identity.serviceRole && officeFirm === SERVICE_COMMON_FIRM) return true;
  const user = Iam.getUser(row.id);
  if (user && Perm.canViewFirm(user, officeFirm === SERVICE_COMMON_FIRM ? LEGACY_SERVICE_FIRM : officeFirm)) return true;
  if (identity.replacementRole && identity.replacementCompany) {
    const home = resolveAppFirm(firmMap, identity.replacementCompany);
    if (home && home.officeFirm === officeFirm) return true;
  }
  if (identity.replacementRole && !identity.replacementCompany && officeFirm === SERVICE_COMMON_FIRM
    && !(user?.firmAccess || []).some((f) => f && f !== '__combined__')) return true;
  return false;
}

function serviceOnly(identity, user) {
  if (!identity.serviceRole || identity.replacementRole || identity.nativeRole === 'admin' || !user) return false;
  return (user.firmAccess || []).filter((f) => !!f && f !== '__combined__').length === 0;
}
export function isServiceOnlyLogin(officeUserId, { db } = {}) {
  const connection = db || Iam.db();
  ensureOnce(connection);
  const row = connection.prepare('SELECT * FROM users WHERE id = ?').get(officeUserId);
  if (!row) return false;
  return serviceOnly(deriveIdentity(row, profileOf(connection, row.id)), Iam.getUser(row.id));
}

function validNewLoginId(value) {
  const text = String(value ?? '').trim().toLowerCase();
  const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i.test(text) && text.length <= 254;
  const isUsername = /^[a-z0-9][a-z0-9._-]{2,63}$/.test(text);
  return isEmail || isUsername ? text : null;
}
const signInId = (value) => {
  const text = String(value ?? '').trim().toLowerCase();
  return !text || text.length > 254 || /[\u0000-\u001f]/.test(text) ? null : text;
};

const bearerOf = (req) => {
  const header = String(req.headers?.authorization || '');
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
};

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

let dummyCredential = null;
const dummy = () => (dummyCredential ||= Iam.hashPassword(crypto.randomBytes(12).toString('hex')));

export function createNativePhoneApi(deps = {}) {
  const database = () => {
    const db = deps.db ? deps.db() : Iam.db();
    ensureOnce(db);
    return db;
  };
  const nowMs = () => (deps.now ? deps.now() : Date.now());
  const log = deps.log || console;
  const accessTtlSeconds = deps.accessTtlSeconds ?? Tokens.ACCESS_TTL_SECONDS;
  const refreshTtlSeconds = deps.refreshTtlSeconds ?? Tokens.REFRESH_TTL_SECONDS;
  const defaultFirm = deps.defaultFirm || DEFAULT_APP_FIRM;
  const rateStore = deps.rateStore || RateLimit.createStore();
  const loginLimits = { login: RateLimit.LIMITS.login, loginIp: RateLimit.LIMITS.loginIp, ...(deps.loginLimits || {}) };

  let cachedMap = null; let cachedAt = 0;
  const loadedNames = () => {
    try { return (deps.listCompanies?.()?.companies || []).map((c) => (typeof c === 'string' ? c : c?.name || c?.key)).filter((n) => n && n !== '__combined__'); } catch { return []; }
  };
  const firmMap = () => {
    const t = nowMs();
    if (!cachedMap || Math.abs(t - cachedAt) > 10_000) {
      const settings = deps.firmMap ? { nativePhoneFirmMap: deps.firmMap } : (deps.getSettings ? deps.getSettings() : loadSettings());
      let currentNames = [];
      try { currentNames = combinedCompanyNames() || []; } catch { currentNames = []; }
      cachedMap = appFirmsFor(effectiveFirmMap(settings), loadedNames(), currentNames);
      cachedAt = t;
    }
    return cachedMap;
  };
  const aliases = () => buildCompanyAliases(firmMap(), loadedNames());

  const replacementCompanies = () => replacementIds(firmMap(), loadedNames());
  /** The companies this person may work in: the one picked for his replacement role, or every company when "all" was picked. With no replacement role, those of his company access. */
  function openCompanies(context) {
    const all = replacementCompanies();
    if (context.identity.nativeRole === 'admin') return all;
    if (context.identity.replacementCompany) return [context.identity.replacementCompany];
    if (context.identity.replacementRole) return all;
    const limits = (Iam.getUser(context.row.id)?.firmAccess || []).filter((f) => f && f !== '__combined__').map(companyFamily);
    return limits.length ? all.filter((c) => limits.includes(companyFamily(firmMap()[c]))) : all;
  }
  function replacementScope(context, raw, firm = null) {
    const list = openCompanies(context);
    const sameFamily = (names) => { const f = new Set(names.map(companyFamily)); return list.filter((c) => f.has(companyFamily(firmMap()[c]))); };
    let own = context.identity.replacementCompany || null;
    if (!own && Collector.isCollector(context.identity)) {
      const mine = sameFamily((Iam.getUser(context.row.id)?.firmAccess || []).filter((f) => f && f !== '__combined__'));
      if (mine.length === 1) own = mine[0];
    }
    if (own) return { company: own, locked: true, asked: raw !== undefined };
    if (raw === undefined && firm && firm.officeFirm !== SERVICE_COMMON_FIRM) return { company: sameFamily([firm.officeFirm])[0] || null, locked: false, asked: false };
    const text = typeof raw === 'string' ? raw.trim() : '';
    const asked = text ? resolveAppFirm(firmMap(), text) : null;
    // A new phone asks with no company, or with the demo one it was built with. Both mean the first company.
    const company = asked && list.includes(asked.appFirm) ? asked.appFirm : (raw !== undefined ? !text || hasOwn(DEMO_IDS, text) : list.length < replacementCompanies().length) ? list[0] || null : null;
    return { company, locked: false, asked: raw !== undefined, none: !list.length };
  }

  // All parcels are in the one shared book, whoever asks. The company above decides which of them he sees.
  const replacementStore = () => SERVICE_COMMON_FIRM;

  let namesCache = { at: 0, names: {} };
  async function replacementNames() {
    if (namesCache.at && nowMs() - namesCache.at < 60_000) return namesCache.names;
    const names = {};
    try {
      const current = combinedCompanyNames();
      for (const c of replacementCompanies()) {
        const book = Pickup.booksFor(deps.listCompanies?.()?.companies || [], current, c).find((b) => !/\btesting\b/i.test(b.name));
        if (book) names[c] = book.name;
        else if (!hasOwn(DEMO_IDS, c)) names[c] = firmMap()[c];
      }
    } catch {  }
    namesCache = { at: nowMs(), names };
    return names;
  }

  const shortNames = () => Object.fromEntries(replacementCompanies().map((c) => [c, firmShort(DEMO_IDS[c] || c)]));
  // The code proves the office is holding the parcel, so the office login never receives it before that.
  const codeHiddenFrom = (identity) => identity.nativeRole !== 'admin' && identity.replacementRole === 'OFFICE';
  const hideCodes = (list, identity) => (codeHiddenFrom(identity) ? { ...list, rows: list.rows.map((r) => (r.received ? r : withoutCodes(r, [r.code]))) } : list);

  async function collectorParties(context, company = null) {
    const parties = [];
    for (const c of company ? [company] : replacementCompanies()) {
      const r = await Pickup.loadParties(deps, c, { now: nowMs() });
      if (r.loading) throw new HttpError(503, 'The Tally books are still loading. Try again in a minute.');
      if (r.ok) parties.push(...r.parties);
    }
    return Collector.myParties(parties, Collector.collectorIds(context.identity));
  }

  const audit = (fields) => { try { Iam.audit({ module: 'Phone API', ...fields }); } catch {  } };
  const fail = (res, status, error, extra = {}) => res.status(status).json({ ok: false, error, ...extra });

  function resolveContext(token) {
    const db = database();
    const session = Tokens.findSession(db, token, nowMs());
    if (!session) return null;
    const row = userRowByPhoneId(db, session.user_id);
    if (!row || !row.active || row.role === 'Company Salesman' || Iam.mustChangePassword(row.id)) return null; 
    const profile = profileOf(db, row.id);
    return { db, session, row, profile, identity: deriveIdentity(row, profile) };
  }

  function resolvePhoneBearer(token) {
    const context = resolveContext(token);
    return context ? Iam.getUser(context.row.id) : null;
  }

  function authenticate(req, res) {
    const token = bearerOf(req);
    const context = token ? resolveContext(token) : null;
    if (!context) { fail(res, 401, 'Authentication required'); return null; }
    return context;
  }

  function authorizeFirm(res, context, rawFirm) {
    if (typeof rawFirm !== 'string' || !rawFirm.trim()) { fail(res, 400, 'Invalid firm'); return null; }
    if (rawFirm.trim() === '__combined__') { fail(res, 400, 'A single firm is required.'); return null; }
    const resolved = resolveAppFirm(firmMap(), rawFirm);
    if (!resolved || !mayOpenFirm(context.db, context.row, context.identity, resolved.officeFirm, firmMap())) {
      fail(res, 403, 'Company scope mismatch');
      return null;
    }
    return resolved;
  }

  const handle = (fn) => async (req, res, next) => {
    try { await fn(req, res, next); } catch (error) {
      if (error instanceof HttpError) return fail(res, error.status, error.message);
      log.error?.('[native-phone] request failed:', error?.message || error);
      return fail(res, 500, 'Internal error');
    }
  };
  const bodyOf = (req) => (req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {});

  const router = express.Router();
  const json = express.json({ limit: MAX_BODY });
  router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  router.get('/health', (_req, res) => res.json({ ok: true, service: NATIVE_SERVICE_NAME, ts: nowMs() }));

  let lastPurge = 0;
  router.post('/auth/login', json, handle(async (req, res) => {
    const body = bodyOf(req);
    const loginId = signInId(body.username ?? body.email);
    if (!loginId) return fail(res, 400, LOGIN_ID_MESSAGE);

    const t = nowMs();
    const ip = RateLimit.clientIp(req);
    // Only wrong passwords count, as in the office app.
    const tries = RateLimit.loginTries(rateStore, { name: loginId, ip, prefix: 'nativeLogin', limits: loginLimits }, t);
    const wait = tries.wait();
    if (wait) {
      res.set('Retry-After', String(wait * 60));
      return fail(res, 429, RateLimit.waitText(wait), { retryAfterSec: wait * 60 });
    }
    if (Math.random() < 0.02) RateLimit.sweep(rateStore, t);

    const db = database();
    const firmGiven = typeof body.firm === 'string' && body.firm.trim() !== '';
    let requested = null;
    if (firmGiven) {
      requested = resolveAppFirm(firmMap(), body.firm);
      if (!requested) { tries.failed(); audit({ userName: loginId, action: 'phone_login_failed', note: 'unknown firm', device: req.headers['user-agent'] }); return fail(res, 401, 'Invalid username or password'); }
    }

    const candidates = db.prepare(`SELECT * FROM users WHERE lower(username) = ? OR (email IS NOT NULL AND email <> '' AND lower(email) = ?)
      ORDER BY (lower(username) = ?) DESC, id LIMIT 5`).all(loginId, loginId, loginId);
    const password = typeof body.password === 'string' ? body.password : '';
    let matched = null; let chosen = null;
    for (const candidate of candidates) {
      if (candidate.role === 'Company Salesman') continue; 
      if (!candidate.active) continue;
      if (!Iam.verifyPassword(password, candidate.password_hash, candidate.password_salt, candidate.password_algo || 'scrypt')) continue;
      const profile = profileOf(db, candidate.id);
      const identity = deriveIdentity(candidate, profile);
      if (firmGiven) {
        if (!mayOpenFirm(db, candidate, identity, requested.officeFirm, firmMap())) continue;
        chosen = { appFirm: requested.appFirm, officeFirm: requested.officeFirm };
      } else {
        const order = [defaultFirm, ...Object.keys(firmMap())].filter((key, i, all) => hasOwn(firmMap(), key) && all.indexOf(key) === i);
        const found = order.map((key) => ({ appFirm: key, officeFirm: firmMap()[key] })).find((f) => mayOpenFirm(db, candidate, identity, f.officeFirm, firmMap()));
        if (!found) continue;
        chosen = found;
      }
      matched = { row: candidate, profile, identity };
      break;
    }
    if (!matched) {
      tries.failed();
      if (!candidates.length) Iam.verifyPassword(password, dummy().hash, dummy().salt, 'scrypt');
      audit({ userName: loginId, action: 'phone_login_failed', note: 'invalid credentials', device: req.headers['user-agent'] });
      return fail(res, 401, 'Invalid username or password');
    }

    tries.passed();
    if (Iam.mustChangePassword(matched.row.id)) return fail(res, 403, 'Set your own password first. Sign in to the office app in a browser, change the password there, then sign in here.', { mustChangePassword: true });

    if (t - lastPurge > 10 * 60_000) { lastPurge = t; try { Tokens.purgeExpired(db, t); } catch {  } }
    const echoedFirm = firmGiven ? body.firm : chosen.appFirm; 
    const pair = Tokens.issueTokenPair(db, {
      userId: matched.identity.id, companyId: echoedFirm, client: String(body.client || ''),
      userAgent: String(req.headers['user-agent'] || ''), ipHash: Tokens.hashToken(ip), nowMs: t, accessTtlSeconds, refreshTtlSeconds,
    });
    Iam.touchLastLogin(matched.row.id);
    audit({ userId: matched.row.id, userName: matched.row.name, role: matched.row.role, action: 'phone_login', note: String(body.client || '').slice(0, 64), device: req.headers['user-agent'] });
    return res.json({
      mfaComplete: true,
      accessToken: pair.accessToken,
      refreshToken: pair.refreshToken,
      firm: echoedFirm,
      user: { id: matched.identity.id, username: matched.identity.loginId, name: matched.identity.name, role: mobileRoleOf(matched.identity, String(body.client || '')) },
      permissions: permissionsFor(matched.identity.nativeRole),
      expiresAt: pair.expiresAtMs,
    });
  }));

  router.post('/auth/refresh', json, handle(async (req, res) => {
    const body = bodyOf(req);
    const presented = typeof body.refreshToken === 'string' ? body.refreshToken : '';
    const firm = typeof body.firm === 'string' ? body.firm : '';
    if (!firm.trim()) return fail(res, 400, 'Invalid firm');
    if (!presented) return fail(res, 400, 'refreshToken is required');
    const db = database();
    const t = nowMs();
    const invalid = (row) => { if (row) Tokens.deleteRefresh(db, row.token_hash); return fail(res, 401, 'Refresh token is invalid or expired'); };
    const row = Tokens.findRefresh(db, presented);
    if (!row || String(row.company_id).trim() !== firm.trim() || Number(row.expires_at) <= Math.floor(t / 1000)) return invalid(row);
    const resolved = resolveAppFirm(firmMap(), firm);
    const account = userRowByPhoneId(db, row.user_id);
    if (!resolved || !account || !account.active || Iam.mustChangePassword(account.id)) return invalid(row);
    const identity = deriveIdentity(account, profileOf(db, account.id));
    if (!mayOpenFirm(db, account, identity, resolved.officeFirm, firmMap())) return invalid(row);
    const pair = Tokens.rotateRefresh(db, row, {
      companyId: row.company_id, client: '', userAgent: String(req.headers['user-agent'] || ''),
      ipHash: Tokens.hashToken(RateLimit.clientIp(req)), nowMs: t, accessTtlSeconds, refreshTtlSeconds,
    });
    return res.json({ mfaComplete: true, accessToken: pair.accessToken, refreshToken: pair.refreshToken, firm, expiresAt: pair.expiresAtMs });
  }));

  router.post('/auth/logout', handle(async (req, res) => {
    const token = bearerOf(req);
    if (token) Tokens.endSessionByToken(database(), token);
    return res.json({ ok: true });
  }));

  router.post('/mobile/sync/batch', json, handle(async (req, res) => {
    const context = authenticate(req, res); if (!context) return;
    const body = bodyOf(req);
    const firm = authorizeFirm(res, context, body.firm); if (!firm) return;
    const items = Array.isArray(body.items) ? body.items : [];
    const collector = Collector.isCollector(context.identity) && items.some((item) => String(item?.entityType || '').startsWith('replacement_'));
    if (context.identity.nativeRole === 'viewer' && !collector) return fail(res, 400, 'Not permitted');
    if (serviceOnly(context.identity, Iam.getUser(context.row.id)) && (Array.isArray(body.items) ? body.items : []).some((item) => !String(item?.entityType || '').startsWith('service_'))) return fail(res, 403, 'Not permitted');
    const scope = replacementScope(context, body.company, firm);
    if ((body.company !== undefined || (scope.none && items.some((item) => String(item?.entityType || '').startsWith('replacement_')))) && !scope.company) return fail(res, 400, 'Unknown company');
    if (collector) {
      const shops = Collector.shopNames(await collectorParties(context, scope.company));
      const owners = new Map(readReplacementBundles({ database: context.db, firm: replacementStore(), replacementCompany: scope.company, aliases: aliases() }).rows.map((b) => [String(b.code || '').toUpperCase(), b.picked_by_uid ?? null]));
      const why = Collector.checkCollectorBatch(items, { shops, phoneId: context.identity.id, bundleOwnerOf: (code) => { const k = String(code || '').toUpperCase(); return owners.has(k) ? owners.get(k) : undefined; } });
      if (why) return fail(res, 403, why);
    }
    const actor = { ...actorOf(context.identity), ...(collector ? { role: 'member' } : {}), replacementCompany: scope.company || context.identity.replacementCompany, aliases: aliases(), collector };
    const { company: _company, ...rest } = body;
    const storeFirm = items.length && items.every((item) => String(item?.entityType || '').startsWith('replacement_')) ? replacementStore(context, firm) : firm.officeFirm;
    let result;
    try {
      result = processMobileSyncBatch({ database: context.db, body: { ...rest, firm: storeFirm }, actor });
    } catch (error) {
      const message = String(error?.message || error);
      if (message === 'Not permitted' || message === 'A single firm is required.') return fail(res, 400, message);
      throw error;
    }
    return res.json({ ...result, firm: body.firm });
  }));

  router.get('/mobile/replacement/bundles', handle(async (req, res) => {
    const context = authenticate(req, res); if (!context) return;
    if (serviceOnly(context.identity, Iam.getUser(context.row.id))) return fail(res, 403, 'Not permitted');
    const firm = authorizeFirm(res, context, req.query.firm); if (!firm) return;
    const scope = replacementScope(context, req.query.company, firm);
    if ((scope.asked || scope.none) && !scope.company) return fail(res, 400, 'Unknown company');
    let list = readReplacementBundles({ database: context.db, firm: replacementStore(), replacementCompany: scope.company, aliases: aliases() });
    if (Collector.isCollector(context.identity)) list = { ...list, rows: Collector.keepMine(list.rows, { shops: Collector.shopNames(await collectorParties(context, scope.company)), phoneId: context.identity.id }) };
    list = hideCodes(list, context.identity);
    if (!scope.asked) return res.json(list);
    // Only the companies this person may work in are named.
    const companies = scope.locked ? [scope.company] : openCompanies(context);
    const only = (map) => Object.fromEntries(Object.entries(map).filter(([c]) => companies.includes(c)));
    return res.json({ ...list, company: scope.company, locked: scope.locked, companies, names: only(await replacementNames()), shorts: only(shortNames()) });
  }));

  router.get('/mobile/replacement/by-code', handle(async (req, res) => {
    const context = authenticate(req, res); if (!context) return;
    if (context.identity.nativeRole !== 'admin' && !['ADMIN', 'OFFICE'].includes(context.identity.replacementRole)) return fail(res, 403, 'Not permitted');
    const firm = authorizeFirm(res, context, req.query.firm); if (!firm) return;
    const wait = RateLimit.consume(rateStore, `repCode:${context.row.id}`, { windowMs: 10 * 60_000, max: 60 }, nowMs());
    if (!wait.allowed) return fail(res, 429, 'Too many codes tried. Wait a few minutes and try again.');
    const scope = replacementScope(context, req.query.company, firm);
    if ((scope.asked || scope.none) && !scope.company) return fail(res, 400, 'Unknown company');
    const key = (v) => String(v ?? '').toUpperCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
    const typed = key(req.query.code);
    if (!typed) return fail(res, 400, 'Type the code written on the parcel.');
    const list = readReplacementBundles({ database: context.db, firm: replacementStore(), replacementCompany: scope.company, aliases: aliases() });
    return res.json({ rows: list.rows.filter((r) => key(r.code) === typed) });
  }));

  router.get('/mobile/replacement/detail', handle(async (req, res) => {
    const context = authenticate(req, res); if (!context) return;
    if (serviceOnly(context.identity, Iam.getUser(context.row.id))) return fail(res, 403, 'Not permitted');
    const firm = authorizeFirm(res, context, req.query.firm); if (!firm) return;
    const id = Number(req.query.id);
    const scope = replacementScope(context, req.query.company, firm);
    if ((scope.asked || scope.none) && !scope.company) return fail(res, 400, 'Unknown company');
    let list = readReplacementBundles({ database: context.db, firm: replacementStore(), replacementCompany: scope.company, aliases: aliases() });
    if (Collector.isCollector(context.identity)) list = { ...list, rows: Collector.keepMine(list.rows, { shops: Collector.shopNames(await collectorParties(context, scope.company)), phoneId: context.identity.id }) };
    const parcel = list.rows.find((r) => r.bundle_id === id);
    if (!id || !parcel) return fail(res, 404, 'Parcel not found');
    const hide = codeHiddenFrom(context.identity) && !parcel.received;
    const read = (fn) => (withScopedMetaDb(context.db, () => CustomerOps[fn](replacementStore(), id)).rows || []).map((r) => (hide ? withoutCodes(r, [parcel.code]) : r));
    return res.json({ items: read('listReplacementBundleItems'), followUps: read('listReplacementBundleFollowUps'), events: read('listReplacementBundleEvents') });
  }));

  const serviceRead = (reader) => handle(async (req, res) => {
    const context = authenticate(req, res); if (!context) return;
    const firm = authorizeFirm(res, context, req.query.firm); if (!firm) return;
    const result = reader({ database: context.db, firm: firm.officeFirm, actor: actorOf(context.identity) });
    if (result?.ok === false) return res.status(403).json(result);
    const { feeTown, feeOutside, lateDays } = profile().service;
    return res.json({ ...result, rules: { feeTown, feeOutside, lateDays }, firm: req.query.firm });
  });
  router.get('/mobile/service/me', serviceRead(readServiceMe));
  router.get('/mobile/service/state', serviceRead(readServiceState));

  const tallyBooks = (centre) => {
    if (!deps.isCompanyLoaded || !deps.getWarehouse || !deps.listCompanies) return { ok: false, warehouses: [], names: [], error: 'The Tally books are not loaded on this server.' };
    try {
      const keys = CentreVisits.tallyCompaniesFor(deps.listCompanies()?.companies || [], centre);
      const loaded = keys.filter((k) => deps.isCompanyLoaded(k));
      for (const k of keys.filter((x) => !loaded.includes(x))) { try { deps.loadCompanyInBackground?.(k)?.catch?.(() => {}); } catch {  } }
      if (!loaded.length) return { ok: false, warehouses: [], names: keys, error: 'The Tally books are still loading. Try again in a minute.' };
      return { ok: true, warehouses: loaded.map((k) => { try { return deps.getWarehouse(k); } catch { return null; } }).filter(Boolean), names: loaded };
    } catch {
      return { ok: false, warehouses: [], names: [], error: 'The Tally books could not be read.' };
    }
  };
  const spareRows = (db) => db.prepare('SELECT id, item_name, item_code FROM service_spares WHERE firm=? AND active=1').all(SERVICE_COMMON_FIRM);
  const centreRow = (db, id) => CentreVisits.centreHealth(db, SERVICE_COMMON_FIRM, { centreId: id, withSpares: false })[0] || null;

  const serviceContext = (req, res) => {
    const context = authenticate(req, res); if (!context) return null;
    const firm = authorizeFirm(res, context, req.query.firm); if (!firm) return null;
    const actor = actorOf(context.identity);
    const me = readServiceMe({ database: context.db, firm: firm.officeFirm, actor });
    if (me?.ok === false) { res.status(403).json(me); return null; }
    const ownCentre = serviceCentreScope({ database: context.db, firm: firm.officeFirm, actor });
    return { context, ownCentre, db: context.db, firm: firm.officeFirm };
  };
  mountServiceComplaintPhotos(router, { serviceContext, handle, fail });
  router.get('/mobile/service/centre-health', handle(async (req, res) => {
    const s = serviceContext(req, res); if (!s) return;
    return withScopedMetaDb(s.db, () => {
      CustomerOps.initialize();
      const company = req.query.company ? CentreVisits.companyKey(req.query.company) : null;
      const centres = CentreVisits.centreHealth(s.db, SERVICE_COMMON_FIRM, { company, centreId: s.ownCentre && s.ownCentre > 0 ? s.ownCentre : null })
        .filter((c) => (s.ownCentre === null ? true : c.id === s.ownCentre));
      const shortages = centres.flatMap((c) => c.spares.filter((x) => x.short).map((x) => ({ centreId: c.id, centre: c.name, company: c.company, spareId: x.spareId, spare: x.name, fresh: x.fresh, perMonth: x.perMonth, runsOutInDays: x.runsOutInDays, daysToVisit: c.daysToVisit, out: x.out, suggestGive: x.suggestGive })));
      return res.json({ centres, shortages, ...(s.ownCentre === null ? { companies: CentreVisits.centreCompanies() } : {}) });
    });
  }));
  router.get('/mobile/service/centre-tally', handle(async (req, res) => {
    const s = serviceContext(req, res); if (!s) return;
    if (s.ownCentre !== null) return fail(res, 403, 'Only the office sees the Tally books.');
    return withScopedMetaDb(s.db, () => {
      CustomerOps.initialize();
      const centre = centreRow(s.db, Number(req.query.id));
      if (!centre) return fail(res, 404, 'Service centre not found');
      const books = tallyBooks(centre);
      if (!books.ok) return res.json({ ok: false, error: books.error, lines: [], bills: 0 });
      return res.json({ ...CentreVisits.tallyGivenToCentre(books.warehouses, centre.tallyLedger, spareRows(s.db)), companies: books.names });
    });
  }));
  router.get('/mobile/service/tally-ledgers', handle(async (req, res) => {
    const s = serviceContext(req, res); if (!s) return;
    if (s.ownCentre !== null) return fail(res, 403, 'Only the office links Tally ledgers.');
    const books = tallyBooks({ company: CentreVisits.companyKey(req.query.company) });
    if (!books.ok) return res.json({ ok: false, error: books.error, rows: [] });
    return res.json({ ok: true, rows: CentreVisits.tallyLedgerSearch(books.warehouses, String(req.query.q || '')) });
  }));

  const replacementCentreContext = (req, res, rawCompany) => {
    const context = authenticate(req, res); if (!context) return null;
    if (serviceOnly(context.identity, Iam.getUser(context.row.id))) { fail(res, 403, 'Not permitted'); return null; }
    const firm = authorizeFirm(res, context, req.query.firm ?? bodyOf(req).firm); if (!firm) return null;
    const role = mobileRoleOf(context.identity, 'replacement-web');
    const scope = replacementScope(context, rawCompany, firm);
    if ((scope.asked || scope.none) && !scope.company) { fail(res, 400, 'Unknown company'); return null; }
    return { context, role, company: scope.company, locked: scope.locked, db: context.db };
  };
  router.get('/mobile/replacement/centres', handle(async (req, res) => {
    const s = replacementCentreContext(req, res, req.query.company); if (!s) return;
    return withScopedMetaDb(s.db, () => {
      CustomerOps.initialize();
      return res.json({ company: s.company, locked: s.locked, centres: CentreVisits.centreHealth(s.db, SERVICE_COMMON_FIRM, { company: s.company }) });
    });
  }));
  router.get('/mobile/replacement/centre', handle(async (req, res) => {
    const s = replacementCentreContext(req, res, req.query.company); if (!s) return;
    return withScopedMetaDb(s.db, () => {
      CustomerOps.initialize();
      const centre = CentreVisits.centreHealth(s.db, SERVICE_COMMON_FIRM, { company: s.company, centreId: Number(req.query.id) })[0];
      if (!centre) return fail(res, 404, 'Service centre not found');
      return res.json({ centre, visits: CentreVisits.listCentreVisits(s.db, SERVICE_COMMON_FIRM, centre.id), spares: spareRows(s.db).map((x) => ({ id: x.id, name: x.item_name, code: x.item_code || '' })) });
    });
  }));
  router.post('/mobile/replacement/centre-visit', json, handle(async (req, res) => {
    const body = bodyOf(req);
    const s = replacementCentreContext(req, res, body.company); if (!s) return;
    if (!['ADMIN', 'PICKUP', 'OFFICE'].includes(s.role)) return fail(res, 403, 'Only pickup staff, the office or an Admin record a visit.');
    return withScopedMetaDb(s.db, () => {
      CustomerOps.initialize();
      const result = CentreVisits.recordCentreVisit(s.db, SERVICE_COMMON_FIRM, {
        centreId: body.centreId, lines: body.lines, note: body.note, author: s.context.identity.name, authorId: s.context.identity.id,
        company: s.company, chargeCentre: CustomerOps.chargeCentreForSpares,
      });
      if (!result.ok) return fail(res, 400, result.error);
      audit({ userId: s.context.row.id, userName: s.context.row.name, action: 'centre_visit', note: `centre ${body.centreId}, visit ${result.visitId}` });
      return res.json(result);
    });
  }));

  const pickupContext = (req, res, rawCompany, roles) => {
    const s = replacementCentreContext(req, res, rawCompany); if (!s) return null;
    if (!roles.includes(s.role)) { fail(res, 403, 'Not permitted'); return null; }
    if (!s.company) { fail(res, 400, 'Pick the company first.'); return null; }
    return s;
  };
  router.get('/mobile/replacement/parties', handle(async (req, res) => {
    const s = pickupContext(req, res, req.query.company, ['ADMIN', 'PICKUP', 'OFFICE', 'COLLECT']); if (!s) return;
    const own = s.role === 'COLLECT' ? await collectorParties(s.context, s.company) : null;
    const books = await Pickup.loadParties(deps, s.company, { now: nowMs() });
    if (!books.ok) return res.json({ ok: false, error: books.error, rows: [], waiting: [], located: false });
    const counts = await Pickup.waitingCounts({ now: nowMs() });
    const ranked = Pickup.rankParties(own || books.parties, { q: String(req.query.q || '').slice(0, 60), lat: req.query.lat, lng: req.query.lng, waiting: counts.map });
    return res.json({ ok: true, ...ranked, loyalty: counts.ok ? { ok: true } : { ok: false, error: counts.error } });
  }));
  const pickupParty = async (s, res, key) => {
    const books = await Pickup.loadParties(deps, s.company, { now: nowMs() });
    if (!Pickup.keyInBooks(key, books.books)) { fail(res, 400, "That party is not in this company's books."); return false; }
    if (s.role === 'COLLECT' && !(await collectorParties(s.context, s.company)).some((p) => p.key === String(key || '').trim())) { fail(res, 403, 'That shop is not one of yours.'); return false; }
    return true;
  };
  router.get('/mobile/replacement/loyalty', handle(async (req, res) => {
    const s = pickupContext(req, res, req.query.company, ['ADMIN', 'PICKUP', 'OFFICE', 'COLLECT']); if (!s) return;
    if (!(await pickupParty(s, res, req.query.key))) return;
    const r = await Pickup.waitingFor(String(req.query.key));
    if (!r.ok) return fail(res, r.status || 502, r.error);
    return res.json(r);
  }));
  router.post('/mobile/replacement/loyalty/collect', json, handle(async (req, res) => {
    const body = bodyOf(req);
    const s = pickupContext(req, res, body.company, ['ADMIN', 'PICKUP', 'COLLECT']); if (!s) return;
    if (!(await pickupParty(s, res, body.key))) return;
    const r = await Pickup.collect({ key: body.key, ids: body.ids, cn: body.cn, parcel: body.parcel, by: s.context.identity.name, lat: body.lat, lng: body.lng });
    if (!r.ok) return fail(res, r.status || 502, r.error);
    audit({ userId: s.context.row.id, userName: s.context.row.name, action: 'loyalty_collect', note: `${String(body.key).slice(0, 120)}, CN ${String(body.cn).slice(0, 40)}, parcel ${String(body.parcel || '').slice(0, 10)}: ${r.collected} lines, ${r.units} pcs` });
    return res.json(r);
  }));

  const publicAccount = (row, profile, appFirm) => {
    const identity = deriveIdentity(row, profile);
    return {
      companies: openCompanies({ identity, row }),
      id: identity.id, companyId: appFirm, email: identity.loginId, name: row.name, mobile: row.mobile || null,
      role: identity.nativeRole, status: row.active ? 'active' : 'disabled', mfaEnabled: false, mfaExempt: true,
      replacementRole: identity.replacementRole, replacementCompany: identity.replacementCompany,
      serviceRole: identity.serviceRole, serviceCentreId: identity.serviceCentreId,
      lastLoginAt: row.last_login_at || null, createdAt: row.created_at,
    };
  };

  /** An Admin manages everybody. The Replacement app's own Admin manages replacement staff of his companies, never an office Admin. */
  const staffManager = (res, context) => {
    if (context.identity.nativeRole === 'admin') return { all: true, companies: replacementCompanies(), sees: () => true };
    if (context.identity.replacementRole !== 'ADMIN' || context.identity.serviceRole) { fail(res, 403, 'Not permitted'); return null; }
    const companies = openCompanies(context); const every = companies.length === replacementCompanies().length;
    return {
      all: false, companies,
      sees: (row, identity) => row.role !== 'Admin' && !!identity.replacementRole
        && (row.id === context.row.id || (identity.replacementCompany ? companies.includes(identity.replacementCompany) : every || openCompanies({ identity, row }).every((c) => companies.includes(c)))),
    };
  };
  /** Logins made for the Replacement app only. Other office logins keep their password in the office app. */
  const madeForPhone = (db, { id, role }) => {
    const made = db.prepare("SELECT note FROM audit_logs WHERE action='phone_user_created' AND entity_id=? LIMIT 1").get(String(id));
    // Given another role in the office later (Accountant, say), it is an office login now.
    return !!made && PHONE_ROLE_MAP[/^role (\S+)/.exec(made.note || '')?.[1]]?.officeRole === role;
  };

  router.get('/iam/users', handle(async (req, res) => {
    const context = authenticate(req, res); if (!context) return;
    const manager = staffManager(res, context); if (!manager) return;
    let scope = null;
    if (req.query.firm !== undefined) {
      scope = authorizeFirm(res, context, req.query.firm); if (!scope) return;
    }
    const profiles = new Map(context.db.prepare('SELECT * FROM native_phone_user_profiles').all().map((p) => [p.user_id, p]));
    const rows = context.db.prepare(`SELECT ${SAFE_USER_COLUMNS} FROM users ORDER BY name COLLATE NOCASE, id`).all();
    const shown = String(req.query.firm ?? defaultFirm);
    const users = rows
      .map((row) => ({ row, profile: profiles.get(row.id) || null }))
      .filter(({ row, profile }) => manager.sees(row, deriveIdentity(row, profile)))
      .filter(({ row, profile }) => !scope || mayOpenFirm(context.db, row, deriveIdentity(row, profile), scope.officeFirm, firmMap()))
      .map(({ row, profile }) => ({ ...publicAccount(row, profile, shown), mayReset: row.role !== 'Admin' && (manager.all || (deriveIdentity(row, profile).replacementRole !== 'ADMIN' && madeForPhone(context.db, row))) }));
    return res.json({ ok: true, users });
  }));

  router.post('/iam/users', json, handle(async (req, res) => {
    const context = authenticate(req, res); if (!context) return;
    const manager = staffManager(res, context); if (!manager) return;
    const body = bodyOf(req);
    const db = context.db;

    const firmText = body.firm == null || body.firm === '' ? defaultFirm : body.firm;
    const resolved = resolveAppFirm(firmMap(), firmText);
    if (!resolved || !mayOpenFirm(db, context.row, context.identity, resolved.officeFirm, firmMap())) return fail(res, 403, 'Firm scope mismatch');

    const roleText = String(body.role ?? '').trim();
    let roleKey = hasOwn(PHONE_ROLE_MAP, roleText) ? roleText : null;
    if (!roleKey && ['admin', 'member', 'viewer'].includes(roleText.toLowerCase())) roleKey = roleText.toLowerCase();
    if (!roleKey && ['PICKUP', 'OFFICE'].includes(roleText.toUpperCase())) roleKey = roleText.toUpperCase();
    const mapped = roleKey ? PHONE_ROLE_MAP[roleKey] : null;
    if (!mapped) return fail(res, 400, 'Invalid role');
    if (!manager.all && (!['PICKUP', 'OFFICE', 'VIEWER'].includes(roleKey) || body.serviceRole || (body.replacementRole && String(body.replacementRole).toUpperCase() !== roleKey))) return fail(res, 403, 'You can add pickup, office and view only staff. Ask the owner for an Admin login.');

    const loginId = validNewLoginId(body.userId ?? body.email);
    if (!loginId) return fail(res, 400, LOGIN_ID_MESSAGE);
    const taken = db.prepare(`SELECT id FROM users WHERE lower(username) = ? OR (email IS NOT NULL AND email <> '' AND lower(email) = ?) LIMIT 1`).get(loginId, loginId);
    if (taken) return fail(res, 409, 'A user with this identity already exists');

    const password = String(body.password ?? '');
    const weak = weakPasswordError(password, { username: loginId, mobile: body.mobile ?? body.phone, min: Iam.getSecuritySettings()?.min_password_length });
    if (weak) return fail(res, 400, weak);

    const name = String(body.name ?? '').trim() || loginId;
    if (name.length < 2 || name.length > 120) return fail(res, 400, 'Name must be 2 to 120 characters');

    let replacementRole = mapped.replacementRole;
    if (body.replacementRole) {
      replacementRole = String(body.replacementRole).toUpperCase();
      if (!REPLACEMENT_ROLES.includes(replacementRole)) return fail(res, 400, 'Invalid replacement role');
    }
    let serviceRole = null;
    if (body.serviceRole) {
      serviceRole = String(body.serviceRole).toUpperCase();
      if (!SERVICE_ROLES.includes(serviceRole)) return fail(res, 400, 'Invalid service role');
    }
    const serviceCentreId = serviceRole && Number(body.serviceCentreId) > 0 ? Math.trunc(Number(body.serviceCentreId)) : null;
    let replacementCompany = null;
    if (replacementRole && body.replacementCompany) {
      const company = resolveAppFirm(firmMap(), body.replacementCompany);
      if (!company) return fail(res, 400, 'Invalid replacement company');
      replacementCompany = company.appFirm;
    }
    if (!manager.all && !manager.companies.includes(replacementCompany)) {
      if (replacementCompany || manager.companies.length !== 1) return fail(res, 403, 'Pick one of your own companies for this person.');
      replacementCompany = manager.companies[0];
    }
    const mobile = String(body.mobile ?? '').trim().slice(0, 40);

    const created = db.transaction(() => {
      const result = Iam.createUser({
        name, email: loginId.includes('@') ? loginId : '', mobile, username: loginId, password, role: mapped.officeRole,
        active: true, firmAccess: mapped.officeRole === 'Admin' ? [] : [codeFirm(resolved.officeFirm)], author: context.identity.name,
      });
      if (!result.ok) return result;
      setPhoneProfile(db, result.id, {
        nativeRole: mapped.nativeRole === 'admin' ? null : mapped.nativeRole,
        replacementRole, replacementCompany, serviceRole, serviceCentreId,
      }, nowMs());
      return result;
    })();
    if (!created.ok) return fail(res, /already exists/i.test(created.error || '') ? 409 : 400, /already exists/i.test(created.error || '') ? 'A user with this identity already exists' : created.error);
    audit({ userId: context.row.id, userName: context.identity.name, role: context.row.role, action: 'phone_user_created', entityType: 'user', entityId: created.id, note: `role ${roleKey} firm ${resolved.officeFirm}` });
    const row = db.prepare(`SELECT ${SAFE_USER_COLUMNS} FROM users WHERE id = ?`).get(created.id);
    return res.status(201).json({ ok: true, user: publicAccount(row, profileOf(db, created.id), String(firmText)) });
  }));

  router.post('/iam/users/:id/reset-password', json, handle(async (req, res) => {
    const context = authenticate(req, res); if (!context) return;
    const manager = staffManager(res, context); if (!manager) return;
    const body = bodyOf(req);
    const db = context.db;
    const target = userRowByPhoneId(db, req.params.id);
    const targetIdentity = target ? deriveIdentity(target, profileOf(db, target.id)) : null;
    if (target && !manager.sees(target, targetIdentity)) return fail(res, 404, 'User not found');
    if (target && !manager.all && (targetIdentity.replacementRole === 'ADMIN' || !madeForPhone(db, target))) return fail(res, 403, 'This login is also used in the office app. Ask the owner to change its password.');
    const firmText = body.firm ?? req.query.firm;
    let outside = false;
    if (target && firmText !== undefined && firmText !== null && firmText !== '') {
      const scope = resolveAppFirm(firmMap(), firmText);
      outside = !scope || !mayOpenFirm(db, target, deriveIdentity(target, profileOf(db, target.id)), scope.officeFirm, firmMap());
    }
    if (!target || outside) return fail(res, 404, 'User not found');
    if (target.role === 'Admin' && target.id !== context.row.id) return fail(res, 403, "The owner account's password cannot be reset here");
    const password = String(body.newPassword ?? '');
    const weak = weakPasswordError(password, { username: target.username, mobile: target.mobile, min: Iam.getSecuritySettings()?.min_password_length });
    if (weak) return fail(res, 400, weak);
    // The same save as the office app, so every sign-in with the old password ends, on the web and on phones.
    const saved = Iam.updateUser(target.id, { password, author: context.identity.name });
    if (!saved.ok) return fail(res, 400, saved.error);
    audit({ userId: context.row.id, userName: context.identity.name, role: context.row.role, action: 'phone_password_reset', entityType: 'user', entityId: target.id });
    return res.json({ ok: true });
  }));

  const errorHandler = (error, _req, res, next) => {
    if (!error) return next();
    if (res.headersSent) return next(error);
    if (error.type === 'entity.too.large') return fail(res, 413, 'Request payload too large');
    if (error.type === 'entity.parse.failed' || error instanceof SyntaxError) return fail(res, 400, 'Invalid JSON');
    log.error?.('[native-phone] unexpected error:', error?.message || error);
    return fail(res, error.status && error.status < 600 ? error.status : 500, 'Internal error');
  };
  router.use(errorHandler);

  return {
    router,
    errorHandler,
    basePath: deps.basePath || '/api/native',
    ensureSchema: () => ensureSchema(deps.db ? deps.db() : Iam.db(), { firmMap: firmMap() }),
    resolvePhoneBearer,
    resolveContext,
    firmMap,
    officeFirmFor: (appFirm) => officeFirmFor(appFirm, firmMap()),
  };
}

export function mountNativePhoneApi(app, deps = {}) {
  const api = createNativePhoneApi(deps);
  api.ensureSchema();
  app.use(api.basePath, api.router);
  app.use(api.basePath, api.errorHandler);
  return api;
}

export function resolvePhoneBearer(token, { db, now } = {}) {
  const connection = db || Iam.db();
  ensureOnce(connection);
  const session = Tokens.findSession(connection, token, now ? now() : Date.now());
  if (!session) return null;
  const row = userRowByPhoneId(connection, session.user_id);
  return row && row.active && !Iam.mustChangePassword(row.id) ? Iam.getUser(row.id) : null;
}

export function phoneProfileOf(userId, db = Iam.db()) {
  ensureOnce(db);
  return profileOf(db, Number(userId));
}
