import Database from 'better-sqlite3';
import * as Plan from './dispatchPlanStore.mjs';
import { diffBill, suggestReason, NOT_A_SHORTAGE } from './shortageDetection.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
}
const eq = (name, actual, expected) => check(name, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected });

Plan._useDb(new Database(':memory:'));
const FIRM = 'TestFirm';

const SEP9 = '20260909', SEP10 = '20260910', SEP11 = '20260911', SEP12 = '20260912';

console.log('\n--- 1. a bill is planned for the day its optional voucher is dated ---');
const A = 'key-A';
const seededA = Plan.seedPlan({ firm: FIRM, externalKey: A, voucherNumber: 'OPT/1', party: 'Party A', voucherDate: SEP10 });
eq('planned for the voucher date', seededA.planned_dispatch_date, SEP10);
eq('the first intention is frozen separately', seededA.original_planned_date, SEP10);
eq('status starts planned', seededA.status, 'PLANNED');
check('seeding is reported as new', seededA.seeded === true);

console.log('\n--- 2. seeding is idempotent: a moved date is never reset by a later sync ---');
Plan.reschedulePlan({ firm: FIRM, externalKey: A, toDate: SEP12, reasonCode: 'no_vehicle', note: 'truck full', author: 'tester' });
const reseeded = Plan.seedPlan({ firm: FIRM, externalKey: A, voucherNumber: 'OPT/1', party: 'Party A', voucherDate: SEP10 });
eq('a re-sync does not undo the reschedule', reseeded.planned_dispatch_date, SEP12);
eq('and does not touch the original intention', reseeded.original_planned_date, SEP10);
check('a repeat seed is reported as not new', reseeded.seeded === false);

console.log('\n--- 3. a hold moves the bill one day beyond its planned day ---');
const B = 'key-B';
Plan.seedPlan({ firm: FIRM, externalKey: B, voucherNumber: 'OPT/2', party: 'Party B', voucherDate: SEP10 });
const held = Plan.holdPlan({ firm: FIRM, externalKey: B, reasonCode: 'payment_pending', note: 'cheque awaited', author: 'accountant' });
check('hold succeeds', held.ok === true, held);
eq('a bill for the 10th, held, is planned for the 11th', held.plan.planned_dispatch_date, SEP11);
eq('status is held', held.plan.status, 'HELD');
eq('the reason is stored as a code, not only as prose', held.plan.reason_code, 'payment_pending');

console.log('\n--- 4. a hold without a reason is refused ---');
const noReason = Plan.holdPlan({ firm: FIRM, externalKey: B, reasonCode: '', note: 'because', author: 'x' });
check('refused', noReason.ok === false, noReason);
check('and says what is missing', /reason/i.test(noReason.error || ''), noReason);
check('an invented reason code is also refused', Plan.holdPlan({ firm: FIRM, externalKey: B, reasonCode: 'made_up', author: 'x' }).ok === false);

console.log('\n--- 5. missing the day carries the bill forward, and says so ---');
const C = 'key-C';
Plan.seedPlan({ firm: FIRM, externalKey: C, voucherNumber: 'OPT/3', party: 'Party C', voucherDate: SEP10 });
const rolled = Plan.rollForward(FIRM, { asOf: SEP11 });
const rolledC = rolled.find((r) => r.external_key === C);
check('the missed bill rolled', !!rolledC, rolled.map((r) => r.external_key));
eq('a bill that missed the 10th is planned for the 11th... ', rolledC.planned_dispatch_date, Plan.rolledDateFor(SEP11));
eq('the first intention still says the 10th', rolledC.original_planned_date, SEP10);
eq('and it is counted as pushed once', rolledC.roll_count, 1);
check('with nobody having said why, it is flagged for a reason', rolledC.unexplained === 1);

console.log('\n--- 6. a held bill that misses its day is pushed a further day ---');
const heldRoll = Plan.rollForward(FIRM, { asOf: SEP12 }).find((r) => r.external_key === B);
check('the held bill rolled too', !!heldRoll);
eq('held rolls to two days out, planned rolls to one', heldRoll.planned_dispatch_date, Plan.rolledDateFor(SEP12, { held: true }));
check('a bill held for a stated reason is not flagged as unexplained', heldRoll.unexplained === 0, heldRoll);

