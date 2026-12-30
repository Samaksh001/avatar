import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractExplicitPeriod } from './aiCommandCentreCore.mjs';

const read = (q) => { const p = extractExplicitPeriod(q); return p && [p.from, p.to]; };
const today = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, '');
const lastCome = (md) => { const y = +today().slice(0, 4); return `${y}${md}` > today() ? y - 1 : y; };

test('a range over the year end runs forward, not backward', () => {
  const y = lastCome('1010');
  assert.deepEqual(read('sales from 10 october to 31 march'), [`${y}1010`, `${y + 1}0331`]);
  assert.deepEqual(read('sales between 10 october and 31 march'), [`${y}1010`, `${y + 1}0331`]);
  const n = lastCome('1101');
  assert.deepEqual(read('sales 1 nov to 15 jan'), [`${n}1101`, `${n + 1}0115`]);
});
test('a range inside one year begins at the last start that has come', () => {
  const y = lastCome('0401');
  assert.deepEqual(read('sales 1 april to 31 december'), [`${y}0401`, `${y}1231`]);
});
test('a year that is typed is kept, on either side', () => {
  assert.deepEqual(read('sales 10 oct 2025 to 31 march'), ['20251010', '20260331']);
  assert.deepEqual(read('sales 10 oct to 31 march 2026'), ['20251010', '20260331']);
  assert.deepEqual(read('sales 1 may 2026 to 31 may 2026'), ['20260501', '20260531']);
  assert.deepEqual(read('till 31 march 2026 from 1 april 2025'), ['20250401', '20260331']);
});
