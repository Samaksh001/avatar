import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'loy-otp-'));
Object.assign(process.env, { SCAN_DATA: dir, OTP_MODE: 'httpsms', HTTPSMS_KEY: 'k-test', HTTPSMS_FROM: '98765 43210', SCAN_BRIDGE_SECRET: 'otp-test-secret-otp-test-secret', SCAN_PUBLIC_URL: 'https://scan.example' });
const { sendOtp } = await import('../lib/auth.mjs');

let pass = 0, fail = 0;
const check = (name, ok, info = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${name}`, info); } };
const realFetch = globalThis.fetch;
const sent = [];
let answer = 200;
globalThis.fetch = async (url, opts) => { sent.push({ url, opts }); return { ok: answer < 300, status: answer }; };

const r = await sendOtp('9811122233');
check('ok', r.ok === true && !r.devOtp, r);
check('one call', sent.length === 1);
check('url', sent[0]?.url === 'https://api.httpsms.com/v1/messages/send');
check('key header', sent[0]?.opts.headers['x-api-key'] === 'k-test');
const body = JSON.parse(sent[0]?.opts.body || '{}');
check('from +91', body.from === '+919876543210', body.from);
check('to +91', body.to === '+919811122233', body.to);
check('otp in text', /^\d{6} is your Avatar Loyalty code/.test(body.content), body.content);

answer = 500;
let err = null; try { await sendOtp('9811122244'); } catch (e) { err = e; }
check('failure is a clear 502', err?.status === 502 && /Could not send/.test(err.message), err);
answer = 200;

const A = await import('../lib/auth.mjs');
const { open, sqlNow } = await import('../lib/db.mjs');
const d = open();
const KEYS = ['OTP_MODE', 'NODE_ENV', 'SCAN_ALLOW_DEV_OTP', 'HTTPSMS_KEY', 'HTTPSMS_FROM', 'SMS_URL', 'SCAN_DEV'];
const setEnv = (o) => { for (const k of KEYS) delete process.env[k]; Object.assign(process.env, o); };
const fails = async (p) => { try { await p; return null; } catch (e) { return e; } };
const codeRow = (p) => d.prepare('SELECT * FROM otps WHERE phone=?').get(p);
const sends = (p) => d.prepare("SELECT COUNT(*) n FROM otp_events WHERE phone=? AND kind='send'").get(p).n;
const logged = []; const origErr = console.error; console.error = (...a) => { logged.push(a.join(' ')); };

setEnv({ OTP_MODE: 'phnoe' });
let e = await fails(sendOtp('9811100001', d));
check('B17 unknown mode: clear 503', e?.status === 503 && /not working/.test(e.message), e);
check('B17 unknown mode: loud error in the log', logged.some((l) => /SIGN-IN CODES ARE NOT WORKING/.test(l) && /phnoe/.test(l)), logged);
check('B17 unknown mode: no code made', !codeRow('9811100001'));
setEnv({});
check('B17 no mode at all: 503', (await fails(sendOtp('9811100001', d)))?.status === 503);
setEnv({ OTP_MODE: 'httpsms' });
const before = sent.length;
check('B17 httpsms with no key: 503, nothing sent', (await fails(sendOtp('9811100001', d)))?.status === 503 && sent.length === before);
setEnv({ OTP_MODE: 'sms', SMS_URL: 'https://sms.example/?to={phone}' });
check('B17 sms with no {otp} in SMS_URL: 503', (await fails(sendOtp('9811100001', d)))?.status === 503);
setEnv({ OTP_MODE: 'dev', NODE_ENV: 'production' });
check('B17 dev mode on a production server: refused', (await fails(sendOtp('9811100001', d)))?.status === 503 && !codeRow('9811100001'));
setEnv({ OTP_MODE: 'dev', NODE_ENV: 'production', SCAN_ALLOW_DEV_OTP: '1' });
check('B17 dev on production with the override: works', (await sendOtp('9811100001', d)).ok === true);
check('B17 otpConfig: dev is fine', A.otpConfig({ OTP_MODE: 'dev' }).problem === null && A.otpConfig({ OTP_MODE: 'phone' }).problem === null);
console.error = origErr;

setEnv({ OTP_MODE: 'dev', SCAN_DEV: '1' });
const addUser = (role, phone, status) => d.prepare("INSERT INTO users(role, phone, name, status, profile) VALUES (?,?,?,?,'{}')").run(role, phone, 'T ' + phone, status).lastInsertRowid;
addUser('retailer', '9811100010', 'blocked');
e = await fails(sendOtp('9811100010', d));
check('A1 blocked: 403 says blocked', e?.status === 403 && /blocked/.test(e.message), e);
check('A1 blocked: no code, no SMS', !codeRow('9811100010') && sends('9811100010') === 0 && !d.prepare("SELECT 1 FROM sms_out WHERE to_phone='9811100010'").get());
addUser('admin', '9811100012', 'rejected');
check('A1 rejected admin: no code', (await fails(sendOtp('9811100012', d)))?.status === 403);
addUser('electrician', '9811100011', 'rejected');
check('A1 rejected member still gets a code (to fix the details)', (await sendOtp('9811100011', d)).ok);

const t0 = Date.now();
const P = '9811100020';
const c1 = (await sendOtp(P, d, t0)).devOtp;
e = await fails(sendOtp(P, d, t0 + 10e3));
check('B14 cool-down: asking again at once is refused', e?.status === 429 && e.haveCode === true && e.retryInSec > 0 && /just sent/.test(e.message), e);
check('B14 cool-down: the first code still works', A.checkOtp(P, c1, d, t0 + 20e3, { consume: false }) === P);
let last = c1;
for (let k = 1; k < A.OTP_LIMITS.perHour; k++) last = (await sendOtp(P, d, t0 + k * 61e3)).devOtp;
check('B15 a new code replaces the old one once it went out', (await fails(Promise.resolve().then(() => A.checkOtp(P, c1, d, t0 + 5 * 61e3, { consume: false }))))?.status === 400);
e = await fails(sendOtp(P, d, t0 + 5 * 61e3));
check('B14 5 codes an hour per number', e?.status === 429 && e.haveCode === true && /newest code/.test(e.message), e);
check('B15 someone spamming the number cannot lock its owner out: the newest code still works 30 min later', A.checkOtp(P, last, d, t0 + 30 * 60e3, { consume: false }) === P);
check('B14 an hour after the first code, a new one may go', (await sendOtp(P, d, t0 + 3600e3 + 5e3)).ok);
// Day limit: 10 a day, spaced so the hour limit never bites.
const Q = '9811100022';
let qc;
for (let k = 0; k < A.OTP_LIMITS.perDay; k++) qc = (await sendOtp(Q, d, t0 + k * 15 * 60e3)).devOtp;
e = await fails(sendOtp(Q, d, t0 + 10 * 15 * 60e3));
check('B14 10 codes a day per number', e?.status === 429 && /hour/.test(e.message), e);
check('B14 signing in clears the number\'s counts', A.useOtp(Q, qc, d) === Q && (await sendOtp(Q, d, t0 + 10 * 15 * 60e3 + 1e3)).ok);
const S = '9811100023';
const s1 = (await sendOtp(S, d, t0)).devOtp;
setEnv({ OTP_MODE: 'phone' }); // no SMS phone paired: the send fails
e = await fails(sendOtp(S, d, t0 + 61e3));
check('B15 failed send: 503', e?.status === 503, e);
check('B15 failed send: the old code still works', A.checkOtp(S, s1, d, t0 + 62e3, { consume: false }) === S);
check('B15 failed send: not counted', sends(S) === 1, sends(S));
setEnv({ OTP_MODE: 'dev', SCAN_DEV: '1' });
const G = '9811100024';
let g = (await sendOtp(G, d, t0)).devOtp;
const wrong = (c) => String((+c + 1) % 1e6).padStart(6, '0');
for (let k = 0; k < 4; k++) await fails(Promise.resolve().then(() => A.checkOtp(G, wrong(g), d, t0 + 1e3)));
g = (await sendOtp(G, d, t0 + 61e3)).devOtp;
for (let k = 0; k < 6; k++) await fails(Promise.resolve().then(() => A.checkOtp(G, wrong(g), d, t0 + 62e3)));
e = await fails(Promise.resolve().then(() => A.checkOtp(G, g, d, t0 + 63e3)));
check('B15 10 wrong codes an hour, even across a resend: even the right code waits', e?.status === 429 && /wrong codes/.test(e.message), e);
g = (await sendOtp(G, d, t0 + 3600e3 + 2e3)).devOtp;
check('B15 an hour later the number signs in again', A.checkOtp(G, g, d, t0 + 3600e3 + 3e3) === G);

// ======================= part 3: the server =======================
setEnv({ OTP_MODE: 'dev', SCAN_DEV: '1' });
const { app } = await import('../server.mjs');
const server = app.listen(0); await new Promise((res) => server.once('listening', res));
const base = `http://127.0.0.1:${server.address().port}`;
const client = () => {
  let cookie = '';
  const call = async (p, b, method) => {
    const res = await realFetch(base + p, { method: method || (b === undefined ? 'GET' : 'POST'), redirect: 'manual', headers: { ...(b !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: b !== undefined ? JSON.stringify(b) : undefined });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const type = res.headers.get('content-type') || '';
    return { status: res.status, headers: res.headers, json: type.includes('json') ? await res.json() : null, text: type.includes('json') ? '' : await res.text() };
  };
  return { call, login: async (phone, role, join) => { const o = await call('/api/otp', { phone }); return call('/api/login', { phone, otp: o.json?.devOtp, role, join }); } };
};

const m = client();
check('A1 a pending member signs in (waiting screen)', (await m.login('9811100040', 'electrician', { name: 'Ram', consent: true })).json?.user?.status === 'pending');
const mid = d.prepare("SELECT id FROM users WHERE phone='9811100040'").get().id;
const code40 = (await client().call('/api/otp', { phone: '9811100040' })).json?.devOtp;
d.prepare("UPDATE users SET status='blocked' WHERE id=?").run(mid); // as if an admin blocked him, session not even removed
check('A1 blocked: an old session is no longer signed in', (await m.call('/api/me')).json?.user === null);
check('A1 blocked: member routes refuse', (await m.call('/api/my/wallet')).status === 401);
const lb = await client().call('/api/login', { phone: '9811100040', otp: code40, role: 'electrician' });
check('A1 blocked: login with a good code refused', lb.status === 403 && /blocked/.test(lb.json?.error), lb.json);
const ob = await client().call('/api/otp', { phone: '9811100040' });
check('A1 blocked: /api/otp says blocked, no SMS', ob.status === 403 && /blocked/.test(ob.json?.error) && !d.prepare("SELECT 1 FROM sms_out WHERE to_phone='9811100040'").get(), ob.json);
// A rejected member signs in only to fix the details and send them again.
const rj = client();
await rj.login('9811100041', 'retailer', { name: 'Shop', consent: true, shopName: 'Shop 41' });
d.prepare("UPDATE users SET status='rejected', note='Add the GST number' WHERE phone='9811100041'").run();
const rme = (await rj.call('/api/me')).json?.user;
check('A1 rejected: still signed in, sees the reason', rme?.status === 'rejected' && rme.rejectReason === 'Add the GST number', rme);
check('A1 rejected: wallet refused', (await rj.call('/api/my/wallet')).status === 403);
check('A1 rejected: may fix and resend', (await rj.call('/api/my/resubmit', { name: 'Shop', shopName: 'Shop 41' })).status !== 403);
// The cool-down answer tells the screen the code already sent still works.
const cd = client(); await cd.call('/api/otp', { phone: '9811100042' });
const cd2 = await cd.call('/api/otp', { phone: '9811100042' });
check('B14 /api/otp cool-down answer has haveCode and retryInSec', cd2.status === 429 && cd2.json?.haveCode === true && cd2.json.retryInSec > 0, cd2.json);

const SECRET = process.env.SCAN_BRIDGE_SECRET;
const now = Date.now();
const sso = (payload) => client().call(`/sso?t=${encodeURIComponent(A.signSso(payload, SECRET))}`);
const adminTok = A.signSso({ kind: 'admin', name: 'Owner', bi: 'u7', iat: now, exp: now + 120e3, nonce: 'n-admin-0001' }, SECRET);
let s = await client().call(`/sso?t=${encodeURIComponent(adminTok)}`);
check('B20 admin link (kind, iat, nonce) signs in', s.status === 302 && s.headers.get('location') === '/admin', s.status);
s = await client().call(`/sso?t=${encodeURIComponent(adminTok)}`);
check('B20 the same admin link twice is refused', s.status === 401);
check('B20 the refusal is a plain page with a way back', /text\/html/.test(s.headers.get('content-type')) && /already used/.test(s.text) && s.text.includes('<a href="/">'), s.text.slice(0, 200));
check('B20 a signed token of another shape is never an admin', (await sso({ name: 'x', bi: 'u1', exp: now + 60e3, ledger: 'Shop' })).status === 401);
check('B20 v:2 is not an admin either', (await sso({ v: 2, name: 'x', bi: 'u1', exp: now + 60e3, nonce: 'n-v2-000001', iat: now })).status === 401);
check('B20 admin link with no nonce refused', (await sso({ kind: 'admin', name: 'x', bi: 'u1', iat: now, exp: now + 60e3 })).status === 400);
check('B20 no expiry refused', (await sso({ kind: 'admin', name: 'x', bi: 'u1', iat: now, nonce: 'n-noexp-001' })).status === 401);
check('B20 a link made over 10 minutes ago refused', (await sso({ kind: 'admin', name: 'x', bi: 'u1', iat: now - 11 * 60e3, exp: now + 60e3, nonce: 'n-old-00001' })).status === 401);
check('B20 a link valid for hours refused', (await sso({ kind: 'admin', name: 'x', bi: 'u1', iat: now, exp: now + 3 * 3600e3, nonce: 'n-long-0001' })).status === 401);
check('B20 retailer link with no iat refused', (await sso({ v: 1, ledger: 'L', firm: 'F', exp: Math.floor(now / 1000) + 60, nonce: 'n-noiat-001' })).status === 400);
const legacy = A.signSso({ name: 'Owner', bi: 'u1', exp: now + 120e3 }, SECRET);
s = await client().call(`/sso?t=${encodeURIComponent(legacy)}`);
check('B20 an old admin link with no one-time value is refused', s.status === 401, s.status);
check('B20 a broken link is a page, not raw text', /text\/html/.test((await client().call('/sso?t=abc')).headers.get('content-type')));

const h = await client().call('/healthz');
check('E64 healthz: 200, database answers, OTP mode shown', h.status === 200 && h.json?.ok === true && h.json.db === true && h.json.otp?.mode === 'dev' && h.json.otp.ok === true && !('smsPhone' in h.json), h.json);

server.close();
console.log(`otp: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
