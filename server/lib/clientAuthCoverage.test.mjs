import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
const SRC = join(ROOT, 'src');

const EXEMPT = new Map([
  ['src/services/avatarSyncBridge.ts', 'targets the Avatar Sync app, not /api'],
  ['src/data/repositories/nativeAuthRepo.ts', 'authenticates by session cookie + CSRF header, and is the file that establishes the session in the first place'],
  ['src/mobile/offline/db.ts', "sends Authorization: Bearer <the token the Outbox is locked with>, passed by hand so the key it gets is bound to that same token"],
]);

// Every fetch() in these files must be one of the calls written here, letter for letter, so a new one is looked at again.
const NO_SIGN_IN = new Map([
  ['src/app/cloudCapability.ts', { why: 'asks which server this is, before anybody signs in', calls: ["fetch('/api/native/health',"] }],
  ['src/components/books/BooksLoadingNote.tsx', { why: 'how far the books are loaded, no figures', calls: ["fetch('/api/books-status',"] }],
  ['src/pages/geo-distribution/districtShapes.ts', { why: 'the map shapes, a file of the site', calls: ["fetch('/geo/districts.json')"] }],
  ['src/pwa/register.ts', { why: 'the page itself, to see if a new version is out', calls: ["fetch('/index.html',"] }],
  ['src/service/replacementTagPdf.ts', { why: 'the logo picture', calls: ["fetch(app.logo || '/brand/avatar-logo.png')"] }],
]);
// These sign in with a key of their own, not the staff login.
const OWN_KEY = new Map([
  ['src/pages/orderLink/OrderLinkPage.tsx', { why: 'a shop opens its private order link', calls: ['fetch(path, {'], keep: ["'x-avatar-order-link': token"] }],
  ['src/pages/accountConfirmation/AccountConfirmationPortalPage.tsx', { why: 'a shop signs in with a code sent to its phone', keep: ["const BASE ='/api/public/account-confirmation';"],
    calls: ['fetch(`${BASE}${path}`, { method: \'POST\'', 'fetch(`${BASE}/invitation?token=', 'fetch(`${BASE}/privacy-notice`)', 'fetch(`${BASE}/phone/requests?phone='], bearer: 'sessionToken' }],
  ['src/replacement/api.ts', { why: 'the collector app has its own login', calls: [], bearer: 'token' }],
  ['src/service/api.ts', { why: 'the service app has its own login', calls: [], bearer: 'token' }],
  ['src/pages/CloudTeamPage.tsx', { why: 'online server only: the login is a cookie the browser sends by itself', calls: ['fetch(`/api/customer-operations/service-centres?firm=', 'fetch(`/api/native/mobile/service/legacy-users?firm='], keep: ['nativeAuthRepo'] }],
]);

let pass = 0; const fails = [];
function check(name, cond) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name); } }

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.(ts|tsx)$/.test(entry)) out.push(p);
  }
  return out;
}

console.log('\nEvery client fetch() carries the session token');
const offenders = [];
let scanned = 0;
for (const file of walk(SRC)) {
  const rel = relative(ROOT, file).split('\\').join('/');
  const src = readFileSync(file, 'utf8');
  if (!src.includes('fetch(')) continue;
  scanned++;
  if (EXEMPT.has(rel) || NO_SIGN_IN.has(rel) || OWN_KEY.has(rel)) continue;
  if (!src.includes('getToken')) offenders.push(rel);
}

check(`scanned a plausible number of fetch callers (found ${scanned})`, scanned >= 20);
check(
  offenders.length === 0
    ? 'no unauthenticated fetch callers'
    : `unauthenticated fetch callers: ${offenders.join(', ')}`,
  offenders.length === 0,
);

for (const [file, reason] of EXEMPT) {
  check(`exemption documented: ${file}`, typeof reason === 'string' && reason.length > 10);
}
check('exemption list stays small', EXEMPT.size <= 3);

const EXEMPT_MUST_CONTAIN = new Map([
  ['src/data/repositories/nativeAuthRepo.ts', ["credentials: 'same-origin'", 'x-avatar-csrf']],
  ['src/mobile/offline/db.ts', ["fetch('/api/auth/offline-key', { headers: { Authorization: `Bearer ${token}` } })"]],
]);
for (const [file, needles] of EXEMPT_MUST_CONTAIN) {
  let src = '';
  try { src = readFileSync(join(ROOT, file), 'utf8'); } catch {  }
  const missing = needles.filter((needle) => !src.includes(needle));
  check(
    missing.length === 0
      ? `exempt file still carries its stated credential: ${file}`
      : `exempt file lost its stated credential (${missing.join(', ')}): ${file}`,
    src.length > 0 && missing.length === 0,
  );
}

console.log('\nThe files that sign in another way, or not at all, make only the calls written down');
for (const [file, rule] of [...NO_SIGN_IN, ...OWN_KEY]) {
  const src = readFileSync(join(ROOT, file), 'utf8');
  const calls = [...src.matchAll(/\bfetch\(/g)].map((m) => src.slice(m.index, m.index + 420));
  // The end of a call is the next statement; a key sent by that one does not count for this one.
  const own = (c) => c.slice(0, (c.slice(6).search(/\bfetch\(|\n\s*\}\);|;\n/) + 1 || c.length) + 5);
  const withKey = (c) => !!rule.bearer && new RegExp(`Authorization: \`Bearer \\$\\{${rule.bearer}\\}\``).test(own(c));
  const odd = calls.filter((c) => !rule.calls.some((k) => c.startsWith(k)) && !withKey(c));
  check(`${file}: ${rule.why}${odd.length ? ` -> not written down: ${odd.map((c) => c.slice(0, 70)).join(' | ')}` : ''}`, calls.length > 0 && odd.length === 0);
  check(`${file}: every call written down is still there`, [...rule.calls, ...(rule.keep || [])].every((k) => src.includes(k)));
}
const server = readFileSync(join(ROOT, 'server/index.mjs'), 'utf8');
check('the server really lets anybody ask how far the books are loaded', /app\.get\('\/api\/books-status', \(req, res\) =>/.test(server));
check('the online team page opens on the online server only', /isCloudNativeCached\(\) \? <CloudTeamPage \/> :/.test(readFileSync(join(SRC, 'app/DesktopApp.tsx'), 'utf8')) && !walk(SRC).some((f) => !/DesktopApp\.tsx$/.test(f) && /<CloudTeamPage/.test(readFileSync(f, 'utf8'))));

console.log(`\nclientAuthCoverage: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.log('  FAILED:', f); process.exit(1); }
