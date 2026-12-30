import * as Iam from './iamStore.mjs';
import * as NativePhone from './nativePhoneApi.mjs';
import { weakPasswordError } from './passwordRules.mjs';
import { SERVICE_COMMON_FIRM } from './serviceFirm.mjs';

const ROLES = ['SERVICE_CENTRE', 'REGISTRAR'];
const weakPassword = (password, username, mobile) => weakPasswordError(password, { username, mobile, min: Iam.getSecuritySettings()?.min_password_length });
const clean = (v) => String(v ?? '').trim();
const loginOk = (text) => (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i.test(text) && text.length <= 254) || /^[a-z0-9][a-z0-9._-]{2,63}$/.test(text);

function database() {
  const db = Iam.db();
  NativePhone.ensureSchema(db, { warmCustomerOps: false });
  return db;
}

function centreOf(db, id) {
  const centre = db.prepare('SELECT id, ledger_name, active FROM service_centres WHERE id = ? AND firm = ?').get(Number(id), SERVICE_COMMON_FIRM);
  return centre && centre.active ? centre : null;
}

export function listServiceLogins() {
  const db = database();
  const rows = db.prepare(`SELECT u.id, u.name, u.username, u.mobile, u.active, u.last_login_at, p.service_role, p.service_centre_id, c.ledger_name centre_name
    FROM native_phone_user_profiles p JOIN users u ON u.id = p.user_id LEFT JOIN service_centres c ON c.id = p.service_centre_id
    WHERE p.service_role IS NOT NULL ORDER BY u.active DESC, p.service_role DESC, c.ledger_name, u.name`).all();
  return {
    ok: true,
    rows: rows.map((r) => ({
      id: r.id, name: r.name, login: r.username, mobile: r.mobile || '', active: !!r.active, lastSignIn: r.last_login_at || null,
      role: r.service_role, centreId: r.service_centre_id, centreName: r.centre_name || '',
      editable: NativePhone.isServiceOnlyLogin(r.id, { db }),
    })),
  };
}

export function createServiceLogin({ name, login, password, role, centreId, mobile, author }) {
  const db = database();
  const id = clean(login).toLowerCase();
  const kind = clean(role).toUpperCase();
  if (!loginOk(id)) return { ok: false, error: 'Login name: letters, numbers, dots or dashes (at least 3), or an email address.' };
  if (!ROLES.includes(kind)) return { ok: false, error: 'Choose Service centre or Registrar.' };
  const weak = weakPassword(password, id, mobile);
  if (weak) return { ok: false, error: weak };
  const centre = kind === 'SERVICE_CENTRE' ? centreOf(db, centreId) : null;
  if (kind === 'SERVICE_CENTRE' && !centre) return { ok: false, error: 'Choose the service centre this login works for.' };
  if (db.prepare("SELECT 1 FROM users WHERE lower(username) = ? OR (email <> '' AND lower(email) = ?)").get(id, id)) return { ok: false, error: 'That login name is already used.' };
  const made = db.transaction(() => {
    const created = Iam.createUser({ name: clean(name) || id, email: id.includes('@') ? id : '', mobile: clean(mobile), username: id, password: String(password), role: 'Dispatcher', active: true, firmAccess: [], author });
    if (!created.ok) return created;
    NativePhone.setPhoneProfile(db, created.id, { nativeRole: 'member', serviceRole: kind, serviceCentreId: centre?.id ?? null });
    return created;
  })();
  if (!made.ok) return made;
  Iam.audit({ module: 'Service logins', action: 'service_login_created', entityType: 'user', entityId: made.id, userName: author, note: `${kind}${centre ? ' ' + centre.ledger_name : ''}` });
  return { ok: true, id: made.id };
}

export function updateServiceLogin(userId, { name, mobile, role, centreId, active, password }, author) {
  const db = database();
  const id = Number(userId);
  if (!NativePhone.isServiceOnlyLogin(id, { db })) return { ok: false, error: 'This login also works in the office; change it on the People page.' };
  const profile = db.prepare('SELECT service_role, service_centre_id FROM native_phone_user_profiles WHERE user_id = ?').get(id);
  const kind = role === undefined ? profile.service_role : clean(role).toUpperCase();
  if (!ROLES.includes(kind)) return { ok: false, error: 'Choose Service centre or Registrar.' };
  const centre = kind === 'SERVICE_CENTRE' ? centreOf(db, centreId === undefined ? profile.service_centre_id : centreId) : null;
  const switchingOff = active === false && centreId === undefined && role === undefined; // also when its centre is closed
  if (kind === 'SERVICE_CENTRE' && !centre && !switchingOff) return { ok: false, error: 'Choose the service centre this login works for.' };
  if (password !== undefined && password !== '') {
    const cur = db.prepare('SELECT username, mobile FROM users WHERE id = ?').get(id);
    const weak = weakPassword(password, cur?.username, mobile ?? cur?.mobile);
    if (weak) return { ok: false, error: weak };
  }
  const patch = {};
  if (name !== undefined && clean(name)) patch.name = clean(name);
  if (mobile !== undefined) patch.mobile = clean(mobile);
  if (active !== undefined) patch.active = !!active;
  if (password) patch.password = String(password);
  const done = db.transaction(() => {
    if (Object.keys(patch).length) { const r = Iam.updateUser(id, patch); if (!r.ok) return r; }
    NativePhone.setPhoneProfile(db, id, { serviceRole: kind, serviceCentreId: centre?.id ?? (switchingOff ? profile.service_centre_id : null) });
    return { ok: true };
  })();
  if (!done.ok) return done;
  Iam.audit({ module: 'Service logins', action: 'service_login_changed', entityType: 'user', entityId: id, userName: author, note: [password ? 'password reset' : '', active === false ? 'switched off' : active === true ? 'switched on' : '', centre ? centre.ledger_name : kind].filter(Boolean).join('; ') });
  return { ok: true };
}
