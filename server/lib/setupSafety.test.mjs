// The first-setup and health fixes: no request stops the server, backups stay small and old days stay, AI keys are locked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const own = fs.mkdtempSync(path.join(os.tmpdir(), 'avatar-setup-'));
process.env.AVATAR_DATA_ROOT ||= own;
process.env.AVATAR_SECRET_KEY = 'only-for-this-test';
for (const k of ['NVIDIA_API_KEY', 'GROQ_API_KEY', 'AVATAR_PUBLIC_APP_URL', 'AVATAR_WHATSAPP_SECRETS_FILE']) delete process.env[k];
const { DATA_ROOT: root } = await import('../appPaths.mjs'); // the test runner has its own copy
const { stayUp } = await import('./stayUp.mjs');
const { default: express } = await import('express');
const Backup = await import('./backup.mjs');
const Ai = await import('./llmGateway.mjs');
const Ollama = await import('./ollamaAdapter.mjs');
const Secrets = await import('./whatsappSecrets.mjs');
const { checkSetupPublicUrl } = await import('./setupPublicUrlCheck.mjs');
const { publicAppUrl } = await import('./webAddress.mjs');
const { saveSettings } = await import('../config.mjs');
const { default: JSZip } = await import('jszip');
test.after(() => { try { fs.rmSync(own, { recursive: true, force: true }); } catch {} });
const names = async (file) => Object.keys((await JSZip.loadAsync(fs.readFileSync(file))).files);

test('an async route that fails gets a normal error answer', async () => {
  const app = express();
  app.get('/late', async () => { await null; throw new Error('late'); });
  app.get('/now', () => { throw new Error('now'); });
  app.get('/fine', async (req, res) => res.json({ ok: true }));
  app.use((e, req, res, next) => (res.headersSent ? next(e) : res.status(500).json({ error: e.message })));
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const get = async (p) => { const r = await fetch(`http://127.0.0.1:${server.address().port}${p}`); return [r.status, await r.json()]; };
  assert.deepEqual(await get('/late'), [500, { error: 'late' }]);
  assert.deepEqual(await get('/now'), [500, { error: 'now' }]);
  assert.deepEqual(await get('/fine'), [200, { ok: true }]);
  server.close();
});

test('an error nobody caught is written down and does not stop the program', () => {
  const on = new EventEmitter(), said = [];
  stayUp({ on, log: (...a) => said.push(a.join(' ')) });
  on.emit('uncaughtException', new Error('one'));
  on.emit('unhandledRejection', new Error('two'));
  assert.equal(said.length, 2);
  assert.match(said[0], /one/);
});

test('backups never hold other backups, also when they are kept in the data folder itself', async () => {
  fs.writeFileSync(path.join(root, 'orders.json'), '{"a":1}');
  assert.equal(Backup.setFolder(root).ok, true);
  fs.mkdirSync(path.join(root, '.making-old'));
  fs.writeFileSync(path.join(root, '.making-old', 'part.zip'), 'half');
  fs.writeFileSync(path.join(root, 'avatar-backup-2030-01-01-010101 (1).zip'), 'copy');
  const first = await Backup.backUp(new Date(2030, 0, 5, 9, 0, 0));
  const second = await Backup.backUp(new Date(2030, 0, 6, 9, 0, 0));
  assert.equal(first.ok && second.ok, true);
  const inside = await names(path.join(root, second.name));
  assert.ok(inside.includes('data/orders.json'));
  assert.deepEqual(inside.filter((n) => /avatar-backup|\.making-|part\.zip/.test(n)), []);
});

test('books are in the backup also when the backups are kept in the books folder', async () => {
  const books = path.join(root, 'companies');
  fs.mkdirSync(path.join(books, 'Quasar'), { recursive: true });
  fs.writeFileSync(path.join(books, 'Quasar', 'note.json'), '{}');
  assert.equal(Backup.setFolder(books).ok, true);
  const made = await Backup.backUp(new Date(2030, 0, 7, 9, 0, 0));
  assert.ok((await names(path.join(books, made.name))).includes('data/companies/Quasar/note.json'));
  Backup.setFolder('');
});

test('many copies made by hand on one day do not push out the older days', () => {
  const file = (d, t) => ({ name: `avatar-backup-2030-01-${String(d).padStart(2, '0')}-${t}.zip` });
  const nights = [9, 8, 7, 6, 5, 4, 3, 2].map((d) => file(d, '020000'));
  const byHand = Array.from({ length: 12 }, (_, i) => file(9, `15${String(59 - i).padStart(2, '0')}00`));
  const gone = new Set(Backup.tooOld([...byHand, ...nights]).map((f) => f.name));
  const left = [...byHand, ...nights].filter((f) => !gone.has(f.name));
  assert.deepEqual([...new Set(left.map((f) => f.name.slice(22, 24)))], ['09', '08', '07', '06', '05', '04', '03']);
  assert.equal(left.filter((f) => f.name.includes('01-09')).length, 1 + Backup.KEEP_EXTRA);
  assert.ok(!gone.has(byHand[0].name), 'the newest copy stays');
});

