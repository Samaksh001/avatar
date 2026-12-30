import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'loy-twa-'));
Object.assign(process.env, { SCAN_DATA: dir, SCAN_DEV: '1', OTP_MODE: 'dev', SCAN_ADMIN_PHONES: '9811111111', SCAN_BRIDGE_SECRET: 'test-secret-twa', SCAN_PUBLIC_URL: 'https://scan.example' });

let pass = 0, fail = 0;
const check = (name, ok, info = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${name}`, info === '' ? '' : JSON.stringify(info).slice(0, 400)); } };

const { app } = await import('../server.mjs');
const { close } = await import('../lib/db.mjs');
const server = app.listen(0); await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;

check('assetlinks: none until the company has its own app', (await fetch(`${base}/.well-known/assetlinks.json`)).status === 404);
writeFileSync(path.join(dir, 'assetlinks.json'), JSON.stringify([{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: 'com.example.shop', sha256_cert_fingerprints: [Array(32).fill('AB').join(':')] } }]));
const r = await fetch(`${base}/.well-known/assetlinks.json`);
const body = await r.json().catch(() => null);
check('assetlinks: 200 JSON, not a page', r.status === 200 && /json/.test(r.headers.get('content-type') || ''), r.status);
const t = body?.[0]?.target;
check('assetlinks: names the company\'s app', body?.[0]?.relation?.includes('delegate_permission/common.handle_all_urls') && t?.namespace === 'android_app' && t?.package_name === 'com.example.shop', body);
check('assetlinks: at least one SHA-256 fingerprint', Array.isArray(t?.sha256_cert_fingerprints) && t.sha256_cert_fingerprints.length > 0 && t.sha256_cert_fingerprints.every((f) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(f)), t);
check('camera still allowed for the QR scanner', /camera=\(self\)/.test(r.headers.get('permissions-policy') || ''), r.headers.get('permissions-policy'));
const home = await fetch(`${base}/login`);
check('pages still allow the camera', /camera=\(self\)/.test(home.headers.get('permissions-policy') || ''));

const post = (h, b) => fetch(`${base}/api/bridge/sms-notice`, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(b) });
const noSecret = await post({}, { to: '9812345678', body: 'x' });
check('sms-notice: refused without the secret', noSecret.status >= 400, noSecret.status);
const wrong = await post({ 'x-scan-secret': 'nope' }, { to: '9812345678', body: 'x' });
check('sms-notice: refused with a wrong secret', wrong.status >= 400, wrong.status);
const okRes = await post({ 'x-scan-secret': 'test-secret-twa' }, { to: '+91 98123 45678', body: 'New lead: test' });
const okBody = await okRes.json().catch(() => null);
check('sms-notice: Avatar can queue one owner alert (dev mode keeps it here)', okRes.status === 200 && okBody?.status === 'dev', okBody);
const badTo = await post({ 'x-scan-secret': 'test-secret-twa' }, { to: '12345', body: 'x' });
check('sms-notice: a bad number is refused', badTo.status === 400, badTo.status);
const st = (h, q) => fetch(`${base}/api/bridge/sms-notice/status?ids=${q}`, { headers: h });
check('sms status: refused without the secret', (await st({}, okBody.id)).status >= 400);
const stBody = await (await st({ 'x-scan-secret': 'test-secret-twa' }, `${okBody.id},999999,abc`)).json();
check('sms status: only the asked message, no number or text', stBody.rows.length === 1 && stBody.rows[0].status === 'dev' && !('to_phone' in stBody.rows[0]) && !('body' in stBody.rows[0]), stBody);
const js = readFileSync(new URL('../public/js/app.js', import.meta.url), 'utf8');
check('the app is remembered per tab from ?from=app', js.includes("sessionStorage.setItem('loy.inApp', '1')") && js.includes("'%APP_URL%/start'"));
const me = readFileSync(new URL('../public/js/me.js', import.meta.url), 'utf8');
check('electrician account: switch row only inside the app', me.includes('${inShopApp() ? `<li><a class="f-row" href="${APP_START}?switch=1"'));

server.close(); close();
try { rmSync(dir, { recursive: true, force: true }); } catch { }
console.log(`twa1213: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
