// Small rules behind logins: who may save which login, wrong-password counting, session length, file checks, plain errors, locked secrets.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'avatar-access-'));
process.env.AVATAR_DATA_ROOT = root;
process.env.AVATAR_SECRET_KEY = 'made-up-key-for-this-test';
// The first-run seed no longer ships admin / admin123; this test checks the
// "first password" flag, so it asks the seed for that known pair explicitly.
process.env.AVATAR_FIRST_ADMIN_USER = 'admin';
process.env.AVATAR_FIRST_ADMIN_PASSWORD = 'admin123';
const { userSaveRefusal, loginRefusal, realCompanies } = await import('./userSaveRules.mjs');
const RateLimit = await import('./rateLimit.mjs');
const Iam = await import('./iamStore.mjs');
const { openMetaDb } = await import('./metaDb.mjs');
const Uploads = await import('./uploads.mjs');
const Plain = await import('./plainErrors.mjs');
const Box = await import('./secretBox.mjs');
const { badField } = await import('./textFields.mjs');
const { statusFor } = await import('./systemStatusView.mjs');
const { weakPasswordError } = await import('./passwordRules.mjs');
const { csvCell } = await import('./csvCell.mjs');

let pass = 0; const fails = [];
const check = (name, ok, extra) => { if (ok) pass++; else { fails.push(name); console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 300)); } };

