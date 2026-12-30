// What a service centre's login may and may not do through the phone app's server, and what the office sees back.
import { assertTestEnvironment } from './testEnvironmentGuard.mjs';
assertTestEnvironment();
import assert from 'node:assert/strict';
import test from 'node:test';
import { openMetaDb } from './metaDb.mjs';
import * as Iam from './iamStore.mjs';
import * as NativePhone from './nativePhoneApi.mjs';
import * as Ops from './customerOperationsStore.mjs';
import { createServiceLogin } from './serviceLogins.mjs';
import { SERVICE_COMMON_FIRM as firm } from './serviceFirm.mjs';
import { processMobileSyncBatch } from '../../cloud/native/src/mobileSyncAdapter.mjs';
import { readServiceState } from '../../cloud/native/src/serviceMobileAdapter.mjs';

Ops.initialize();
const db = openMetaDb();
NativePhone.ensureSchema(Iam.db(), { warmCustomerOps: false });
const centre = Ops.createServiceCentre({ firm, ledgerName: 'Rules Centre', ledgerKey: 'rules-centre', author: 'test' }).id;
const spare = Ops.upsertSpare({ firm, itemName: 'Rules capacitor', itemCode: 'RC-1', unitValue: 40, author: 'test' }).id;
const ADMIN = { id: 'office-1', name: 'Office', email: 'office', role: 'member', serviceRole: 'ADMIN' };
const REGISTRAR = { ...ADMIN, id: 'office-2', serviceRole: 'REGISTRAR' };
const CENTRE = { id: 'office-3', name: 'Mechanic', email: 'mech', role: 'member', serviceRole: 'SERVICE_CENTRE', serviceCentreId: centre };
let n = 0;
const send = (actor, entityType, payload) => processMobileSyncBatch({ database: db, actor, body: { firm, items: [{ idempotencyKey: `rules-${++n}`, entityType, payload }] } }).results[0];
const state = (actor) => readServiceState({ database: db, firm, actor }).data;
const job = (happyCode = '4321') => { const id = Ops.createComplaint({ firm, customerName: 'Made up customer', phone: '9000000001', productName: 'Fan', issueText: 'Not running', serviceCentreId: centre, happyCode, author: 'test' }).id; Ops.transitionComplaint({ firm, complaintId: id, status: 'Assigned', author: 'test' }); return id; };
const seen = (actor, id) => state(actor).complaints.find((c) => c.id === -id);

