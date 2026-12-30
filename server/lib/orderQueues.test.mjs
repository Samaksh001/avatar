import assert from 'node:assert/strict';
import { isOpenOrder, isTallyFailed, isWaitingOnOffice, orderQueueCounts, isShopOwnOrder, isShopOrderWaiting } from './orderQueues.mjs';

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

const testing = [
  { status: 'Cancelled', tally_export_status: 'Not Exported' },
  { status: 'Sent to Dispatch', tally_export_status: 'Failed' },
  { status: 'Approved', tally_export_status: 'Not Exported' },
  { status: 'Approved', tally_export_status: 'Not Exported' },
  { status: 'Cancelled', tally_export_status: 'Not Exported' },
  { status: 'Cancelled', tally_export_status: 'Not Exported' },
  { status: 'Cancelled', tally_export_status: 'Not Exported' },
  { status: 'Draft', tally_export_status: 'Not Exported' },
  { status: 'Sent to Dispatch', tally_export_status: 'Not Exported' },
  { status: 'Sent to Dispatch', tally_export_status: 'Not Exported' },
];

check('the Workspace tabs on the Testing books: to check 0, ready 2, Tally failed 1', () => {
  assert.deepEqual(orderQueueCounts(testing), { open: 6, toCheck: 0, readyToDispatch: 2, tallyFailed: 1 });
});

check('open: from Draft until it leaves for dispatch', () => {
  for (const s of ['Draft', 'Submitted', 'Approved', 'Partially Approved', 'Payment Hold', 'Shortage Pending', 'Sent to Dispatch']) assert.equal(isOpenOrder({ status: s }), true, s);
  for (const s of ['Rejected', 'Cancelled', 'Dispatched', 'Delivered', 'In Tally']) assert.equal(isOpenOrder({ status: s }), false, s);
});

check('a refused order that was then cancelled is not Tally failed', () => {
  assert.equal(isTallyFailed({ status: 'Cancelled', tally_export_status: 'Failed' }), false);
  assert.equal(isTallyFailed({ status: 'Approved', tally_export_status: 'Failed' }), true);
});

check('waiting on the office: check it, send it to dispatch, or send it to Tally again', () => {
  assert.equal(isWaitingOnOffice({ status: 'Submitted' }), true);
  assert.equal(isWaitingOnOffice({ status: 'Partially Approved' }), true);
  assert.equal(isWaitingOnOffice({ status: 'Sent to Dispatch', tally_export_status: 'Failed' }), true);
  assert.equal(isWaitingOnOffice({ status: 'Sent to Dispatch', tally_export_status: 'Exported' }), false);
  assert.equal(isWaitingOnOffice({ status: 'Draft' }), false);
  assert.deepEqual(orderQueueCounts(null), { open: 0, toCheck: 0, readyToDispatch: 0, tallyFailed: 0 });
});

check("a shop's own order waiting for the office is found by who saved it (T209)", () => {
  const shop = (status, by = 'Retailer (order page)') => ({ status, created_by: by });
  assert.equal(isShopOrderWaiting(shop('Submitted')), true);
  assert.equal(isShopOrderWaiting(shop('Payment Hold')), true);
  assert.equal(isShopOrderWaiting(shop('Submitted', 'Retailer app: sb_shop_a')), true);
  assert.equal(isShopOrderWaiting(shop('Approved')), false, 'approved: no longer waits');
  assert.equal(isShopOrderWaiting(shop('Rejected')), false);
  assert.equal(isShopOrderWaiting(shop('Submitted', 'Test Salesman A')), false, "his own order is not the shop's");
  assert.equal(isShopOwnOrder({ status: 'Submitted', source: 'Retailer app' }), false, 'no order carries a source field');
  assert.equal(isShopOwnOrder(null), false);
});

console.log(`\n${passed} passed`);
