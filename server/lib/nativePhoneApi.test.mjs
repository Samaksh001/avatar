import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const REPO = path.resolve(import.meta.dirname, '..', '..');
const TEST_ROOT = path.resolve(process.env.AVATAR_PHONE_API_TEST_ROOT || process.env.AVATAR_TEST_DATA_ROOT || path.join(REPO, 'test-data-roots', 'phone-api-tests'));
const ALLOWED_PARENT = path.join(REPO, 'test-data-roots') + path.sep;
if (!TEST_ROOT.toLowerCase().startsWith(ALLOWED_PARENT.toLowerCase()) || TEST_ROOT.toLowerCase() === path.join(REPO, 'data').toLowerCase()) {
  throw new Error(`REFUSING TO RUN: test data root ${TEST_ROOT} is not inside ${ALLOWED_PARENT}`);
}
fs.mkdirSync(TEST_ROOT, { recursive: true });
process.env.AVATAR_DATA_ROOT = TEST_ROOT;
process.env.AVATAR_TEST_DATA_ROOT = TEST_ROOT;
process.env.NODE_ENV = 'test';

const { default: express } = await import('express');
await import('./metaDb.mjs');
const Iam = await import('./iamStore.mjs');
const Api = await import('./nativePhoneApi.mjs');
const Tokens = await import('./nativePhoneTokens.mjs');
const Policy = await import('./apiPolicy.mjs');
const CustomerOps = await import('./customerOperationsStore.mjs');
const { canViewFirm: Perm_canViewFirm } = await import('./permissions.mjs');

const RUN = crypto.randomBytes(3).toString('hex');
const ALPHA = 'Alpha Electricals Testing'; // the company a person may open
const SERVICE = '__service__'; // the neutral key the shared service book is stored under
const BETA = 'Beta Pipes Testing';
const secret = () => `pw-${crypto.randomBytes(9).toString('hex')}`;
let clock = Date.now();
const now = () => clock;
const advance = (seconds) => { clock += seconds * 1000; };
const sha256 = (text) => crypto.createHash('sha256').update(text, 'utf8').digest('hex');

let server; let base; let db; let api; let apiApp; let createdMap = false;
const made = []; 
const users = {}; 

function makeUser(key, { role = 'Salesman', firms = [ALPHA], active = true, profile = null, name } = {}) {
  const username = `pt${RUN}_${key}`;
  const password = secret();
  const result = Iam.createUser({ name: name || `PT ${key} ${RUN}`, email: '', mobile: '9000000000', username, password, role, active, firmAccess: firms, author: 'phone-api-test' });
  assert.ok(result.ok, `createUser ${key}: ${result.error}`);
  made.push(result.id);
  if (profile) Api.setPhoneProfile(db, result.id, profile);
  users[key] = { key, id: result.id, username, password, name: name || `PT ${key} ${RUN}` };
  return users[key];
}

async function call(method, route, { body, token, headers = {}, raw } = {}) {
  const init = { method, headers: { ...headers } };
  if (token) init.headers.authorization = `Bearer ${token}`;
  if (body !== undefined) { init.headers['content-type'] = 'application/json'; init.body = raw ?? JSON.stringify(body); }
  const response = await fetch(`${base}${route}`, init);
  const text = await response.text();
  let json = null; try { json = JSON.parse(text); } catch {  }
  return { status: response.status, json, text, headers: response.headers };
}
const login = (user, extra = {}) => call('POST', '/api/native/auth/login', { body: { username: user.username, password: user.password, mfaCode: '', client: 'replacement-android', firm: 'alphademo2', ...extra } });
async function signIn(user, extra) {
  const r = await login(user, extra);
  assert.equal(r.status, 200, `sign in ${user.key}: ${r.text}`);
  return { ...r.json, user: r.json.user };
}

function startApp(deps = {}) {
  const app = express();
  app.use(express.json({ limit: '20mb' }));
  const instance = Api.mountNativePhoneApi(app, {
    now, getSettings: () => ({}),
    loginLimits: { login: { windowMs: 15 * 60_000, max: 1000 }, loginIp: { windowMs: 15 * 60_000, max: 5000 } },
    ...deps,
  });
  return { app, instance, listen: () => new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); }) };
}

before(async () => {
  db = Iam.db();
  const started = startApp();
  apiApp = started.app; api = started.instance;
  server = await started.listen();
  base = `http://127.0.0.1:${server.address().port}`;

  makeUser('admin', { role: 'Admin', firms: [] });
  makeUser('admin2', { role: 'Admin', firms: [] });
  makeUser('pickup', { profile: { replacementRole: 'PICKUP', replacementCompany: 'alphademo2', nativeRole: 'member' } });
  makeUser('beta', { profile: { replacementRole: 'PICKUP', replacementCompany: 'betademo2', nativeRole: 'member' } });
  makeUser('viewer', { profile: { replacementRole: 'VIEWER', nativeRole: 'viewer' } });
  makeUser('svc', { profile: { serviceRole: 'REGISTRAR', nativeRole: 'member' } });
  makeUser('plain', { firms: [ALPHA] });                        
  makeUser('nofirm', { firms: [] });                            
  makeUser('inactive', { active: false, profile: { replacementRole: 'PICKUP', nativeRole: 'member' } });
  makeUser('betaonly', { firms: [BETA], profile: { replacementRole: 'OFFICE', nativeRole: 'member' } });

  const cloudPassword = secret();
  const salt = crypto.randomBytes(8).toString('hex');
  const hash = crypto.pbkdf2Sync(cloudPassword, salt, 100_000, 32, 'sha256').toString('hex');
  const cloudId = crypto.randomUUID();
  const ts = new Date().toISOString();
  const inserted = db.prepare(`INSERT INTO users (name,email,mobile,username,password_hash,password_salt,role,active,created_at,updated_at,password_algo,cloud_user_id)
    VALUES (?,?,?,?,?,?,?,1,?,?,'pbkdf2',?)`).run(`PT cloud ${RUN}`, '', '', `pt${RUN}_cloud`, hash, salt, 'Salesman', ts, ts, cloudId);
  made.push(Number(inserted.lastInsertRowid));
  Iam.setFirmAccess(Number(inserted.lastInsertRowid), [ALPHA]);
  Api.setPhoneProfile(db, Number(inserted.lastInsertRowid), { replacementRole: 'OFFICE', replacementCompany: 'alphademo2', nativeRole: 'member' });
  users.cloud = { key: 'cloud', id: Number(inserted.lastInsertRowid), username: `pt${RUN}_cloud`, password: cloudPassword, cloudId };

  createdMap = !db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'cloud_user_map'").get();
  db.exec(`CREATE TABLE IF NOT EXISTS cloud_user_map (cloud_user_id TEXT PRIMARY KEY, office_user_id INTEGER NOT NULL, legacy_user_id TEXT, cloud_company_id TEXT,
    native_role TEXT, replacement_role TEXT, replacement_company TEXT, service_role TEXT, service_centre_id TEXT, is_primary INTEGER NOT NULL DEFAULT 0, review_row INTEGER, imported_at TEXT NOT NULL)`);
  const mapped = makeUser('mapped');
  const primaryUuid = crypto.randomUUID(); const secondaryUuid = crypto.randomUUID();
  db.prepare('UPDATE users SET cloud_user_id = ? WHERE id = ?').run(primaryUuid, mapped.id);
  const mapRow = db.prepare('INSERT INTO cloud_user_map (cloud_user_id, office_user_id, cloud_company_id, native_role, replacement_role, replacement_company, service_role, service_centre_id, is_primary, imported_at) VALUES (?,?,?,?,?,?,?,?,?,?)');
  mapRow.run(secondaryUuid, mapped.id, 'alphademo2', 'viewer', null, null, null, null, 0, ts);
  mapRow.run(primaryUuid, mapped.id, 'alphademo2', 'member', 'PICKUP', 'alphademo2', null, null, 1, ts);
  Object.assign(mapped, { primaryUuid, secondaryUuid });
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  const ids = made.join(',');
  if (ids) db.exec(`DELETE FROM cloud_user_map WHERE office_user_id IN (${ids})`);
  if (createdMap) db.exec('DROP TABLE IF EXISTS cloud_user_map');
  if (ids) {
    const phoneIds = db.prepare(`SELECT id, cloud_user_id FROM users WHERE id IN (${ids})`).all().flatMap((r) => [`office-${r.id}`, r.cloud_user_id].filter(Boolean));
    for (const pid of phoneIds) Tokens.endAllSessionsForUser(db, pid);
    db.exec(`DELETE FROM native_phone_user_profiles WHERE user_id IN (${ids}); DELETE FROM user_firm_access WHERE user_id IN (${ids}); DELETE FROM users WHERE id IN (${ids});`);
  }
  const strays = db.prepare("SELECT id FROM users WHERE username LIKE ?").all(`pt${RUN}_%`).map((r) => r.id);
  for (const id of strays) db.exec(`DELETE FROM native_phone_user_profiles WHERE user_id=${id}; DELETE FROM user_firm_access WHERE user_id=${id}; DELETE FROM users WHERE id=${id};`);
  const orphan = (table) => db.exec(`DELETE FROM ${table} WHERE (user_id LIKE 'office-%' AND CAST(substr(user_id, 8) AS INTEGER) NOT IN (SELECT id FROM users))
    OR (user_id NOT LIKE 'office-%' AND user_id NOT IN (SELECT cloud_user_id FROM users WHERE cloud_user_id IS NOT NULL))`);
  orphan('native_phone_sessions'); orphan('native_phone_refresh_tokens');
});

test('safety: the data root is the isolated test copy, never the live data', () => {
  assert.ok(TEST_ROOT.toLowerCase().includes('test-data-roots'));
  assert.notEqual(TEST_ROOT.toLowerCase(), path.join(REPO, 'data').toLowerCase());
  assert.ok(fs.existsSync(path.join(TEST_ROOT, 'avatar_meta.db')));
});

test('schema: ensureSchema is idempotent and creates what the contract asks for', () => {
  Api.ensureSchema(db); Api.ensureSchema(db);
  const columns = (table) => db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  assert.ok(columns('users').includes('cloud_user_id'));
  assert.deepEqual(columns('native_mobile_sync_ledger'), ['company_id', 'idempotency_key', 'entity_type', 'canonical_ref', 'last_applied_updated_at', 'created_at']);
  assert.deepEqual(columns('native_phone_refresh_tokens'), ['token_hash', 'user_id', 'company_id', 'session_hash', 'created_at', 'expires_at']);
  assert.deepEqual(columns('native_phone_sessions'), ['session_hash', 'user_id', 'company_id', 'client', 'created_at', 'expires_at', 'last_seen_at', 'user_agent', 'ip_hash']);
  assert.ok(columns('native_phone_user_profiles').includes('replacement_role'));
  assert.equal(db.prepare('PRAGMA table_info(users)').all().filter((c) => c.name === 'cloud_user_id').length, 1);
  const dup = db.prepare("INSERT INTO users (name,username,password_hash,password_salt,role,active,created_at,updated_at,cloud_user_id) VALUES ('d',?, 'h','s','Salesman',1,'x','x',?)");
  const unique = `u-${RUN}`;
  dup.run(`pt${RUN}_dup1`, unique);
  try { assert.throws(() => dup.run(`pt${RUN}_dup2`, unique), /UNIQUE/); } finally { db.prepare('DELETE FROM users WHERE username LIKE ?').run(`pt${RUN}_dup%`); }
});

