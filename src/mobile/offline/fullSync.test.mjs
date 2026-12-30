import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));
const load = (file) => { const out = path.join(os.tmpdir(), `${path.basename(file, '.ts')}-${process.pid}.mjs`); buildSync({ entryPoints: [path.join(here, file)], format: 'esm', bundle: true, platform: 'node', define: { 'import.meta.env': '{}' }, banner: { js: "import { createRequire as cr } from 'node:module'; const require = cr(import.meta.url);" }, outfile: out, logLevel: 'error' }); return import(pathToFileURL(out).href); };
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { shopsToFetch, rowMark } = await load('fullSync.ts');
const { rateFrom } = await load('savedRates.ts');

const DAY = 24 * 3600_000; const now = Date.now();
const row = (id, outstanding = 0) => ({ id, ledgerName: id, outstanding, totalSales: 0 });

test('never saved, then changed, then a day old; the rest is left alone', () => {
  const rows = [row('fresh'), row('old1'), row('old2'), row('moved', 500), row('small', 10), row('big', 900), row('lately')];
  const marks = {
    fresh: { s: rowMark(row('fresh')), at: now - 1000 }, old1: { s: rowMark(row('old1')), at: now - DAY - 5 }, old2: { s: rowMark(row('old2')), at: now - 3 * DAY },
    moved: { s: rowMark(row('moved', 400)), at: now },
  };
  assert.deepEqual(shopsToFetch(rows, marks, ['lately'], now).map((r) => r.id), ['lately', 'big', 'small', 'moved', 'old2', 'old1']);
  assert.deepEqual(shopsToFetch([rows[0]], marks, [], now), []);
  assert.deepEqual(shopsToFetch([rows[0]], marks, ['fresh'], now, ['fresh']).map((r) => r.id), ['fresh']);
});

test('a shop\'s rate offline follows the server\'s order', () => {
  const level = { level: 'DEALER', rates: { FAN: 900 }, any: { ODD: { rate: 7, src: 'last_billed_any' } } };
  const shop = { level: 'DEALER', own: { WIRE: 41 } };
  assert.deepEqual(rateFrom('FAN', shop, level, 1000), { rate: 900, level: 'DEALER', src: 'tally_price_level' });
  assert.equal(rateFrom('WIRE', shop, level, 50).src, 'last_billed_rate');
  assert.equal(rateFrom('BULB', shop, level, 60).rate, 60);
  assert.equal(rateFrom('ODD', shop, level, 0).rate, 7);
  assert.equal(rateFrom('NONE', shop, level, 0), null);
  assert.equal(rateFrom('BULB', shop, null, 60), null);
  assert.equal(rateFrom('BULB', { level: null, own: {} }, null, 60).src, 'default_price_list');
});
