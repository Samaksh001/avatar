import crypto from 'node:crypto';
import { createTableUnlessSynced, openMetaDb, ensureSchemaOnce } from './metaDbRuntime.mjs';
import { normName } from './util.mjs';
import { activeIamLookupScope } from './iamLookupScope.mjs';
import { notificationsMuted } from './notificationScope.mjs';
import { sameBusiness } from './companyFamily.mjs';
import { shopNames, todayShop } from './warehouseRuntime.mjs';
import { KNOWN_PAGES } from './knownPages.mjs';
import { endAllSessionsForUser } from './nativePhoneTokens.mjs';

export const ROLES = ['Admin', 'Salesman', 'Senior Salesman', 'Accountant', 'Dispatcher', 'Company Salesman'];

const DEFAULT_PERMISSIONS = {
  Admin: {
    viewAllFirms: true, viewAllSalesmen: true, viewAllRetailers: true, viewAllReports: true,
    manageUsers: true, assignRoles: true, assignFirms: true, assignSalesmen: true, assignRetailers: true,
    manageProductIntelligence: true, managePricing: true, createOrders: true, approveOrders: true, manageCreditControl: true,
    manageDispatch: true, createSchemes: true, createTasks: true, approveAdvertisement: true, manageTargets: true,
    viewAuditLogs: true, useAiCommandCentre: true, changeSettings: true, exportToTally: true, manageTierRules: true,
    manageAccountConfirmation: true, viewAccountConfirmation: true,
    viewFormulaScores: true, viewFormulaCalculationDetails: true, editDraftFormulas: true, publishFormulas: true,
    applyIndividualOverride: true, applyBulkOverride: true, rollbackFormulaVersions: true, exportImportFormulaValues: true,
    manageProductTasks: true, manageGifts: true,
  },
  Salesman: {
    viewAllFirms: false, viewAllSalesmen: false, viewAllRetailers: false, viewAllReports: false,
    manageUsers: false, assignRoles: false, assignFirms: false, assignSalesmen: false, assignRetailers: false,
    manageProductIntelligence: false, managePricing: false, createOrders: true, approveOrders: false, manageCreditControl: false,
    manageDispatch: false, createSchemes: false, createTasks: false, approveAdvertisement: false, manageTargets: false,
    viewAuditLogs: false, useAiCommandCentre: false, changeSettings: false, exportToTally: false, manageTierRules: false,
    manageAccountConfirmation: false, viewAccountConfirmation: true,
    viewFormulaScores: true, viewFormulaCalculationDetails: false, editDraftFormulas: false, publishFormulas: false,
    applyIndividualOverride: false, applyBulkOverride: false, rollbackFormulaVersions: false, exportImportFormulaValues: false,
    manageProductTasks: false, manageGifts: false,
  },
  'Company Salesman': {
    viewAllFirms: false, viewAllSalesmen: false, viewAllRetailers: false, viewAllReports: false,
    manageUsers: false, assignRoles: false, assignFirms: false, assignSalesmen: false, assignRetailers: false,
    manageProductIntelligence: false, managePricing: false, createOrders: false, approveOrders: false, manageCreditControl: false,
    manageDispatch: false, createSchemes: false, createTasks: false, approveAdvertisement: false, manageTargets: false,
    viewAuditLogs: false, useAiCommandCentre: false, changeSettings: false, exportToTally: false, manageTierRules: false,
    manageAccountConfirmation: false, viewAccountConfirmation: false,
    viewFormulaScores: false, viewFormulaCalculationDetails: false, editDraftFormulas: false, publishFormulas: false,
    applyIndividualOverride: false, applyBulkOverride: false, rollbackFormulaVersions: false, exportImportFormulaValues: false,
    manageProductTasks: false, manageGifts: false,
  },
  'Senior Salesman': {
    viewAllFirms: false, viewAllSalesmen: false, viewAllRetailers: false, viewAllReports: false,
    manageUsers: false, assignRoles: false, assignFirms: false, assignSalesmen: false, assignRetailers: false,
    manageProductIntelligence: false, managePricing: false, createOrders: true, approveOrders: false, manageCreditControl: false,
    manageDispatch: false, createSchemes: false, createTasks: false, approveAdvertisement: false, manageTargets: false,
    viewAuditLogs: false, useAiCommandCentre: false, changeSettings: false, exportToTally: false, manageTierRules: false,
    manageAccountConfirmation: false, viewAccountConfirmation: true,
    viewFormulaScores: true, viewFormulaCalculationDetails: false, editDraftFormulas: false, publishFormulas: false,
    applyIndividualOverride: false, applyBulkOverride: false, rollbackFormulaVersions: false, exportImportFormulaValues: false,
    manageProductTasks: true, manageGifts: false,
  },
  Accountant: {
    viewAllFirms: true, viewAllSalesmen: true, viewAllRetailers: true, viewAllReports: false,
    manageUsers: false, assignRoles: false, assignFirms: false, assignSalesmen: false, assignRetailers: false,
    manageProductIntelligence: false, managePricing: false, createOrders: false, approveOrders: true, manageCreditControl: true,
    manageDispatch: false, createSchemes: false, createTasks: false, approveAdvertisement: false, manageTargets: false,
    viewAuditLogs: false, useAiCommandCentre: false, changeSettings: false, exportToTally: false, manageTierRules: true,
    manageAccountConfirmation: true, viewAccountConfirmation: true,
    viewFormulaScores: true, viewFormulaCalculationDetails: true, editDraftFormulas: false, publishFormulas: false,
    applyIndividualOverride: true, applyBulkOverride: false, rollbackFormulaVersions: false, exportImportFormulaValues: true,
    manageProductTasks: false, manageGifts: false,
  },
  Dispatcher: {
    viewAllFirms: false, viewAllSalesmen: false, viewAllRetailers: false, viewAllReports: false,
    manageUsers: false, assignRoles: false, assignFirms: false, assignSalesmen: false, assignRetailers: false,
    manageProductIntelligence: false, managePricing: false, createOrders: false, approveOrders: false, manageCreditControl: false,
    manageDispatch: true, createSchemes: false, createTasks: false, approveAdvertisement: false, manageTargets: false,
    viewAuditLogs: false, useAiCommandCentre: false, changeSettings: false, exportToTally: false, manageTierRules: false,
    manageAccountConfirmation: false, viewAccountConfirmation: false,
    viewFormulaScores: false, viewFormulaCalculationDetails: false, editDraftFormulas: false, publishFormulas: false,
    applyIndividualOverride: false, applyBulkOverride: false, rollbackFormulaVersions: false, exportImportFormulaValues: false,
    manageProductTasks: false, manageGifts: false,
  },
};

