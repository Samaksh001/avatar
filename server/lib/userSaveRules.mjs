// Who may save which login. Checked on the server for every new or changed login.
const no = (status, error) => ({ status, error });
// Rights a person can hand out only when he holds them himself.
const STRONG = ['viewAllFirms', 'manageUsers', 'changeSettings', 'approveOrders', 'exportToTally', 'manageCreditControl', 'viewAuditLogs', 'approveAdvertisement', 'createSchemes'];

const has = (v) => v !== undefined && v !== null;
const tidy = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
/**
 * Name, username, mobile and email as they will be saved. old = the login now, or null for a new one.
 * An old mobile or email is checked only when it is changed, so older logins can still be edited.
 */
export function personFields({ name, username, mobile, email }, old = null) {
  const out = {};
  if (!old || has(name)) {
    out.name = tidy(name);
    if (!out.name) return { error: 'Write the person\'s name.' };
    if (out.name.length > 80) return { error: 'The name can be at most 80 letters.' };
  }
  if (!old) {
    out.username = tidy(username);
    if (!out.username) return { error: 'Write a username.' };
    if (out.username.length > 40) return { error: 'The username can be at most 40 letters.' };
  } else if (has(username) && tidy(username) !== String(old.username)) return { error: 'The username cannot be changed. Make a new login instead.' };
  if (!old || has(mobile)) {
    out.mobile = tidy(mobile);
    const digits = out.mobile.replace(/[\s()+-]/g, '').replace(/^(?:91|0)(?=\d{10}$)/, '');
    if (out.mobile && out.mobile !== tidy(old?.mobile) && !/^[6-9]\d{9}$/.test(digits)) return { error: 'The mobile must be a 10 digit number.' };
  }
  if (!old || has(email)) {
    out.email = tidy(email);
    if (out.email && out.email !== tidy(old?.email) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.email)) return { error: 'This email is not complete. Check it.' };
  }
  return { fields: out };
}

const plain = (v) => String(v ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
/** Company names as Tally has them, so "alpha electricals" is saved as "Alpha Electricals". An unknown name stays as it is and is refused later. */
export function realCompanies(names, companies = []) {
  return [...new Set(names.map((n) => {
    if (typeof n !== 'string') return n;
    const hit = companies.find((c) => c.key === n || c.name === n) || companies.find((c) => plain(c.name) === plain(n) || plain(c.key) === plain(n));
    return !hit ? n : hit.name === n ? n : hit.key;
  }))];
}

/** Nobody changes a login that can do or open more than his own: with a new password he could sign in as that person. */
export function loginRefusal({ by, target, permissionsOf = () => ({}), viewsAll = () => false, opens = () => true }) {
  if (!target || by?.role === 'Admin' || Number(target.id) === Number(by?.id)) return null;
  if (target.role === 'Admin') return no(403, 'Only an Admin can change an Admin login.');
  const own = permissionsOf(by?.role) || {}, theirs = permissionsOf(target.role) || {};
  if (STRONG.some((k) => theirs[k] && !own[k] && (k !== 'viewAllFirms' || viewsAll(target)))) return no(403, 'This login can do more than yours. Ask an Admin.');
  if (!viewsAll(by) && (viewsAll(target) || (target.firmAccess || []).some((f) => f && f !== '__combined__' && !opens(by, f)))) return no(403, 'This login opens a company that yours does not. Ask an Admin.');
  return null;
}

/** by: the person saving; target: the login as it is now (null for a new one); permissionsOf(role); viewsAll(user);
 * companies: the keys of the books, when known; serviceNow: the Service app role saved for this login. */
export function userSaveRefusal({ by, target = null, body = {}, users = [], permissionsOf = () => ({}), viewsAll = () => false, companies = null, serviceNow = null, opens = () => true }) {
  const role = body.role ?? target?.role;
  const admin = by?.role === 'Admin';
  const self = !!target && Number(target.id) === Number(by?.id);
  const off = body.active === false || body.active === 0;
  const roleChanged = !!target && body.role != null && body.role !== target.role;
  if (!admin && (target?.role === 'Admin' || role === 'Admin')) return no(403, target ? 'Only an Admin can change an Admin login.' : 'Only an Admin can create an Admin login.');
  if (self && off) return no(400, 'You cannot switch off your own login.');
  if (self && roleChanged) return no(400, 'You cannot change your own role. Ask another Admin.');
  if (target?.role === 'Admin' && target.active && (off || roleChanged) && !users.some((u) => u.role === 'Admin' && u.active && Number(u.id) !== Number(target.id))) {
    return no(400, 'This is the last Admin login. Make another Admin first.');
  }
  const above = loginRefusal({ by, target, permissionsOf, viewsAll, opens });
  if (above) return above;
  const rights = permissionsOf(role) || {};
  if (!admin) {
    const own = permissionsOf(by?.role) || {};
    if ((!target || roleChanged) && STRONG.some((k) => rights[k] && !own[k])) return no(403, 'This role can do more than your own login. Ask an Admin.');
    if (self && body.firmAccess !== undefined && [...body.firmAccess].sort().join('|') !== [...(target.firmAccess || [])].sort().join('|')) return no(403, 'You cannot change the companies of your own login.');
  }
  if (body.firmAccess !== undefined && (!Array.isArray(body.firmAccess) || body.firmAccess.some((f) => f && typeof f !== 'string'))) return no(400, 'Pick the companies from the list.');
  const firms = (body.firmAccess !== undefined ? body.firmAccess : target?.firmAccess || []).filter((f) => f && f !== '__combined__');
  const known = companies?.length ? new Set([...companies, ...(target?.firmAccess || [])]) : null;
  const strange = body.firmAccess !== undefined && known ? firms.find((f) => !known.has(f)) : null;
  if (strange) return no(400, `There is no company "${String(strange).slice(0, 80)}". Pick it from the list.`);
  if (!admin && !viewsAll(by) && body.firmAccess !== undefined && firms.some((f) => !opens(by, f))) return no(403, 'You can give only the companies your own login opens.');
  // The form leaves the phone apps out when they did not change: then the saved role counts.
  const serviceRole = body.phoneApps ? body.phoneApps.serviceRole : serviceNow;
  const touched = !target || body.firmAccess !== undefined || roleChanged;
  const noneIsFine = role === 'Admin' || role === 'Company Salesman' || rights.viewAllFirms || (role === 'Dispatcher' && !!serviceRole) || off;
  if (touched && !firms.length) {
    if (!noneIsFine) return no(400, 'Tick at least one company for this login.');
    if (!admin && !viewsAll(by) && rights.viewAllFirms) return no(403, 'You can give only the companies your own login opens. Tick them.');
  }
  return null;
}
