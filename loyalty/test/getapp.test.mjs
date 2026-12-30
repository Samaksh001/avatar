import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'loy-getapp-'));
Object.assign(process.env, { SCAN_DATA: dir, SCAN_DEV: '1', OTP_MODE: 'dev', SCAN_ADMIN_PHONES: '9811111111', SCAN_BRIDGE_SECRET: 'test-secret-getapp', SCAN_PUBLIC_URL: 'https://scan.example' });

let pass = 0, fail = 0;
const check = (name, ok, info = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${name}`, info === '' ? '' : JSON.stringify(info).slice(0, 400)); } };

const { app } = await import('../server.mjs');
const { close } = await import('../lib/db.mjs');
const { signSso } = await import('../lib/auth.mjs');
const server = app.listen(0); await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;

const CHROME = 'Mozilla/5.0 (Linux; Android 14; V2207) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const OLD_APP_WEBVIEW = `${CHROME.replace('Chrome/131', 'Version/4.0 Chrome/131')} AvatarShopApp/1.4.0`;
const NEW_APP_WEBVIEW = `${CHROME.replace('Chrome/131', 'Version/4.0 Chrome/131')} AvatarShopApp/1.6.0`;
const PC = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
let n = 0;
const token = () => signSso({ v: 1, ledger: 'Getapp Shop', firm: 'Beta Pipes', name: 'Getapp Shop', mobile: '9822200077', town: 'Sampur', iat: Date.now(), exp: Date.now() + 60e3, nonce: `nonce-getapp-${++n}` }, 'test-secret-getapp');
const open = (t, ua, extra = '') => fetch(`${base}/sso?t=${encodeURIComponent(t)}&next=/me${extra}`, { redirect: 'manual', headers: { 'user-agent': ua } });

// ---------- the files ----------
const none = await fetch(`${base}/get/shop.apk`);
check('no file yet: 404, not the home page', none.status === 404);
mkdirSync(path.join(dir, 'apps'), { recursive: true });
writeFileSync(path.join(dir, 'apps', 'shop.apk'), Buffer.from('PK-retailer-test'));
const got = await fetch(`${base}/get/shop.apk`);
check('the retailer app downloads', got.status === 200 && (await got.text()) === 'PK-retailer-test');
check('as an Android app file', got.headers.get('content-type') === 'application/vnd.android.package-archive', got.headers.get('content-type'));
check('saved as shop.apk', /attachment; filename="shop\.apk"/.test(got.headers.get('content-disposition') || ''), got.headers.get('content-disposition'));
check('an unknown name is refused', (await fetch(`${base}/get/scan.db`)).status === 404);
check('no way out of the folder', (await fetch(`${base}/get/..%2Fscan.db`)).status === 404);
check('no object keys as names', (await fetch(`${base}/get/constructor`)).status === 404);

const t1 = token();
const page = await open(t1, CHROME);
const html = await page.text();
check('Chrome on Android gets the new-app page', page.status === 200 && html.includes('Open Loyalty inside the Avatar shop app'));
check('it offers the download', html.includes('href="/get/shop.apk"'));
check('it is not signed in yet (no cookie)', !page.headers.get('set-cookie'));
check('the page is never cached', /no-store/.test(page.headers.get('cache-control') || ''));
const cont = html.match(/class="btn line" href="([^"]+)"/)?.[1]?.replace(/&amp;/g, '&');
check('it offers to continue here', !!cont && cont.includes('here=1') && cont.includes('next=%2Fme'), cont);
const go = await fetch(`${base}${cont}`, { redirect: 'manual', headers: { 'user-agent': CHROME } });
check('continue: the same link still signs in', go.status === 302 && /\/me$/.test(go.headers.get('location') || '') && !!go.headers.get('set-cookie'), go.status);
const twice = await fetch(`${base}${cont}`, { redirect: 'manual', headers: { 'user-agent': CHROME } });
check('and only once', twice.status >= 400 && !twice.headers.get('set-cookie'), twice.status);

// ---------- inside the app, on a computer: straight in, as before ----------
for (const [name, ua] of [['the new app', NEW_APP_WEBVIEW], ['an old app WebView (redirects in place)', OLD_APP_WEBVIEW], ['a computer', PC]]) {
  const r = await open(token(), ua);
  check(`${name}: signed in straight away`, r.status === 302 && !!r.headers.get('set-cookie'), r.status);
}
// A bad link still shows the plain error page, never the new-app page.
const bad = await open(signSso({ v: 1, ledger: 'x', exp: Date.now() + 60e3, nonce: 'n-bad' }, 'wrong'), CHROME);
check('a forged link is refused in Chrome too', bad.status === 401 && !(await bad.text()).includes('Get the new app'));

server.close(); close();
try { rmSync(dir, { recursive: true, force: true }); } catch { }
console.log(`getapp: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