let adminSeeder = null;
export function configureAdminSeeder(fn) {
  if (typeof fn !== 'function') throw new TypeError('Admin seeder must be a function.');
  adminSeeder = fn;
}

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT,
      mobile TEXT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'Salesman',
      active INTEGER NOT NULL DEFAULT 1,
      senior_salesman_id INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_login_at TEXT
    );

    CREATE TABLE IF NOT EXISTS user_firm_access (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      firm TEXT NOT NULL,
      UNIQUE(user_id, firm)
    );

    CREATE TABLE IF NOT EXISTS user_brand_access (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      brand TEXT NOT NULL,
      UNIQUE(user_id, brand)
    );

    CREATE TABLE IF NOT EXISTS role_permission_matrix (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      role TEXT NOT NULL UNIQUE,
      permissions_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS role_page_access (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      role TEXT NOT NULL UNIQUE,
      paths_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS salesman_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE,
      salesman_name TEXT,
      linked_ledger_group TEXT,
      linked_route TEXT,
      linked_tally_name TEXT,
      senior_salesman_id INTEGER,
      firm_access_json TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS senior_salesman_mappings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      senior_user_id INTEGER NOT NULL,
      junior_user_id INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(senior_user_id, junior_user_id)
    );

    -- token is intentionally NOT unique: a login and its later logout/expiry
    -- share the same token across two rows, and resolveSession()/endSession()
    -- determine current state by looking at the LATEST row for a token.
    CREATE TABLE IF NOT EXISTS session_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      username TEXT,
      token TEXT,
      action TEXT NOT NULL,
      device TEXT,
      created_at TEXT NOT NULL,
      expires_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_session_token ON session_logs(token);

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp TEXT NOT NULL,
      user_id INTEGER,
      user_name TEXT,
      role TEXT,
      firm TEXT,
      module TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT,
      entity_id TEXT,
      before_json TEXT,
      after_json TEXT,
      note TEXT,
      device TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_audit_ts ON audit_logs(timestamp);
    CREATE INDEX IF NOT EXISTS idx_audit_user ON audit_logs(user_id);

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      role_target TEXT,
      firm TEXT,
      title TEXT NOT NULL,
      message TEXT,
      module TEXT,
      entity_type TEXT,
      entity_id TEXT,
      priority TEXT NOT NULL DEFAULT 'Normal',
      status TEXT NOT NULL DEFAULT 'Unread',
      created_at TEXT NOT NULL,
      read_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id);
    CREATE INDEX IF NOT EXISTS idx_notif_role ON notifications(role_target);

    CREATE TABLE IF NOT EXISTS notification_reads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      notification_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      read_at TEXT NOT NULL,
      UNIQUE(notification_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS security_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      session_expiry_hours INTEGER NOT NULL DEFAULT 168,
      min_password_length INTEGER NOT NULL DEFAULT 6,
      updated_at TEXT
    );

    -- Per-user UI preferences (Simple/Advanced mode, etc.) — a small JSON blob
    -- keyed by user. Sync-proof, never touched by Tally sync.
    CREATE TABLE IF NOT EXISTS user_preferences (
      user_id INTEGER PRIMARY KEY,
      prefs_json TEXT,
      updated_at TEXT
    );
  `);

  if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'password_algo')) {
    db.exec("ALTER TABLE users ADD COLUMN password_algo TEXT NOT NULL DEFAULT 'scrypt'");
  }
  if (!db.prepare('PRAGMA table_info(notifications)').all().some((c) => c.name === 'party')) {
    db.exec('ALTER TABLE notifications ADD COLUMN party TEXT');
  }
  if (!db.prepare('PRAGMA table_info(security_settings)').all().some((c) => c.name === 'salesmen_see_all_shops')) {
    db.exec('ALTER TABLE security_settings ADD COLUMN salesmen_see_all_shops INTEGER NOT NULL DEFAULT 1');
  }

  createTableUnlessSynced(db, 'retailer_salesman_mappings', `
    CREATE TABLE retailer_salesman_mappings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      retailer_ledger_name TEXT NOT NULL,
      assigned_salesman_user_id INTEGER,
      assigned_senior_salesman_user_id INTEGER,
      source TEXT NOT NULL DEFAULT 'unknown',
      confidence TEXT,
      updated_at TEXT NOT NULL,
      UNIQUE(firm, retailer_ledger_name)
    );
  `);

  const s = db.prepare('SELECT id FROM security_settings WHERE id = 1').get();
  if (!s) db.prepare('INSERT INTO security_settings (id, min_password_length, updated_at) VALUES (1, 8, ?)').run(new Date().toISOString());
  hideOldTokens(db);

  const matrixCount = db.prepare('SELECT COUNT(*) c FROM role_permission_matrix').get().c;
  if (matrixCount === 0) {
    const ts = new Date().toISOString();
    const ins = db.prepare('INSERT INTO role_permission_matrix (role, permissions_json, updated_at) VALUES (?,?,?)');
    for (const role of ROLES) ins.run(role, JSON.stringify(DEFAULT_PERMISSIONS[role]), ts);
  } else {
    const present = new Set(db.prepare('SELECT role FROM role_permission_matrix').all().map((r) => r.role));
    const insMissing = db.prepare('INSERT INTO role_permission_matrix (role, permissions_json, updated_at) VALUES (?,?,?)');
    for (const role of ROLES) if (!present.has(role) && DEFAULT_PERMISSIONS[role]) insMissing.run(role, JSON.stringify(defaultsForMissingRow(role)), new Date().toISOString());
    const rows = db.prepare('SELECT role, permissions_json FROM role_permission_matrix').all();
    const upd = db.prepare('UPDATE role_permission_matrix SET permissions_json = ? WHERE role = ?');
    for (const r of rows) {
      const stored = JSON.parse(r.permissions_json);
      const defaults = DEFAULT_PERMISSIONS[r.role] || {};
      const missingKeys = Object.keys(defaults).filter((k) => !(k in stored));
      if (missingKeys.length) {
        const merged = { ...stored };
        for (const k of missingKeys) merged[k] = defaults[k];
        upd.run(JSON.stringify(merged), r.role);
      }
    }
  }

  tidySeniorLinks(db);

  // On first run only (empty users table), seed one Admin with credentials that
  // are NOT written into the code: username from AVATAR_FIRST_ADMIN_USER
  // (default 'owner', never 'admin'), password from AVATAR_FIRST_ADMIN_PASSWORD
  // or a random one printed once to the console for the installer to change.
  if (adminSeeder) {
    const userCount = db.prepare('SELECT COUNT(*) c FROM users').get().c;
    if (userCount === 0) {
      const ts = new Date().toISOString();
      const username = (process.env.AVATAR_FIRST_ADMIN_USER || '').trim() || 'owner';
      const envPw = process.env.AVATAR_FIRST_ADMIN_PASSWORD;
      const password = envPw || crypto.randomBytes(12).toString('base64url');
      const { hash, salt } = adminSeeder(password);
      db.prepare(`INSERT INTO users (name, email, mobile, username, password_hash, password_salt, role, active, created_at, updated_at)
        VALUES ('Administrator', '', '', ?, ?, ?, 'Admin', 1, ?, ?)`).run(username, hash, salt, ts, ts);
      if (!envPw) console.log(`\n[setup] Created the first admin — username: ${username}  password: ${password}\n[setup] Sign in and change this password now.\n`);
    }
  }
}

let _db = null;
export function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }
export function _useDb(d) { _db = d; ensureSchema(_db); }
export const now = () => new Date().toISOString();

export function firmAccessOf(userId) {
  return db().prepare('SELECT firm FROM user_firm_access WHERE user_id = ?').all(userId)
    .map((r) => r.firm).filter((f) => f && f !== '__combined__');
}
export function userPublic(row) {
  if (!row) return null;
  const { password_hash, password_salt, ...rest } = row;
  return {
    id: rest.id, name: rest.name, email: rest.email, mobile: rest.mobile, username: rest.username,
    role: rest.role, active: !!rest.active, seniorSalesmanId: rest.senior_salesman_id,
    createdAt: rest.created_at, updatedAt: rest.updated_at, lastLoginAt: rest.last_login_at,
    firmAccess: firmAccessOf(rest.id),
    ...(rest.role === 'Company Salesman' ? { brandAccess: brandAccessOf(rest.id) } : {}),
  };
}
export function brandAccessOf(userId) {
  return db().prepare('SELECT brand FROM user_brand_access WHERE user_id = ? ORDER BY brand').all(userId).map((r) => r.brand);
}
export function setBrandAccess(userId, brands) {
  const clean = [...new Set((brands || []).map((b) => String(b || '').trim()).filter(Boolean))].slice(0, 50);
  db().transaction(() => {
    db().prepare('DELETE FROM user_brand_access WHERE user_id = ?').run(userId);
    const ins = db().prepare('INSERT OR IGNORE INTO user_brand_access (user_id, brand) VALUES (?,?)');
    for (const b of clean) ins.run(userId, b);
  })();
}
export function listUsers() {
  const active = activeIamLookupScope();
  if (active) return active.reads.users || [];
  return db().prepare('SELECT * FROM users ORDER BY name').all().map(userPublic);
}
export function getUser(id) { return userPublic(db().prepare('SELECT * FROM users WHERE id = ?').get(id)); }
/** Capitals and spaces at the ends do not matter. If two old logins differ only by that, the exact one is meant. */
export function getUserByUsername(username) {
  const exact = db().prepare('SELECT * FROM users WHERE username = ?').get(username);
  if (exact) return exact;
  const near = db().prepare('SELECT * FROM users WHERE LOWER(TRIM(username)) = LOWER(TRIM(?))').all(String(username ?? ''));
  return near.length === 1 ? near[0] : null;
}
export function usernameTaken(username) {
  return !!db().prepare('SELECT 1 FROM users WHERE LOWER(TRIM(username)) = LOWER(TRIM(?))').get(String(username ?? ''));
}
export function getUserByEmail(email) {
  const target = String(email || '').trim().toLowerCase();
  if (!target) return null;
  const row = db().prepare('SELECT * FROM users WHERE LOWER(email) = ?').get(target);
  return row ? userPublic(row) : null;
}
export function validateSeniorSalesman(seniorSalesmanId) {
  if (!seniorSalesmanId) return null;
  const senior = db().prepare('SELECT id, role, active FROM users WHERE id = ?').get(seniorSalesmanId);
  if (!senior) return 'The selected Senior Salesman does not exist.';
  if (senior.role !== 'Senior Salesman') return 'People can report only to a login with the Senior Salesman role.';
  if (!senior.active) return 'The selected Senior Salesman is deactivated.';
  return null;
}
export function setFirmAccess(userId, firms) {
  const clean = Array.from(new Set((firms || []).filter((f) => f && f !== '__combined__')));
  const tx = db().transaction(() => {
    db().prepare('DELETE FROM user_firm_access WHERE user_id = ?').run(userId);
    const ins = db().prepare('INSERT OR IGNORE INTO user_firm_access (user_id, firm) VALUES (?,?)');
    for (const f of clean) ins.run(userId, f);
  });
  tx();
}
export function touchLastLogin(id) { db().prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(now(), id); }

// Only a fingerprint of a sign-in token is kept, so a copy of the database cannot be used to sign in.
export const tokenKey = (token) => `h:${crypto.createHash('sha256').update(String(token)).digest('hex')}`;
function hideOldTokens(d) {
  const rows = d.prepare("SELECT id, token FROM session_logs WHERE token IS NOT NULL AND token <> '' AND token NOT LIKE 'h:%'").all();
  if (!rows.length) return;
  const upd = d.prepare('UPDATE session_logs SET token = ? WHERE id = ?');
  d.transaction(() => { for (const r of rows) upd.run(tokenKey(r.token), r.id); })();
}
function endStoredSession(key, action) {
  db().prepare(`INSERT INTO session_logs (user_id, username, token, action, created_at)
    SELECT user_id, username, ?, ?, ? FROM session_logs WHERE token = ? ORDER BY id DESC LIMIT 1`).run(key, action, now(), key);
}
export function endSession(token, action = 'logout') { if (token) endStoredSession(tokenKey(token), action); }
export function resolveSession(raw) {
  if (!raw) return null;
  const token = tokenKey(raw);
  const row = db().prepare(`SELECT * FROM session_logs WHERE token = ? AND action = 'login' ORDER BY id DESC LIMIT 1`).get(token);
  if (!row) return null;
  if (row.expires_at && row.expires_at < now()) return null;
  const later = db().prepare(`SELECT id FROM session_logs WHERE token = ? AND action != 'login' AND id > ?`).get(token, row.id);
  if (later) return null;
  const user = getUser(row.user_id);
  if (!user || !user.active) return null;
  renewWhileUsed(row);
  return user;
}
export function endUserSessions(userId, action = 'revoked') {
  const open = db().prepare(`SELECT DISTINCT token FROM session_logs s WHERE user_id = ? AND action = 'login'
    AND NOT EXISTS (SELECT 1 FROM session_logs l WHERE l.token = s.token AND l.action != 'login' AND l.id > s.id)`).all(userId);
  for (const { token } of open) endStoredSession(token, action);
  endPhoneSessions(userId);
  return open.length;
}
/** The phone apps keep their own sign-ins. They end together with the office ones. */
function endPhoneSessions(userId) {
  const has = (name) => !!db().prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
  if (!has('native_phone_sessions') || !has('native_phone_refresh_tokens')) return;
  const ids = [`office-${userId}`, db().prepare('SELECT cloud_user_id FROM users WHERE id = ?').get(userId)?.cloud_user_id];
  if (has('cloud_user_map')) ids.push(...db().prepare('SELECT cloud_user_id FROM cloud_user_map WHERE office_user_id = ?').all(userId).map((r) => r.cloud_user_id));
  for (const id of ids.filter(Boolean)) endAllSessionsForUser(db(), id);
}
function renewWhileUsed(row) {
  if (!row.expires_at) return;
  const hours = sessionHours();
  const left = Date.parse(row.expires_at) - Date.now();
  if (!(left < (hours * 3600 * 1000) / 2)) return;
  db().prepare('UPDATE session_logs SET expires_at = ? WHERE id = ?').run(new Date(Date.now() + hours * 3600 * 1000).toISOString(), row.id);
}
export function listSessions(limit = 300) { return db().prepare('SELECT * FROM session_logs ORDER BY id DESC LIMIT ?').all(limit).map(({ token, ...r }) => ({ ...r, token: token ? String(token).replace(/^h:/, '').slice(0, 6) + '…' : null })); }

export function getPermissionMatrix() {
  return db().prepare('SELECT * FROM role_permission_matrix').all()
    .map((r) => ({ role: r.role, permissions: JSON.parse(r.permissions_json), updatedAt: r.updated_at }));
}
function defaultsForMissingRow(role) {
  const defaults = DEFAULT_PERMISSIONS[role];
  return defaults ? { ...defaults, viewAllFirms: role === 'Admin' } : {};
}
export function getPermissionsForRole(role) {
  const active = activeIamLookupScope();
  if (active) return active.reads.permissionsByRole?.[role] || defaultsForMissingRow(role);
  const r = db().prepare('SELECT permissions_json FROM role_permission_matrix WHERE role = ?').get(role);
  return r ? JSON.parse(r.permissions_json) : defaultsForMissingRow(role);
}
export function updateRolePermissions(role, permissions) {
  if (!ROLES.includes(role)) return { ok: false, error: 'invalid role' };
  if (role === 'Admin') return { ok: false, status: 400, error: 'The Admin role always has every right.' };
  if (Object.entries(permissions || {}).some(([k, v]) => !(k in DEFAULT_PERMISSIONS.Admin) || typeof v !== 'boolean')) return { ok: false, status: 400, error: 'This right is not known. Load the page again.' };
  const before = getPermissionsForRole(role);
  db().prepare('UPDATE role_permission_matrix SET permissions_json = ?, updated_at = ? WHERE role = ?')
    .run(JSON.stringify({ ...before, ...permissions }), now(), role);
  return { ok: true, before, after: getPermissionsForRole(role) };
}

export function getPageAccess() {
  return db().prepare('SELECT * FROM role_page_access').all()
    .map((r) => { let paths = {}; try { paths = JSON.parse(r.paths_json); } catch { paths = {}; } return { role: r.role, paths, updatedAt: r.updated_at }; });
}
export function getPageAccessForRole(role) {
  const active = activeIamLookupScope();
  if (active) return active.reads.pageAccessByRole?.[role] || {};
  const r = db().prepare('SELECT paths_json FROM role_page_access WHERE role = ?').get(role);
  try { return r ? JSON.parse(r.paths_json) : {}; } catch { return {}; }
}
export function updateRolePageAccess(role, paths) {
  if (!ROLES.includes(role)) return { ok: false, error: 'invalid role' };
  if (role === 'Admin') return { ok: false, error: 'Admin always sees every page' };
  const before = getPageAccessForRole(role);
  const merged = { ...before };
  const unknown = Object.keys(paths || {}).find((path) => paths[path] !== null && !KNOWN_PAGES.has(path));
  if (unknown) return { ok: false, status: 400, error: `There is no page "${String(unknown).slice(0, 80)}" in this app.` };
  for (const [path, allowed] of Object.entries(paths || {})) {
    if (allowed === null) delete merged[path];       
    else merged[path] = !!allowed;
  }
  const at = now();
  db().prepare(`INSERT INTO role_page_access (role, paths_json, updated_at) VALUES (?,?,?)
    ON CONFLICT(role) DO UPDATE SET paths_json = excluded.paths_json, updated_at = excluded.updated_at`)
    .run(role, JSON.stringify(merged), at);
  return { ok: true, before, after: getPageAccessForRole(role) };
}

export function getPreferences(userId) {
  if (!userId) return {};
  const r = db().prepare('SELECT prefs_json FROM user_preferences WHERE user_id = ?').get(userId);
  try { return r ? JSON.parse(r.prefs_json) : {}; } catch { return {}; }
}
export function setPreferences(userId, patch) {
  if (!userId) return {};
  const next = { ...getPreferences(userId), ...(patch || {}) };
  db().prepare(`INSERT INTO user_preferences (user_id, prefs_json, updated_at) VALUES (?,?,?)
    ON CONFLICT(user_id) DO UPDATE SET prefs_json = excluded.prefs_json, updated_at = excluded.updated_at`)
    .run(userId, JSON.stringify(next), now());
  return next;
}

function salesmanProfilePublic(r) {
  return {
    id: r.id, userId: r.user_id, salesmanName: r.salesman_name, linkedLedgerGroup: r.linked_ledger_group,
    linkedRoute: r.linked_route, linkedTallyName: r.linked_tally_name, seniorSalesmanId: r.senior_salesman_id,
    firmAccess: r.firm_access_json ? JSON.parse(r.firm_access_json) : [], active: !!r.active,
  };
}
export function listSalesmanProfiles() {
  const active = activeIamLookupScope();
  if (active) return active.reads.salesmanProfiles || [];
  return db().prepare('SELECT * FROM salesman_profiles').all().map(salesmanProfilePublic);
}
export function getSalesmanProfileByUserId(userId) {
  return listSalesmanProfiles().find((profile) => profile.userId === userId) || null;
}
export function salesmanProfileIndex() {
  const active = activeIamLookupScope();
  if (active) return active.reads.salesmanProfileIndex || new Map();
  const byGroup = new Map();
  for (const profile of listSalesmanProfiles().filter((item) => item.active)) {
    for (const key of [profile.salesmanName, profile.linkedLedgerGroup, profile.linkedTallyName, profile.linkedRoute]) if (key) byGroup.set(normName(key), profile.userId);
  }
  return byGroup;
}
export function upsertSalesmanProfile({ userId, salesmanName, linkedLedgerGroup, linkedRoute, linkedTallyName, seniorSalesmanId, firmAccess, active, author }) {
  if (!userId) return { ok: false, error: 'userId required' };
  const cur = db().prepare('SELECT id FROM salesman_profiles WHERE user_id = ?').get(userId);
  const ts = now();
  if (cur) {
    db().prepare(`UPDATE salesman_profiles SET salesman_name=?, linked_ledger_group=?, linked_route=?, linked_tally_name=?, senior_salesman_id=?, firm_access_json=?, active=?, updated_at=? WHERE user_id=?`)
      .run(salesmanName || null, linkedLedgerGroup || null, linkedRoute || null, linkedTallyName || null, seniorSalesmanId || null, JSON.stringify(firmAccess || []), active === false ? 0 : 1, ts, userId);
  } else {
    db().prepare(`INSERT INTO salesman_profiles (user_id, salesman_name, linked_ledger_group, linked_route, linked_tally_name, senior_salesman_id, firm_access_json, active, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run(userId, salesmanName || null, linkedLedgerGroup || null, linkedRoute || null, linkedTallyName || null, seniorSalesmanId || null, JSON.stringify(firmAccess || []), active === false ? 0 : 1, ts, ts);
  }
  audit({ userName: author, module: 'User Management', action: 'Salesman mapping changed', entityType: 'salesman_profile', entityId: userId, after: { salesmanName, linkedLedgerGroup } });
  return { ok: true };
}

