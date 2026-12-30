// Proves the real setup file on this computer without installing anything for real:
//   node installer/test-installer.mjs [test folder] [--phones]
// --phones also opens Avatar to the office network for a moment. Windows then asks about its firewall: press Cancel.
// Everything goes into the test folder. Windows settings (start-up, Apps list, firewall) are only written down, not changed.
// The windows are really made and photographed, but outside the screen. Pictures: <test folder>\shots.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { build } from './build-installer.mjs';

const T = path.resolve(process.argv.slice(2).find((a) => !a.startsWith('--')) || path.join(os.tmpdir(), 'avatar-installer-test'));
const PORT = 5660, PASSWORD = 'Moon-lamp-42';
const SHOTS = path.join(T, 'shots');
fs.rmSync(T, { recursive: true, force: true, maxRetries: 5 });
fs.mkdirSync(SHOTS, { recursive: true });
const dead = 'http://127.0.0.1:9';   // nothing real may be asked: no Tally, no AI, no Avatar Sync of this computer
const env = { ...process.env, LOCALAPPDATA: path.join(T, 'local'), OLLAMA_URL: dead, AVATAR_SYNC_BRIDGE_URL: dead, AVATAR_SYNC_BACKGROUND: '1', AVATAR_ORDER_AI: '0', CODEX_HOME: path.join(T, 'none'),
  AVATAR_SETUP_PASSWORD: PASSWORD };

const place = (name) => ({ dir: path.join(T, name, 'Programs', 'Avatar'), data: path.join(T, name, 'Avatar Data'), menu: path.join(T, name, 'links') });
function run(exe, args, { ok = 0 } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(exe, args, { env, stdio: 'ignore' });
    const timer = setTimeout(() => { p.kill(); reject(new Error(`${path.basename(exe)} ${args[0]} took too long`)); }, 400_000);
    p.on('error', reject);
    p.on('exit', (code) => { clearTimeout(timer); code === ok ? resolve() : reject(new Error(`${path.basename(exe)} ${args.join(' ')} ended with ${code}, not ${ok}`)); });
  });
}
const setup = (exe, at, auto, shots, more = {}) => run(exe, ['install', '--dir', at.dir, '--data', at.data, '--shortcuts', at.menu, '--name', 'Avatar test', '--port', String(more.port || PORT),
  '--print-only', '--no-browser', '--auto', auto, '--shots', path.join(SHOTS, shots)], more);