console.log('\n--- 7. rolling forward is idempotent and cannot walk a date backwards ---');
const before = Plan.getPlan(FIRM, C).planned_dispatch_date;
const again = Plan.rollForward(FIRM, { asOf: SEP11 });
eq('a second call on the same day moves nothing', again.length, 0);
eq('the date is unchanged', Plan.getPlan(FIRM, C).planned_dispatch_date, before);

console.log('\n--- 8. the reason for a push can be filled in afterwards ---');
const explained = Plan.explainRoll({ firm: FIRM, externalKey: C, reasonCode: 'no_stock', note: '10w bulbs out', author: 'dispatcher' });
check('accepted', explained.ok === true, explained);
check('no longer flagged', explained.plan.unexplained === 0);
eq('the push count is not erased by explaining it', explained.plan.roll_count, 1);

console.log('\n--- 9. every move is kept, not overwritten ---');
const events = Plan.listEvents(FIRM, C).map((e) => e.event);
eq('the journal reads as the story of the bill', events, ['PLANNED', 'ROLLED', 'EXPLAINED']);
const rollEvent = Plan.listEvents(FIRM, C).find((e) => e.event === 'ROLLED');
eq('and the move records both dates', [rollEvent.from_date, rollEvent.to_date], [SEP10, Plan.rolledDateFor(SEP11)]);

console.log('\n--- 10. dispatch closes the plan and freezes the day it went ---');
Plan.markDispatched({ firm: FIRM, externalKey: C, actualDate: SEP12 });
const doneC = Plan.getPlan(FIRM, C);
eq('status', doneC.status, 'DISPATCHED');
eq('actual date is the confirmed voucher date', doneC.actual_dispatch_date, SEP12);
eq('a dispatched bill is never rolled again', Plan.rollForward(FIRM, { asOf: '20260930' }).some((r) => r.external_key === C), false);
check('and cannot be held after the fact', Plan.holdPlan({ firm: FIRM, externalKey: C, reasonCode: 'other' }).ok === false);

console.log('\n--- 11. the shortage nobody used to see: bill 234 reduced on the way out ---');
const bill234 = diffBill({
  originalItems: [{ name: 'Item A', qty: 100, amount: 10000 }, { name: 'Item B', qty: 30, amount: 3000 }],
  finalItems: [{ name: 'Item A', qty: 90, amount: 9000 }, { name: 'Item B', qty: 30, amount: 3000 }],
});
eq('exactly one line changed', bill234.lines.length, 1);
eq('the missing ten pieces are found', bill234.shortageQty, 10);
eq('valued at the rate the party was quoted', bill234.shortageValue, 1000);
eq('classified as a reduction, not a removal', bill234.lines[0].change, 'reduced');
eq('and the untouched item is not reported as anything', bill234.lines.some((l) => l.itemName === 'Item B'), false);

console.log('\n--- 12. an item struck off the bill entirely is still found ---');
const removed = diffBill({
  originalItems: [{ name: 'Item A', qty: 50, amount: 5000 }, { name: 'Item C', qty: 20, amount: 4000 }],
  finalItems: [{ name: 'Item A', qty: 44, amount: 4400 }],
});
eq('both changes are found', removed.shortageLines.length, 2);
eq('the struck-off item is classified as removed', removed.shortageLines.find((l) => l.itemName === 'Item C').change, 'removed');
eq('its whole quantity is the shortage', removed.shortageLines.find((l) => l.itemName === 'Item C').shortageQty, 20);
eq('total shortage value across both', removed.shortageValue, 4600);
eq('and it is counted as a removal', removed.removedCount, 1);

console.log('\n--- 13. line order and line splitting do not change the answer ---');
const reordered = diffBill({
  originalItems: [{ name: 'Item B', qty: 30, amount: 3000 }, { name: 'Item A', qty: 100, amount: 10000 }],
  finalItems: [{ name: 'Item A', qty: 90, amount: 9000 }, { name: 'Item B', qty: 30, amount: 3000 }],
});
eq('reordering the lines gives the identical shortage', reordered.shortageQty, bill234.shortageQty);
const split = diffBill({
  originalItems: [
    { name: 'Item A', qty: 32 }, { name: 'Item A', qty: 5 }, { name: 'Item A', qty: 25 },
    { name: 'Item A', qty: 24 }, { name: 'Item A', qty: 10 }, { name: 'Item A', qty: 4 },
  ],
  finalItems: [{ name: 'Item A', qty: 90 }],
});
eq('six lines are summed, not collapsed to the last one', split.shortageQty, 10);
eq('and the line count is reported', split.lines[0].orderedLines, 6);

