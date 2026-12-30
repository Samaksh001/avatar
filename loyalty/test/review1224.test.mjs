import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const dir = mkdtempSync(path.join(tmpdir(), 'loy-rev-'));
const P = '9000000124', CODE = '482913';
const env = { SCAN_DATA: dir, SCAN_DEV: '1', OTP_MODE: 'dev', SCAN_TEST: '1', SCAN_ADMIN_PHONES: '9811111111', SCAN_BRIDGE_SECRET: 'x-test', SCAN_REVIEW_PHONE: P, SCAN_REVIEW_CODE: CODE };
Object.assign(process.env, env);
let pass = 0, fail = 0;
const check = (n, ok, i = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${n}`, JSON.stringify(i).slice(0, 300)); } };
const script = fileURLToPath(new URL('../scripts/add-review-electrician.mjs', import.meta.url));
const make = () => execFileSync(process.execPath, [script], { env: { ...process.env } }).toString();

const { app } = await import('../server.mjs');
const { open, close } = await import('../lib/db.mjs');
const Sms = await import('../lib/smsPhone.mjs');
const Rev = await import('../lib/review.mjs');
const db = open();
const server = app.listen(0); await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
const call = async (method, p, body, cookie) => {
  const r = await fetch(base + p, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null), cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
};
const users = () => db.prepare('SELECT COUNT(*) n FROM users').get().n;

const before = users();
let r = await call('POST', '/api/login', { phone: P, otp: CODE, role: 'retailer', join: { name: 'X', consent: true } });
check('not set up yet: refused, no account made', r.status === 404 && users() === before, r);
check('script makes it', /made/.test(make()));
check('script twice makes one', /already/.test(make()) && users() === before + 1);

r = await call('POST', '/api/otp', { phone: P });
check('asking for a code works and sends nothing', r.status === 200 && !r.body.devOtp && db.prepare('SELECT COUNT(*) n FROM otps').get().n === 0 && db.prepare('SELECT COUNT(*) n FROM sms_out').get().n === 0, r);
r = await call('POST', '/api/login', { phone: P, otp: '000000', role: 'electrician' });
check('wrong code refused', r.status === 400, r);
r = await call('POST', '/api/login', { phone: P, otp: CODE, role: 'retailer', join: { name: 'X', consent: true } });
check('any role asked for = the demo electrician', r.status === 200 && r.body.user.role === 'electrician', r);
r = await call('POST', '/api/login', { phone: `+91 ${P}`, otp: CODE, role: 'electrician' });
check('the code works again', r.status === 200, r);
const ck = r.cookie;
for (const p of ['/api/me', '/api/my/wallet', '/api/my/badges', '/api/my/catalogue', '/api/my/gifts', '/api/my/notices', '/api/my/help', '/api/my/kyc', '/api/my/calc', '/api/my/leaderboard', '/api/my/sites', '/api/my/claims']) {
  r = await call('GET', p, null, ck); check(`looks at ${p}`, r.status === 200, r);
}
const count = () => ['users', 'scans', 'points', 'payouts', 'complaints', 'flags', 'sites'].map((t) => db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n).join();
const c0 = count();
for (const p of ['/api/scan', '/api/profile', '/api/my/delete', '/api/my/payout', '/api/my/payto', '/api/my/kyc', '/api/my/help', '/api/my/gifts', '/api/my/sites', '/api/my/resubmit', '/api/scan/', '/API/scan']) {
  r = await call('POST', p, { code: 'ABC', name: 'x' }, ck); check(`refused: ${p}`, r.status === 403 && /demo/.test(r.body?.error || ''), r);
}
check('nothing changed', count() === c0, [c0, count()]);
r = await call('GET', '/api/admin/sms', null, ck); check('no admin', r.status === 403 || r.status === 401, r);
process.env.OTP_MODE = 'phone'; delete process.env.SCAN_TEST;
check('no notice SMS leaves for it', Sms.notify(db, { to: P, body: 'x' }).status === 'dev');
process.env.OTP_MODE = 'dev'; process.env.SCAN_TEST = '1';

// Ordinary members are untouched.
r = await call('POST', '/api/otp', { phone: '9812345670' });
check('a normal number still gets its own code', r.status === 200 && /^\d{6}$/.test(r.body.devOtp || ''), r);
const own = r.body.devOtp;
check('the fixed code does not open a normal number', (await call('POST', '/api/login', { phone: '9812345670', otp: CODE === own ? '111111' : CODE, role: 'electrician', join: { name: 'A', consent: true } })).status === 400);
r = await call('POST', '/api/login', { phone: '9812345670', otp: own, role: 'electrician', join: { name: 'A', consent: true } });
check('a normal electrician joins as before', r.status === 200, r);
check('a normal member may still save', (await call('POST', '/api/profile', { name: 'B' }, r.cookie)).status !== 403);

check('off without a code', Rev.reviewPhone({ SCAN_REVIEW_PHONE: P }) === null);
check('off for an admin number', Rev.reviewPhone({ SCAN_REVIEW_PHONE: P, SCAN_REVIEW_CODE: CODE, SCAN_ADMIN_PHONES: `9811111111,${P}` }) === null);
server.close(); close(); rmSync(dir, { recursive: true, force: true });
console.log(`review1224: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
