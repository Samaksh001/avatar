import assert from 'node:assert/strict';
import { todayIndiaYmd } from './util.mjs';

let passed = 0;
const check = (label, fn) => { fn(); passed += 1; console.log(`ok - ${label}`); };

const atInstant = (iso, run) => {
  const RealDate = Date;
  // eslint-disable-next-line no-global-assign
  Date = class extends RealDate { constructor(...args) { return args.length ? new RealDate(...args) : new RealDate(iso); } };
  try { return run(); } finally { Date = RealDate; }
};

check('just after midnight in India is already the new day', () => {
  assert.equal(atInstant('2026-09-19T18:48:00Z', todayIndiaYmd), '20260920');
});
check('late evening in India is still the same day', () => {
  assert.equal(atInstant('2026-09-20T17:29:00Z', todayIndiaYmd), '20260920');
});
check('a minute later India has moved on, UTC has not', () => {
  assert.equal(atInstant('2026-09-20T18:31:00Z', todayIndiaYmd), '20260921');
});
check('month end: 11pm IST on the 30th is not the 1st', () => {
  assert.equal(atInstant('2026-09-30T17:35:00Z', todayIndiaYmd), '20260930');
});
check('always eight digits, which is what an order date must be', () => {
  assert.match(todayIndiaYmd(), /^\d{8}$/);
});

console.log(`\n${passed}/${passed} India order-date checks passed`);