test('AI keys are locked in the file, old open ones at the first read, and still work', () => {
  const A = 'made-up-groq-key-000111', B = 'made-up-nvidia-key-000222', C = 'made-up-cloud-token-000333';
  fs.mkdirSync(path.dirname(Ai.KEY_FILE), { recursive: true });
  fs.writeFileSync(Ai.KEY_FILE, JSON.stringify({ groq: A, cloudflare: { token: C, accountId: 'a'.repeat(32) } }));
  Ai.reloadKeys();
  const has = () => Ai.status().filter((p) => p.hasKey && p.id !== 'ollama').map((p) => p.id).sort();
  assert.deepEqual(has(), ['cloudflare', 'groq']);
  let text = fs.readFileSync(Ai.KEY_FILE, 'utf8');
  for (const v of [A, C, 'a'.repeat(32)]) assert.ok(!text.includes(v), 'an open key is still in the file');
  assert.equal(Ai.saveKeys({ nvidia: B }).ok, true);
  text = fs.readFileSync(Ai.KEY_FILE, 'utf8');
  assert.ok(!text.includes(B));
  assert.deepEqual(has(), ['cloudflare', 'groq', 'nvidia']);
  assert.equal(Ai.saveKeys({ remove: 'groq' }).ok, true);
  assert.deepEqual(has(), ['cloudflare', 'nvidia']);
});

test('a saved AI key is not a running local AI, and is not called working before an answer', async () => {
  assert.equal(await Ollama.isLocalRunning(), false);
  assert.deepEqual(Ollama.outsideServices().map((p) => p.state), ['not checked', 'not checked']);
});

test('the key file counts as saved only while a key is in it', () => {
  const good = { phoneNumberId: '100000000000001', wabaId: '200000000000002', appId: '300000000000003', accessToken: 'x1Y2'.repeat(20), appSecret: 'ab'.repeat(16), verifyToken: 'made-up-verify' };
  assert.equal(Secrets.saveKeys(good).ok, true);
  assert.equal(Secrets.safeStatus().secretsFilePresent, true);
  assert.equal(Secrets.saveKeys({ remove: true }).ok, true);
  assert.equal(Secrets.safeStatus().secretsFilePresent, false);
});

test('the first setup refuses the same web addresses as Settings', async () => {
  for (const bad of ['https://app.my-shop.in/a/b', 'https://app.my-shop.in?x=1', 'https://user:pass@app.my-shop.in', 'https://100.64.1.2', 'http://app.my-shop.in', 'https://shop', 'https://shop..in']) {
    assert.equal((await checkSetupPublicUrl(bad)).ok, false, bad);
  }
  assert.equal((await checkSetupPublicUrl('')).deferred, true);
  saveSettings({ publicAppUrl: 'https://app.my-shop.in/old/path' });
  assert.equal(publicAppUrl(), 'https://app.my-shop.in');
});

test('signing out and raising a limit are never counted; normal saves are', async () => {
  const { describeRequest } = await import('./usageGuard.mjs');
  for (const url of ['/api/auth/login', '/api/auth/logout', '/api/auth/change-password', '/api/system/usage-budget', '/api/system/usage-budget/reset/']) assert.equal(describeRequest({ method: 'POST', originalUrl: url }).skip, true, url);
  for (const url of ['/api/orders', '/api/auth/logout-all', '/api/system/usage-budget-x']) assert.equal(describeRequest({ method: 'POST', originalUrl: url }).category, 'write', url);
});

test('the nightly backup still runs when an old copy has a date to come', () => {
  const at = (y, m, d) => ({ name: `avatar-backup-${y}-${m}-${d}-020000.zip`, at: new Date(+y, +m - 1, +d, 2).toISOString() });
  const now = new Date(2030, 0, 10, 3);
  assert.equal(Backup.isDue(now, [at('2031', '05', '01'), at('2030', '01', '09')]), true);
  assert.equal(Backup.isDue(now, [at('2031', '05', '01')]), true);
  assert.equal(Backup.isDue(now, [at('2031', '05', '01'), at('2030', '01', '10')]), false);
});

test('a wrong Avatar Sync folder is refused when it is typed', async () => {
  const { setBridgePath, getSetting } = await import('./orchestrator.mjs');
  const dir = path.join(root, 'Sync & Co सिंक');
  assert.throws(() => setBridgePath(path.join(root, 'nowhere')), /does not exist/);
  fs.mkdirSync(dir);
  assert.throws(() => setBridgePath(dir), /not in this folder/);
  fs.writeFileSync(path.join(dir, 'Start Avatar Sync.bat'), '');
  assert.equal(setBridgePath(`"${dir}"`).ok, true);
  assert.equal(getSetting('bridgePath'), dir);
  assert.equal(setBridgePath('').ok, true);
});
