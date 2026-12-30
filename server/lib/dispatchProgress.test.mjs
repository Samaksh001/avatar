import { mergeItems, progressOf, planSave, qtyText, tallyProgress, trackerStage } from './dispatchProgress.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
}
const eq = (name, actual, expected) => check(name, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected });

const COLS = ['status', 'dispatcher', 'packed_at', 'dispatched_at', 'delivered_at', 'transporter_name', 'lr_number', 'bilty_number', 'vehicle_number', 'driver_name', 'transport_date',
  'expected_delivery_date', 'delivery_note', 'issue_reason', 'dispatched_qty', 'pending_qty', 'packed_qty', 'last_sent_at', 'last_by', 'nag', 'freight_amount', 'freight_payer', 'freight_station'];
const lines = [
  { key: '1', name: '12W Batten', unit: 'pcs', orderedQty: 12 },
  { key: '2', name: 'Fan Regulator', unit: 'pcs', orderedQty: 30 },
  { key: '3', name: '75021 Chota Bheem', unit: 'pcs', orderedQty: 15 },
];
const row = { orderDate: '20261203', status: 'Packing Pending' };
const base = (over = {}) => ({ row, items: mergeItems(lines, [], null).items, itemsKnown: true, cur: null, today: '20261203', nowIso: '2026-12-03T05:00:00.000Z', author: 'Test Dispatcher', columns: COLS, ...over });

console.log('\n--- units: pieces and bundles are never added into one number (T43) ---');
eq('30 pc + 1 Bnd', qtyText([{ unit: 'pcs', q: 30 }, { unit: 'Bnd', q: 1 }], 'q'), '30 pc + 1 Bnd');

console.log('\n--- part send: 52 of 57, Chota Bheem 5 short (T10, T17, T114) ---');
const part = planSave(base({ cur: { status: 'Packed', packed_at: 'x', transporter_name: 'Sharma Roadways', lr_number: 'LR-1', updated_at: 'v1' }, input: { status: 'In Transport', items: [{ key: '1', sentQty: 12 }, { key: '2', sentQty: 30 }, { key: '3', sentQty: 10, shortQty: 5 }] } }));
check('saved', part.ok, part);
eq('sent total', part.sentAfter, 52);
eq('status stays on the road', part.fields.status, 'In Transport');
eq('dispatched qty stored', part.fields.dispatched_qty, 52);
eq('pending qty stored', part.fields.pending_qty, 5);
eq('dispatcher name saved (T34)', part.fields.dispatcher, 'Test Dispatcher');
check('send time saved (T33)', !!part.fields.last_sent_at && !!part.fields.dispatched_at, part.fields);
eq('Chota Bheem reported short', part.shortAdded.map((s) => [s.name, s.qty]), [['75021 Chota Bheem', 5]]);
const after = mergeItems(lines, part.itemWrites.map((i) => ({ item_key: i.key, item_name: i.name, sent_qty: i.sentQty, short_qty: i.shortQty })), { status: 'In Transport', dispatched_qty: 52 });
const p = progressOf(after.items, { status: 'In Transport' });
eq('one status line', p.label, 'Part sent: 52 of 57 pc, 5 pc short');
eq('shop tracker on the way', trackerStage('In Transport', p), 'Dispatched');

console.log('\n--- phone: on the road with no quantities means the packed order went whole (T9) ---');
const road = planSave(base({ cur: { status: 'Packed', packed_at: 'x' }, input: { status: 'In Transport', transport: { lr_number: 'B-4471' } } }));
check('LR alone is enough (T133)', road.ok, road);
eq('everything sent', road.sentAfter, 57);
eq('left 0', road.fields.pending_qty, 0);
const legacy = mergeItems(lines, [], { status: 'Delivered', dispatched_qty: 0 });
eq('an old phone-delivered order reads as all sent', progressOf(legacy.items, { status: 'Delivered' }).sentQty, 57);