{ // who may save which login
  const admin = { id: 1, role: 'Admin', active: true }, clerk = { id: 2, role: 'Accountant', active: true, firmAccess: ['Mine'] };
  const rights = { Admin: { viewAllFirms: true }, Accountant: { viewAllFirms: true, manageUsers: true }, Dispatcher: {}, Salesman: {}, 'Company Salesman': {} };
  const ask = (by, target, body, users = [admin, clerk]) => userSaveRefusal({ by, target, body, users, permissionsOf: (r) => rights[r], viewsAll: (u) => u.role === 'Admin' })?.status || 0;
  check('the owner cannot switch off his own login', ask(admin, admin, { active: false }) === 400);
  check('the last Admin cannot be made something else by another login', ask({ id: 9, role: 'Admin' }, admin, { role: 'Dispatcher' }) === 400);
  check('with a second Admin he can', ask({ id: 9, role: 'Admin' }, admin, { role: 'Dispatcher', firmAccess: ['Mine'] }, [admin, { id: 9, role: 'Admin', active: true }]) === 0);
  check('a dispatcher without a company is refused', ask(admin, null, { role: 'Dispatcher', firmAccess: [] }) === 400);
  check('an accountant without a company is every company, and only the Admin gives that', ask(admin, null, { role: 'Accountant', firmAccess: [] }) === 0 && ask(clerk, null, { role: 'Accountant', firmAccess: [] }) === 403);
  check('only an Admin makes or changes an Admin', ask(clerk, null, { role: 'Admin' }) === 403 && ask(clerk, admin, { name: 'x' }) === 403);
  const rule = (body, more = {}) => userSaveRefusal({ by: admin, target: null, body, users: [admin, clerk], permissionsOf: (r) => rights[r], viewsAll: (u) => u.role === 'Admin', companies: ['Mine', 'शर्मा & Sons'], ...more })?.status || 0;
  check('a company that is not in the books is refused', rule({ role: 'Accountant', firmAccess: ['Nope Ltd'] }) === 400 && rule({ role: 'Accountant', firmAccess: ['शर्मा & Sons'] }) === 0);
  const centre = { id: 5, role: 'Dispatcher', active: true, firmAccess: [] };
  check('a service centre login is saved again without its phone apps', rule({ role: 'Dispatcher', firmAccess: [], name: 'x' }, { target: centre, serviceNow: 'SERVICE_CENTRE' }) === 0);
  check('but not when the service app is taken away', rule({ role: 'Dispatcher', firmAccess: [], phoneApps: { serviceRole: '' } }, { target: centre, serviceNow: 'SERVICE_CENTRE' }) === 400);
  check('an old company already on the login may stay', rule({ role: 'Accountant', firmAccess: ['Old Books'] }, { target: { ...clerk, firmAccess: ['Old Books'] } }) === 0);
  { // a manager with one company never touches a login that opens or does more
    const manager = { id: 20, role: 'Manager', firmAccess: ['Mine'] }, can = { ...rights, Manager: { manageUsers: true }, Accountant: { viewAllFirms: true } };
    const on = (target, by = manager) => loginRefusal({ by, target, permissionsOf: (r) => can[r], viewsAll: (u) => u.role === 'Admin' || (u.role === 'Accountant' && !u.firmAccess.length), opens: (u, f) => u.firmAccess.includes(f) })?.status || 0;
    check('his own salesman may be changed', on({ id: 21, role: 'Salesman', firmAccess: ['Mine'] }) === 0);
    check('a login with one more company may not', on({ id: 22, role: 'Salesman', firmAccess: ['Mine', 'शर्मा & Sons'] }) === 403);
    check('nor a login that opens every company', on({ id: 23, role: 'Accountant', firmAccess: [] }) === 403);
    check('nor the Admin', on(admin) === 403);
    check('the Admin changes anybody, and everybody his own login', on({ id: 22, role: 'Salesman', firmAccess: ['Theirs'] }, admin) === 0 && on(manager) === 0);
    check('a new password for a wider login is refused in the save itself', userSaveRefusal({ by: manager, target: { id: 22, role: 'Salesman', active: true, firmAccess: ['Theirs'] }, body: { password: 'New#Pass11' }, users: [admin], permissionsOf: (r) => can[r], viewsAll: (u) => u.role === 'Admin', opens: (u, f) => u.firmAccess.includes(f) })?.status === 403);
  }
  { // the company is saved the way the books write it
    const books = [{ key: 'शर्मा & Sons', name: 'शर्मा & Sons' }, { key: 'Quasar Traders', name: 'Quasar Traders' }];
    check('wrong letter case is put right', realCompanies(['quasar  traders', 'शर्मा & sons', 'Quasar Traders'], books).join() === 'Quasar Traders,शर्मा & Sons');
    check('an unknown company stays, to be refused', realCompanies(['Quasar'], books)[0] === 'Quasar');
  }
  check('nobody widens his own companies', ask(clerk, clerk, { firmAccess: ['Mine', 'Theirs'] }) === 403);
}
{ // wrong passwords
  const store = RateLimit.createStore();
  const tries = (name, ip = '198.51.100.7') => RateLimit.loginTries(store, { name, ip });
  for (let i = 0; i < 200; i++) tries(`person${i % 9}`).passed();
  check('200 good sign-ins from one office lock nobody', !tries('admin').wait());
  for (let i = 0; i < 60; i++) if (!tries('victim').wait()) tries('victim').failed();
  check('guessing one login is stopped', tries('victim').wait() > 0);
  check('and the rest of the office still signs in', !tries('admin').wait());
  for (let i = 0; i < 400; i++) { const t = tries('target', `203.0.113.${i % 250}`); if (!t.wait()) t.failed(); }
  const flood = RateLimit.createStore(), at = (name) => RateLimit.loginTries(flood, { name, ip: '198.51.100.9' });
  for (let i = 0; i < 120; i++) if (!at(`madeup${i}`).wait()) at(`madeup${i}`).failed();
  check('made-up names do not lock the owner out', !at('admin').wait());
  let guesses = 0; for (let i = 0; i < 50; i++) if (!at('admin').wait()) { at('admin').failed(); guesses++; }
  check('and from that address one name gets only a few guesses', guesses === 3, guesses);
  check('a new address for each try does not help', tries('target', '192.0.2.1').wait() > 0);
}
{ // sessions and security settings
  const made = Iam.createUser({ name: 'Test Person', username: 'test.person', password: 'Quiet#River81', role: 'Accountant', firmAccess: [], author: 'test' });
  for (const bad of [-5, 0, 99999999, 'abc', 1.5]) check(`session length ${bad} is refused`, Iam.saveSecuritySettings({ session_expiry_hours: bad }).status === 400);
  for (const bad of [-5, 6, 'abc', 200]) check(`password length ${bad} is refused`, Iam.saveSecuritySettings({ min_password_length: bad }).status === 400);
  const db = openMetaDb();
  db.prepare('UPDATE security_settings SET session_expiry_hours = -5, min_password_length = -1').run();
  const s = Iam.createSession(made.id, 'test.person', 'test');
  check('a wrong length already stored still lets people sign in', Date.parse(s.expiresAt) > Date.now() + 3600e3 && Iam.resolveSession(s.token)?.id === made.id, s.expiresAt);
  check('the token is not readable in the database', !JSON.stringify(db.prepare('SELECT * FROM session_logs').all()).includes(s.token));
  const stored = db.prepare("SELECT token FROM session_logs WHERE action = 'login' ORDER BY id DESC").get().token;
  check('and the stored text does not work as a token', !Iam.resolveSession(stored));
  check('the Admin role keeps every right', Iam.updateRolePermissions('Admin', { manageUsers: false }).ok === false);
  check('a right with a made-up name is refused', Iam.updateRolePermissions('Dispatcher', { everything: true }).ok === false);
  check('the first password is noticed, a changed one is not', Iam.usesFirstPassword(1) === true && Iam.updateUser(1, { password: 'Quiet#River82' }).ok && Iam.usesFirstPassword(1) === false);
  check('the length rule is used', /12 characters/.test(weakPasswordError('Quiet-771', { min: 12 })) && !weakPasswordError('Quiet#River81', { min: 12 }));
}
{ // files
  const pdf = Buffer.from('%PDF-1.4'), exe = Buffer.from('MZ\x90\x00'), jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
  check('files are known by their first bytes', Uploads.realKind(pdf) === 'pdf' && Uploads.realKind(jpg) === 'jpg' && !Uploads.realKind(exe));
  check('a notice takes a PDF, not a program or a page', !!Uploads.noticeFileType('offer.pdf', pdf) && !Uploads.noticeFileType('offer.pdf.exe', exe) && !Uploads.noticeFileType('offer.pdf', exe) && !Uploads.noticeFileType('x.html', Buffer.from('<html>')));
}
{ // answers
  check('a program error is not shown', Plain.isRaw(new TypeError("Cannot read properties of undefined (reading 'x')")) && Plain.isRaw('SQLITE_CONSTRAINT: x') && Plain.isRaw('Too few parameter values were provided'));
  check('a plain sentence stays', !Plain.isRaw('Pick a company first.') && !Plain.isRaw('Cannot read this photo. Take it again.'));
  check('codes: not found 404, plain refusal 400, program error 500', Plain.statusOf(new Error('Conversation not found')) === 404 && Plain.statusOf(new Error('Pick a shop first.')) === 400 && Plain.statusOf(new TypeError('x.map is not a function')) === 500);
  check('an object in a text field is refused', !!badField({ search: ['a'] }) && !!badField({ note: { a: 1 } }) && !!badField({ memberIds: 'x' }) && !badField({ note: 'x', memberIds: [1], from: '20261229' }));
  const full = { ok: true, checkedAt: 'now', bi: { running: true, port: 1 }, bridge: { running: false, version: '1' }, credentials: { accounts: ['admin'] }, syncDataDir: 'C:/x' };
  const seen = JSON.stringify(statusFor({ role: 'Salesman' }, full));
  check('only the owner sees folders, ports and account names', !/admin|C:\/x|port|version/.test(seen) && statusFor({ role: 'Admin' }, full) === full, seen);
  check('a formula in a CSV stays text, numbers stay numbers', csvCell('=1+1').includes("'=1+1") && csvCell(-5) === '-5' && csvCell('-5.20') === '-5.20');
}
{ // secrets
  const locked = Box.lock('made-up-secret');
  check('a saved secret is locked and opens again', Box.isLocked(locked) && !locked.includes('made-up-secret') && Box.unlock(locked) === 'made-up-secret');
}
console.log(`accessRules: ${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
