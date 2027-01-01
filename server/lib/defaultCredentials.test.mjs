import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { fileURLToPath } from 'node:url';
import { hashPassword, verifyPassword } from './iamStore.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : ' -> ' + JSON.stringify(detail)); }
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

console.log('\n--- 1. the sign-in page does not publish credentials ---');
{
  const loginPage = read('src/pages/LoginPage.tsx');
  check('no default password appears on the sign-in page', !/admin123/.test(loginPage));
  check('and no "default login is" hint either', !/Default admin login/i.test(loginPage), 'the hint text is still rendered');
}

console.log('\n--- 2. the warning never reaches an unauthenticated caller ---');
{
  const server = read('server/index.mjs');
  const route = server.slice(server.indexOf("'/api/system/health-overview'"), server.indexOf("'/api/system/health-overview'") + 200);
  check('the route carrying the warning requires a signed-in user', /requireAuth/.test(route), route.slice(0, 120));

  const store = read('server/lib/iamStore.mjs');
  const fn = store.slice(store.indexOf('export function listDefaultPasswordAccounts'));
  check('no password hash leaves the check', !/password_hash:/.test(fn) && !/return row/.test(fn));
  check('and no salt does either', !/password_salt:/.test(fn));
}

console.log('\n--- 3. what the check actually detects ---');
{
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT, name TEXT, role TEXT,
    active INTEGER, last_login_at TEXT, password_hash TEXT, password_salt TEXT, password_algo TEXT);`);
  const add = (username, password, { active = 1, role = 'Admin' } = {}) => {
    const { hash, salt } = hashPassword(password);
    db.prepare('INSERT INTO users (username, name, role, active, last_login_at, password_hash, password_salt, password_algo) VALUES (?,?,?,?,?,?,?,?)')
      .run(username, username, role, active, null, hash, salt, 'scrypt');
  };
  const stillDefault = (username, candidate) => {
    const row = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
    if (!row || !row.active) return false;
    return verifyPassword(candidate, row.password_hash, row.password_salt, row.password_algo);
  };

  add('admin', 'admin123');
  check('an account still on its seeded password is detected', stillDefault('admin', 'admin123'));

  add('changed', 'a-real-password-nobody-published');
  check('an account whose password was changed is not', stillDefault('changed', 'admin123') === false);

  add('retired', 'admin123', { active: 0 });
  check('a disabled account is not reported — it cannot sign in anyway', stillDefault('retired', 'admin123') === false);

  const fresh = hashPassword('something-the-owner-chose');
  db.prepare('UPDATE users SET password_hash = ?, password_salt = ? WHERE username = ?').run(fresh.hash, fresh.salt, 'admin');
  check('and once the password is changed the warning stops', stillDefault('admin', 'admin123') === false);

  db.close();
}

console.log('\n--- 4. the promise that was never kept ---');
{
  const index = read('server/index.mjs');
  check('the server answers nothing else until the first password is changed', /if \(!req\.user \|\| FIRST_PASSWORD_OPEN\.has\([^\n]*\|\| !mustChangePassword\(req\.user\)\) return next\(\)/.test(index));
  check('and there is a way to change it', /app\.post\('\/api\/auth\/change-password', requireAuth/.test(index));
}

console.log('\n--- 5. the first-run seed ships no published credential ---');
{
  // The first-run admin seed must not hardcode admin / admin123 (owner's
  // security pass, 1 Jan 2027): no 'admin123' literal, the default username is
  // not 'admin', and the password comes from AVATAR_FIRST_ADMIN_PASSWORD or a
  // random value printed once.
  const directory = read('server/lib/iamDirectory.mjs');
  const seed = directory.slice(directory.indexOf('if (adminSeeder)'), directory.indexOf('if (adminSeeder)') + 900);
  check('the seed no longer contains admin123', !/admin123/.test(seed), seed.slice(0, 160));
  check('the seed default username is not "admin"', !/\|\|\s*'admin'/.test(seed) && !/'', '', 'admin'/.test(seed));
  check('the seed password is from env or random, never a code literal', /AVATAR_FIRST_ADMIN_PASSWORD/.test(seed) && /randomBytes/.test(seed));
}

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log('FAILED:', fails.join(' | ')); process.exit(1); }