console.log('\n--- 14. an increase is reported, but is never a shortage ---');
const grew = diffBill({
  originalItems: [{ name: 'Item A', qty: 50, amount: 5000 }],
  finalItems: [{ name: 'Item A', qty: 60, amount: 6000 }, { name: 'Item D', qty: 5, amount: 500 }],
});
eq('no shortage', grew.shortageQty, 0);
eq('both changes are still visible', grew.lines.length, 2);
eq('the extra quantity is stated', grew.lines.find((l) => l.itemName === 'Item A').extraQty, 10);
eq('and a wholly new item reads as added', grew.lines.find((l) => l.itemName === 'Item D').change, 'added');

console.log('\n--- 15. a bill that shipped exactly as ordered says nothing ---');
const clean = diffBill({ originalItems: [{ name: 'Item A', qty: 10, amount: 1000 }], finalItems: [{ name: 'Item A', qty: 10, amount: 1000 }] });
eq('no lines', clean.lines.length, 0);
check('and it is stated positively', clean.unchanged === true);

console.log('\n--- 16. a re-keyed item name is matched, not read as a new product ---');
const rekeyed = diffBill({
  originalItems: [{ name: '5w Meteor Downlight White Luminous', qty: 100, amount: 10000 }],
  finalItems: [{ name: '5w  Meteor Downlight White Luminous ', qty: 90, amount: 9000 }],
});
eq('one changed line, not two', rekeyed.lines.length, 1);
eq('shortage found', rekeyed.shortageQty, 10);
eq('the original spelling is what gets reported', rekeyed.lines[0].itemName, '5w Meteor Downlight White Luminous');

console.log('\n--- 17. a zero-rate line is valued at zero, never at an invented price ---');
const free = diffBill({ originalItems: [{ name: 'Scheme Item', qty: 10, amount: 0 }], finalItems: [{ name: 'Scheme Item', qty: 4, amount: 0 }] });
eq('the quantity shortage is real', free.shortageQty, 6);
eq('the value is zero, not a guess', free.shortageValue, 0);

console.log('\n--- 18. reasons are suggested from what the office already said ---');
const line = { change: 'reduced', orderedLines: 1 };
eq('a bill held for stock that ships short is a stock shortage', suggestReason(line, { holdReasonCode: 'stock_pending' }).code, 'stock_short');
eq('and it is confident about that', suggestReason(line, { holdReasonCode: 'stock_pending' }).confidence, 'high');
eq('a bill the party asked to hold reads as the party cutting the order', suggestReason(line, { holdReasonCode: 'party_requested' }).code, 'party_reduced');
eq('with no evidence at all, the default is still only a suggestion', suggestReason(line, {}).confidence, 'medium');
eq('every line of an item disappearing is asked about, not assumed', suggestReason({ change: 'removed', orderedLines: 6 }, {}).confidence, 'low');
check('and classifications that mean "not really a shortage" are named', NOT_A_SHORTAGE.has('entry_correction') && NOT_A_SHORTAGE.has('duplicate_line'));

console.log('\n--- 19. a bill cancelled in Tally is closed, not treated as dispatched ---');
const D = 'key-D';
Plan.seedPlan({ firm: FIRM, externalKey: D, voucherNumber: 'OPT/4', party: 'Party D', voucherDate: SEP10 });
Plan.markCancelled({ firm: FIRM, externalKey: D, note: 'Cancelled in Tally.' });
eq('status', Plan.getPlan(FIRM, D).status, 'CANCELLED');
eq('a cancelled bill is never rolled forward', Plan.rollForward(FIRM, { asOf: '20261031' }).some((r) => r.external_key === D), false);

console.log('\n--- 20. one firm can never move another firm\'s bill ---');
Plan.seedPlan({ firm: 'OtherFirm', externalKey: A, voucherNumber: 'OPT/1', party: 'Party A', voucherDate: SEP10 });
eq('the same key in another firm is a separate plan', Plan.getPlan('OtherFirm', A).planned_dispatch_date, SEP10);
check('and the first firm keeps its own, different date', Plan.getPlan(FIRM, A).planned_dispatch_date !== SEP10, Plan.getPlan(FIRM, A).planned_dispatch_date);
eq('listing one firm returns only its own bills', Plan.listPlans('OtherFirm').length, 1);
eq('rolling one firm never moves another', Plan.rollForward('OtherFirm', { asOf: SEP11 }).every((r) => r.firm === 'OtherFirm'), true);

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log('FAILED:', fails.join(' | ')); process.exit(1); }