test('a centre can start its job, and cannot close or cancel it by status', () => {
  const id = job();
  assert.equal(send(CENTRE, 'service_ticket_status', { localId: -id, status: 'WIP' }).status, 'Synced');
  assert.equal(seen(CENTRE, id).status, 'WIP');
  for (const status of ['Completed', 'Closed', 'Cancelled']) assert.equal(send(CENTRE, 'service_ticket_status', { localId: -id, status }).status, 'Failed', status);
  assert.equal(seen(ADMIN, id).status, 'WIP');
});
test('a job sent back shows the office why, until a centre has it again', () => {
  const id = job();
  assert.equal(send(CENTRE, 'service_ticket_status', { localId: -id, status: 'Rejected', serviceRemarks: 'No spare here' }).status, 'Synced');
  assert.match(seen(ADMIN, id).returnedNote, /No spare here$/);
  assert.match(Ops.listComplaints(firm).rows.find((r) => r.id === id).returned_note, /No spare here$/);
});
test('more spares than the centre holds: asked first, saved only after a yes', () => {
  const id = job();
  const p = { localId: -id, happyCode: '4321', serviceRemarks: 'Done', spares: [{ spareLocalId: -spare, quantity: 2 }] };
  const first = send(CENTRE, 'service_complaint_complete', p);
  assert.deepEqual([first.status, first.needsStockConfirm], ['Failed', true]);
  assert.equal(send(CENTRE, 'service_complaint_complete', { ...p, allowMinus: true, spares: [{ spareLocalId: -spare, quantity: 1000000 }] }).status, 'Failed', 'never more than the limit of one job');
  assert.equal(send(CENTRE, 'service_complaint_complete', { ...p, allowMinus: true }).status, 'Synced');
  assert.equal(seen(ADMIN, id).status, 'Closed');
});
test('a complaint a centre makes itself: no code for the centre, the fee waits for the office', () => {
  const r = send(CENTRE, 'service_ticket_create', { localId: 555001, complaintNumber: 'COMP-T-1', customerName: 'Another customer', customerMobile: '9000000002', productModel: 'Fan', issueDetails: 'Noise', happyCode: '1111', serviceFee: 9999 });
  assert.equal(r.status, 'Synced', r.error);
  const row = Ops.listComplaints(firm).rows.find((c) => c.customer_name === 'Another customer');
  assert.equal(send(CENTRE, 'service_ticket_status', { localId: -row.id, status: 'Assigned' }).status, 'Synced', 'the app sends this right after it registers');
  assert.equal(seen(ADMIN, row.id).status, 'Assigned');
  const mine = seen(CENTRE, row.id);
  assert.ok(!mine.happyCode, 'the centre never sees the code');
  assert.equal(mine.feeHold, true);
  assert.notEqual(mine.serviceFee, 9999);
  assert.equal(send(CENTRE, 'service_complaint_complete', { localId: -row.id, happyCode: '1111', spares: [] }).status, 'Failed', 'a code it chose itself does not work');
});
test('a wrong phone number is refused', () => {
  assert.equal(send(REGISTRAR, 'service_ticket_create', { localId: 555002, customerName: 'X', customerMobile: 'abc', productModel: 'Fan', issueDetails: 'Noise' }).status, 'Failed');
});
test('logins: the admin sees the real list and changes them, nobody else does', () => {
  const made = createServiceLogin({ name: 'Rules mechanic', login: 'rules01', password: 'Spanner-Box-7', role: 'SERVICE_CENTRE', centreId: centre, mobile: '', author: 'test' });
  assert.equal(made.ok, true, made.error);
  const row = () => state(ADMIN).serviceLogins.find((u) => u.login === 'rules01');
  assert.deepEqual([row().name, row().active, row().serviceCentreId], ['Rules mechanic', true, -centre]);
  assert.doesNotMatch(JSON.stringify(state(ADMIN).serviceLogins), /hash|salt|Spanner/i);
  for (const who of [REGISTRAR, CENTRE]) {
    assert.equal(state(who).serviceLogins, undefined);
    assert.equal(send(who, 'service_login_update', { loginId: made.id, active: false }).status, 'Failed');
  }
  assert.equal(send(ADMIN, 'service_login_update', { loginId: made.id, password: 'short' }).status, 'Failed');
  assert.equal(send(ADMIN, 'service_login_update', { loginId: made.id, password: 'Ladder-Light-88' }).status, 'Synced');
  assert.equal(send(ADMIN, 'service_login_update', { loginId: made.id, active: false }).status, 'Synced');
  assert.equal(row().active, false);
});
test('an office visit with another technician gives the job to that technician', () => {
  const add = (name) => Ops.createTechnician?.({ firm, name, phone: '9000000003', author: 'test' });
  const a = add('Tech One'); const b = add('Tech Two');
  if (!a?.ok || !b?.ok) return assert.fail('technicians could not be made: ' + JSON.stringify([a, b]));
  const id = job();
  Ops.transitionComplaint({ firm, complaintId: id, status: 'Technician Assigned', technicianId: a.id, author: 'test' });
  const at = new Date(Date.now() + 86_400_000).toISOString();
  const r = Ops.transitionComplaint({ firm, complaintId: id, status: 'Visit scheduled', technicianId: b.id, scheduledAt: at, author: 'test' });
  assert.equal(r.ok, true, r.error);
  assert.equal(Ops.listComplaints(firm).rows.find((c) => c.id === id).technician_id, b.id);
});
