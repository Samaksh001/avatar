import assert from 'node:assert/strict';
import { payInfo, UPI_MAX } from './retailerShopExtras.mjs';

const acc = { firm: 'No Such Firm (test)', ledger: 'Test Shop' };
const base = { company: 'Test Co', shop: 'Test Shop', asOf: '2026-12-17T10:00:00.000Z' };

let r = await payInfo(acc, { ...base, balance: 240000 });
assert.equal(UPI_MAX, 100000);
assert.equal(r.amount, 100000, 'a due over 1 lakh: the link asks for 1 lakh');
assert.equal(r.capped, 240000, 'and says how much was asked');
assert.equal(r.balance, 240000);
assert.equal(r.asOf, base.asOf, 'when the books were synced is passed on');

r = await payInfo(acc, { ...base, balance: 240000, amount: '5000' });
assert.equal(r.amount, 5000); assert.equal(r.capped, 0, 'a typed amount under the limit is used as it is');

r = await payInfo(acc, { ...base, balance: 40000 });
assert.equal(r.amount, 40000); assert.equal(r.capped, 0);

for (const bad of ['Infinity', '-500', 'abc', '0', '']) {
  r = await payInfo(acc, { ...base, balance: 40000, amount: bad });
  assert.equal(r.amount, 40000, `bad amount ${JSON.stringify(bad)} falls back to the due`);
}

r = await payInfo(acc, { ...base, balance: -3000 });
assert.equal(r.amount, 0, 'an advance (in the shop\'s favour) asks for nothing');

r = await payInfo(acc, { ...base, balance: 1000, amount: '1e9' });
assert.equal(r.amount, 100000); assert.equal(r.capped, 1e9, 'a huge typed amount is capped too');

console.log('retailerPay.test: all passed');