test('firm table: default content, override, resolution, echo-friendly helpers', () => {
  assert.deepEqual({ ...Api.DEFAULT_FIRM_MAP }, {
    alphademo2: SERVICE,
    betademo2: 'Beta Pipes Testing',
    'beta-pipes': 'Beta Pipes',
    'alpha-electricals-from-15-sep': 'Alpha Electricals From 15-Sep',
    'alpha-electricals-15': 'Alpha Electricals 15',
  });
  const map = Api.effectiveFirmMap({ nativePhoneFirmMap: { alphademo2: 'Alpha Elsewhere', extra: 'Extra Firm', betademo2: null } });
  assert.equal(map.alphademo2, 'Alpha Elsewhere');
  assert.equal(map.extra, 'Extra Firm');
  assert.equal('betademo2' in map, false);
  assert.equal(Api.effectiveFirmMap({}).alphademo2, SERVICE);
  assert.deepEqual(Api.resolveAppFirm(Api.DEFAULT_FIRM_MAP, 'alphademo2'), { appFirm: 'alphademo2', officeFirm: SERVICE });
  assert.equal(Api.resolveAppFirm(Api.DEFAULT_FIRM_MAP, 'AlphaDemo2').officeFirm, SERVICE);
  assert.equal(Api.resolveAppFirm(Api.DEFAULT_FIRM_MAP, BETA).officeFirm, BETA);
  for (const bad of ['', '  ', '__combined__', 'nope', undefined, null, 5, '__proto__']) assert.equal(Api.resolveAppFirm(Api.DEFAULT_FIRM_MAP, bad), null);
  assert.equal(Api.officeFirmFor('betademo2'), BETA);
  assert.equal(api.officeFirmFor('alphademo2'), SERVICE);
});

test('route policy: nothing native is public today; adding PUBLIC_NATIVE_PATHS opens exactly four paths', () => {
  assert.deepEqual([...Api.PUBLIC_NATIVE_PATHS].sort(), ['/native/auth/login', '/native/auth/logout', '/native/auth/refresh', '/native/health']);
  for (const p of Api.PUBLIC_NATIVE_PATHS) assert.equal(Policy.isPublicApiPath(p), false, p);
  const allowlist = [...Policy.PUBLIC_API, ...Api.PUBLIC_NATIVE_PATHS];
  const isPublic = (path) => { const p = Policy.normalizeApiPath(path); return allowlist.some((a) => p === a || p.startsWith(a + '/')); };
  for (const p of Api.PUBLIC_NATIVE_PATHS) assert.equal(isPublic(p), true, p);
  for (const p of ['/native/mobile/sync/batch', '/native/mobile/replacement/bundles', '/native/iam/users', '/native/healthx', '/native', '/native/auth/users']) assert.equal(isPublic(p), false, p);
  assert.deepEqual([...Api.SELF_AUTHENTICATED_NATIVE_PATHS], ['/native/mobile', '/native/iam']);
});

test('health: 200, ok:true, service is not the cloud value, no auth needed', async () => {
  const r = await call('GET', '/api/native/health');
  assert.equal(r.status, 200);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.service, 'avatar-office-native');
  assert.notEqual(r.json.service, 'avatar-cloud-native');
  assert.equal(r.json.ts, clock);
  assert.equal(r.headers.get('cache-control'), 'no-store');
});

test('login: success shape for the Replacement app (firm echo, mfaComplete, tokens, expiry)', async () => {
  const u = users.pickup;
  const r = await login(u, { mfaCode: '123456' }); 
  assert.equal(r.status, 200, r.text);
  const b = r.json;
  assert.equal(b.mfaComplete, true);
  assert.equal(b.firm, 'alphademo2');
  assert.deepEqual(Object.keys(b).sort(), ['accessToken', 'expiresAt', 'firm', 'mfaComplete', 'permissions', 'refreshToken', 'user']);
  for (const t of [b.accessToken, b.refreshToken]) { assert.equal(t.length, 43); assert.match(t, /^[A-Za-z0-9_-]{43}$/); assert.equal(Buffer.from(t, 'base64url').length, 32); }
  assert.notEqual(b.accessToken, b.refreshToken);
  assert.equal(b.expiresAt, (Math.floor(clock / 1000) + 12 * 3600) * 1000);
  assert.deepEqual(b.user, { id: `office-${u.id}`, username: u.username, name: u.name, role: 'PICKUP' });
  assert.deepEqual(b.permissions, ['create_tickets', 'update_tickets']);
  assert.ok(!/password|hash|salt/i.test(r.text));
});

test('login: the Service app (no firm sent) gets the default firm and the native role', async () => {
  const r = await call('POST', '/api/native/auth/login', { body: { username: users.pickup.username, password: users.pickup.password, mfaCode: '', client: 'service-android' } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.firm, 'alphademo2');
  assert.equal(r.json.mfaComplete, true);
  assert.equal(r.json.user.role, 'member');
  const admin = await call('POST', '/api/native/auth/login', { body: { username: users.admin.username, password: users.admin.password, client: 'service-android' } });
  assert.equal(admin.json.user.role, 'admin');
  assert.ok(admin.json.permissions.includes('manage_users'));
  const beta = await call('POST', '/api/native/auth/login', { body: { username: users.betaonly.username, password: users.betaonly.password, client: 'service-android' } });
  assert.equal(beta.status, 200, beta.text);
  assert.equal(beta.json.firm, 'betademo2');
});

test('login: roles map to what the Replacement app reads', async () => {
  assert.equal((await login(users.admin)).json.user.role, 'ADMIN');
  assert.equal((await login(users.viewer)).json.user.role, 'VIEWER');
  assert.equal((await login(users.plain)).json.user.role, 'VIEWER'); 
  assert.equal((await login(users.betaonly, { firm: 'betademo2' })).json.user.role, 'OFFICE');
});

test('login: the firm string is echoed exactly as the app sent it', async () => {
  for (const firm of ['alphademo2', 'ALPHADEMO2', ' alphademo2 ', 'Alpha Electricals Testing']) {
    const r = await login(users.pickup, { firm });
    assert.equal(r.status, 200, `${JSON.stringify(firm)}: ${r.text}`);
    assert.equal(r.json.firm, firm);
  }
  const other = await login(users.pickup, { firm: 'betademo2' });
  assert.equal(other.status, 401);
  assert.equal((await login(users.beta)).status, 200);
});

test('login: PBKDF2 (cloud-imported) account signs in and gets its cloud UUID as user.id', async () => {
  const r = await login(users.cloud);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.user.id, users.cloud.cloudId);
  assert.equal(r.json.user.role, 'OFFICE');
});

test('login: failures -- wrong password, unknown, inactive, no firm access, unknown firm, bad id', async () => {
  const wrong = await login(users.pickup, { password: 'definitely-wrong' });
  assert.equal(wrong.status, 401);
  assert.deepEqual(wrong.json, { ok: false, error: 'Invalid username or password' });
  assert.equal((await login({ username: `pt${RUN}_nobody`, password: 'x' })).status, 401);
  const inactive = await login(users.inactive); 
  assert.equal(inactive.status, 401);
  assert.equal(inactive.json.error, 'Invalid username or password');
  assert.equal((await login(users.nofirm)).status, 401);
  assert.equal((await login(users.pickup, { firm: 'no-such-firm' })).status, 401);
  assert.equal((await login(users.pickup, { firm: '__combined__' })).status, 401);
  const noId = await call('POST', '/api/native/auth/login', { body: { username: '   ', password: 'x' } });
  assert.equal(noId.status, 400);
  assert.equal(noId.json.error, 'Enter an email address or a username (letters, numbers, dots)');
  assert.equal((await call('POST', '/api/native/auth/login', { body: {} })).status, 400);
  const notJson = await call('POST', '/api/native/auth/login', { body: 1, raw: '{not json' });
  assert.equal(notJson.status, 400);
  assert.equal(notJson.json.ok, false);
});

test('login: id is case-insensitive and may be sent as "email"; password is case-sensitive', async () => {
  assert.equal((await login(users.pickup, { username: users.pickup.username.toUpperCase() })).status, 200);
  const viaEmail = await call('POST', '/api/native/auth/login', { body: { email: users.pickup.username, password: users.pickup.password, client: 'replacement-android', firm: 'alphademo2' } });
  assert.equal(viaEmail.status, 200);
  assert.equal((await login(users.pickup, { password: users.pickup.password.toUpperCase() })).status, 401);
});

test('tokens: only SHA-256 hashes are stored', async () => {
  const s = await signIn(users.pickup);
  const sessions = db.prepare('SELECT * FROM native_phone_sessions WHERE session_hash = ?').all(sha256(s.accessToken));
  const refresh = db.prepare('SELECT * FROM native_phone_refresh_tokens WHERE token_hash = ?').all(sha256(s.refreshToken));
  assert.equal(sessions.length, 1);
  assert.equal(refresh.length, 1);
  assert.equal(refresh[0].session_hash, sessions[0].session_hash);
  assert.equal(sessions[0].user_id, `office-${users.pickup.id}`);
  assert.equal(sessions[0].company_id, 'alphademo2');
  assert.equal(refresh[0].expires_at - Math.floor(clock / 1000), 30 * 24 * 3600);
  assert.equal(sessions[0].expires_at - Math.floor(clock / 1000), 12 * 3600);
  assert.equal(db.prepare('SELECT count(*) n FROM native_phone_sessions WHERE session_hash = ?').get(s.accessToken).n, 0);
  assert.equal(db.prepare('SELECT count(*) n FROM native_phone_refresh_tokens WHERE token_hash = ?').get(s.refreshToken).n, 0);
  const dump = JSON.stringify(db.prepare('SELECT * FROM native_phone_sessions').all()) + JSON.stringify(db.prepare('SELECT * FROM native_phone_refresh_tokens').all());
  assert.ok(!dump.includes(s.accessToken) && !dump.includes(s.refreshToken));
});

test('refresh: rotates both tokens; the old refresh token and the old access token are dead', async () => {
  const first = await signIn(users.pickup);
  advance(60);
  const r = await call('POST', '/api/native/auth/refresh', { body: { refreshToken: first.refreshToken, firm: 'alphademo2' } });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(Object.keys(r.json).sort(), ['accessToken', 'expiresAt', 'firm', 'mfaComplete', 'refreshToken']);
  assert.equal(r.json.mfaComplete, true);
  assert.equal(r.json.firm, 'alphademo2');
  assert.notEqual(r.json.accessToken, first.accessToken);
  assert.notEqual(r.json.refreshToken, first.refreshToken);
  assert.equal(r.json.expiresAt, (Math.floor(clock / 1000) + 12 * 3600) * 1000);
  const replay = await call('POST', '/api/native/auth/refresh', { body: { refreshToken: first.refreshToken, firm: 'alphademo2' } });
  assert.equal(replay.status, 401);
  assert.equal(replay.json.error, 'Refresh token is invalid or expired');
  assert.equal((await call('GET', '/api/native/mobile/replacement/bundles?firm=alphademo2', { token: first.accessToken })).status, 401);
  assert.equal((await call('GET', '/api/native/mobile/replacement/bundles?firm=alphademo2', { token: r.json.accessToken })).status, 200);
  const again = await call('POST', '/api/native/auth/refresh', { body: { refreshToken: r.json.refreshToken, firm: 'alphademo2' } });
  assert.equal(again.status, 200);
  assert.equal(db.prepare('SELECT count(*) n FROM native_phone_refresh_tokens WHERE user_id = ?').get(`office-${users.pickup.id}`).n >= 1, true);
});

