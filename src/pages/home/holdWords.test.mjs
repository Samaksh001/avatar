import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(os.tmpdir(), `holdWords-${process.pid}.mjs`);
buildSync({ entryPoints: [path.join(here, 'holdWords.ts')], format: 'esm', bundle: true, outfile: out, logLevel: 'warning' });
const { holdWhat, holdsTitle } = await import(pathToFileURL(out).href);

test('a hold with no order is the whole shop', () => {
  assert.equal(holdWhat({ orderRef: '' }), 'Shop on payment hold');
  assert.equal(holdWhat({ orderRef: null }), 'Shop on payment hold');
  assert.equal(holdWhat({ orderRef: 'SO-002004' }), 'order SO-002004');
});

test('the group title follows what it lists', () => {
  assert.equal(holdsTitle([{ orderRef: '' }]), 'Shops on payment hold');
  assert.equal(holdsTitle([{ orderRef: 'SO-1' }]), 'Orders on payment hold');
  assert.equal(holdsTitle([{ orderRef: 'SO-1' }, { orderRef: '' }]), 'Shops and orders on payment hold');
  assert.doesNotMatch(holdsTitle([{ orderRef: '' }]), /order held/);
});