export function listSeniorMappings() { return db().prepare('SELECT * FROM senior_salesman_mappings').all(); }
/** Links left on one side only by an older version: the person record and the list must say the same. */
function tidySeniorLinks(d) {
  d.prepare("UPDATE users SET senior_salesman_id = NULL WHERE senior_salesman_id IS NOT NULL AND senior_salesman_id NOT IN (SELECT id FROM users WHERE role = 'Senior Salesman')").run();
  d.prepare("INSERT OR IGNORE INTO senior_salesman_mappings (senior_user_id, junior_user_id, created_at) SELECT senior_salesman_id, id, ? FROM users WHERE senior_salesman_id IS NOT NULL AND role = 'Salesman'").run(new Date().toISOString());
}
export function setSeniorMapping(seniorUserId, juniorUserId) {
  if (!seniorUserId || !juniorUserId) return { ok: false, status: 400, error: 'Pick both people.' };
  if (Number(seniorUserId) === Number(juniorUserId)) return { ok: false, status: 400, error: 'A person cannot report to himself.' };
  const seniorError = validateSeniorSalesman(seniorUserId);
  if (seniorError) return { ok: false, status: 400, error: seniorError };
  if (getUser(juniorUserId)?.role !== 'Salesman') return { ok: false, status: 400, error: 'Only a Salesman can report to a Senior Salesman.' };
  db().prepare('DELETE FROM senior_salesman_mappings WHERE junior_user_id = ? AND senior_user_id <> ?').run(juniorUserId, seniorUserId);
  db().prepare('INSERT OR IGNORE INTO senior_salesman_mappings (senior_user_id, junior_user_id, created_at) VALUES (?,?,?)').run(seniorUserId, juniorUserId, now());
  db().prepare('UPDATE users SET senior_salesman_id = ? WHERE id = ?').run(seniorUserId, juniorUserId);
  return { ok: true };
}
export function removeSeniorMapping(seniorUserId, juniorUserId) {
  db().prepare('DELETE FROM senior_salesman_mappings WHERE senior_user_id = ? AND junior_user_id = ?').run(seniorUserId, juniorUserId);
  db().prepare('UPDATE users SET senior_salesman_id = NULL WHERE id = ? AND senior_salesman_id = ?').run(juniorUserId, seniorUserId);
  return { ok: true };
}
export function juniorsOf(seniorUserId) {
  const active = activeIamLookupScope();
  if (active) return (active.reads.seniorMappings || []).filter((m) => m.senior_user_id === seniorUserId).map((m) => m.junior_user_id);
  return db().prepare('SELECT junior_user_id FROM senior_salesman_mappings WHERE senior_user_id = ?').all(seniorUserId).map((r) => r.junior_user_id);
}