console.log('\n--- refusals (T67, T68, T103, T190) ---');
const tooMany = planSave(base({ cur: { status: 'Packed', transporter_name: 'X' }, input: { items: [{ key: '1', sentQty: 50 }] } }));
check('more than ordered is refused', !tooMany.ok && /Only 12 pc/.test(tooMany.error), tooMany);
const legacyTotal = planSave(base({ cur: { status: 'Packed', transporter_name: 'X' }, input: { dispatchedQty: 500 } }));
check('a total above the order is refused', !legacyTotal.ok && /Only 57/.test(legacyTotal.error), legacyTotal);
const noTransport = planSave(base({ cur: { status: 'Packed' }, input: { status: 'Dispatched' } }));
check('dispatched with no transporter / LR is refused', !noTransport.ok && /transporter/i.test(noTransport.error), noTransport);
const both = planSave(base({ cur: { status: 'Dispatched', transporter_name: 'X', dispatched_qty: 57 }, items: lines.map((l) => ({ ...l, sentQty: l.orderedQty, shortQty: 0, leftQty: 0 })), input: { status: 'Delivery Issue', dispatchedQty: 0, issueReason: 'truck broke down' } }));
check('status and qty in one save both apply', both.ok && both.fields.status === 'Delivery Issue' && both.fields.dispatched_qty === 0, both);
const zero = planSave(base({ cur: { status: 'Dispatched', packed_at: 'x', transporter_name: 'X', dispatched_qty: 57 }, items: lines.map((l) => ({ ...l, sentQty: l.orderedQty, shortQty: 0, leftQty: 0 })), input: { dispatchedQty: 0 } }));
eq('qty back to 0 moves the order back to Packed', zero.fields.status, 'Packed');
const early = planSave(base({ cur: { status: 'Packed' }, input: { transport: { transport_date: '2026-12-03', expected_delivery_date: '2026-12-01' } } }));
check('expected before transport date refused', !early.ok && /before the transport date/.test(early.error), early);
const past = planSave(base({ cur: { status: 'Packed' }, input: { transport: { expected_delivery_date: '2026-11-30' } } }));
check('expected date in the past refused', !past.ok, past);
const issue = planSave(base({ cur: { status: 'In Transport', transporter_name: 'X' }, input: { status: 'Delivery Issue' } }));
check('a delivery problem needs a reason', !issue.ok, issue);
const remark = planSave(base({ cur: { status: 'In Transport', transporter_name: 'X' }, input: { status: 'Delivery Issue', note: 'shop closed' } }));
eq('a reason typed in Remarks becomes the reason (T193)', remark.fields.issue_reason, 'shop closed');

console.log('\n--- packing-stage shortage stays in packing (T74) ---');
const shortAtPacking = planSave(base({ cur: { status: 'Packing Pending' }, input: { items: [{ key: '2', shortQty: 10, shortNote: 'sirf 20 hai' }] } }));
check('saved', shortAtPacking.ok, shortAtPacking);
eq('status unchanged', shortAtPacking.fields.status, undefined);
eq('short line reported', shortAtPacking.shortAdded.map((s) => [s.name, s.qty]), [['Fan Regulator', 10]]);
const packedShort = planSave(base({ items: shortAtPacking.itemWrites, cur: { status: 'Packed', transporter_name: 'X' }, input: { status: 'In Transport' } }));
eq('on the road sends all but the short 10', packedShort.sentAfter, 47);

console.log('\n--- Tally orders: what was billed is what went (fix1203 r2) ---');
const kumar = [
  { name: 'Switch', unit: 'Pcs', orderedQty: 1000, billedQty: 200, shortageQty: 800 },
  { name: 'Wire', unit: 'Coil', orderedQty: 250, billedQty: 45, shortageQty: 205 },
];
const oct = tallyProgress({ items: kumar, d: null, orderDate: '20261020', today: '20261204' });
eq('part-billed is not "Dispatched"', oct.status, 'Partially Dispatched');
eq('sent = billed, left = never billed, each in its own unit', [oct.progress.sentText, oct.progress.leftText, oct.progress.orderedText], ['200 pc + 45 Coil', '800 pc + 205 Coil', '1,000 pc + 250 Coil']);
eq('its line says so', oct.label, 'Part sent: 200 pc + 45 Coil sent, 800 pc + 205 Coil to come');
eq('marked sent on the bills board: still part sent', tallyProgress({ items: kumar, d: { status: 'Dispatched', dispatched_qty: 0, pending_qty: 1250 }, orderDate: '20261020', today: '20261204' }).progress.sentQty, 245);
const whole = tallyProgress({ items: [{ name: 'A', unit: 'Pcs', orderedQty: 5, billedQty: 5, shortageQty: 0 }], d: null, orderDate: '20261020', today: '20261204' });
eq('a fully billed old order is Dispatched with nothing left', [whole.status, whole.progress.sentText, whole.progress.leftText], ['Dispatched', '5 pc', '0']);
eq('on its own day it is still to pack', tallyProgress({ items: kumar, d: null, orderDate: '20261204', today: '20261204' }).status, 'Packing Pending');
eq('a typed quantity wins over the bill', tallyProgress({ items: whole && [{ name: 'A', unit: 'Pcs', orderedQty: 10, billedQty: 10, shortageQty: 0 }], d: { status: 'Partially Dispatched', dispatched_qty: 4 }, orderDate: '20261020', today: '20261204' }).progress.leftQty, 6);
check('billed more than ordered is flagged (NOV/8717: 13 of 1)', tallyProgress({ items: [{ name: 'A', unit: 'Pcs', orderedQty: 1, billedQty: 13, shortageQty: 0 }], d: null, orderDate: '20261120', today: '20261204' }).overBilled && !oct.overBilled);

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log('FAILED:', fails.join(' | ')); process.exit(1); }
