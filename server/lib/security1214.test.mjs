import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.AVATAR_DATA_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'sec1214-'));
const { openMetaDb } = await import('./metaDb.mjs');
const Portal = await import('./account-confirmation/publicPortal.mjs');
const { isPrivateIp, pointsToPrivate } = await import('./privateAddress.mjs');
const Iam = await import('./iamStore.mjs');
const Directory = await import('./iamDirectory.mjs');
const { checkSetupPublicUrl } = await import('./setupPublicUrlCheck.mjs');

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log('PASS', name); } catch (e) { fail++; console.log('FAIL', name, e.message); } };
const db = openMetaDb();
const challenges = () => (db.prepare("SELECT name FROM sqlite_master WHERE name='account_otp_challenges'").get() ? db.prepare('SELECT COUNT(*) c FROM account_otp_challenges').get().c : 0);

await t('an unknown number gets the normal answer but no code is stored', async () => {
  const before = challenges();
  const r = await Portal.startPhoneOtp('9123400001', '127.0.0.1');
  assert.equal(r.ok, true); assert.ok(r.challengeId); assert.equal(r.devCode, undefined);
  assert.equal(challenges(), before);
});
await t('the made-up code for an unknown number cannot be verified', async () => {
  const r = await Portal.startPhoneOtp('9123400002', '127.0.0.1');
  const v = await Portal.verifyPhoneOtp('9123400002', r.challengeId, '123456');
  assert.equal(v.ok, false);
});
await t('a bad number is still refused plainly', async () => {
  assert.equal((await Portal.startPhoneOtp('12', '127.0.0.1')).ok, false);
});
await t('private and local addresses are spotted', async () => {
  for (const ip of ['127.0.0.5', '10.1.2.3', '172.20.0.1', '192.168.1.34', '169.254.169.254', '0.0.0.0', '::1', 'fe80::1', 'fd00::2', '::ffff:127.0.0.1', '100.64.0.1']) assert.equal(isPrivateIp(ip), true, ip);
  for (const ip of ['8.8.8.8', '203.0.114.9', '172.32.0.1', '2606:4700::1111']) assert.equal(isPrivateIp(ip), false, ip);
  assert.equal(await pointsToPrivate('localhost'), true);
  assert.equal(await pointsToPrivate('[::1]'), true);
});
await t('the setup link check refuses an address that points inside', async () => {
  const r = await checkSetupPublicUrl('https://169.254.169.254');
  assert.equal(r.ok, false);
  const r2 = await checkSetupPublicUrl('https://2130706433');
  assert.equal(r2.ok, false);
});
await t('the session list never shows a whole sign-in key', async () => {
  const made = Iam.createUser({ name: 'Sess Test', username: 'sess.test', password: 'Strong#Pass99', role: 'Accountant', firmAccess: [], author: 'test' });
  const { token } = Iam.createSession(made.id, 'sess.test', 'test');
  const rows = Directory.listSessions();
  assert.ok(rows.length > 0);
  assert.ok(rows.every((r) => !r.token || r.token.length <= 7));
  assert.ok(!JSON.stringify(rows).includes(token));
});
await t('index.mjs: unsigned bodies get 1 MB, signed ones 20 MB; Admin-only Admin edits', async () => {
  const src = fs.readFileSync(new URL('../index.mjs', import.meta.url), 'utf8');
  assert.match(src, /smallJson = express\.json\(\{ limit: '1mb'/);
  assert.match(src, /\(known \? bigJson : smallJson\)/);
  assert.ok(!/app\.use\(express\.json\(\{\s*limit: '20mb'/.test(src), 'no global 20 MB parser left');
  assert.match(fs.readFileSync(new URL('./userSaveRules.mjs', import.meta.url), 'utf8'), /Only an Admin can create an Admin login/);
  assert.match(src, /app\.post\('\/api\/iam\/users', requirePerm\('manageUsers'\), wrap\(\(req\) => \{ checkUserSave\(req, null\)/);
  assert.match(fs.readFileSync(new URL('./userSaveRules.mjs', import.meta.url), 'utf8'), /Only an Admin can change an Admin login/);
});

console.log(`\nsecurity1214: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
