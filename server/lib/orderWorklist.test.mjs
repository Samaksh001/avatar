import assert from 'node:assert/strict';
import { worklistOf, worklistCounts, lineChecks, lineCheckWords, plainStatus, nextStep, indiaDay, isHeld } from './orderWorklist.mjs';

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };
const TODAY = '20261209';

check('India day: 9 Dec 00:10 IST is 8 Dec 18:40 UTC', () => {
  assert.equal(indiaDay('2026-12-08T18:40:00.000Z'), '20261209');
  assert.equal(indiaDay('2026-12-08T18:20:00.000Z'), '20261208');
  assert.equal(indiaDay(null), '');
  assert.equal(indiaDay('not a date'), '');
});

check('needs approval: new and short orders with no hold', () => {
  assert.deepEqual(worklistOf({ status: 'Submitted' }, TODAY), ['approve']);
  assert.deepEqual(worklistOf({ status: 'Shortage Pending' }, TODAY), ['approve']);
  assert.deepEqual(worklistOf({ status: 'Draft' }, TODAY), []);
});

check('on hold: Payment Hold status, or a shop/order hold before dispatch; never both queues', () => {
  assert.deepEqual(worklistOf({ status: 'Payment Hold' }, TODAY), ['hold']);
  assert.deepEqual(worklistOf({ status: 'Submitted', hold: { kind: 'shop' } }, TODAY), ['hold']);
  assert.deepEqual(worklistOf({ status: 'Approved', hold: { kind: 'order' }, tally_export_status: 'Failed' }, TODAY), ['hold']);
  assert.equal(isHeld({ status: 'Sent to Dispatch', hold: { kind: 'shop' } }), false);
  assert.equal(isHeld({ status: 'Rejected', hold: { kind: 'order' } }), false);
});

check('Tally: approved and queued or refused; In Tally is done', () => {
  assert.deepEqual(worklistOf({ status: 'Sent to Dispatch', tally_export_status: 'Failed' }, TODAY), ['tally']);
  assert.deepEqual(worklistOf({ status: 'Approved', tally_export_status: 'Queued' }, TODAY), ['tally']);
  assert.deepEqual(worklistOf({ status: 'Approved', tally_export_status: 'Exported' }, TODAY), []);
  assert.deepEqual(worklistOf({ status: 'Cancelled', tally_export_status: 'Failed' }, TODAY), []);
});

check('approved today (India day) also sits under today', () => {
  assert.deepEqual(worklistOf({ status: 'Approved', approved_at: '2026-12-09T05:00:00Z', tally_export_status: 'Queued' }, TODAY), ['tally', 'today']);
  assert.deepEqual(worklistOf({ status: 'Approved', approved_at: '2026-12-08T05:00:00Z' }, TODAY), ['tally'], 'approved and never sent still waits for Tally');
  assert.deepEqual(worklistOf({ status: 'Approved', approved_at: '2026-12-08T05:00:00Z', billMade: true }, TODAY), [], 'the bill is made, nothing to send');
  assert.deepEqual(worklistOf({ status: 'Delivered', approved_at: '2026-12-08T05:00:00Z' }, TODAY), []);
  assert.deepEqual(worklistOf({ status: 'Submitted', approved_at: '2026-12-09T05:00:00Z' }, TODAY), ['approve']);
});

check('Tally-typed orders are in no queue', () => {
  assert.deepEqual(worklistOf({ status: 'Approved', readOnly: true, tally_export_status: 'Failed' }, TODAY), []);
});

check('counts on the Testing books (4 Dec list): 0 to approve, 4 not in Tally', () => {
  const rows = [
    { status: 'Cancelled', tally_export_status: 'Not Exported' }, { status: 'Sent to Dispatch', tally_export_status: 'Failed' },
    { status: 'Approved', tally_export_status: 'Not Exported' }, { status: 'Approved', tally_export_status: 'Not Exported' },
    { status: 'Draft' }, { status: 'Sent to Dispatch', tally_export_status: 'Not Exported' },
  ];
  assert.deepEqual(worklistCounts(rows, TODAY), { approve: 0, hold: 0, tally: 4, today: 0 }, 'one refused, three approved and never sent');
});

check('line checks: the same counting as the order sheet', () => {
  const c = lineChecks([
    { stock_item_name: 'To match: bajaj pankha', rate: 0, ordered_qty: 2, available_stock: null },
    { stock_item_name: 'Fan', rate: 0, ordered_qty: 2, available_stock: 5 },
    { stock_item_name: 'Wire', rate: 900, ordered_qty: 10, available_stock: 4, note: 'Check: he wrote 2 dibba' },
    { stock_item_name: 'Bulb', rate: 90, ordered_qty: 1, available_stock: 1, note: 'AI checker: not sure' },
  ]);
  assert.deepEqual(c, { lines: 4, noProduct: 1, noRate: 1, short: 1, doubleCheck: 2 });
  assert.deepEqual(lineCheckWords(c), ['1 no product', '1 no rate', '1 short', '2 to double-check']);
  assert.deepEqual(lineCheckWords(lineChecks([])), []);
});

check('plain words: refused Tally beats "Sent to Dispatch"; hold beats all', () => {
  assert.equal(plainStatus({ status: 'Sent to Dispatch', tally_export_status: 'Failed' }).text, 'Tally refused it');
  assert.equal(plainStatus({ status: 'Submitted', hold: { kind: 'shop' } }).text, 'Shop on payment hold');
  assert.equal(plainStatus({ status: 'Submitted' }).text, 'Waiting for approval');
  assert.equal(plainStatus({ status: 'Shortage Pending' }).text, 'Short in stock, waiting');
  assert.equal(plainStatus({ status: 'Approved', tally_export_status: 'Queued' }).text, 'Sending to Tally');
  assert.equal(plainStatus({ status: 'Approved', tally_export_status: 'Exported', progress: { key: 'packed' } }).text, 'Packed');
  assert.equal(plainStatus({ status: 'Approved', tally_export_status: 'Exported' }).text, 'In Tally');
  assert.equal(plainStatus({ status: 'Partially Approved', tally_export_status: 'Not Exported' }).text, 'Part approved, not in Tally yet');
  assert.equal(plainStatus({ status: 'Cancelled', hold: { kind: 'order' } }).text, 'Cancelled');
});

check('next step: one word for the approver; held shop waits for payment', () => {
  assert.equal(nextStep({ status: 'Submitted' }), 'Approve');
  assert.equal(nextStep({ status: 'Submitted' }, { canApprove: false }), '');
  assert.equal(nextStep({ status: 'Payment Hold' }), 'Release hold');
  assert.equal(nextStep({ status: 'Submitted', hold: { kind: 'shop' } }), 'Wait for payment');
  assert.equal(nextStep({ status: 'Sent to Dispatch', tally_export_status: 'Failed' }), 'Send to Tally again');
  assert.equal(nextStep({ status: 'Approved', tally_export_status: 'Exported' }), '');
  assert.equal(nextStep({ status: 'Rejected' }), '');
});

console.log(`\n${passed} passed`);
