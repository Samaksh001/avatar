// Promises, credit used by open orders, months and shop messages. All names are made up.
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { configureLocalMetaDb } from './metaDbRuntime.mjs';

const mem = new Database(':memory:');
configureLocalMetaDb(() => mem);
const { shareReceipts, receivedOn } = await import('./promiseMoney.mjs');
const { openOrdersOf } = await import('./orderPromised.mjs');
const Orders = await import('./orderManagementStore.mjs');
const { monthAsked } = await import('./aiAgent.mjs');
const Reads = await import('./shopReads.mjs');
let passed = 0;
const check = (label, fn) => { fn(); passed += 1; console.log(`ok - ${label}`); };

const receipt = (voucher_date, amount) => ({ voucher_date, amount, voucher_type: 'Receipt' });
const promise = (id, amount, date, more = {}) => ({ id, promise_amount: amount, promise_date: date, promise_status: 'Pending', created_at: '2026-12-10T06:00:00.000Z', ...more });
check('money from before a promise does not keep it', () => {
  assert.equal(shareReceipts([receipt('20261209', 5000)], [promise(1, 1000, '2026-12-20')]).get(1), 0);
  assert.equal(shareReceipts([receipt('20261210', 5000)], [promise(1, 1000, '2026-12-20', { received_before: 5000 })]).get(1), 0);
});
check('one receipt keeps one promise, not two', () => {
  const got = shareReceipts([receipt('20261212', 1500)], [promise(1, 1000, '2026-12-15'), promise(2, 1000, '2026-12-20')]);
  assert.deepEqual([got.get(1), got.get(2)], [1000, 500]);
});
check('a bounced cheque takes its money back', () => {
  const rows = [receipt('20261212', 1000), { voucher_date: '20261214', amount: -1000, voucher_type: 'Cheque Bounce' }];
  assert.equal(shareReceipts(rows, [promise(1, 1000, '2026-12-20')]).get(1), 0);
  assert.equal(receivedOn(rows, '20261212'), 1000);
});
check('orders not billed yet use up credit, with GST', () => {
  const make = () => Orders.createOrder({ firm: 'Quasar Traders', retailerLedgerName: 'Shop & Sons', createdBy: 'Retailer app: x', orderDate: Orders.createOrder && new Date().toISOString().slice(0, 10), items: [{ stockItemName: 'Fan', quantity: 10, rate: 100, amount: 1000 }] }).id;
  const a = make(); const b = make();
  for (const id of [a, b]) Orders.transitionStatus(id, 'Submitted', { author: 'x', role: 'Salesman' });
  const open = openOrdersOf('Quasar Traders', 'Shop & Sons', { taxOf: () => 0.18 });
  assert.deepEqual([open.count, open.value], [2, 2360]);
  Orders.updateOrderFields(b, { status: 'Rejected' });
  assert.equal(openOrdersOf('Quasar Traders', 'Shop & Sons', { taxOf: () => 0.18 }).value, 1180);
});
check('a month asked by name is the whole of that month', () => {
  for (const q of ['how much did I buy in November', 'november me kitna maal liya', 'pichhle mahine kitna maal liya']) {
    const m = monthAsked(q, '20261230'); assert.deepEqual([m?.from, m?.to], ['20261101', '20261130'], q);
  }
  for (const q of ['last 3 months purchase', 'pichhle teen mahine me kitna maal liya', 'bills of last three months']) {
    const m = monthAsked(q, '20261230'); assert.deepEqual([m?.from, m?.to], ['20260930', '20261230'], q);
  }
  assert.equal(monthAsked('last 2 months purchase', '20260430').from, '20260228');
  assert.equal(monthAsked('purchase of last year', '20261230'), null);
});
check('the shop reads only what was written for it', () => {
  assert.equal(Reads.shopCancelReason({ rejection_reason: 'Bad payer', shop_message: 'New stock comes on Monday.' }), 'New stock comes on Monday.');
  assert.equal(Reads.shopCancelReason({ rejection_reason: 'Bad payer' }), '');
});
console.log(`${passed} checks passed`);
