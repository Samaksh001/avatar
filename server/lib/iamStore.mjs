import crypto from 'node:crypto';
import * as Directory from './iamDirectory.mjs';
import { personFields } from './userSaveRules.mjs';

export * from './iamDirectory.mjs';

Directory.configureAdminSeeder(hashPassword);

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return { hash, salt };
}
/** The password every new copy of the app starts with. It is printed in the guide, so the owner must change it. */
const FIRST_PASSWORD = 'admin123';
const firstChecked = new Map();
export function usesFirstPassword(id) {
  const row = Directory.db().prepare("SELECT password_hash, password_salt, password_algo FROM users WHERE id = ? AND role = 'Admin'").get(id);
  if (!row) return false;
  if (!firstChecked.has(row.password_hash)) firstChecked.set(row.password_hash, verifyPassword(FIRST_PASSWORD, row.password_hash, row.password_salt, row.password_algo || 'scrypt'));
  return firstChecked.get(row.password_hash);
}
const forceFirstPassword = process.env.AVATAR_UNDER_TEST !== '1' || process.env.AVATAR_FORCE_PASSWORD_CHANGE === '1';
/** True while this login still has the first password: nothing opens for it, in the office app or on a phone. */
export const mustChangePassword = (id) => forceFirstPassword && !!id && usesFirstPassword(id);
export function passwordIs(id, password) {
  const row = Directory.db().prepare('SELECT password_hash, password_salt, password_algo FROM users WHERE id = ?').get(id);
  return !!row && verifyPassword(password, row.password_hash, row.password_salt, row.password_algo || 'scrypt');
}
const PBKDF2_ITERATIONS = 100_000;
function verifyPbkdf2(password, hash, salt) {
  const check = crypto.pbkdf2Sync(String(password), String(salt), PBKDF2_ITERATIONS, 32, 'sha256').toString('hex');
  const checkBuf = Buffer.from(check, 'hex'); const hashBuf = Buffer.from(String(hash || ''), 'hex');
  return checkBuf.length === hashBuf.length && crypto.timingSafeEqual(checkBuf, hashBuf);
}
export function verifyPassword(password, hash, salt, algo = 'scrypt') {
  if (algo === 'pbkdf2') return verifyPbkdf2(password, hash, salt);
  const { hash: check } = hashPassword(password, salt);
  const checkBuf = Buffer.from(check, 'hex'); const hashBuf = Buffer.from(String(hash || ''), 'hex');
  return checkBuf.length === hashBuf.length && crypto.timingSafeEqual(checkBuf, hashBuf);
}