test('refresh: wrong firm, missing fields, inactive account, expiry', async () => {
  const s = await signIn(users.pickup);
  assert.equal((await call('POST', '/api/native/auth/refresh', { body: { firm: 'alphademo2' } })).status, 400);
  const noRefresh = await call('POST', '/api/native/auth/refresh', { body: { firm: 'alphademo2' } });
  assert.equal(noRefresh.json.error, 'refreshToken is required');
  assert.equal((await call('POST', '/api/native/auth/refresh', { body: { refreshToken: s.refreshToken } })).status, 400);
  assert.equal((await call('POST', '/api/native/auth/refresh', { body: { refreshToken: s.refreshToken, firm: 'betademo2' } })).status, 401);
  assert.equal((await call('POST', '/api/native/auth/refresh', { body: { refreshToken: s.refreshToken, firm: 'alphademo2' } })).status, 401);
  assert.equal((await call('POST', '/api/native/auth/refresh', { body: { refreshToken: 'x'.repeat(43), firm: 'alphademo2' } })).status, 401);

  const t = await signIn(users.beta);
  db.prepare('UPDATE users SET active = 0 WHERE id = ?').run(users.beta.id);
  try {
    assert.equal((await call('POST', '/api/native/auth/refresh', { body: { refreshToken: t.refreshToken, firm: 'alphademo2' } })).status, 401);
    assert.equal((await call('GET', '/api/native/mobile/replacement/bundles?firm=alphademo2', { token: t.accessToken })).status, 401);
  } finally { db.prepare('UPDATE users SET active = 1 WHERE id = ?').run(users.beta.id); }

  const e = await signIn(users.pickup);
  advance(30 * 24 * 3600 - 5);
  const ok = await call('POST', '/api/native/auth/refresh', { body: { refreshToken: e.refreshToken, firm: 'alphademo2' } });
  assert.equal(ok.status, 200);
  advance(30 * 24 * 3600 + 5);
  assert.equal((await call('POST', '/api/native/auth/refresh', { body: { refreshToken: ok.json.refreshToken, firm: 'alphademo2' } })).status, 401);
});

