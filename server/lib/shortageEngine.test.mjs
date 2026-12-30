import { attachAutoReasons } from './shortageEngine.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
}

function row(over) { return { firm: 'Alpha', orderNumber: 'EK-1', itemName: 'Widget', reasonLost: null, ...over }; }
function hold(over) { return { firm: 'Alpha', external_key: 'EK-1', status: 'Held', reason: '3 overdue bills, awaiting payment', ...over }; }

console.log('\nBasic join');
{
  const rows = attachAutoReasons([row()], [hold()]);
  check('autoReason is the hold reason text', rows[0].autoReason === '3 overdue bills, awaiting payment', rows[0]);
  check('reasonLost is untouched (still null)', rows[0].reasonLost === null);
}

console.log('\nNo hold');
{
  const rows = attachAutoReasons([row({ orderNumber: 'EK-9' })], [hold()]);
  check('autoReason is null when no hold exists for this bill', rows[0].autoReason === null, rows[0]);
}
check('empty holds array never crashes', attachAutoReasons([row()], [])[0].autoReason === null);
check('undefined holds never crashes', attachAutoReasons([row()], undefined)[0].autoReason === null);

console.log('\nManual reason wins, but autoReason still attached');
{
  const rows = attachAutoReasons([row({ reasonLost: 'Stock still unavailable' })], [hold()]);
  check('reasonLost keeps the staff-picked value', rows[0].reasonLost === 'Stock still unavailable', rows[0]);
  check('autoReason is still populated alongside it (informational, not overwritten)', rows[0].autoReason === '3 overdue bills, awaiting payment', rows[0]);
}

console.log('\nReleased hold still counts');
{
  const rows = attachAutoReasons([row()], [hold({ status: 'Released', released_by: 'Accountant' })]);
  check('a released hold\'s reason still surfaces as autoReason', rows[0].autoReason === '3 overdue bills, awaiting payment', rows[0]);
}

console.log('\nFirm scoping');
{
  const rows = attachAutoReasons([row({ firm: 'BETA' })], [hold({ firm: 'Alpha' })]);
  check('a hold in a different firm never cross-matches (external_key alone is not enough)', rows[0].autoReason === null, rows[0]);
}

console.log('\nBill-level hold applies to every item on it');
{
  const rows = attachAutoReasons([row({ itemName: 'Widget' }), row({ itemName: 'Gadget' })], [hold()]);
  check('first item gets the hold reason', rows[0].autoReason === '3 overdue bills, awaiting payment');
  check('second item on the SAME bill gets the same reason', rows[1].autoReason === '3 overdue bills, awaiting payment');
}

console.log('\nHold with empty reason');
{
  const rows = attachAutoReasons([row()], [hold({ reason: null })]);
  check('a hold row with a falsy reason yields autoReason null, not "null"/undefined-as-string', rows[0].autoReason === null, rows[0]);
}

console.log(`\nshortageEngine: ${pass} passed, ${fails.length} failed`);
if (fails.length) { fails.forEach((f) => console.log('  -', f)); process.exit(1); }