export function listRetailerMappings(firm) {
  const rows = firm && firm !== '__combined__'
    ? db().prepare('SELECT * FROM retailer_salesman_mappings WHERE firm = ?').all(firm)
    : db().prepare('SELECT * FROM retailer_salesman_mappings').all();
  if (firm && firm !== '__combined__') {
    const keyOf = (r) => normName(todayShop(firm, r.retailer_ledger_name));
    const own = new Set(rows.map(keyOf));
    const same = db().prepare('SELECT DISTINCT firm FROM retailer_salesman_mappings WHERE firm <> ?').all(firm).map((r) => r.firm).filter((f) => sameBusiness(f, firm));
    const older = same.length ? db().prepare(`SELECT * FROM retailer_salesman_mappings WHERE +firm IN (${same.map(() => '?').join(',')}) ORDER BY updated_at DESC`).all(...same) : [];
    for (const r of older) {
      const k = keyOf(r);
      if (own.has(k)) continue;
      own.add(k);
      rows.push({ ...r, firm, inherited_from: r.firm });
    }
  }
  const byShop = new Map();
  for (const r of rows) {
    const name = todayShop(r.firm, r.retailer_ledger_name), k = `${r.firm}::${normName(name)}`, had = byShop.get(k);
    if (!had || firstMapping(had, { ...r, isNow: name === r.retailer_ledger_name }) > 0) byShop.set(k, { ...r, retailer_ledger_name: name, isNow: name === r.retailer_ledger_name });
  }
  return [...byShop.values()].map(({ isNow, ...r }) => r);
}
const firstMapping = (a, b) => (b.source === 'manual_override') - (a.source === 'manual_override') || !!b.isNow - !!a.isNow;
export function getRetailerMapping(firm, retailerLedgerName) {
  const q = db().prepare('SELECT * FROM retailer_salesman_mappings WHERE firm = ? AND retailer_ledger_name = ?');
  const today = todayShop(firm, retailerLedgerName);
  const rows = shopNames(firm, retailerLedgerName).map((n) => q.get(firm, n)).filter(Boolean).map((r) => ({ ...r, isNow: r.retailer_ledger_name === today })).sort(firstMapping);
  if (!rows.length) return null;
  const { isNow, ...row } = rows[0];
  return row;
}
export function upsertRetailerMapping({ firm, retailerLedgerName, assignedSalesmanUserId, assignedSeniorSalesmanUserId, source, confidence }, { keepManual = true } = {}) {
  const cur = getRetailerMapping(firm, retailerLedgerName);
  if (keepManual && cur && cur.source === 'manual_override' && source !== 'manual_override') return { ok: true, skipped: true };
  const ts = now();
  if (cur) {
    db().prepare(`UPDATE retailer_salesman_mappings SET assigned_salesman_user_id=?, assigned_senior_salesman_user_id=?, source=?, confidence=?, updated_at=? WHERE id=?`)
      .run(assignedSalesmanUserId || null, assignedSeniorSalesmanUserId || null, source, confidence || null, ts, cur.id);
  } else {
    db().prepare(`INSERT INTO retailer_salesman_mappings (firm, retailer_ledger_name, assigned_salesman_user_id, assigned_senior_salesman_user_id, source, confidence, updated_at)
      VALUES (?,?,?,?,?,?,?)`).run(firm, retailerLedgerName, assignedSalesmanUserId || null, assignedSeniorSalesmanUserId || null, source, confidence || null, ts);
  }
  return { ok: true };
}

