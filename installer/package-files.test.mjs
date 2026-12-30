// The check that keeps private things out of the setup file: node --test installer/package-files.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCheck } from './package-files.mjs';

const check = makeCheck(['Moonlight Traders', 'QZT']);
const bad = (to, text = 'hello') => assert.ok(check(to, Buffer.from(text)), to);
const fine = (to, text = 'hello') => assert.equal(check(to, Buffer.from(text)), null, to);

test('databases, keys and data folders are stopped', () => {
  for (const to of ['app/data/x.json', 'app/server/a.db', 'app/server/a.sqlite', 'app/server/server.pem', 'app/server/.env', 'app/.git/config', 'app/server/lib/a.test.mjs']) bad(to);
  bad('app/server/looks-harmless.bin', 'SQLite format 3\0');
  bad('app/server/a.mjs', '-----BEGIN PRIVATE' + ' KEY-----\n' + 'A'.repeat(64));
});
test('private words are stopped however they are written, also inside programs', () => {
  bad('app/server/a.mjs', 'made for MOONLIGHT-traders'); bad('app/server/moonlighttraders.mjs'); bad('app/server/a.mjs', 'const a = "qzt";');
  assert.ok(check('runtime/a.exe', Buffer.concat([Buffer.from([0, 0]), Buffer.from('Moonlight Traders', 'utf16le')])));
});
test('ordinary files pass', () => { fine('app/server/index.mjs'); fine('app/dist/index.html', '<html>'); fine('app/server/a.mjs', 'xqzty'); });