const avatar = (at, command, shots, press = 'yes') => run(path.join(at.dir, 'Avatar.exe'), [command, '--auto', press, '--shots', path.join(SHOTS, shots)]);
const read = (...p) => fs.readFileSync(path.join(...p), 'utf8');
const state = (at) => Object.fromEntries(read(at.data, 'running.txt').split(/\r?\n/).filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const api = async (at, page, body, token, host = '127.0.0.1') => {
  const r = await fetch(`http://${host}:${state(at).port}/api${page}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) });
  return { status: r.status, ...(await r.json()) };
};
const login = (at, password, host) => api(at, '/auth/login', { username: 'admin', password }, null, host);
const quiet = (at) => assert.rejects(fetch(`http://127.0.0.1:${state(at).port}/`), 'the server must be gone');
const windows = (at) => read(at.data, 'logs', 'would-change.log');
const version = (at) => read(at.dir, 'version.txt');
/** The programs running from the test folder, oldest first. */
const running = (at) => JSON.parse(execFileSync('powershell', ['-NoProfile', '-Command', `ConvertTo-Json @(Get-Process node,Avatar,'Avatar Sync' -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '${at.dir}*' } | Sort-Object StartTime | ForEach-Object { @{ id = $_.Id; name = $_.Name } })`]).toString() || '[]');
let n = 0;
async function step(name, work) { const at = Date.now(); await work(); console.log(`ok ${++n}  ${name} (${((Date.now() - at) / 1000).toFixed(1)} s)`); }

const all = [];
try {
  let first, newer, broken;
  await step('three setup files are built: 2.0.0, a newer one, and a newer one that is broken', async () => {
    const text = (files, to, edit) => files.map((f) => (f.to === to ? { to, text: edit(fs.readFileSync(f.from, 'utf8')) } : f));
    [first, newer, broken] = await Promise.all([
      process.env.AVATAR_SETUP_FILE || build({ out: path.join(T, 'setup1'), version: '2.0.0' }),
      build({ out: path.join(T, 'setup2'), version: '2.0.1' }),
      // It harms the database first and then falls over, the worst kind of bad update.
      build({ out: path.join(T, 'setup3'), version: '2.0.2', change: (files) => text(files, 'app/server/index.mjs', () => `import Database from 'better-sqlite3'; import path from 'node:path';
const db = new Database(path.join(process.env.AVATAR_DATA_ROOT, 'avatar_meta.db')); db.exec('DELETE FROM users'); db.close(); throw new Error('broken on purpose');`) }),
    ]);
  });

  const demo = place('demo'); all.push(demo);
  await step('fresh install with made-up books: the browser address answers and the demo password works', async () => {
    await setup(first, demo, 'demo', '1-demo');
    assert.equal(version(demo), '2.0.0');
    assert.equal(state(demo).port, String(PORT + 10));
    const me = await login(demo, 'admin123'); assert.equal(me.ok, true);
    const books = await api(demo, '/companies', null, me.token); assert.match(JSON.stringify(books), /Alpha Electricals/);
    for (const l of ['Open Avatar', 'Stop Avatar', 'Remove Avatar', 'Let phones connect', 'Change books']) assert.ok(fs.existsSync(path.join(demo.menu, 'Start menu', 'Avatar test', `${l}.lnk`)), l);
    assert.ok(fs.existsSync(path.join(demo.menu, 'Desktop', 'Open Avatar.lnk')));
    assert.match(windows(demo), /CurrentVersion\\Run : Avatar test = ".*Avatar\.exe" run/); assert.match(windows(demo), /Uninstall\\Avatar test : UninstallString/);
  });
  await step('the loyalty app runs beside it, and Avatar opens its admin', async () => {
    const me = await login(demo, 'admin123'); let open;
    for (let i = 0; i < 40 && !open?.url; i++) { open = await api(demo, '/scan/open', {}, me.token); if (!open.url) await new Promise((r) => setTimeout(r, 500)); }
    assert.equal(new URL(open.url).port, String(PORT + 15)); const page = await fetch(open.url); assert.equal(page.status, 200); assert.match(await page.text(), /<html/i);
  });
  await step('only one copy runs, however often it is started', async () => {
    const exe = path.join(demo.dir, 'Avatar.exe'), before = running(demo); assert.equal(before.filter((p) => p.name === 'Avatar').length, 1);
    await Promise.all([run(exe, ['run']), run(exe, ['run']), run(exe, ['open', '--auto', 'yes'])]);
    assert.deepEqual(running(demo), before);
  });

  const own = place('own'); all.push(own);
  let token;
  // Avatar Sync, when packed, may only ask a port where nothing listens, never the Tally of this computer.
  for (const at of [own, demo]) {
    fs.mkdirSync(path.join(at.data, 'sync'), { recursive: true });
    fs.writeFileSync(path.join(at.data, 'sync', 'settings.json'), JSON.stringify({ ip: '127.0.0.1', port: 5689 }));
  }
  await step('fresh install with own books: starts empty, and the password everybody knows does not work', async () => {
    await setup(first, own, 'own', '2-own');
    assert.equal(state(own).port, String(PORT));
    assert.equal((await login(own, 'admin123')).status, 401);
    const me = await login(own, PASSWORD); assert.equal(me.ok, true); assert.ok(!me.mustChangePassword); token = me.token;
    const books = await api(own, '/companies', null, token); assert.doesNotMatch(JSON.stringify(books), /Alpha/);
    assert.doesNotMatch(read(own.data, 'choices.txt') + read(own.data, 'logs', 'setup.log') + read(own.data, 'logs', 'avatar-own.log'), new RegExp(PASSWORD));
  });
  if (fs.existsSync(path.join(own.dir, 'sync'))) await step('Avatar Sync runs on the shared data folder and Avatar finds it', async () => {
    const at = Date.now(); let health;
    while (Date.now() - at < 60_000 && !health?.ok) { await new Promise((r) => setTimeout(r, 500)); health = await fetch(`http://127.0.0.1:${PORT + 7}/api/avatar-sync/health`).then((r) => r.json()).catch(() => null); }
    assert.equal(health?.app, 'Avatar Sync'); assert.ok(fs.existsSync(path.join(own.data, 'sync', 'avatar-sync.lock')));
    assert.equal(JSON.parse(read(own.data, 'sync', 'settings.json')).port, 5689);
  });
  await step('without a chosen password Avatar refuses to start', async () => {
    const at = path.join(T, 'nopass'); fs.mkdirSync(at);
    const p = spawn(path.join(own.dir, 'runtime', 'node.exe'), [path.join(own.dir, 'app', 'run', 'serve.mjs'), 'own', at, '5684', 'yes'], { env, stdio: ['pipe', 'ignore', 'ignore'] });
    assert.equal(await new Promise((r) => p.on('exit', r)), 3);
  });
  const office = Object.values(os.networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'))?.address;
  if (!process.argv.includes('--phones')) console.log('--   phones: not tried, add --phones');
  else await step('phones: closed at first, open after the shortcut, closed again after stopping', async () => {
    const outside = () => new Promise((r) => { const s = net.connect(Number(state(own).port), office); s.on('connect', () => { s.destroy(); r(true); }); s.on('error', () => r(false)); });
    assert.equal(await outside(), false);
    await avatar(own, 'phones', '3-phones');
    assert.equal(await outside(), true);
    assert.equal((await login(own, PASSWORD, office)).ok, true); assert.equal((await login(own, 'admin123', office)).status, 401);
    assert.match(windows(own), /as administrator: netsh advfirewall firewall add rule .*remoteip=localsubnet/);
    const f = path.join(own.data, 'choices.txt'); await avatar(own, 'stop', '4-stop'); await quiet(own);
    fs.writeFileSync(f, read(f).replace('phones=yes', 'phones=')); await avatar(own, 'open', '5-open'); assert.equal(await outside(), false);
  });
  await step('update: data and password stay, a safe copy is made, the new version runs', async () => {
    fs.writeFileSync(path.join(own.data, 'own', 'my-photo.jpg'), 'photo');
    await setup(newer, own, 'yes', '6-update');
    assert.equal(version(own), '2.0.1'); assert.equal((await login(own, PASSWORD)).ok, true);
    assert.equal(read(own.data, 'own', 'my-photo.jpg'), 'photo');
    const copies = fs.readdirSync(path.join(own.data, 'backups')); assert.equal(copies.length, 1);
    assert.ok(fs.statSync(path.join(own.data, 'backups', copies[0], 'own', 'avatar_meta.db')).size > 50_000);
    assert.ok(!fs.existsSync(`${own.dir}.old`) && !fs.existsSync(`${own.dir}.new`));
  });
  await step('broken update: the older version and the unharmed data come back', async () => {
    await setup(broken, own, 'yes', '7-broken', { ok: 2 });
    assert.equal(version(own), '2.0.1'); assert.equal((await login(own, PASSWORD)).ok, true, 'the users the bad version deleted are back');
    assert.ok(!fs.existsSync(`${own.dir}.old`) && !fs.existsSync(`${own.dir}.new`));
  });
  await step('an older setup file changes nothing', async () => { await setup(first, own, 'yes', '8-older', { ok: 1 }); assert.equal(version(own), '2.0.1'); assert.equal((await login(own, PASSWORD)).ok, true); });
  await step('port taken by another program: the next free one is used, remembered and shown', async () => {
    await avatar(own, 'stop', '9-stop');
    const other = net.createServer().listen(PORT, '127.0.0.1'); await new Promise((r) => other.on('listening', r));
    await avatar(own, 'open', '9-port');
    assert.equal(state(own).port, String(PORT + 1)); assert.match(state(own).note, new RegExp(`Another program uses ${PORT}`)); assert.equal((await login(own, PASSWORD)).ok, true);
    await avatar(own, 'stop', '9-stop'); await new Promise((r) => other.close(r)); await avatar(own, 'open', '9-again'); assert.equal(state(own).port, String(PORT + 1));
  });
  await step('Avatar comes back after a crash, and ends together with its helper', async () => {
    const before = running(own); process.kill(before.find((p) => p.name === 'node').id);   // the first one started is the server, the loyalty app is its child
    for (let i = 0; i < 120; i++) { await new Promise((r) => setTimeout(r, 500)); try { if ((await login(own, PASSWORD)).ok) break; } catch { /* still starting */ } }
    const after = running(own); assert.equal((await login(own, PASSWORD)).ok, true); for (const p of after) if (p.name === 'node') assert.ok(!before.some((b) => b.id === p.id));
    process.kill(after.find((p) => p.name === 'Avatar').id); await new Promise((r) => setTimeout(r, 1500)); assert.deepEqual(running(own).filter((p) => p.name !== 'Avatar Sync'), []);
    await avatar(own, 'open', '10-open');
  });
  await step('the program folder is never written to while running', async () => {
    const late = []; const since = fs.statSync(path.join(own.dir, 'version.txt')).mtimeMs + 60_000;
    const look = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) look(f); else if (fs.statSync(f).mtimeMs > since) late.push(f); } };
    look(own.dir); assert.deepEqual(late, []);
  });
  await step('remove: program and shortcuts go, business data stays', async () => {
    await avatar(own, 'remove', '11-remove');
    for (let i = 0; i < 80 && (fs.existsSync(own.dir) || !/Removed\./.test(read(own.data, 'logs', 'setup.log'))); i++) await new Promise((r) => setTimeout(r, 500));
    assert.ok(!fs.existsSync(own.dir)); await quiet(own);
    assert.ok(fs.statSync(path.join(own.data, 'own', 'avatar_meta.db')).size > 50_000); assert.equal(read(own.data, 'own', 'my-photo.jpg'), 'photo');
    assert.ok(!fs.existsSync(path.join(own.menu, 'Start menu', 'Avatar test')) && !fs.existsSync(path.join(own.menu, 'Desktop', 'Open Avatar.lnk')));
    assert.match(windows(own), /delete HKCU.*Run : Avatar test[\s\S]*delete HKCU.*Uninstall/);
  });
  await step('installed again over the kept data: the same password still opens it', async () => { await setup(newer, own, 'yes', '12-again'); assert.equal((await login(own, PASSWORD)).ok, true); });
  await step('stopping right after a start leaves no program behind', async () => {
    await avatar(own, 'stop', '13-stop'); assert.deepEqual(running(own), []);
    await avatar(own, 'open', '13-open'); await avatar(own, 'stop', '13-stop'); assert.deepEqual(running(own), []);
  });
  await step('from the made-up books to own books and back', async () => {
    await avatar(demo, 'books', '14-to-own', 'own'); assert.equal(state(demo).mode, 'own');
    const me = await login(demo, PASSWORD); assert.equal(me.ok, true); assert.doesNotMatch(JSON.stringify(await api(demo, '/companies', null, me.token)), /Alpha/);
    await avatar(demo, 'books', '15-to-demo', 'demo'); assert.equal(state(demo).mode, 'demo'); assert.equal((await login(demo, 'admin123')).ok, true);
    const left = running(demo).filter((p) => p.name === 'Avatar Sync'); assert.deepEqual(left, [], 'Avatar Sync belongs to the own books only');
  });
  console.log(`\nAll ${n} steps passed. Pictures of the windows: ${SHOTS}`);
} catch (e) {
  console.error(`\nFAILED after step ${n}:`, e);
  for (const at of all) for (const f of ['setup.log', 'avatar-own.log', 'avatar-demo.log']) try { console.error(`--- ${f}\n${read(at.data, 'logs', f).slice(-1500)}`); } catch { /* not made yet */ }
  process.exitCode = 1;
} finally {
  // Nothing of the test may stay behind: end what still runs from the test folder, and only that.
  for (const at of all) if (fs.existsSync(path.join(at.dir, 'Avatar.exe'))) await run(path.join(at.dir, 'Avatar.exe'), ['stop', '--auto', 'yes']).catch(() => {});
  for (const name of fs.readdirSync(T)) if (name !== 'shots' && !(process.exitCode && process.env.KEEP)) fs.rmSync(path.join(T, name), { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
}