test('access token expiry: 12 h on the injected clock, a short TTL option, and refresh recovers', async () => {
  const s = await signIn(users.pickup);
  const probe = (token) => call('GET', '/api/native/mobile/replacement/bundles?firm=alphademo2', { token });
  advance(12 * 3600 - 2);
  assert.equal((await probe(s.accessToken)).status, 200);
  advance(3);
  const expired = await probe(s.accessToken);
  assert.equal(expired.status, 401);
  assert.equal(expired.json.error, 'Authentication required');
  assert.equal(db.prepare('SELECT count(*) n FROM native_phone_sessions WHERE session_hash = ?').get(sha256(s.accessToken)).n, 0);
  const renewed = await call('POST', '/api/native/auth/refresh', { body: { refreshToken: s.refreshToken, firm: 'alphademo2' } });
  assert.equal(renewed.status, 200);
  assert.equal((await probe(renewed.json.accessToken)).status, 200);

  const short = startApp({ accessTtlSeconds: 5, refreshTtlSeconds: 20 });
  const shortServer = await short.listen();
  try {
    const origin = `http://127.0.0.1:${shortServer.address().port}`;
    const l = await fetch(`${origin}/api/native/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: users.pickup.username, password: users.pickup.password, client: 'replacement-android', firm: 'alphademo2' }) }).then((x) => x.json());
    assert.equal(l.expiresAt, (Math.floor(clock / 1000) + 5) * 1000);
    advance(6);
    const r401 = await fetch(`${origin}/api/native/mobile/replacement/bundles?firm=alphademo2`, { headers: { authorization: `Bearer ${l.accessToken}` } });
    assert.equal(r401.status, 401);
    advance(20);
    const dead = await fetch(`${origin}/api/native/auth/refresh`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ refreshToken: l.refreshToken, firm: 'alphademo2' }) });
    assert.equal(dead.status, 401);
  } finally { await new Promise((resolve) => shortServer.close(resolve)); }
});

test('logout: always 200 {ok:true}; kills the session and its refresh token', async () => {
  const s = await signIn(users.pickup);
  const out = await call('POST', '/api/native/auth/logout', { token: s.accessToken, body: {} });
  assert.equal(out.status, 200);
  assert.deepEqual(out.json, { ok: true });
  assert.equal((await call('GET', '/api/native/mobile/replacement/bundles?firm=alphademo2', { token: s.accessToken })).status, 401);
  assert.equal((await call('POST', '/api/native/auth/refresh', { body: { refreshToken: s.refreshToken, firm: 'alphademo2' } })).status, 401);
  assert.deepEqual((await call('POST', '/api/native/auth/logout', { token: s.accessToken, body: {} })).json, { ok: true });
  assert.deepEqual((await call('POST', '/api/native/auth/logout', { token: 'garbage', body: {} })).json, { ok: true });
  const bare = await call('POST', '/api/native/auth/logout', { body: {} });
  assert.equal(bare.status, 200);
  assert.deepEqual(bare.json, { ok: true });
  const a = await signIn(users.pickup); const b = await signIn(users.pickup);
  await call('POST', '/api/native/auth/logout', { token: a.accessToken, body: {} });
  assert.equal((await call('GET', '/api/native/mobile/replacement/bundles?firm=alphademo2', { token: b.accessToken })).status, 200);
});

test('bearer resolution: a phone token becomes the same req.user the office middleware makes', async () => {
  const s = await signIn(users.pickup);
  const viaInstance = api.resolvePhoneBearer(s.accessToken);
  const viaModule = Api.resolvePhoneBearer(s.accessToken, { now });
  const officeShape = Iam.getUser(users.pickup.id);
  assert.deepEqual(viaInstance, officeShape);
  assert.deepEqual(viaModule, officeShape);
  assert.deepEqual(Object.keys(viaInstance).sort(), ['active', 'createdAt', 'email', 'firmAccess', 'id', 'lastLoginAt', 'mobile', 'name', 'role', 'seniorSalesmanId', 'updatedAt', 'username']);
  assert.equal(viaInstance.id, users.pickup.id);
  assert.equal(viaInstance.role, 'Salesman');
  assert.deepEqual(viaInstance.firmAccess, [ALPHA]);
  assert.equal(Perm_canViewFirm(viaInstance, ALPHA), true);
  assert.equal(Perm_canViewFirm(viaInstance, BETA), false);
  assert.equal(Api.resolvePhoneBearer('', { now }), null);
  assert.equal(Api.resolvePhoneBearer('nope', { now }), null);
  assert.equal(Api.resolvePhoneBearer(s.accessToken, { now: () => clock + 13 * 3600 * 1000 }), null);
  const t = await signIn(users.beta);
  db.prepare('UPDATE users SET active = 0 WHERE id = ?').run(users.beta.id);
  try { assert.equal(Api.resolvePhoneBearer(t.accessToken, { now }), null); } finally { db.prepare('UPDATE users SET active = 1 WHERE id = ?').run(users.beta.id); }
  await call('POST', '/api/native/auth/logout', { token: s.accessToken, body: {} });
  assert.equal(Api.resolvePhoneBearer(s.accessToken, { now }), null);
  const office = Iam.createSession(users.pickup.id, users.pickup.username, 'phone-api-test');
  assert.equal(Api.resolvePhoneBearer(office.token, { now }), null);
});

test('user ids: cloud_user_id when set, else office-<id>; the id is stable', async () => {
  assert.equal((await signIn(users.pickup)).user.id, `office-${users.pickup.id}`);
  assert.equal((await signIn(users.cloud)).user.id, users.cloud.cloudId);
  const s = await signIn(users.cloud);
  const r = await call('POST', '/api/native/auth/refresh', { body: { refreshToken: s.refreshToken, firm: 'alphademo2' } });
  assert.equal(r.status, 200);
  assert.equal(api.resolvePhoneBearer(r.json.accessToken).id, users.cloud.id);
});

const T0 = 1_760_000_000_000;
const bundleCode = (suffix) => `PT${RUN}${suffix}`.toUpperCase();
const bundleItem = (uid, code, updatedAt, extra = {}) => ({
  idempotencyKey: `replacement:replacement_bundle:${uid}`, entityType: 'replacement_bundle', clientCreatedAt: T0,
  payload: {
    uid, code, internal_id: `i-${uid}`, party_name: `Party ${RUN}`, party_mobile: '9811111111', extra_parties: '', location_details: 'counter',
    area: 'Zone', picked_by_name: 'old name', picked_by_uid: extra.pickedByUid || '', pickup_at: T0, holding_location: 'WITH_PICKUP',
    transport_name: '', lr_number: '', notes: 'phone test', priority: 'NORMAL', status: 'PICKED', received: false, deleted: false,
    created_at: T0, updated_at: updatedAt, ...extra.payload,
  },
});
const syncBatch = (token, items, firm = 'alphademo2') => call('POST', '/api/native/mobile/sync/batch', { token, body: { clientId: `inst-${RUN}`, firm, items } });

test('sync batch: auth and firm checks come first', async () => {
  assert.equal((await call('POST', '/api/native/mobile/sync/batch', { body: { firm: 'alphademo2', items: [] } })).status, 401);
  assert.equal((await call('POST', '/api/native/mobile/sync/batch', { token: 'junk', body: { firm: 'alphademo2', items: [] } })).status, 401);
  const s = await signIn(users.pickup);
  const noFirm = await call('POST', '/api/native/mobile/sync/batch', { token: s.accessToken, body: { items: [] } });
  assert.equal(noFirm.status, 400);
  assert.equal(noFirm.json.error, 'Invalid firm');
  assert.equal((await syncBatch(s.accessToken, [], '__combined__')).status, 400);
  const unknown = await syncBatch(s.accessToken, [], 'no-such-firm');
  assert.equal(unknown.status, 403);
  assert.deepEqual(unknown.json, { ok: false, error: 'Company scope mismatch' });
  assert.equal((await syncBatch(s.accessToken, [], 'betademo2')).status, 403); 
  const empty = await syncBatch(s.accessToken, []);
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.json, { firm: 'alphademo2', results: [] });
  const v = await signIn(users.viewer);
  const refused = await syncBatch(v.accessToken, [bundleItem(`v-${RUN}`, bundleCode('V'), T0)]);
  assert.equal(refused.status, 400);
  assert.deepEqual(refused.json, { ok: false, error: 'Not permitted' });
  assert.equal(db.prepare('SELECT count(*) n FROM replacement_bundles WHERE code = ?').get(bundleCode('V')).n, 0);
});

test('sync batch: the pickup person edits a parcel; every change is kept and shown as an edit (19 Nov 2026)', async () => {
  const s = await signIn(users.pickup);
  const uid = `u-${RUN}-edit`; const code = bundleCode('E');
  assert.equal((await syncBatch(s.accessToken, [bundleItem(uid, code, T0 + 1000)])).json.results[0].status, 'Synced');
  const id = db.prepare('SELECT id FROM replacement_bundles WHERE code = ?').get(code).id;
  const edit = await syncBatch(s.accessToken, [bundleItem(uid, code, T0 + 2000, { payload: { holding_location: 'AT_OFFICE', location_details: 'Gupta shop, Civil Lines', notes: 'two boxes' } })]);
  assert.equal(edit.json.results[0].status, 'Synced', edit.text);
  let row = db.prepare('SELECT * FROM replacement_bundles WHERE id = ?').get(id);
  assert.equal(row.holding_location, 'AT_OFFICE');
  assert.equal(row.location_details, 'Gupta shop, Civil Lines');
  assert.equal(row.notes, 'two boxes');
  const ev = db.prepare("SELECT note FROM replacement_bundle_events WHERE bundle_id = ? AND note LIKE 'Edited%' ORDER BY id DESC").get(id);
  assert.match(ev.note, /Location WITH_PICKUP -> AT_OFFICE/);
  assert.match(ev.note, /Location details counter -> Gupta shop, Civil Lines/);
  assert.ok(db.prepare("SELECT 1 FROM customer_operations_audit_log WHERE entity_id = ? AND action = 'Edited return bundle'").get(String(id)), 'the edit is in the audit log');
  const stale = await syncBatch(s.accessToken, [bundleItem(uid, code, T0 + 1500, { payload: { holding_location: 'WITH_PICKUP' } })]);
  assert.equal(stale.json.results[0].status, 'Conflict');
  assert.equal(db.prepare('SELECT holding_location FROM replacement_bundles WHERE id = ?').get(id).holding_location, 'AT_OFFICE');
  const itemPush = (qty, at) => syncBatch(s.accessToken, [{ idempotencyKey: `replacement:replacement_bundle_item:ie-${RUN}`, entityType: 'replacement_bundle_item', clientCreatedAt: T0,
    payload: { bundle_uid: uid, uid: `ie-${RUN}`, item_name: 'Fan 1200mm', quantity: qty, remark: '', deleted: false, updated_at: at } }]);
  assert.equal((await itemPush(2, T0 + 3000)).json.results[0].status, 'Synced');
  assert.equal((await itemPush(3, T0 + 4000)).json.results[0].status, 'Synced');
  assert.match(db.prepare("SELECT note FROM replacement_bundle_events WHERE bundle_id = ? ORDER BY id DESC").get(id).note, /Edited Fan 1200mm: qty 2 -> 3/);
  const mv = await syncBatch(s.accessToken, [{ idempotencyKey: `replacement:replacement_movement:me-${RUN}`, entityType: 'replacement_movement', clientCreatedAt: T0,
    payload: { bundle_uid: uid, from_location: 'AT_OFFICE', to_location: 'AT_TRANSPORT', details: 'Sharma transport', by_name: 'Pickup', updated_at: T0 + 5000 } }]);
  assert.equal(mv.json.results[0].status, 'Synced', mv.text);
  row = db.prepare('SELECT * FROM replacement_bundles WHERE id = ?').get(id);
  assert.equal(row.holding_location, 'AT_TRANSPORT');
  assert.equal(row.location_details, 'Sharma transport');
});

const ctx = {}; 

test('sync batch: Replacement lifecycle happy path, stored under the office firm key', async () => {
  const s = await signIn(users.pickup);
  ctx.pickupToken = s.accessToken;
  ctx.uid = `u-${RUN}-a`; ctx.code = bundleCode('A');
  const first = await syncBatch(s.accessToken, [bundleItem(ctx.uid, ctx.code, T0 + 1000, { pickedByUid: s.user.id })]);
  assert.equal(first.status, 200, first.text);
  assert.equal(first.json.firm, 'alphademo2');
  assert.deepEqual(first.json.results, [{ idempotencyKey: `replacement:replacement_bundle:${ctx.uid}`, status: 'Synced' }]);

  const row = db.prepare('SELECT * FROM replacement_bundles WHERE code = ?').get(ctx.code);
  assert.ok(row, 'bundle row created');
  assert.equal(row.firm, SERVICE);
  assert.equal(row.picked_by_uid, s.user.id);
  assert.equal(row.picked_by_name, users.pickup.name, "the actor's current name replaces the phone's old one");
  ctx.bundleId = row.id; ctx.caseId = row.replacement_id;
  assert.equal(db.prepare('SELECT firm FROM replacement_cases WHERE id = ?').get(ctx.caseId).firm, SERVICE);
  const ledger = db.prepare('SELECT * FROM native_mobile_sync_ledger WHERE idempotency_key = ?').get(`replacement:replacement_bundle:${ctx.uid}`);
  assert.equal(ledger.company_id, SERVICE);
  assert.equal(ledger.entity_type, 'replacement_bundle');
  assert.equal(Number(ledger.canonical_ref), row.id);
  assert.equal(ledger.last_applied_updated_at, T0 + 1000);
  assert.equal(db.prepare('SELECT company_id FROM _replacement_bundle_owners WHERE bundle_id = ?').get(row.id).company_id, 'alphademo2');

  const item = await syncBatch(s.accessToken, [{ idempotencyKey: `replacement:replacement_bundle_item:it-${RUN}`, entityType: 'replacement_bundle_item', clientCreatedAt: T0,
    payload: { bundle_uid: ctx.uid, uid: `it-${RUN}`, item_name: 'Fan 1200mm', quantity: 2, remark: 'noisy', deleted: false, updated_at: T0 + 2000 } }]);
  assert.equal(item.json.results[0].status, 'Synced', item.text);
  const move = await syncBatch(s.accessToken, [{ idempotencyKey: `replacement:replacement_movement:mv-${RUN}`, entityType: 'replacement_movement', clientCreatedAt: T0,
    payload: { bundle_uid: ctx.uid, from_location: 'WITH_PICKUP', to_location: 'AT_OFFICE', details: 'van', note: 'n', by_name: 'x', updated_at: T0 + 3000 } }]);
  assert.equal(move.json.results[0].status, 'Synced', move.text);
  const follow = await syncBatch(s.accessToken, [{ idempotencyKey: `replacement:replacement_follow_up:fu-${RUN}`, entityType: 'replacement_follow_up', clientCreatedAt: T0,
    payload: { bundle_uid: ctx.uid, note: 'call the retailer', next_at: T0 + 86_400_000, by_name: 'x', updated_at: T0 + 4000 } }]);
  assert.equal(follow.json.results[0].status, 'Synced', follow.text);
  assert.equal(db.prepare('SELECT count(*) n FROM replacement_bundle_items WHERE bundle_id = ?').get(ctx.bundleId).n, 1);
  assert.equal(db.prepare('SELECT count(*) n FROM replacement_bundle_follow_ups WHERE bundle_id = ?').get(ctx.bundleId).n >= 1, true);

  const moved = await syncBatch(s.accessToken, [bundleItem(ctx.uid, ctx.code, T0 + 5000, { pickedByUid: s.user.id, payload: { status: 'AT_OFFICE', holding_location: 'AT_OFFICE' } })]);
  assert.equal(moved.json.results[0].status, 'Synced', moved.text);
  assert.equal(db.prepare('SELECT status FROM replacement_bundles WHERE id = ?').get(ctx.bundleId).status, 'At office');
});

test('sync batch: replaying the same mutation is idempotent (Conflict, nothing duplicated)', async () => {
  const token = ctx.pickupToken;
  const before = {
    bundles: db.prepare('SELECT count(*) n FROM replacement_bundles WHERE code = ?').get(ctx.code).n,
    items: db.prepare('SELECT count(*) n FROM replacement_bundle_items WHERE bundle_id = ?').get(ctx.bundleId).n,
    events: db.prepare('SELECT count(*) n FROM replacement_bundle_events WHERE bundle_id = ?').get(ctx.bundleId).n,
    followUps: db.prepare('SELECT count(*) n FROM replacement_bundle_follow_ups WHERE bundle_id = ?').get(ctx.bundleId).n,
  };
  const again = await syncBatch(token, [bundleItem(ctx.uid, ctx.code, T0 + 1000)]);
  assert.equal(again.json.results[0].status, 'Conflict');
  const twice = await syncBatch(token, [bundleItem(ctx.uid, ctx.code, T0 + 5000), bundleItem(ctx.uid, ctx.code, T0 + 5000)]);
  assert.deepEqual(twice.json.results.map((r) => r.status), ['Conflict', 'Conflict']);
  const item = await syncBatch(token, [{ idempotencyKey: `replacement:replacement_bundle_item:it-${RUN}`, entityType: 'replacement_bundle_item', payload: { bundle_uid: ctx.uid, uid: `it-${RUN}`, item_name: 'Fan 1200mm', quantity: 2, remark: 'noisy', deleted: false, updated_at: T0 + 2000 } }]);
  assert.equal(item.json.results[0].status, 'Conflict');
  const move = await syncBatch(token, [{ idempotencyKey: `replacement:replacement_movement:mv-${RUN}`, entityType: 'replacement_movement', payload: { bundle_uid: ctx.uid, to_location: 'AT_OFFICE', updated_at: T0 + 3000 } }]);
  assert.equal(move.json.results[0].status, 'Conflict');
  const after = {
    bundles: db.prepare('SELECT count(*) n FROM replacement_bundles WHERE code = ?').get(ctx.code).n,
    items: db.prepare('SELECT count(*) n FROM replacement_bundle_items WHERE bundle_id = ?').get(ctx.bundleId).n,
    events: db.prepare('SELECT count(*) n FROM replacement_bundle_events WHERE bundle_id = ?').get(ctx.bundleId).n,
    followUps: db.prepare('SELECT count(*) n FROM replacement_bundle_follow_ups WHERE bundle_id = ?').get(ctx.bundleId).n,
  };
  assert.deepEqual(after, before);
  const orphan = await syncBatch(token, [{ idempotencyKey: `replacement:replacement_bundle_item:orph-${RUN}`, entityType: 'replacement_bundle_item', payload: { bundle_uid: `never-${RUN}`, uid: `orph-${RUN}`, item_name: 'x', quantity: 1, updated_at: T0 } }]);
  assert.equal(orphan.json.results[0].status, 'Failed');
  assert.match(orphan.json.results[0].error, /has not synced yet/);
  const unknown = await syncBatch(token, [{ idempotencyKey: `x-${RUN}`, entityType: 'replacement_login_event', payload: {} }, { entityType: 'replacement_bundle', payload: {} }]);
  assert.equal(unknown.json.results[0].status, 'Failed');
  assert.match(unknown.json.results[0].error, /not part of the unified Replacement lifecycle/);
  assert.equal(unknown.json.results[1].status, 'Failed');
});

test('sync batch: a Service ticket is one-shot (second send of the same key is Conflict)', async () => {
  const s = await signIn(users.admin, { client: 'service-android', firm: 'alphademo2' });
  ctx.adminToken = s.accessToken;
  ctx.localId = 100_000_000 + Math.floor(Math.random() * 800_000_000);
  const item = {
    idempotencyKey: `service-ticket:${ctx.localId}`, entityType: 'service_ticket_create', clientCreatedAt: T0,
    payload: { localId: ctx.localId, complaintNumber: `PT-${RUN}`, customerName: `Cust ${RUN}`, customerMobile: '9822222222', address: 'Shop 1', city: 'Karnal',
      productLocalId: 1, productModel: 'Test Model', serialNumber: `SN${RUN}`, purchaseDate: T0, warrantyStatus: 'In Warranty', issueDetails: `Does not start ${RUN}`,
      priority: 'Normal', dealerName: '', status: 'Registered', serviceRemarks: '', resolution: '', updatedAt: T0, happyCode: '4821' },
  };
  const first = await syncBatch(s.accessToken, [item]);
  assert.equal(first.status, 200, first.text);
  assert.equal(first.json.results[0].status, 'Synced', first.text);
  const complaint = db.prepare('SELECT * FROM service_complaints WHERE firm = ? AND customer_name = ?').get(SERVICE, `Cust ${RUN}`);
  assert.ok(complaint, 'complaint created under the office firm');
  ctx.complaintId = complaint.id;
  const second = await syncBatch(s.accessToken, [item]);
  assert.equal(second.json.results[0].status, 'Conflict');
  assert.equal(db.prepare('SELECT count(*) n FROM service_complaints WHERE firm = ? AND customer_name = ?').get(SERVICE, `Cust ${RUN}`).n, 1);
  const status = await syncBatch(s.accessToken, [{ idempotencyKey: `service-ticket-status:${ctx.localId}:${T0 + 9}`, entityType: 'service_ticket_status', payload: { localId: ctx.localId, status: 'Assigned', serviceRemarks: 'on it' } }]);
  assert.equal(status.json.results[0].status, 'Synced', status.text);
  assert.equal(db.prepare('SELECT status FROM service_complaints WHERE id = ?').get(ctx.complaintId).status, 'Assigned');
  assert.ok(!JSON.stringify(first.json).includes('4821'));
});

test('sync batch: the firm in the reply is the firm the app sent, however it spelled it', async () => {
  const token = ctx.pickupToken;
  const uid = `u-${RUN}-case`; const code = bundleCode('CASE');
  const r = await syncBatch(token, [bundleItem(uid, code, T0 + 10)], 'AlphaDemo2');
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.firm, 'AlphaDemo2');
  assert.equal(r.json.results[0].status, 'Synced');
  assert.equal(db.prepare('SELECT firm FROM replacement_bundles WHERE code = ?').get(code).firm, SERVICE);
});

test('replacement bundles: readback shape, uid from the ledger, case id, company filter', async () => {
  const r = await call('GET', '/api/native/mobile/replacement/bundles?firm=alphademo2', { token: ctx.pickupToken });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(Object.keys(r.json), ['rows']); 
  const mine = r.json.rows.find((x) => x.code === ctx.code);
  assert.ok(mine, 'the parcel is listed');
  assert.equal(mine.uid, ctx.uid);
  assert.equal(mine.replacement_id, ctx.caseId);
  assert.equal(mine.status, 'AT_OFFICE');
  assert.equal(mine.holding_location, 'AT_OFFICE');
  assert.equal(mine.priority, 'NORMAL');
  assert.equal(mine.picked_by_uid, `office-${users.pickup.id}`);
  assert.equal(mine.item_names, 'Fan 1200mm');
  assert.equal(typeof mine.updated_at, 'number');
  assert.equal(mine.received, false);
  for (const key of ['code', 'party_name', 'party_mobile', 'picked_at', 'location_details', 'extra_parties', 'picked_by_name', 'transport_name', 'lr_number', 'notes', 'received_at', 'received_by_name']) assert.ok(key in mine, key);

  const beta = await signIn(users.beta);
  const betaRows = (await call('GET', '/api/native/mobile/replacement/bundles?firm=alphademo2', { token: beta.accessToken })).json.rows;
  assert.ok(!betaRows.some((x) => x.code === ctx.code));
  const betaCode = bundleCode('BETA');
  const pushed = await syncBatch(beta.accessToken, [bundleItem(`u-${RUN}-beta`, betaCode, T0 + 20, { pickedByUid: beta.user.id })]);
  assert.equal(pushed.json.results[0].status, 'Synced', pushed.text);
  assert.ok((await call('GET', '/api/native/mobile/replacement/bundles?firm=alphademo2', { token: beta.accessToken })).json.rows.some((x) => x.code === betaCode));
  assert.ok(!(await call('GET', '/api/native/mobile/replacement/bundles?firm=alphademo2', { token: ctx.pickupToken })).json.rows.some((x) => x.code === betaCode));
  const all = (await call('GET', '/api/native/mobile/replacement/bundles?firm=alphademo2', { token: ctx.adminToken })).json.rows;
  assert.ok(all.some((x) => x.code === ctx.code) && all.some((x) => x.code === betaCode));
  ctx.betaCode = betaCode;
});

test('replacement: a login that opens only BETA sees, opens and adds BETA parcels in the shared list (16 Dec 2026, all zeros)', async () => {
  makeUser('betaoffice', { firms: ['Beta Pipes 26-27'], profile: { replacementRole: 'OFFICE', replacementCompany: 'betademo2', nativeRole: null } });
  const s = (await call('POST', '/api/native/auth/login', { body: { username: users.betaoffice.username, password: users.betaoffice.password, client: 'replacement-web' } })).json;
  assert.equal(s.firm, 'betademo2', 'it signs in as BETA');
  const list = async (company) => (await call('GET', `/api/native/mobile/replacement/bundles?firm=${s.firm}&company=${company}`, { token: s.accessToken })).json;
  const got = await list('alphademo2');
  assert.equal(got.company, 'betademo2'); assert.equal(got.locked, true);
  const idOf = (code) => db.prepare('SELECT id FROM replacement_bundles WHERE code = ?').get(code)?.id;
  assert.ok(got.rows.some((x) => x.bundle_id === idOf(ctx.betaCode)), 'the BETA parcel is on its list');
  assert.ok(!got.rows.some((x) => x.bundle_id === idOf(ctx.code)), "Alpha's is not");
  assert.ok(got.rows.every((x) => x.received || (x.code === '' && x.code_hidden)), 'the office login is not told the code of an open parcel');
  const lookUp = (code, token = s.accessToken) => call('GET', `/api/native/mobile/replacement/by-code?firm=${s.firm}&company=betademo2&code=${encodeURIComponent(code)}`, { token });
  assert.deepEqual((await lookUp(ctx.betaCode)).json.rows.map((x) => x.bundle_id), [idOf(ctx.betaCode)], 'typing the code finds the parcel');
  assert.deepEqual((await lookUp(ctx.code)).json.rows, [], "another company's code finds nothing");
  const asAdmin = (await call('GET', '/api/native/mobile/replacement/bundles?firm=alphademo2&company=betademo2', { token: ctx.adminToken })).json.rows;
  assert.equal(got.rows.length, asAdmin.length, 'the same BETA list an Admin sees');
  const id = db.prepare('SELECT id FROM replacement_bundles WHERE code = ?').get(ctx.betaCode).id;
  const alphaId = db.prepare('SELECT id FROM replacement_bundles WHERE code = ?').get(ctx.code).id;
  const detail = (x) => call('GET', `/api/native/mobile/replacement/detail?firm=${s.firm}&company=betademo2&id=${x}`, { token: s.accessToken });
  assert.equal((await detail(id)).status, 200); assert.equal((await detail(alphaId)).status, 404);
  const code = bundleCode('SKO');
  const pushed = await call('POST', '/api/native/mobile/sync/batch', { token: s.accessToken, body: { firm: s.firm, company: 'betademo2', items: [bundleItem(`u-${RUN}-sko`, code, T0 + 31)] } });
  assert.equal(pushed.json.results?.[0]?.status, 'Synced', pushed.text); assert.equal(pushed.json.firm, 'betademo2');
  assert.equal(db.prepare('SELECT firm FROM replacement_bundles WHERE code = ?').get(code).firm, SERVICE, 'saved in the shared list, where the office looks');
  assert.ok((await list('betademo2')).rows.some((x) => x.bundle_id === idOf(code)));
});

test('replacement: every kind of login, in both companies, sees its own company\'s parcels and never zeros', async () => {
  const REAL = { alphademo2: 'Alpha Electricals From 15-Sep', betademo2: 'Beta Pipes 26-27' };
  const codesOf = (j) => j.rows.map((x) => x.bundle_id).sort();
  const admin = {};
  for (const c of Object.keys(REAL)) admin[c] = codesOf((await call('GET', `/api/native/mobile/replacement/bundles?firm=alphademo2&company=${c}`, { token: ctx.adminToken })).json);
  assert.ok(admin.alphademo2.length && admin.betademo2.length, 'both companies have parcels to see');
  assert.ok(!admin.alphademo2.some((x) => admin.betademo2.includes(x)));
  for (const role of ['ADMIN', 'PICKUP', 'OFFICE', 'VIEWER']) for (const [company, book] of Object.entries(REAL)) for (const tied of [true, false]) for (const firms of [[book], [], Object.values(REAL), [ALPHA], [BETA]]) {
    const key = `m${role}${company}${tied}${firms.join('').length}`.toLowerCase();
    makeUser(key, { role: 'Dispatcher', firms, profile: { replacementRole: role, replacementCompany: tied ? company : null } });
    const what = `${role}, ${tied ? 'tied to' : 'choosing'} ${company}, books [${firms}]`;
    const l = await call('POST', '/api/native/auth/login', { body: { username: users[key].username, password: users[key].password, client: 'replacement-web' } });
    assert.equal(l.status, 200, `${what}: ${l.text}`);
    const r = await call('GET', `/api/native/mobile/replacement/bundles?firm=${encodeURIComponent(l.json.firm)}&company=${tied ? 'alphademo2' : company}`, { token: l.json.accessToken });
    assert.equal(r.status, 200, `${what}: ${r.text}`);
    assert.equal(r.json.company, company, what); assert.equal(r.json.locked, tied, what);
    assert.deepEqual(codesOf(r.json), admin[company], what);
  }
  for (const [company, book] of Object.entries(REAL)) {
    const key = `mcol${company}`; makeUser(key, { firms: [book] });
    const l = await call('POST', '/api/native/auth/login', { body: { username: users[key].username, password: users[key].password, client: 'replacement-web' } });
    assert.equal(l.json.user.role, 'COLLECT');
    const made1 = CustomerOps.createReplacementCase({ firm: SERVICE, customerName: `Col ${RUN}`, requestedItemName: 'x', reason: 't', author: 'phone-api-test' });
    const code = bundleCode(`C${company.slice(0, 2).toUpperCase()}`);
    const b = CustomerOps.createReplacementBundle({ firm: SERVICE, replacementId: made1.id, code, partyName: `Col ${RUN}`, author: 'phone-api-test' });
    db.prepare('UPDATE replacement_bundles SET picked_by_uid = ? WHERE id = ?').run(l.json.user.id, b.id);
    db.prepare('INSERT OR REPLACE INTO _replacement_bundle_owners (bundle_id, company_id, set_at) VALUES (?,?,?)').run(b.id, company, 'x');
    const r = await call('GET', `/api/native/mobile/replacement/bundles?firm=${encodeURIComponent(l.json.firm)}&company=alphademo2`, { token: l.json.accessToken });
    assert.equal(r.json.company, company); assert.equal(r.json.locked, true);
    assert.deepEqual(codesOf(r.json), [b.id], `salesman of ${company}`);
  }
});

test('replacements and complaints are never read under a company\'s own name', () => {
  const bad = [];
  for (const f of fs.readdirSync(path.join(REPO, 'server', 'lib'), { recursive: true }).map(String)) {
    if (!f.endsWith('.mjs') || f.endsWith('.test.mjs') || /customerOperationsStore/.test(f)) continue;
    const text = fs.readFileSync(path.join(REPO, 'server', 'lib', f), 'utf8');
    for (const m of text.matchAll(/CustomerOps\.(listReplacementCases|listReplacementBundles|listComplaints)\(([^)]*)/g)) if (!/^(SERVICE_COMMON_FIRM|replacementStore\(|firm$)/.test(m[2].trim())) bad.push(`${f}: ${m[0]}`);
  }
  assert.deepEqual(bad, []);
});

test('replacement bundles: the web app names one company; an Admin sees only it, a company login only its own', async () => {
  const list = async (token, company) => call('GET', `/api/native/mobile/replacement/bundles?firm=alphademo2&company=${company}`, { token });
  const alpha = await list(ctx.adminToken, 'alphademo2');
  assert.equal(alpha.status, 200, alpha.text);
  assert.equal(alpha.json.company, 'alphademo2');
  assert.equal(alpha.json.locked, false);
  assert.deepEqual(alpha.json.companies, ['alphademo2', 'betademo2']);
  assert.ok(alpha.json.rows.some((x) => x.code === ctx.code), "Alpha's parcel on Alpha");
  assert.ok(!alpha.json.rows.some((x) => x.code === ctx.betaCode), "BETA's parcel never on Alpha, even for an Admin");
  const beta = await list(ctx.adminToken, 'betademo2');
  assert.ok(beta.json.rows.some((x) => x.code === ctx.betaCode) && !beta.json.rows.some((x) => x.code === ctx.code), 'and the other way round');
  assert.equal((await list(ctx.adminToken, 'nope')).status, 400, 'an unknown company is refused, never "all"');

  const oldCase = CustomerOps.createReplacementCase({ firm: SERVICE, customerName: `Ownerless ${RUN}`, requestedItemName: 'x', reason: 'owner test', author: 'phone-api-test' });
  const oldCode = bundleCode('OLD');
  const old = CustomerOps.createReplacementBundle({ firm: SERVICE, replacementId: oldCase.id, code: oldCode, partyName: `Ownerless ${RUN}`, author: 'phone-api-test' });
  assert.ok(old.ok, old.error);
  assert.equal(db.prepare('SELECT count(*) n FROM _replacement_bundle_owners WHERE bundle_id = ?').get(old.id).n, 0, 'really has no owner row');
  assert.ok((await list(ctx.adminToken, 'alphademo2')).json.rows.some((x) => x.code === oldCode), 'an ownerless parcel shows on Alpha for an Admin');
  assert.ok(!(await list(ctx.adminToken, 'betademo2')).json.rows.some((x) => x.code === oldCode), 'and not on BETA');
  assert.ok((await list(ctx.pickupToken, 'alphademo2')).json.rows.some((x) => x.code === oldCode), 'exactly what a Alpha phone login sees');
  const alphaAll = (await list(ctx.adminToken, 'alphademo2')).json.rows.length + (await list(ctx.adminToken, 'betademo2')).json.rows.length;
  assert.equal(alphaAll, (await call('GET', '/api/native/mobile/replacement/bundles?firm=alphademo2', { token: ctx.adminToken })).json.rows.length, 'Alpha + BETA = every parcel: nothing falls between the two');

  const forced = await list(ctx.pickupToken, 'betademo2');
  assert.equal(forced.json.company, 'alphademo2');
  assert.equal(forced.json.locked, true);
  assert.ok(!forced.json.rows.some((x) => x.code === ctx.betaCode));

  const betaId = db.prepare('SELECT id FROM replacement_bundles WHERE code = ?').get(ctx.betaCode).id;
  assert.equal((await call('GET', `/api/native/mobile/replacement/detail?firm=alphademo2&company=alphademo2&id=${betaId}`, { token: ctx.adminToken })).status, 404);
  assert.equal((await call('GET', `/api/native/mobile/replacement/detail?firm=alphademo2&company=betademo2&id=${betaId}`, { token: ctx.adminToken })).status, 200);

  const code = bundleCode('ADM');
  const pushed = await call('POST', '/api/native/mobile/sync/batch', { token: ctx.adminToken, body: { firm: 'alphademo2', company: 'betademo2', items: [bundleItem(`u-${RUN}-adm`, code, T0 + 30)] } });
  assert.equal(pushed.json.results?.[0]?.status, 'Synced', pushed.text);
  assert.ok((await list(ctx.adminToken, 'betademo2')).json.rows.some((x) => x.code === code));
  assert.ok(!(await list(ctx.adminToken, 'alphademo2')).json.rows.some((x) => x.code === code));
  assert.equal((await call('POST', '/api/native/mobile/sync/batch', { token: ctx.adminToken, body: { firm: 'alphademo2', company: 'nope', items: [] } })).status, 400);
});

test('replacement bundles: auth, firm and empty-list behaviour', async () => {
  assert.equal((await call('GET', '/api/native/mobile/replacement/bundles?firm=alphademo2')).status, 401);
  assert.equal((await call('GET', '/api/native/mobile/replacement/bundles', { token: ctx.pickupToken })).status, 400);
  assert.equal((await call('GET', '/api/native/mobile/replacement/bundles?firm=nope', { token: ctx.pickupToken })).status, 403);
  assert.equal((await call('GET', '/api/native/mobile/replacement/bundles?firm=__combined__', { token: ctx.pickupToken })).status, 400);
  const other = await signIn(users.betaonly, { firm: 'betademo2' });
  const rows = await call('GET', '/api/native/mobile/replacement/bundles?firm=betademo2', { token: other.accessToken });
  assert.equal(rows.status, 200);
  assert.ok(Array.isArray(rows.json.rows));
  assert.ok(!rows.json.rows.some((x) => x.code === ctx.code));
});

test('centre visits: each company sees its own centres; who may record a visit; the office alert list', async () => {
  const CV = await import('./centreVisits.mjs');
  const mk = (name) => { const r = CustomerOps.createServiceCentre({ firm: SERVICE, ledgerName: `${name} ${RUN}`, ledgerKey: `${name}-${RUN}`.toLowerCase(), author: 'phone-api-test' }); assert.ok(r.ok, r.error); return r.id; };
  const alphaCentre = mk('Alpha Centre'); const betaCentre = mk('BETA Centre');
  CV.setCentreVisitSettings(db, SERVICE, { centreId: alphaCentre, company: 'alphademo2' });
  CV.setCentreVisitSettings(db, SERVICE, { centreId: betaCentre, company: 'betademo2' });
  const sp = CustomerOps.upsertSpare({ firm: SERVICE, itemName: `Visit Spare ${RUN}`, unitValue: 10 });
  assert.ok(sp.ok, sp.error);
  const spareId = db.prepare('SELECT id FROM service_spares WHERE item_name=?').get(`Visit Spare ${RUN}`).id;
  db.prepare('INSERT INTO service_centre_stock (service_centre_id, spare_id, quantity, reserved_quantity, defective_quantity, used_quantity, updated_at) VALUES (?,?,1,0,0,3,?)').run(alphaCentre, spareId, new Date().toISOString());

  const centres = async (token, company) => call('GET', `/api/native/mobile/replacement/centres?firm=alphademo2${company ? `&company=${company}` : ''}`, { token });
  const ids = (r) => r.json.centres.map((c) => c.id);
  const asAdminAlpha = await centres(ctx.adminToken, 'alphademo2');
  assert.equal(asAdminAlpha.status, 200, asAdminAlpha.text);
  assert.ok(ids(asAdminAlpha).includes(alphaCentre) && !ids(asAdminAlpha).includes(betaCentre), 'Admin on Alpha: Alpha centres only');
  assert.ok(ids(await centres(ctx.adminToken, 'betademo2')).includes(betaCentre) && !ids(await centres(ctx.adminToken, 'betademo2')).includes(alphaCentre));
  const beta = await signIn(users.beta);
  const betaList = await centres(beta.accessToken, 'alphademo2');
  assert.equal(betaList.json.company, 'betademo2', 'an BETA login gets BETA whatever it asks');
  assert.ok(!ids(betaList).includes(alphaCentre), "never Alpha's centre");
  assert.equal((await centres(ctx.adminToken, 'nope')).status, 400);
  const one = await call('GET', `/api/native/mobile/replacement/centre?firm=alphademo2&company=alphademo2&id=${alphaCentre}`, { token: ctx.adminToken });
  assert.equal(one.status, 200, one.text);
  assert.equal(one.json.centre.used, 3, 'used spares to collect');
  assert.equal((await call('GET', `/api/native/mobile/replacement/centre?firm=alphademo2&company=betademo2&id=${alphaCentre}`, { token: ctx.adminToken })).status, 404);

  const visit = (token, body) => call('POST', '/api/native/mobile/replacement/centre-visit', { token, body: { firm: 'alphademo2', centreId: alphaCentre, lines: [{ spareId, usedCollected: 3, freshGiven: 3 }], note: 'test round', ...body } });
  const v = await signIn(users.viewer);
  assert.equal((await visit(v.accessToken, {})).status, 403, 'a viewer cannot record a visit');
  assert.equal((await visit(beta.accessToken, { company: 'betademo2' })).status, 400, "BETA staff cannot record a visit at Alpha's centre");
  const done = await visit(ctx.pickupToken, { company: 'alphademo2' });
  assert.equal(done.status, 200, done.text);
  assert.equal(done.json.charged, 0, 'a one-for-one swap is free');
  const stock = db.prepare('SELECT quantity, used_quantity FROM service_centre_stock WHERE service_centre_id=? AND spare_id=?').get(alphaCentre, spareId);
  assert.deepEqual([stock.quantity, stock.used_quantity], [4, 0]);

  const health = await call('GET', '/api/native/mobile/service/centre-health?firm=alphademo2', { token: ctx.adminToken });
  assert.equal(health.status, 200, health.text);
  assert.ok(health.json.centres.some((c) => c.id === alphaCentre && c.lastVisit?.usedCollected === 3));
  assert.ok(Array.isArray(health.json.shortages));
  const tally = await call('GET', `/api/native/mobile/service/centre-tally?firm=alphademo2&id=${alphaCentre}`, { token: ctx.adminToken });
  assert.equal(tally.status, 200, tally.text);
  if (tally.json.ok) { assert.ok(Array.isArray(tally.json.lines)); assert.equal(typeof tally.json.bills, 'number'); }
  else assert.match(tally.json.error, /not loaded|no Tally ledger/);
  assert.equal((await call('GET', '/api/native/mobile/service/centre-health?firm=alphademo2', { token: v.accessToken })).status, 403, 'not a Service login');
});

test('service/me and service/state: an admin is ADMIN; others need a Service role', async () => {
  const me = await call('GET', '/api/native/mobile/service/me?firm=alphademo2', { token: ctx.adminToken });
  assert.equal(me.status, 200, me.text);
  assert.equal(me.json.ok, true);
  assert.equal(me.json.firm, 'alphademo2');
  assert.equal(me.json.user.role, 'ADMIN');
  assert.equal(me.json.source, 'admin');
  assert.ok(Number.isInteger(me.json.user.id) && me.json.user.id < 0 && Math.abs(me.json.user.id) <= 2_147_483_647);
  assert.equal(me.json.user.email, users.admin.username);
  assert.equal(me.json.user.name, users.admin.name);
  assert.equal(me.json.user.passwordHash, '');
  assert.equal(me.json.user.active, true);

  const state = await call('GET', '/api/native/mobile/service/state?firm=alphademo2', { token: ctx.adminToken });
  assert.equal(state.status, 200, state.text);
  assert.equal(state.json.ok, true);
  assert.equal(state.json.firm, 'alphademo2');
  assert.equal(typeof state.json.serverTime, 'number');
  assert.equal(state.json.me.scope, 'all');
  for (const key of ['users', 'serviceCentres', 'products', 'spares', 'spareStocks', 'complaints', 'complaintAttachments', 'complaintSpareUsages', 'spareTransferLogs', 'stockAdjustmentLogs', 'tagRequests', 'ledgerEntries', 'spareRequests', 'complaintCorrectionLogs', 'stockShipments']) {
    assert.ok(Array.isArray(state.json.data[key]), key);
  }
  const mine = state.json.data.complaints.find((c) => c.id === ctx.localId);
  assert.ok(mine, 'the ticket the phone created comes back under the phone\'s own id');
  assert.equal(mine.customerName, `Cust ${RUN}`);
  assert.equal(mine.status, 'Assigned');
  assert.equal(mine.happyCode, '4821'); 

  const svc = await signIn(users.svc, { client: 'service-android' });
  const svcMe = await call('GET', '/api/native/mobile/service/me?firm=alphademo2', { token: svc.accessToken });
  assert.equal(svcMe.status, 200, svcMe.text);
  assert.equal(svcMe.json.user.role, 'REGISTRAR');
  assert.equal(svcMe.json.source, 'login');
  assert.equal((await call('GET', '/api/native/mobile/service/state?firm=alphademo2', { token: svc.accessToken })).status, 200);

  const refused = await call('GET', '/api/native/mobile/service/me?firm=alphademo2', { token: ctx.pickupToken });
  assert.equal(refused.status, 403);
  assert.equal(refused.json.ok, false);
  assert.match(refused.json.error, /not set up for the Service Centre app/);
  assert.equal((await call('GET', '/api/native/mobile/service/state?firm=alphademo2', { token: ctx.pickupToken })).status, 403);

  assert.equal((await call('GET', '/api/native/mobile/service/me?firm=alphademo2')).status, 401);
  assert.equal((await call('GET', '/api/native/mobile/service/me?firm=nope', { token: ctx.adminToken })).status, 403);
  assert.equal((await call('GET', '/api/native/mobile/service/state', { token: ctx.adminToken })).status, 400);
});

test('iam users: list is admin-only and carries no secrets', async () => {
  assert.equal((await call('GET', '/api/native/iam/users')).status, 401);
  const member = await call('GET', '/api/native/iam/users', { token: ctx.pickupToken });
  assert.equal(member.status, 403);
  assert.deepEqual(member.json, { ok: false, error: 'Not permitted' });
  const list = await call('GET', '/api/native/iam/users', { token: ctx.adminToken });
  assert.equal(list.status, 200, list.text);
  assert.equal(list.json.ok, true);
  assert.ok(Array.isArray(list.json.users));
  for (const account of list.json.users) for (const key of Object.keys(account)) assert.ok(!/password|hash|salt|secret|token/i.test(key), `credential-like field ${key}`);
  const mine = list.json.users.find((u) => u.email === users.pickup.username);
  assert.deepEqual(Object.keys(mine).sort(), ['companies', 'companyId', 'createdAt', 'email', 'id', 'lastLoginAt', 'mayReset', 'mfaEnabled', 'mfaExempt', 'mobile', 'name', 'replacementCompany', 'replacementRole', 'role', 'serviceCentreId', 'serviceRole', 'status']);
  assert.equal(mine.id, `office-${users.pickup.id}`);
  assert.equal(mine.role, 'member');
  assert.equal(mine.replacementRole, 'PICKUP');
  assert.equal(mine.status, 'active');
  assert.equal(list.json.users.find((u) => u.email === users.inactive.username).status, 'disabled');
  assert.equal(list.json.users.find((u) => u.email === users.cloud.username).id, users.cloud.cloudId);
  const betaList = await call('GET', '/api/native/iam/users?firm=betademo2', { token: ctx.adminToken });
  assert.ok(betaList.json.users.some((u) => u.email === users.betaonly.username));
  assert.ok(!betaList.json.users.some((u) => u.email === users.pickup.username));
  assert.equal((await call('GET', '/api/native/iam/users?firm=nope', { token: ctx.adminToken })).status, 403);
});

test('iam create: admin can add staff with the app\'s role names; everyone else cannot', async () => {
  const body = (over = {}) => ({ userId: `pt${RUN}_new1`, password: 'secret-1', name: `New Staff ${RUN}`, mobile: '9833333333', role: 'PICKUP', firm: 'alphademo2', ...over });
  assert.equal((await call('POST', '/api/native/iam/users', { body: body() })).status, 401);
  const denied = await call('POST', '/api/native/iam/users', { token: ctx.pickupToken, body: body() });
  assert.equal(denied.status, 403);
  assert.deepEqual(denied.json, { ok: false, error: 'Not permitted' });

  const created = await call('POST', '/api/native/iam/users', { token: ctx.adminToken, body: body() });
  assert.equal(created.status, 201, created.text);
  assert.equal(created.json.ok, true);
  const u = created.json.user;
  assert.deepEqual(Object.keys(u).sort(), ['companies', 'companyId', 'createdAt', 'email', 'id', 'lastLoginAt', 'mfaEnabled', 'mfaExempt', 'mobile', 'name', 'replacementCompany', 'replacementRole', 'role', 'serviceCentreId', 'serviceRole', 'status']);
  assert.equal(u.email, `pt${RUN}_new1`);
  assert.equal(u.companyId, 'alphademo2');
  assert.equal(u.replacementRole, 'PICKUP');
  assert.equal(u.role, 'member');
  assert.equal(u.status, 'active');
  assert.match(u.id, /^office-\d+$/);
  const row = db.prepare('SELECT * FROM users WHERE username = ?').get(`pt${RUN}_new1`);
  assert.equal(row.role, 'Salesman');
  assert.deepEqual(Iam.firmAccessOf(row.id), [ALPHA]);
  assert.equal(row.password_algo, 'scrypt');
  assert.notEqual(row.password_hash, 'secret-1');
  const signed = await call('POST', '/api/native/auth/login', { body: { username: `pt${RUN}_new1`, password: 'secret-1', client: 'replacement-android', firm: 'alphademo2' } });
  assert.equal(signed.status, 200, signed.text);
  assert.equal(signed.json.user.role, 'PICKUP');
  assert.equal(signed.json.user.id, u.id);
  const office = await call('POST', '/api/native/iam/users', { token: ctx.adminToken, body: body({ userId: `pt${RUN}_new2`, role: 'OFFICE' }) });
  assert.equal(office.status, 201); assert.equal(db.prepare('SELECT role FROM users WHERE username = ?').get(`pt${RUN}_new2`).role, 'Dispatcher');
  const viewer = await call('POST', '/api/native/iam/users', { token: ctx.adminToken, body: body({ userId: `pt${RUN}_new3`, role: 'VIEWER' }) });
  assert.equal(viewer.status, 201); assert.equal(viewer.json.user.role, 'viewer');
  const vs = await call('POST', '/api/native/auth/login', { body: { username: `pt${RUN}_new3`, password: 'secret-1', client: 'replacement-android', firm: 'alphademo2' } });
  assert.equal((await syncBatch(vs.json.accessToken, [])).status, 400);
  const member = await call('POST', '/api/native/iam/users', { token: ctx.adminToken, body: body({ userId: `pt${RUN}_new4`, role: 'member', replacementRole: 'office', serviceRole: 'service_centre', serviceCentreId: 7, replacementCompany: 'betademo2' }) });
  assert.equal(member.status, 201, member.text);
  assert.equal(member.json.user.replacementRole, 'OFFICE');
  assert.equal(member.json.user.serviceRole, 'SERVICE_CENTRE');
  assert.equal(member.json.user.serviceCentreId, 7);
  assert.equal(member.json.user.replacementCompany, 'betademo2');
});

test('iam create: validation and error shapes match the cloud', async () => {
  const post = (over, token = ctx.adminToken) => call('POST', '/api/native/iam/users', { token, body: { userId: `pt${RUN}_vz${Math.random().toString(36).slice(2, 7)}`, password: 'secret-1', name: 'Valid Name', role: 'PICKUP', firm: 'alphademo2', ...over } });
  const dup = await post({ userId: `pt${RUN}_new1` });
  assert.equal(dup.status, 409); assert.deepEqual(dup.json, { ok: false, error: 'A user with this identity already exists' });
  assert.equal((await post({ userId: users.pickup.username.toUpperCase() })).status, 409, 'case-insensitive duplicate');
  const short = await post({ password: '12345' });
  assert.equal(short.status, 400); assert.equal(short.json.error, 'Password must be at least 8 characters.');
  for (const role of ['owner', 'BOSS', '', undefined]) { const r = await post({ role }); assert.equal(r.status, 400, String(role)); assert.equal(r.json.error, 'Invalid role'); }
  const badId = await post({ userId: 'a b' });
  assert.equal(badId.status, 400); assert.equal(badId.json.error, 'Enter an email address or a username (letters, numbers, dots)');
  const firm = await post({ firm: 'nope' });
  assert.equal(firm.status, 403); assert.equal(firm.json.error, 'Firm scope mismatch');
  assert.equal((await post({ replacementRole: 'BOSS', role: 'member' })).status, 400);
  assert.equal((await post({ serviceRole: 'BOSS', role: 'member' })).status, 400);
  assert.equal((await post({ name: 'x' })).status, 400);
  assert.equal(db.prepare('SELECT count(*) n FROM users WHERE username LIKE ?').get(`pt${RUN}_vz%`).n, 0);
  const noFirm = await call('POST', '/api/native/iam/users', { token: ctx.adminToken, body: { userId: `pt${RUN}_nofirm1`, password: 'secret-1', name: 'No Firm Given', role: 'PICKUP' } });
  assert.equal(noFirm.status, 201); assert.equal(noFirm.json.user.companyId, 'alphademo2');
});

test('iam reset-password: admin-only, 404 for unknown, owner-class protected, works end to end', async () => {
  const target = users.pickup;
  const path = (id) => `/api/native/iam/users/${id}/reset-password`;
  assert.equal((await call('POST', path(`office-${target.id}`), { body: { newPassword: 'abcdef' } })).status, 401);
  const denied = await call('POST', path(`office-${target.id}`), { token: ctx.pickupToken, body: { newPassword: 'abcdef' } });
  assert.equal(denied.status, 403); assert.deepEqual(denied.json, { ok: false, error: 'Not permitted' });

  assert.equal((await call('POST', path('office-99999999'), { token: ctx.adminToken, body: { newPassword: 'abcdef' } })).status, 404);
  const missing = await call('POST', path('no-such-user'), { token: ctx.adminToken, body: { newPassword: 'abcdef' } });
  assert.deepEqual(missing.json, { ok: false, error: 'User not found' });
  assert.equal((await call('POST', path('bad%20id'), { token: ctx.adminToken, body: { newPassword: 'abcdef' } })).status, 404);
  assert.equal((await call('POST', path(`office-${target.id}`), { token: ctx.adminToken, body: { newPassword: 'abcdef', firm: 'betademo2' } })).status, 404);
  const protectedAdmin = await call('POST', path(`office-${users.admin2.id}`), { token: ctx.adminToken, body: { newPassword: 'abcdef' } });
  assert.equal(protectedAdmin.status, 403);
  assert.equal(protectedAdmin.json.error, "The owner account's password cannot be reset here");
  assert.equal((await login(users.admin2)).status, 200, 'the protected account is untouched');
  const short = await call('POST', path(`office-${target.id}`), { token: ctx.adminToken, body: { newPassword: '123' } });
  assert.equal(short.status, 400); assert.equal(short.json.error, 'Password must be at least 8 characters.');

  const oldPassword = target.password;
  const reset = await call('POST', path(`office-${target.id}`), { token: ctx.adminToken, body: { targetId: `office-${target.id}`, newPassword: 'brand-new-pw', firm: 'alphademo2' } });
  assert.equal(reset.status, 200, reset.text);
  assert.deepEqual(reset.json, { ok: true });
  assert.equal((await login(target, { password: oldPassword })).status, 401);
  assert.equal((await login(target, { password: 'brand-new-pw' })).status, 200);
  target.password = 'brand-new-pw';
  // The old sign-in on the phone ends with the old password.
  assert.equal((await call('GET', '/api/native/mobile/replacement/bundles?firm=alphademo2', { token: ctx.pickupToken })).status, 401);
  ctx.pickupToken = (await login(target)).json.accessToken;

  const cloudReset = await call('POST', path(users.cloud.cloudId), { token: ctx.adminToken, body: { newPassword: 'cloud-new-pw' } });
  assert.equal(cloudReset.status, 200, cloudReset.text);
  assert.equal(db.prepare('SELECT password_algo FROM users WHERE id = ?').get(users.cloud.id).password_algo, 'scrypt');
  assert.equal((await login(users.cloud, { password: 'cloud-new-pw' })).status, 200);
  users.cloud.password = 'cloud-new-pw';
  assert.equal((await call('POST', path(`office-${users.admin.id}`), { token: ctx.adminToken, body: { newPassword: 'admin-new-pw' } })).status, 200);
  users.admin.password = 'admin-new-pw';
  ctx.adminToken = (await login(users.admin)).json.accessToken;
});

test('login throttle: reuses rateLimit.mjs buckets; a success clears the per-login bucket', async () => {
  const limited = startApp({ loginLimits: { login: { windowMs: 60_000, max: 3 }, loginIp: { windowMs: 60_000, max: 100 } } });
  const s = await limited.listen();
  try {
    const origin = `http://127.0.0.1:${s.address().port}`;
    const attempt = (password, username = users.pickup.username) => fetch(`${origin}/api/native/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password, client: 'replacement-android', firm: 'alphademo2' }) });
    assert.equal((await attempt('wrong-1')).status, 401);
    assert.equal((await attempt('wrong-2')).status, 401);
    assert.equal((await attempt(users.pickup.password)).status, 200); 
    assert.equal((await attempt('wrong-3')).status, 401);
    assert.equal((await attempt('wrong-4')).status, 401);
    assert.equal((await attempt('wrong-5')).status, 401);
    const blocked = await attempt(users.pickup.password); 
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get('retry-after')) >= 1);
    const body = await blocked.json();
    assert.equal(body.ok, false);
    assert.match(body.error, /^Too many wrong tries/);
    assert.equal((await attempt(users.beta.password, users.beta.username)).status, 200);
    advance(61);
    assert.equal((await attempt(users.pickup.password)).status, 200);
  } finally { await new Promise((resolve) => s.close(resolve)); }
  const byHost = startApp({ loginLimits: { login: { windowMs: 60_000, max: 100 }, loginIp: { windowMs: 60_000, max: 2 } } });
  const h = await byHost.listen();
  try {
    const origin = `http://127.0.0.1:${h.address().port}`;
    const attempt = (n) => fetch(`${origin}/api/native/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: `someone${n}`, password: 'x' }) });
    assert.equal((await attempt(1)).status, 401);
    assert.equal((await attempt(2)).status, 401);
    // The address is full, but a name nobody guessed yet keeps three tries of its own: one person cannot lock out the office.
    for (let i = 0; i < 3; i++) assert.equal((await attempt(3)).status, 401);
    assert.equal((await attempt(3)).status, 429);
  } finally { await new Promise((resolve) => h.close(resolve)); }
});

test('firm table override: a settings entry adds a firm, a null entry removes one', async () => {
  const custom = startApp({ getSettings: () => ({ nativePhoneFirmMap: { phonetest: SERVICE, betademo2: null } }) });
  const s = await custom.listen();
  try {
    const origin = `http://127.0.0.1:${s.address().port}`;
    const post = (route, body, token) => fetch(`${origin}${route}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
    const added = await post('/api/native/auth/login', { username: users.pickup.username, password: users.pickup.password, client: 'replacement-android', firm: 'phonetest' });
    assert.equal(added.status, 200);
    const j = await added.json();
    assert.equal(j.firm, 'phonetest');
    const sync = await post('/api/native/mobile/sync/batch', { firm: 'phonetest', items: [] }, j.accessToken);
    assert.equal((await sync.json()).firm, 'phonetest');
    const removed = await post('/api/native/auth/login', { username: users.beta.username, password: users.beta.password, client: 'replacement-android', firm: 'betademo2' });
    assert.equal(removed.status, 401);
  } finally { await new Promise((resolve) => s.close(resolve)); }
});

test('cloud ledger import: rows are re-keyed to the office firm, existing keys are kept', () => {
  const key = (n) => `replacement:replacement_bundle:imp-${RUN}-${n}`;
  const rows = [
    { company_id: 'alphademo2', idempotency_key: key(1), entity_type: 'replacement_bundle', canonical_ref: '41', last_applied_updated_at: '1760000000000', created_at: '2026-10-01T00:00:00.000Z' },
    { company_id: 'alphademo2', idempotency_key: key(2), entity_type: 'replacement_bundle_item', canonical_ref: '', last_applied_updated_at: '', created_at: '2026-10-01T00:00:00.000Z' },
    { company_id: 'betademo2', idempotency_key: key(3), entity_type: 'service_ticket_create', canonical_ref: '7', last_applied_updated_at: null, created_at: '2026-10-01T00:00:00.000Z' },
    { company_id: 'some-unmapped-company', idempotency_key: key(4), entity_type: 'replacement_bundle', canonical_ref: '9', last_applied_updated_at: 5, created_at: '2026-10-01T00:00:00.000Z' },
  ];
  try {
    assert.deepEqual(Api.importCloudLedgerRows(db, rows), { inserted: 4, skipped: 0 });
    assert.deepEqual(Api.importCloudLedgerRows(db, rows), { inserted: 0, skipped: 4 });
    const get = (n) => db.prepare('SELECT * FROM native_mobile_sync_ledger WHERE idempotency_key = ?').get(key(n));
    assert.equal(get(1).company_id, SERVICE);
    assert.equal(get(1).last_applied_updated_at, 1760000000000);
    assert.equal(get(2).canonical_ref, null);
    assert.equal(get(3).company_id, BETA);
    assert.equal(get(4).company_id, 'some-unmapped-company');
  } finally { db.prepare('DELETE FROM native_mobile_sync_ledger WHERE idempotency_key LIKE ?').run(`replacement:replacement_bundle:imp-${RUN}-%`); }
});

test('an imported ledger row lets a child entity find its bundle (the "bundle has not synced yet" trap)', async () => {
  const token = ctx.pickupToken;
  const uid = `u-${RUN}-imported`;
  const caseRow = CustomerOps.createReplacementCase({ firm: SERVICE, customerName: `Imported ${RUN}`, requestedItemName: 'x', reason: 'import test', author: 'phone-api-test' });
  const bundle = CustomerOps.createReplacementBundle({ firm: SERVICE, replacementId: caseRow.id, code: bundleCode('IMP'), partyName: `Imported ${RUN}`, author: 'phone-api-test' });
  assert.ok(bundle.ok, bundle.error);
  const orphan = await syncBatch(token, [{ idempotencyKey: `replacement:replacement_bundle_item:imp-${RUN}`, entityType: 'replacement_bundle_item', payload: { bundle_uid: uid, uid: `imp-${RUN}`, item_name: 'Imported item', quantity: 1, updated_at: T0 } }]);
  assert.equal(orphan.json.results[0].status, 'Failed');
  Api.importCloudLedgerRows(db, [{ company_id: 'alphademo2', idempotency_key: `replacement:replacement_bundle:${uid}`, entity_type: 'replacement_bundle', canonical_ref: String(bundle.id), last_applied_updated_at: T0, created_at: new Date().toISOString() }]);
  const fixed = await syncBatch(token, [{ idempotencyKey: `replacement:replacement_bundle_item:imp-${RUN}`, entityType: 'replacement_bundle_item', payload: { bundle_uid: uid, uid: `imp-${RUN}`, item_name: 'Imported item', quantity: 1, updated_at: T0 + 1 } }]);
  assert.equal(fixed.json.results[0].status, 'Synced', fixed.text);
  const rows = (await call('GET', '/api/native/mobile/replacement/bundles?firm=alphademo2', { token })).json.rows;
  assert.equal(rows.find((r) => r.code === bundleCode('IMP'))?.uid, uid, 'the phone gets its original uid back');
});

test('routes that do not exist here fall through (404), and JSON errors use the cloud shape', async () => {
  assert.equal((await call('GET', '/api/native/nothing-here')).status, 404);
  assert.equal((await call('GET', '/api/native/auth/login')).status, 404);
  const badJson = await call('POST', '/api/native/auth/login', { body: 1, raw: '{"a":' });
  assert.equal(badJson.status, 400);
  assert.deepEqual(badJson.json, { ok: false, error: 'Invalid JSON' });
});

test('imported accounts (cloud_user_map only): roles, primary UUID as id, secondary UUID refresh tokens', async () => {
  const u = users.mapped;
  const r = await login(u);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.user.id, u.primaryUuid);
  assert.equal(r.json.user.role, 'PICKUP', 'the cloud replacement_role is honoured although this module has no profile row');
  assert.deepEqual(r.json.permissions, ['create_tickets', 'update_tickets']);
  assert.equal(db.prepare('SELECT count(*) n FROM native_phone_user_profiles WHERE user_id = ?').get(u.id).n, 0);
  assert.equal((await syncBatch(r.json.accessToken, [])).status, 200);
  assert.equal(api.resolveContext(r.json.accessToken).identity.replacementCompany, 'alphademo2');

  const oldRefresh = crypto.randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO native_phone_refresh_tokens (token_hash, user_id, company_id, session_hash, created_at, expires_at) VALUES (?,?,?,?,?,?)')
    .run(sha256(oldRefresh), u.secondaryUuid, 'alphademo2', 'gone', new Date(clock).toISOString(), Math.floor(clock / 1000) + 86400);
  const refreshed = await call('POST', '/api/native/auth/refresh', { body: { refreshToken: oldRefresh, firm: 'alphademo2' } });
  assert.equal(refreshed.status, 200, refreshed.text);
  assert.equal(api.resolvePhoneBearer(refreshed.json.accessToken).id, u.id);

  Api.setPhoneProfile(db, u.id, { replacementRole: 'OFFICE', nativeRole: 'member' });
  assert.equal((await login(u)).json.user.role, 'OFFICE');
});

test('ledger rows imported verbatim under the cloud company id are re-keyed by ensureSchema', async () => {
  const uid = `u-${RUN}-cloudkeyed`;
  const caseRow = CustomerOps.createReplacementCase({ firm: SERVICE, customerName: `CloudKeyed ${RUN}`, requestedItemName: 'x', reason: 'rekey test', author: 'phone-api-test' });
  const bundle = CustomerOps.createReplacementBundle({ firm: SERVICE, replacementId: caseRow.id, code: bundleCode('RK'), partyName: `CloudKeyed ${RUN}`, author: 'phone-api-test' });
  assert.ok(bundle.ok, bundle.error);
  const insert = db.prepare('INSERT INTO native_mobile_sync_ledger (company_id, idempotency_key, entity_type, canonical_ref, last_applied_updated_at, created_at) VALUES (?,?,?,?,?,?)');
  const key = `replacement:replacement_bundle:${uid}`; const dupKey = `replacement:replacement_bundle:dup-${RUN}`;
  insert.run('alphademo2', key, 'replacement_bundle', String(bundle.id), T0, new Date().toISOString());   
  insert.run('alphademo2', dupKey, 'replacement_bundle', '1', 1, new Date().toISOString());
  insert.run(SERVICE, dupKey, 'replacement_bundle', '2', 2, new Date().toISOString());                       
  const item = () => ({ idempotencyKey: `replacement:replacement_bundle_item:rk-${RUN}`, entityType: 'replacement_bundle_item', payload: { bundle_uid: uid, uid: `rk-${RUN}`, item_name: 'Rekey item', quantity: 1, updated_at: T0 + 1 } });
  try {
    assert.equal((await syncBatch(ctx.pickupToken, [item()])).json.results[0].status, 'Failed', 'cloud-keyed rows are invisible until re-keyed');
    const result = Api.rekeyCloudLedger(db);
    assert.deepEqual(result, { moved: 1, dropped: 1 });
    assert.equal(db.prepare('SELECT canonical_ref FROM native_mobile_sync_ledger WHERE company_id = ? AND idempotency_key = ?').get(SERVICE, dupKey).canonical_ref, '2', 'the office-keyed row wins');
    assert.equal(db.prepare('SELECT count(*) n FROM native_mobile_sync_ledger WHERE company_id = ?').get('alphademo2').n, 0);
    assert.deepEqual(Api.rekeyCloudLedger(db), { moved: 0, dropped: 0 }, 'idempotent');
    assert.equal((await syncBatch(ctx.pickupToken, [item()])).json.results[0].status, 'Synced');
    insert.run('betademo2', `replacement:replacement_bundle:late-${RUN}`, 'replacement_bundle', '3', 3, new Date().toISOString());
    Api.ensureSchema(db);
    assert.equal(db.prepare('SELECT count(*) n FROM native_mobile_sync_ledger WHERE company_id = ? AND idempotency_key = ?').get(BETA, `replacement:replacement_bundle:late-${RUN}`).n, 1);
  } finally {
    db.prepare('DELETE FROM native_mobile_sync_ledger WHERE idempotency_key IN (?,?,?,?)').run(key, dupKey, `replacement:replacement_bundle:late-${RUN}`, `replacement:replacement_bundle_item:rk-${RUN}`);
  }
});

test('replacement web: a salesman is COLLECT, sees only his own, adds only for his shops', async () => {
  const r = await login(users.plain, { client: 'replacement-web' });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.user.role, 'COLLECT');
  assert.equal((await login(users.plain)).json.user.role, 'VIEWER', 'the old Android app does not know COLLECT');
  const token = r.json.accessToken;
  const uid = `col-${RUN}`;
  const refused = await syncBatch(token, [{ idempotencyKey: `replacement:replacement_bundle:${uid}`, entityType: 'replacement_bundle',
    payload: { uid, code: '7311', party_name: 'Someone Else Traders', party_ledger: 'Someone Else Traders', status: 'PICKED', picked_by_uid: r.json.user.id, updated_at: T0 } }]);
  assert.equal(refused.status, 403, refused.text);
  assert.match(refused.json.error, /your shops/);
  const note = await syncBatch(token, [{ idempotencyKey: `replacement:replacement_bundle_follow_up:${uid}`, entityType: 'replacement_bundle_follow_up', payload: { uid, bundle_uid: 'x', note: 'n' } }]);
  assert.equal(note.status, 403, note.text);
  const admin = await signIn(users.admin, { client: 'replacement-web' });
  const all = await call('GET', '/api/native/mobile/replacement/bundles?firm=alphademo2&company=alphademo2', { token: admin.accessToken });
  const mine = await call('GET', '/api/native/mobile/replacement/bundles?firm=alphademo2&company=alphademo2', { token });
  assert.equal(mine.status, 200, mine.text);
  assert.ok(mine.json.rows.every((row) => String(row.picked_by_uid) === String(r.json.user.id)), 'never the whole register');
  assert.ok(mine.json.rows.length <= all.json.rows.length);
});
