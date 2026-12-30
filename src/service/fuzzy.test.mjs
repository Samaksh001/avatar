import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';

const out = path.join(os.tmpdir(), `serviceFuzzy-${process.pid}.mjs`);
buildSync({ entryPoints: [path.join(path.dirname(fileURLToPath(import.meta.url)), 'fuzzy.ts')], format: 'esm', bundle: true, outfile: out, logLevel: 'warning' });
const { fuzzyMatch, fuzzyFilter, fuzzyRank, editDistance } = await import(pathToFileURL(out).href);

const complaint = ['COMP-261214-4821', 'Ramesh Kumar', '+91 98765 43210', 'Jaipur', 'Near Gandhi Chowk', 'All Purpose Fan', 'Capacitor not working'];

test('empty query matches everything', () => {
  assert.equal(fuzzyMatch('', 'anything'), true);
  assert.equal(fuzzyMatch('   ', 'anything'), true);
});

test('ignores case, spaces and punctuation', () => {
  assert.equal(fuzzyMatch('RAMESH', ...complaint), true);
  assert.equal(fuzzyMatch('allpurpose', ...complaint), true);
  assert.equal(fuzzyMatch('all-purpose fan', ...complaint), true);
  assert.equal(fuzzyMatch('9876543210', ...complaint), true, 'phone typed without spaces');
  assert.equal(fuzzyMatch('comp 261214', ...complaint), true);
});

test('words in any order', () => {
  assert.equal(fuzzyMatch('fan ramesh jaipur', ...complaint), true);
  assert.equal(fuzzyMatch('kumar ramesh', ...complaint), true);
});

test('one small typo on longer words', () => {
  assert.equal(fuzzyMatch('capaciter', ...complaint), true);
  assert.equal(fuzzyMatch('jaiur', ...complaint), true, 'a missing letter');
  assert.equal(fuzzyMatch('rmaesh', ...complaint), false, 'two letters swapped is two edits');
  assert.equal(fuzzyMatch('purpse', ...complaint), true);
  assert.equal(fuzzyMatch('capa', ...complaint), true, 'a start of a word');
});

test('letters in order inside one word', () => {
  assert.equal(fuzzyMatch('cpctr', ...complaint), true);
  assert.equal(fuzzyMatch('jpr', ...complaint), true);
});

test('says no when a word is not there', () => {
  assert.equal(fuzzyMatch('ramesh lucknow', ...complaint), false);
  assert.equal(fuzzyMatch('xyz', ...complaint), false);
  assert.equal(fuzzyMatch('geyser', ...complaint), false);
});

test('short words are not stretched', () => {
  assert.equal(fuzzyMatch('fun', 'All Purpose Fan'), false, 'no typo allowance under 4 letters');
});

test('a CN or code is never guessed', () => {
  assert.equal(fuzzyMatch('1203', 'CN F2-1203'), true);
  assert.equal(fuzzyMatch('f2 1203', 'CN F2-1203'), true);
  assert.equal(fuzzyMatch('1203', 'CN F2-1204'), false);
});

test('what is written as typed comes before a guess', () => {
  assert.deepEqual(fuzzyRank(['Sharna Store', 'Sharma Store', 'Gupta'], 'sharma', (x) => [x]), ['Sharma Store', 'Sharna Store']);
  assert.deepEqual(fuzzyRank(['b', 'a'], '', (x) => [x]), ['b', 'a']);
});

test('edit distance', () => {
  assert.equal(editDistance('kitten', 'sitting', 5), 3);
  assert.equal(editDistance('fan', 'fan'), 0);
  assert.equal(editDistance('fan', 'fen'), 1);
});

test('fuzzyFilter keeps the order and leaves the list alone for an empty query', () => {
  const list = [{ n: 'Ceiling Fan' }, { n: 'Capacitor 2.5' }, { n: 'Table fan' }];
  assert.deepEqual(fuzzyFilter(list, 'fan', (x) => [x.n]).map((x) => x.n), ['Ceiling Fan', 'Table fan']);
  assert.equal(fuzzyFilter(list, '', (x) => [x.n]), list);
});
