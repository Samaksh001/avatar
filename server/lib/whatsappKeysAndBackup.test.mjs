import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'avatar-keys-'));
process.env.AVATAR_DATA_ROOT = root;
process.env.AVATAR_SECRET_KEY = 'only-for-this-test';
delete process.env.AVATAR_WHATSAPP_SECRETS_FILE;
delete process.env.AVATAR_PUBLIC_APP_URL;
const Secrets = await import('./whatsappSecrets.mjs');
const Backup = await import('./backup.mjs');
const Web = await import('./webAddress.mjs');
const { saveSettings } = await import('../config.mjs');
const { default: Database } = await import('better-sqlite3');
const { default: JSZip } = await import('jszip');
test.after(() => { try { fs.rmSync(root, { recursive: true, force: true }); } catch {} });

const TOKEN = `EAA${'x1Y2'.repeat(20)}`;
const good = { phoneNumberId: '100000000000001', wabaId: '200000000000002', appId: '300000000000003', accessToken: TOKEN, appSecret: 'ab'.repeat(16), verifyToken: 'made-up-verify' };

test('WhatsApp keys: checked, locked in the file, never given back', () => {
  assert.equal(Secrets.loadSecrets().providerMode, 'off');
  assert.equal(Secrets.saveKeys({ ...good, phoneNumberId: 'abc' }).status, 400);
  assert.match(Secrets.saveKeys({ phoneNumberId: good.phoneNumberId }).error, /access token/);
  assert.equal(Secrets.saveKeys(good).ok, true);
  const file = fs.readFileSync(path.join(root, 'secrets', 'whatsapp.json'), 'utf8');
  for (const v of [TOKEN, good.appSecret, good.verifyToken]) assert.ok(!file.includes(v));
  assert.equal(Secrets.loadSecrets().accessToken, TOKEN);
  assert.equal(Secrets.safeStatus().configured, true);
  const shown = JSON.stringify([Secrets.keyForm(), Secrets.safeStatus()]);
  for (const v of [TOKEN, good.appSecret, good.verifyToken]) assert.ok(!shown.includes(v));
  // An empty box keeps what is saved.
  assert.deepEqual(Secrets.saveKeys({ appId: '300000000000009', accessToken: '' }).changed, ['appId']);
  assert.equal(Secrets.loadSecrets().accessToken, TOKEN);
});
test('a damaged key file gives a fixed message, not a piece of the token', () => {
  const file = path.join(root, 'broken.json');
  fs.writeFileSync(file, `${TOKEN} not json`);
  const s = Secrets.loadSecrets({ filePath: file });
  assert.match(s.configError, /cannot be read/);
  assert.ok(!s.configError.includes('EAA'));
});
test('keys can be removed', () => {
  assert.equal(Secrets.saveKeys({ remove: true }).ok, true);
  assert.equal(Secrets.loadSecrets().accessToken, '');
  assert.equal(Secrets.loadSecrets().providerMode, 'off');
});

test('links use the saved web address, and nothing when there is none', () => {
  assert.equal(Web.publicAppUrl(), null);
  assert.equal(Web.whatsappWebhookUrl(), '');
  saveSettings({ publicAppUrl: 'https://shop.made-up-firm.in/' });
  assert.equal(Web.whatsappWebhookUrl(), 'https://shop.made-up-firm.in/api/whatsapp/webhook');
});

test('a backup holds the database and files, but no keys', async () => {
  const db = new Database(path.join(root, 'avatar_meta.db'));
  db.pragma('journal_mode = WAL');
  db.exec("CREATE TABLE t (x); INSERT INTO t VALUES ('kept')");
  fs.mkdirSync(path.join(root, 'uploads'));
  fs.writeFileSync(path.join(root, 'uploads', 'a.txt'), 'hello');
  Secrets.saveKeys(good);
  assert.equal(Backup.status().late, true);
  const [a, b] = await Promise.all([Backup.backUp(new Date(2026, 0, 5, 3, 0, 0)), Backup.backUp()]);
  assert.equal(a.ok, true); assert.equal(a.name, b.name);
  const zip = await JSZip.loadAsync(fs.readFileSync(Backup.fileOf(a.name)));
  const names = Object.keys(zip.files);
  assert.ok(names.includes('HOW TO RESTORE.txt') && names.includes('data/avatar_meta.db') && names.includes('data/uploads/a.txt') && names.includes('data/settings.json'));
  assert.ok(!names.some((n) => /secrets|backups|-wal/.test(n)));
  const back = path.join(root, 'back.db');
  fs.writeFileSync(back, await zip.file('data/avatar_meta.db').async('nodebuffer'));
  const again = new Database(back, { readonly: true });
  assert.equal(again.prepare('SELECT x FROM t').get().x, 'kept');
  again.close(); db.close();
  assert.equal(Backup.status().late, false);
});
test('only the newest backups stay, and only a real backup name can be downloaded', async () => {
  for (let d = 6; d < 15; d += 1) assert.equal((await Backup.backUp(new Date(2026, 0, d, 3))).ok, true);
  assert.equal(Backup.list().length, Backup.KEEP);
  assert.equal(Backup.fileOf('../avatar_meta.db'), null);
  assert.equal(Backup.fileOf('..\\settings.json'), null);
  assert.equal(Backup.setFolder('no-such').ok, false);
  assert.equal(Backup.setFolder(path.join(root, 'nope')).ok, false);
});
test('the nightly copy is due once a day, after 2', () => {
  const files = [{ name: 'avatar-backup-2026-01-14-030000.zip', at: new Date(2026, 0, 14, 3).toISOString() }];
  assert.equal(Backup.isDue(new Date(2026, 0, 14, 23), files), false);
  assert.equal(Backup.isDue(new Date(2026, 0, 15, 1), files), false);
  assert.equal(Backup.isDue(new Date(2026, 0, 15, 2, 1), files), true);
  assert.equal(Backup.isDue(new Date(2026, 0, 15, 2, 1), []), true);
});
