import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(os.tmpdir(), `receiveCode-${process.pid}.mjs`);
buildSync({ entryPoints: [path.join(here, 'receiveCode.ts')], format: 'esm', bundle: true, outfile: out, logLevel: 'warning' });
const { codeKey, cleanTyped, readyToVerify, parcelsWithCode } = await import(pathToFileURL(out).href);

const rows = [{ id: 1, code: '9283' }, { id: 2, code: 'R5-269-273' }, { id: 3, code: 'F2-1203' }, { id: 4, code: null }];

test('a 4-digit code is found as before', () => {
  assert.deepEqual(parcelsWithCode(rows, '9283').map((r) => r.id), [1]);
  assert.equal(readyToVerify('9283', false), true);
  assert.equal(readyToVerify('928', false), false);
});

test('a CN-text code is found, typed with or without dashes, in any case', () => {
  assert.deepEqual(parcelsWithCode(rows, 'r5 269 273').map((r) => r.id), [2]);
  assert.deepEqual(parcelsWithCode(rows, 'R5-269-273').map((r) => r.id), [2]);
  assert.deepEqual(parcelsWithCode(rows, 'f21203').map((r) => r.id), [3]);
  assert.equal(readyToVerify('r5 269 273', true), true);
  assert.equal(codeKey('r5 269-273'), 'R5269273');
});

test('a code written in Hindi is found too', () => {
  const hindi = [{ id: 7, code: 'सीएन-३' }, { id: 8, code: 'सीएन-४' }];
  assert.deepEqual(parcelsWithCode(hindi, 'सीएन ३').map((r) => r.id), [7]);
});

test('number mode keeps 4 digits; text mode keeps the text', () => {
  assert.equal(cleanTyped('92a83x5', false), '9283');
  assert.equal(cleanTyped('R5-269-273', true), 'R5-269-273');
  assert.equal(readyToVerify(' - ', true), false);
});

test('nothing typed finds nothing (not the entry with no code)', () => {
  assert.deepEqual(parcelsWithCode(rows, ''), []);
  assert.deepEqual(parcelsWithCode(rows, '--'), []);
});