export function createUser({ name, email, mobile, username, password, role, active, firmAccess, seniorSalesmanId, linkedLedgerGroup, initialRetailerAssignments, brandAccess, author }) {
  const person = personFields({ name, username, mobile, email });
  if (person.error) return { ok: false, status: 400, error: person.error };
  ({ name, username, mobile, email } = person.fields);
  if (!password) return { ok: false, status: 400, error: 'Write a password.' };
  if (!Directory.ROLES.includes(role)) return { ok: false, error: `role must be one of ${Directory.ROLES.join(', ')}` };
  if (Directory.usernameTaken(username)) return { ok: false, status: 409, error: `The username ${username} is already used. Capital letters do not make it different.` };
  if (role === 'Company Salesman' && !(Array.isArray(brandAccess) && brandAccess.length)) return { ok: false, error: 'Tick the brand this company salesman works for.' };
  if (seniorSalesmanId && role !== 'Salesman') return { ok: false, error: 'Only a Salesman can report to a Senior Salesman' };
  const seniorError = Directory.validateSeniorSalesman(seniorSalesmanId);
  if (seniorError) return { ok: false, error: seniorError };
  const ts = Directory.now();
  const { hash, salt } = hashPassword(password);
  const isSalesmanRole = role === 'Salesman' || role === 'Senior Salesman';
  let assignedCount = 0;
  const tx = Directory.db().transaction(() => {
    const r = Directory.db().prepare(`INSERT INTO users (name, email, mobile, username, password_hash, password_salt, role, active, senior_salesman_id, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(name, email || '', mobile || '', username, hash, salt, role, active === false ? 0 : 1, seniorSalesmanId || null, ts, ts);
    const id = r.lastInsertRowid;
    if (Array.isArray(firmAccess)) Directory.setFirmAccess(id, firmAccess);
    if (role === 'Company Salesman') Directory.setBrandAccess(id, brandAccess);
    if (isSalesmanRole && linkedLedgerGroup) {
      Directory.db().prepare(`INSERT INTO salesman_profiles (user_id, salesman_name, linked_ledger_group, senior_salesman_id, active, created_at, updated_at)
        VALUES (?,?,?,?,1,?,?)`).run(id, name, linkedLedgerGroup, seniorSalesmanId || null, ts, ts);
    }
    if (seniorSalesmanId) {
      Directory.db().prepare('INSERT OR IGNORE INTO senior_salesman_mappings (senior_user_id, junior_user_id, created_at) VALUES (?,?,?)').run(seniorSalesmanId, id, ts);
    }
    if (isSalesmanRole && Array.isArray(initialRetailerAssignments)) {
      const allowedFirms = new Set(Array.isArray(firmAccess) ? firmAccess : []);
      for (const group of initialRetailerAssignments) {
        if (!group || !group.firm || !Array.isArray(group.retailerLedgerNames)) continue;
        if (!allowedFirms.has(group.firm)) throw new Error(`Cannot assign retailers in "${group.firm}" -- this user does not have firm access to it.`);
        for (const retailerLedgerName of group.retailerLedgerNames) {
          const res = Directory.upsertRetailerMapping({ firm: group.firm, retailerLedgerName, assignedSalesmanUserId: id, source: 'manual_override', confidence: 'High' }, { keepManual: false });
          if (res.ok) assignedCount++;
        }
      }
    }
    return id;
  });
  const id = tx();
  Directory.audit({ userName: author, module: 'User Management', action: 'User created', entityType: 'user', entityId: id, after: { name, username, role, linkedLedgerGroup, seniorSalesmanId, initialRetailerAssignmentCount: assignedCount } });
  return { ok: true, id, user: Directory.getUser(id), retailerAssignmentCount: assignedCount };
}
export function updateUser(id, patch) {
  const cur = Directory.db().prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!cur) return { ok: false, error: 'user not found' };
  const person = personFields(patch, cur);
  if (person.error) return { ok: false, status: 400, error: person.error };
  patch = { ...patch, ...person.fields };
  const effectiveRole = patch.role != null ? patch.role : cur.role;
  const brandsBefore = Directory.brandAccessOf(id).join('|');
  if (effectiveRole === 'Company Salesman' && !(Array.isArray(patch.brandAccess) ? patch.brandAccess.length : brandsBefore)) return { ok: false, error: 'Tick the brand this company salesman works for.' };
  if (patch.seniorSalesmanId && effectiveRole !== 'Salesman') return { ok: false, error: 'Only a Salesman can report to a Senior Salesman' };
  if (patch.seniorSalesmanId && Number(patch.seniorSalesmanId) === Number(id)) return { ok: false, error: 'A user cannot report to themselves.' };
  if (patch.seniorSalesmanId) {
    const seniorError = Directory.validateSeniorSalesman(patch.seniorSalesmanId);
    if (seniorError) return { ok: false, error: seniorError };
  }
  let orphanedJuniors = [];
  if (cur.role === 'Senior Salesman' && (effectiveRole !== 'Senior Salesman' || patch.active === false)) {
    orphanedJuniors = Directory.db().prepare('SELECT junior_user_id AS id FROM senior_salesman_mappings WHERE senior_user_id = ? UNION SELECT id FROM users WHERE senior_salesman_id = ?').all(id, id).map((r) => r.id);
  }
  const fields = {};
  if (patch.name != null) fields.name = patch.name;
  if (patch.email != null) fields.email = patch.email;
  if (patch.mobile != null) fields.mobile = patch.mobile;
  if (patch.role != null) { if (!Directory.ROLES.includes(patch.role)) return { ok: false, error: 'invalid role' }; fields.role = patch.role; }
  if (patch.active != null) fields.active = patch.active ? 1 : 0;
  // Only a Salesman reports to someone; any other role loses the link.
  if (effectiveRole !== 'Salesman' && cur.senior_salesman_id) patch.seniorSalesmanId = null;
  if (patch.seniorSalesmanId !== undefined) fields.senior_salesman_id = patch.seniorSalesmanId;
  if (patch.password) { const { hash, salt } = hashPassword(patch.password); fields.password_hash = hash; fields.password_salt = salt; fields.password_algo = 'scrypt'; }
  const ts = Directory.now();
  const isSalesmanRole = effectiveRole === 'Salesman' || effectiveRole === 'Senior Salesman';
  const tx = Directory.db().transaction(() => {
    if (Object.keys(fields).length) {
      Directory.db().prepare(`UPDATE users SET ${Object.keys(fields).map((k) => `${k} = @${k}`).join(', ')}, updated_at = @ts WHERE id = @id`).run({ ...fields, ts, id });
    }
    if (Array.isArray(patch.firmAccess)) Directory.setFirmAccess(id, patch.firmAccess);
    if (effectiveRole !== 'Company Salesman') { if (cur.role === 'Company Salesman') Directory.setBrandAccess(id, []); }
    else if (Array.isArray(patch.brandAccess)) Directory.setBrandAccess(id, patch.brandAccess);
    if (patch.linkedLedgerGroup !== undefined && isSalesmanRole) {
      Directory.upsertSalesmanProfile({ userId: id, salesmanName: patch.name || cur.name, linkedLedgerGroup: patch.linkedLedgerGroup, seniorSalesmanId: patch.seniorSalesmanId !== undefined ? patch.seniorSalesmanId : cur.senior_salesman_id, author: patch.author });
    }
    if (patch.seniorSalesmanId !== undefined) {
      Directory.db().prepare('DELETE FROM senior_salesman_mappings WHERE junior_user_id = ?').run(id);
      if (patch.seniorSalesmanId) {
        Directory.db().prepare('INSERT OR IGNORE INTO senior_salesman_mappings (senior_user_id, junior_user_id, created_at) VALUES (?,?,?)').run(patch.seniorSalesmanId, id, ts);
      }
    }
    if (cur.role === 'Senior Salesman' && (effectiveRole !== 'Senior Salesman' || patch.active === false)) {
      Directory.db().prepare('DELETE FROM senior_salesman_mappings WHERE senior_user_id = ?').run(id);
      Directory.db().prepare('UPDATE users SET senior_salesman_id = NULL WHERE senior_salesman_id = ?').run(id);
      Directory.db().prepare('UPDATE salesman_profiles SET senior_salesman_id = NULL WHERE senior_salesman_id = ?').run(id);
    }
  });
  tx();
  if (effectiveRole !== cur.role && [effectiveRole, cur.role].includes('Company Salesman')) Directory.endUserSessions(id, 'revoked: role changed');
  else if (Directory.brandAccessOf(id).join('|') !== brandsBefore) Directory.endUserSessions(id, 'revoked: brands changed');
  if (patch.active === false || patch.password) Directory.endUserSessions(id, patch.active === false ? 'revoked: account switched off' : 'revoked: password changed');
  const roleChanged = patch.role != null && patch.role !== cur.role;
  Directory.audit({
    userName: patch.author, module: 'User Management', action: roleChanged ? 'Role changed' : 'User edited',
    entityType: 'user', entityId: id, before: Directory.userPublic(cur), after: { ...patch, password: patch.password ? '(changed)' : undefined, orphanedJuniorCount: orphanedJuniors.length },
  });
  return { ok: true, user: Directory.getUser(id), before: Directory.userPublic(cur), orphanedJuniors };
}

export function createSession(userId, username, device) {
  const token = crypto.randomBytes(32).toString('hex');
  const hours = Directory.sessionHours();
  const expiresAt = new Date(Date.now() + hours * 3600 * 1000).toISOString();
  Directory.db().prepare(`INSERT INTO session_logs (user_id, username, token, action, device, created_at, expires_at) VALUES (?,?,?,'login',?,?,?)`)
    .run(userId, username, Directory.tokenKey(token), device || '', Directory.now(), expiresAt);
  return { token, expiresAt };
}

const SEEDED_DEFAULTS = [{ username: 'admin', password: 'admin123' }];

export function listDefaultPasswordAccounts() {
  const db = Directory.db();
  const at_risk = [];
  for (const { username, password } of SEEDED_DEFAULTS) {
    const row = db.prepare('SELECT id, username, name, role, active, last_login_at, password_hash, password_salt, password_algo FROM users WHERE username = ?').get(username);
    if (!row || !row.active) continue;
    if (!verifyPassword(password, row.password_hash, row.password_salt, row.password_algo || 'scrypt')) continue;
    at_risk.push({ id: row.id, username: row.username, name: row.name, role: row.role, lastLoginAt: row.last_login_at || null });
  }
  return at_risk;
}

export function defaultPasswordWarning() {
  const accounts = listDefaultPasswordAccounts();
  if (!accounts.length) return null;
  const names = accounts.map((a) => a.username).join(', ');
  const roles = [...new Set(accounts.map((a) => a.role))].join(', ');
  return {
    accounts,
    message: `${accounts.length === 1 ? 'One account still has' : `${accounts.length} accounts still have`} the password it was created with: ${names} (${roles}). `
      + 'Anyone who can reach this app can sign in as it. Change it on the People page.',
  };
}