export function audit(input) {
  const active = activeIamLookupScope();
  if (active) { active.queued.audits.push(input); return; }
  const { userId, userName, role, firm, module, action, entityType, entityId, before, after, note, device } = input;
  db().prepare(`INSERT INTO audit_logs (timestamp, user_id, user_name, role, firm, module, action, entity_type, entity_id, before_json, after_json, note, device)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    now(), userId || null, userName || null, role || null, firm || null, module || 'System', action,
    entityType || null, entityId != null ? String(entityId) : null,
    before !== undefined ? JSON.stringify(before) : null, after !== undefined ? JSON.stringify(after) : null,
    note || null, device || null);
}
export function listAuditLogs({ from, to, userId, role, module, action, entityType, firm, search, limit = 500 } = {}) {
  let rows = db().prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 5000').all();
  if (from) rows = rows.filter((r) => r.timestamp >= from);
  if (to) rows = rows.filter((r) => r.timestamp <= to);
  if (userId) rows = rows.filter((r) => String(r.user_id) === String(userId));
  if (role) rows = rows.filter((r) => r.role === role);
  if (module) rows = rows.filter((r) => r.module === module);
  if (action) rows = rows.filter((r) => r.action === action);
  if (entityType) rows = rows.filter((r) => r.entity_type === entityType);
  if (firm) rows = rows.filter((r) => r.firm === firm);
  if (search) { const q = search.toLowerCase(); rows = rows.filter((r) => JSON.stringify(r).toLowerCase().includes(q)); }
  return rows.slice(0, limit);
}

export function notify(input) {
  if (notificationsMuted(input?.firm)) return; 
  const active = activeIamLookupScope();
  if (active) { active.queued.notifications.push(input); return; }
  const { userId, roleTarget, firm, title, message, module, entityType, entityId, priority = 'Normal', party } = input;
  db().prepare(`INSERT INTO notifications (user_id, role_target, firm, title, message, module, entity_type, entity_id, priority, status, created_at, party)
    VALUES (?,?,?,?,?,?,?,?,?,'Unread',?,?)`).run(userId || null, roleTarget || null, firm || null, title, message || '', module || null, entityType || null, entityId != null ? String(entityId) : null, priority, now(), party ? String(party) : null);
}
export function alreadyTold({ userId, roleTarget, firm, title, entityType, entityId }) {
  try {
    return !!db().prepare('SELECT 1 FROM notifications WHERE user_id IS ? AND role_target IS ? AND firm IS ? AND entity_type IS ? AND entity_id IS ? AND title = ? LIMIT 1')
      .get(userId || null, roleTarget || null, firm || null, entityType || null, entityId != null ? String(entityId) : null, title);
  } catch { return false; }
}
export function listNotifications(userId, role, { limit = 200 } = {}) {
  const cap = Math.max(1, Math.min(2000, Number(limit) || 200));
  const direct = db().prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT ?').all(userId, cap);
  const broadcast = role ? db().prepare('SELECT * FROM notifications WHERE role_target = ? ORDER BY id DESC LIMIT ?').all(role, cap) : [];
  const reads = new Map(db().prepare('SELECT notification_id, read_at FROM notification_reads WHERE user_id = ?').all(userId).map((r) => [r.notification_id, r.read_at]));
  const merged = [...direct, ...broadcast].filter((n) => !notificationsMuted(n.firm)).map((n) => ({
    id: n.id, firm: n.firm, title: n.title, message: n.message, module: n.module, entityType: n.entity_type, entityId: n.entity_id,
    party: n.party || null,
    priority: n.priority, createdAt: n.created_at,
    status: n.user_id === userId ? n.status : (reads.has(n.id) ? 'Read' : 'Unread'),
    readAt: n.user_id === userId ? n.read_at : (reads.get(n.id) || null),
    broadcast: n.user_id !== userId,
  }));
  merged.sort((a, b) => b.id - a.id);
  return merged.slice(0, cap);
}
export function markNotificationRead(id, userId) {
  const n = db().prepare('SELECT * FROM notifications WHERE id = ?').get(id);
  if (!n) return { ok: false, error: 'not found' };
  if (n.user_id === userId) {
    db().prepare("UPDATE notifications SET status = 'Read', read_at = ? WHERE id = ?").run(now(), id);
  } else {
    db().prepare('INSERT OR IGNORE INTO notification_reads (notification_id, user_id, read_at) VALUES (?,?,?)').run(id, userId, now());
  }
  return { ok: true };
}

const wholeIn = (v, lo, hi) => (/^\d+$/.test(String(v ?? '').trim()) && Number(v) >= lo && Number(v) <= hi ? Number(v) : null);
/** A bad stored number is read as the normal one, so it can never lock everybody out. */
export function getSecuritySettings() {
  const s = db().prepare('SELECT * FROM security_settings WHERE id = 1').get();
  return s && { ...s, session_expiry_hours: wholeIn(s.session_expiry_hours, 1, 720) ?? 168, min_password_length: wholeIn(s.min_password_length, 8, 64) ?? 8 };
}
export const sessionHours = () => getSecuritySettings()?.session_expiry_hours || 168;
export function saveSecuritySettings(patch) {
  const allowed = ['session_expiry_hours', 'min_password_length', 'salesmen_see_all_shops'];
  const fields = Object.fromEntries(Object.entries(patch || {}).filter(([k]) => allowed.includes(k)));
  if ('session_expiry_hours' in fields) {
    fields.session_expiry_hours = wholeIn(fields.session_expiry_hours, 1, 720);
    if (fields.session_expiry_hours === null) return { ok: false, status: 400, error: 'Sign-in time must be a whole number of hours, from 1 to 720.' };
  }
  if ('min_password_length' in fields) {
    fields.min_password_length = wholeIn(fields.min_password_length, 8, 64);
    if (fields.min_password_length === null) return { ok: false, status: 400, error: 'Password length must be a whole number, from 8 to 64.' };
  }
  if ('salesmen_see_all_shops' in fields) {
    const v = fields.salesmen_see_all_shops;
    fields.salesmen_see_all_shops = v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0;
  }
  if (Object.keys(fields).length) {
    db().prepare(`UPDATE security_settings SET ${Object.keys(fields).map((k) => `${k} = @${k}`).join(', ')}, updated_at = @ts WHERE id = 1`).run({ ...fields, ts: now() });
  }
  return { ok: true, settings: getSecuritySettings() };
}
