import { assertTestEnvironment } from './testEnvironmentGuard.mjs';
assertTestEnvironment();
import * as Ops from './customerOperationsStore.mjs';
import { openMetaDb } from './metaDb.mjs';
import { shopComplaints } from './shopComplaints.mjs';
import { SERVICE_COMMON_FIRM } from './serviceFirm.mjs';
import { stageOf, isLateComplaint, finishedReplacements, lateDays } from './serviceCounts.mjs';

let pass = 0; const fails = [];
const check = (name, cond, detail) => { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, JSON.stringify(detail)); } };
const ago = (days) => new Date(Date.now() - days * 86_400_000).toISOString();

console.log('The rules');
check('late: at a centre and over 7 days old', lateDays() === 7 && isLateComplaint('Assigned', ago(8)) && isLateComplaint('Escalated', ago(30)) && !isLateComplaint('Assigned', ago(6)));
check('not late: not sent yet, done by the centre, closed', !['New', 'Resolved', 'Closed', 'Rejected', 'Cancelled'].some((s) => isLateComplaint(s, ago(60))));
check('the service app\'s own words give the same answer', isLateComplaint('WIP', Date.now() - 8 * 86_400_000) && isLateComplaint('Accepted', ago(8)) && !isLateComplaint('Registered', ago(8)) && !isLateComplaint('Completed', ago(8)));
check('a complaint with no date is not called late', !isLateComplaint('Assigned', '') && !isLateComplaint('Assigned', null));
check('a database date with a space reads the same', isLateComplaint('Assigned', ago(8).slice(0, 19).replace('T', ' ')));
check('every status is in one stage', stageOf('New') === 'notSent' && stageOf('Resolved') === 'toClose' && stageOf('something new') === 'atCentre');

const done = finishedReplacements(
  [{ id: 1, status: 'Requested' }, { id: 2, status: 'Requested' }, { id: 3, status: 'Verification' }, { id: 4, status: 'Closed' }, { id: 5, status: 'Requested' }, { id: 6, status: 'Received' }],
  [{ replacement_id: 2, status: 'With pickup' }, { replacement_id: 3, status: 'Received' }, { replacement_id: 5, status: 'Received' }, { replacement_id: 5, status: 'At transport' }],
);
check('finished: the parcel received, the case closed or received; open: no parcel yet, on its way, one of two received', [...done].sort().join() === '3,4,6', [...done]);

console.log('The headline and the lists, on saved cases');
const firm = SERVICE_COMMON_FIRM; Ops.initialize(); const d = openMetaDb();
const centre = Ops.createServiceCentre({ firm, ledgerName: 'Counts Centre', ledgerKey: 'counts centre', author: 'test' });
const job = (name, status, days, due = null) => {
  const c = Ops.createComplaint({ firm, customerName: name, retailerLedgerName: 'Counts Shop', phone: '9000000000', productName: 'Avatar Fan', issueText: 'Not starting', serviceCentreId: centre.id, author: 'test' });
  d.prepare('UPDATE service_complaints SET status=?, created_at=?, sla_due_at=? WHERE id=?').run(status, ago(days), due, c.id); return c.id;
};
job('Old, no due date', 'Assigned', 20); job('Old, working', 'In progress', 9); job('New today', 'Assigned', 0);
job('Done, waiting to close', 'Resolved', 30); job('Past its due date, 2 days old', 'Assigned', 2, ago(1)); job('Closed', 'Closed', 60);
const rep = (status, parcel) => {
  const r = Ops.createReplacementCase({ firm, customerName: 'Counts Shop', retailerLedgerName: 'Counts Shop', requestedItemName: `Fan ${Math.random()}`, reason: 'Test', requestedQuantity: 1, author: 'test' });
  d.prepare('UPDATE replacement_cases SET status=? WHERE id=?').run(status, r.id);
  if (parcel) { const b = Ops.createReplacementBundle({ firm, replacementId: r.id, holdingLocation: 'WITH_PICKUP', author: 'test' }); d.prepare('UPDATE replacement_bundles SET status=? WHERE id=?').run(parcel, b.id); }
  return r.id;
};
const openBefore = Ops.overview(firm).replacements; // the test folder already holds the demo cases
rep('Requested'); rep('Requested', 'With pickup'); rep('Verification', 'Received'); rep('Closed');
const o = Ops.overview(firm), cases = Ops.listReplacementCases(firm).rows, parcels = Ops.listReplacementBundles(firm).rows;
const listed = Ops.listComplaints(firm).rows.filter((c) => isLateComplaint(c.status, c.created_at)).length;
check('late in the headline = the Late list: 2, with or without a due date', o.late === 2 && listed === 2, { late: o.late, listed });
check('open replacements in the headline = the Open tab: 2 of 4', o.replacements - openBefore === 2 && cases.length - finishedReplacements(cases, parcels).size === o.replacements, o);
const shop = shopComplaints('Counts Shop');
check('the shop page says the same: 2 open replacements', shop.replacements.length === 4 && shop.replacements.filter((r) => r.open).length === 2, shop.replacements.map((r) => [r.status, r.open]));

console.log(`\nserviceCounts: ${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
