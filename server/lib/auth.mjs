import * as Store from './iamStore.mjs';

const LOGGED_NAME = 80;
export function login({ username, password, device }) {
  if (typeof username !== 'string' || typeof password !== 'string') return { ok: false, status: 400, error: 'Type your username and password.' };
  const row = Store.getUserByUsername(String(username || '').trim());
  if (!row || !row.active) {
    Store.audit({ userName: username.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, LOGGED_NAME), module: 'Auth', action: 'login_failed', note: !row ? 'unknown username' : 'inactive user' });
    return { ok: false, error: 'Invalid username or password' };
  }
  if (!Store.verifyPassword(password, row.password_hash, row.password_salt, row.password_algo)) {
    Store.audit({ userId: row.id, userName: row.name, role: row.role, module: 'Auth', action: 'login_failed', note: 'wrong password' });
    return { ok: false, error: 'Invalid username or password' };
  }
  const { token, expiresAt } = Store.createSession(row.id, row.username, device);
  Store.touchLastLogin(row.id);
  const user = Store.getUser(row.id);
  Store.audit({ userId: user.id, userName: user.name, role: user.role, module: 'Auth', action: 'login' });
  return { ok: true, token, expiresAt, user };
}

export function logout(token) {
  const user = Store.resolveSession(token);
  Store.endSession(token, 'logout');
  if (user) Store.audit({ userId: user.id, userName: user.name, role: user.role, module: 'Auth', action: 'logout' });
  return { ok: true };
}

export function me(token) {
  const user = Store.resolveSession(token);
  if (!user) return { ok: false, error: 'not authenticated' };
  return { ok: true, user, permissions: Store.getPermissionsForRole(user.role) };
}

export function attachUser(req, _res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  req.user = token ? Store.resolveSession(token) : null;
  if (!req.user && token && phoneBearerResolver && req.method === 'POST' && PHONE_UPLOAD_PATH.test(req.path)) {
    try { req.user = phoneBearerResolver(token) || null; } catch { req.user = null; }
  }
  next();
}

const PHONE_UPLOAD_PATH = /^\/api\/customer-operations\/replacements\/\d+\/attachments$/;
let phoneBearerResolver = null;
export function setPhoneBearerResolver(fn) {
  phoneBearerResolver = typeof fn === 'function' ? fn : null;
}
