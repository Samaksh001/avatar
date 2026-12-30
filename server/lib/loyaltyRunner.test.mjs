// Starts the real loyalty app as a child on a private port with a throw-away data folder.
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// The test runner has already fixed the data folder; this test needs its own, so it starts itself again.
if (process.execArgv.includes('--import')) {
  const env = { ...process.env }; delete env.AVATAR_TEST_DATA_ROOT; delete env.AVATAR_DATA_ROOT;
  process.exit(spawnSync(process.execPath, [process.argv[1]], { env, stdio: 'inherit' }).status ?? 1);
}

const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'avatar-loy-'));
const port = await freePort(), avatarPort = await freePort();
Object.assign(process.env, { AVATAR_DATA_ROOT: root, AVATAR_UNDER_TEST: '1', AVATAR_LOYALTY: 'on', AVATAR_LOYALTY_PORT: String(port), PORT: String(avatarPort), WHATSAPP_ACCESS_TOKEN: 'must-stay-here' });
for (const k of ['SCAN_URL', 'SCAN_BRIDGE_SECRET']) delete process.env[k];

let pass = 0, fail = 0;
const check = (name, ok, info = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${name}`, info); } };
const until = async (fn, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 100)); } return false; };
const answers = (p = '/healthz') => fetch(`http://127.0.0.1:${port}${p}`).then((r) => r.ok, () => false);

const keys = [];
const avatar = http.createServer((req, res) => { keys.push(req.headers['x-scan-secret']); res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(req.url.endsWith('/profile') ? { ok: true, profile: { app: 'Quasar' } } : { ok: true, rows: [] })); }).listen(avatarPort, '127.0.0.1');

const L = await import('./loyaltyRunner.mjs');
check('nothing is offered before it runs', L.loyaltyLink().url === '');
L.startLoyalty();
check('it starts and says so', await until(() => L.loyaltyStatus().state === 'running'), L.loyaltyStatus());
const link = L.loyaltyLink();
check('a secret is made by itself', link.secret.length >= 32 && JSON.parse(fs.readFileSync(path.join(root, 'scan-bridge.json'), 'utf8')).secret === link.secret);
check('the address people open, and the one the server calls', link.url === `http://localhost:${port}` && link.call === `http://127.0.0.1:${port}`);
check('its data is in <data>/loyalty', fs.existsSync(path.join(root, 'loyalty', 'scan.db')));
check('it asks this server for the company name, with the key', await until(() => keys.includes(link.secret)) && await until(async () => (await (await fetch(`${link.call}/`)).text()).includes('Quasar')));

const { signScanLink, scanConfig } = await import('./scanBridge.mjs');
const now = Date.now();
const sso = await fetch(`${scanConfig().call}/sso?t=${encodeURIComponent(signScanLink({ kind: 'admin', name: 'Owner', bi: 'u1', iat: now, exp: now + 60e3, nonce: 'n-runner-0001' }, link.secret))}`, { redirect: 'manual' });
check('the admin link signs in', sso.status === 302 && sso.headers.get('location') === '/admin', sso.status);
const cookie = sso.headers.get('set-cookie').split(';')[0];
const ask = await fetch(`${link.call}/api/otp`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"phone":"9000000001"}' });
const said = await ask.text();
check('with no SMS set up nobody gets a code, and none is shown', ask.status === 503 && !/\b\d{6}\b/.test(said), said);

// it dies by itself: it comes back
const pid = (await fetch(`${link.call}/healthz`).then((r) => r.json())).pid;
if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(L.childId()), '/F'], { windowsHide: true }); else process.kill(L.childId(), 'SIGKILL');
check('the public page does not give the process number', pid === undefined);
check('it is seen as down', await until(() => L.loyaltyStatus().state === 'starting', 5000));
check('it comes back by itself', await until(() => L.loyaltyStatus().state === 'running'));
check('the admin is still signed in after that', (await fetch(`${link.call}/api/me`, { headers: { cookie } }).then((r) => r.json())).user?.role === 'admin');

let refused = 0; for (const a of ['http://shop.test', 'javascript:alert(1)', 'https://loyalty.shop.co/path', 'https://localhost', 'https://192.168.1.5']) await L.setLoyalty({ webAddress: a }).catch((e) => { refused += e.status === 400; });
check('a wrong web address is refused', refused === 5, refused);
await L.setLoyalty({ webAddress: 'https://loyalty.shop.co/' }); await until(() => L.loyaltyStatus().state === 'running');
check('the web address is used, and kept', L.loyaltyLink().url === 'https://loyalty.shop.co' && L.loyaltyLink().call === `http://127.0.0.1:${port}`);
await L.setLoyalty({ on: false });
check('switched off: it is down', !(await answers()) && L.loyaltyStatus().state === 'stopped' && L.loyaltyLink().url === '');
L.startLoyalty();
check('switched off: a server start leaves it off', L.loyaltyStatus().state === 'stopped');

// the port is taken by another program
const squatter = net.createServer().listen(port, '127.0.0.1'); await new Promise((r) => squatter.once('listening', r));
await L.setLoyalty({ on: true });
check('a taken port is said in plain words', await until(() => /used by another program/.test(L.loyaltyStatus().error), 15000), L.loyaltyStatus());
check('and the other program is never sent the key', L.loyaltyLink().call === '');
squatter.close();
check('when the port is free again it starts', await until(() => L.loyaltyStatus().state === 'running', 30000));

const log = fs.readFileSync(path.join(root, 'loyalty', 'loyalty.log'), 'utf8');
check("the server's other keys never reach it", !log.includes('must-stay-here') && !L.envFor().WHATSAPP_ACCESS_TOKEN && L.envFor().NODE_ENV === 'production' && !L.envFor().SCAN_DEV);
await L.stopLoyalty();
check('it goes down with the server', !(await answers()));

// the server is ended hard: the child must not stay behind
const helper = path.join(root, 'parent.mjs');
fs.writeFileSync(helper, `const L = await import(${JSON.stringify(new URL('./loyaltyRunner.mjs', import.meta.url).href)}); L.startLoyalty(); setInterval(() => { if (L.loyaltyStatus().state === 'running') process.kill(process.pid, 'SIGKILL'); }, 50);`);
spawnSync(process.execPath, [helper], { env: process.env, timeout: 30000, windowsHide: true });
check('the server killed: the loyalty app closes too', await until(async () => !(await answers()), 8000));

avatar.close();
await new Promise((r) => setTimeout(r, 300));
fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
console.log(`loyalty runner: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
