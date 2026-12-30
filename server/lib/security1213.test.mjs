import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.AVATAR_DATA_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'sec1213-'));
await import('./metaDb.mjs');
const Iam = await import('./iamStore.mjs');
const Directory = await import('./iamDirectory.mjs');
const { weakPasswordError } = await import('./passwordRules.mjs');

let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; console.log('PASS', name); } catch (e) { fail++; console.log('FAIL', name, e.message); } };

const made = Iam.createUser({ name: 'Test Sec', username: 'sec.test', password: 'Strong#Pass99', role: 'Accountant', firmAccess: [], author: 'test' });
const id = made.id;

t('a live session resolves', () => {
  const { token } = Iam.createSession(id, 'sec.test', 'test');
  assert.equal(Directory.resolveSession(token)?.id, Number(id));
});
t('switching the account off ends its sessions at once', () => {
  const { token } = Iam.createSession(id, 'sec.test', 'test');
  assert.ok(Iam.updateUser(id, { active: false, author: 'test' }).ok);
  assert.equal(Directory.resolveSession(token), null);
  Iam.updateUser(id, { active: true, author: 'test' });
  assert.equal(Directory.resolveSession(token), null, 'old token stays dead after switching back on');
});
t('an account switched off by any other path is refused too', () => {
  const { token } = Iam.createSession(id, 'sec.test', 'test');
  Directory.db().prepare('UPDATE users SET active = 0 WHERE id = ?').run(id);
  assert.equal(Directory.resolveSession(token), null);
  Directory.db().prepare('UPDATE users SET active = 1 WHERE id = ?').run(id);
});
t('a password change ends old sessions; a new login works', () => {
  const { token } = Iam.createSession(id, 'sec.test', 'test');
  assert.ok(Iam.updateUser(id, { password: 'Another#Pass77', author: 'test' }).ok);
  assert.equal(Directory.resolveSession(token), null);
  const fresh = Iam.createSession(id, 'sec.test', 'test');
  assert.equal(Directory.resolveSession(fresh.token)?.id, Number(id));
});
t('a name change keeps sessions', () => {
  const { token } = Iam.createSession(id, 'sec.test', 'test');
  Iam.updateUser(id, { name: 'Test Sec 2', author: 'test' });
  assert.equal(Directory.resolveSession(token)?.id, Number(id));
});
t('password rule', () => {
  assert.ok(weakPasswordError('abc123'));
  assert.ok(weakPasswordError('admin123'));
  assert.ok(weakPasswordError('aaaaaaaaa'));
  assert.ok(weakPasswordError('ramesh2026', { username: 'ramesh' }));
  assert.ok(weakPasswordError('x9876543210', { mobile: '9876543210' }));
  assert.equal(weakPasswordError('Lamp#Fan2026', { username: 'ramesh', mobile: '9876543210' }), null);
});
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
