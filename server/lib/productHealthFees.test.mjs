import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

process.env.AVATAR_DATA_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'avatar-fees-'));
await import('./metaDb.mjs');
const Ops = await import('./customerOperationsStore.mjs');
const { appComplaintRows } = await import('./productHealthStore.mjs');
const { productHealth } = await import('./productHealth.mjs');

const firm = '__service__';
Ops.initialize();
const centre = Ops.createServiceCentre({ firm, ledgerName: 'Fee Test Centre', ledgerKey: 'fee test centre', author: 't' });
const make = (extra = {}) => Ops.createComplaint({ firm, customerName: 'Test Person', phone: '9000000001', productName: 'Ceiling Fan', issueText: 'Not turning', author: 't', ...extra });
make();
const open = make({ serviceCentreId: centre.id });
const done = make({ serviceCentreId: centre.id, happyCode: '2468' });
Ops.setComplaintPayout({ firm, complaintId: done.id, amount: 300, author: 't' });
const total = () => productHealth({ lines: [], used: [], townOfText: (t) => t }, appComplaintRows(firm).filter((c) => c.customer === 'Test Person')).total; // the test folder may hold demo jobs too

assert.equal(total().fees, 0, 'open jobs cost nothing yet');
assert.equal(total().expectedFees, 250 + 250 + 300, 'they are shown apart');
Ops.transitionComplaint({ firm, complaintId: done.id, status: 'Assigned', author: 't' });
const closed = Ops.completeComplaint({ firm, complaintId: done.id, happyCode: '2468', idempotencyKey: 'fee-1', spares: [], author: 't' });
assert.ok(closed.ok, closed.error);
assert.equal(total().fees, 300, 'the figure in the centre account');
assert.equal(total().fees, Ops.listServiceCentreLedger(firm, centre.id).balance);
assert.equal(total().expectedFees, 500);
assert.ok(open.ok);
console.log('productHealthFees: passed');
process.exit(0);
