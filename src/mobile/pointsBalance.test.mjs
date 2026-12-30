import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(os.tmpdir(), `pointsWaiting-${process.pid}.mjs`);
buildSync({ entryPoints: [path.join(here, 'pointsWaiting.ts')], format: 'esm', bundle: true, outfile: out, logLevel: 'warning' });
const { pointsBalanceText } = await import(pathToFileURL(out).href);

test('his points, in Indian digits', () => {
  assert.equal(pointsBalanceText({ balance: 125000 }, false), '1,25,000');
  assert.equal(pointsBalanceText({ balance: 0 }, false), '0');
});
test('no number in the answer: a dash, never a crash', () => {
  for (const data of [{ ok: false, error: 'Not permitted' }, {}, { balance: null }, { balance: '12' }, { balance: NaN }, null, undefined]) assert.equal(pointsBalanceText(data, false), '—', JSON.stringify(data));
});
test('still coming: the dots', () => {
  assert.equal(pointsBalanceText(null, true), '…');
  assert.equal(pointsBalanceText({ ok: false }, true), '…');
});
