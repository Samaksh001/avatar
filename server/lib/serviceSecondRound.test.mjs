// Second round of tester findings in the service desk: centre money, technicians, visits, held spares, what a centre may see.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as Ops from './customerOperationsStore.mjs';
import { openMetaDb } from './metaDb.mjs';
import { tallyGivenToCentre } from './centreVisits.mjs';
import { readServiceState } from '../../cloud/native/src/serviceMobileAdapter.mjs';

assert.ok(process.env.AVATAR_UNDER_TEST === '1' && /test-data-roots/.test(process.env.AVATAR_DATA_ROOT || ''), 'run it through scripts/run-write-tests.mjs');
Ops.initialize();
const db = openMetaDb();
const firm = 'Second Round & Sons', author = 'test';
const ok = (r) => { assert.equal(r.ok, true, r.error); return r; };
const centre = (name) => ok(Ops.createServiceCentre({ firm, ledgerName: name, ledgerKey: name.toLowerCase(), author })).id;
const one = centre('सेवा केंद्र & Co'), two = centre('Centre Two');
const tech = (name, serviceCentreId) => ok(Ops.createTechnician({ firm, name, serviceCentreId, author })).id;
const t1 = tech('Tech One', one), t2 = tech('Tech Two', two), loose = tech('Loose Tech', null);
let n = 0;
const job = (serviceCentreId, more = {}) => ok(Ops.createComplaint({ firm, customerName: `Buyer ${++n}`, phone: `93333300${String(10 + n)}`, productName: 'Fan', issueText: 'Not starting', serviceCentreId, author, ...more })).id;
const row = (id) => db.prepare('SELECT * FROM service_complaints WHERE id=?').get(id);
const balance = (id) => Ops.listServiceCentreLedger(firm, id).balance;
const visits = (id) => db.prepare('SELECT status FROM service_visit_records WHERE complaint_id=? ORDER BY id').all(id).map((v) => v.status);
const at = (hours) => new Date(Date.now() + hours * 3600000).toISOString();
const give = (complaintId, technicianId) => Ops.assignComplaintTechnician({ firm, complaintId, technicianId, author });
const send = (complaintId, serviceCentreId, more = {}) => Ops.assignComplaintServiceCentre({ firm, complaintId, serviceCentreId, author, ...more });
const plan = (complaintId, technicianId, scheduledAt = at(5)) => Ops.createServiceVisit({ firm, complaintId, technicianId, scheduledAt, author });
const step = (visitId, status) => Ops.updateServiceVisit({ firm, visitId, status, author });

test('a payout changed after its row was undone is paid in full by a new row', () => {
  const id = job(one); ok(send(id, one, { serviceFee: 250 }));
  ok(Ops.officeCloseComplaint({ firm, complaintId: id, reason: 'Done on the phone', note: 'Done on the phone', author }));
  assert.equal(balance(one), 250);
  const paid = Ops.listServiceCentreLedger(firm, one).rows.find((r) => r.source_type !== 'reversal');
  ok(Ops.reverseServiceCentreLedgerEntry({ firm, serviceCentreId: one, entryId: paid.id, reason: 'Wrong amount', author }));
  assert.equal(balance(one), 0);
  ok(Ops.setComplaintPayout({ firm, complaintId: id, amount: 400, author }));
  assert.equal(balance(one), 400);
  assert.equal(Ops.listServiceCentreLedger(firm, one).rows.find((r) => r.id === paid.id).amount, 250, 'the undone row keeps its amount');
  ok(Ops.setComplaintPayout({ firm, complaintId: id, amount: 300, author }));
  assert.equal(balance(one), 300, 'a live row is corrected, not paid twice');
});

test('a technician needs a centre, and the right one', () => {
  const free = job(null);
  assert.match(give(free, loose).error, /service centre first/i);
  assert.equal(row(free).status, 'New');
  ok(give(free, t2));
  assert.equal(row(free).service_centre_id, two);
  const id = job(one); ok(send(id, one));
  assert.match(give(id, t2).error, /another service centre/);
  ok(give(id, loose)); ok(give(id, t1));
});

test('moving a job frees its spares, its technician and its visit', () => {
  const spare = ok(Ops.upsertSpare({ firm, itemName: 'Capacitor', itemCode: 'CAP-2R', author })).id;
  ok(Ops.adjustSpareStock({ firm, serviceCentreId: one, spareId: spare, quantityDelta: 3, reason: 'seed', author }));
  const id = job(one); ok(send(id, one)); ok(give(id, t1)); ok(plan(id, t1));
  ok(Ops.reserveSpareForComplaint({ firm, serviceCentreId: one, spareId: spare, complaintId: id, quantity: 2, author }));
  const held = () => db.prepare('SELECT reserved_quantity q, quantity n FROM service_centre_stock WHERE service_centre_id=? AND spare_id=?').get(one, spare);
  assert.equal(held().q, 2);
  const moved = ok(send(id, two));
  assert.deepEqual([moved.sparesFreed, moved.visitsEnded, moved.technicianCleared].map(Boolean), [true, true, true]);
  assert.deepEqual([held().q, held().n], [0, 3]);
  assert.deepEqual([row(id).technician_id, row(id).service_centre_id, row(id).status], [null, two, 'Assigned']);
  assert.deepEqual(visits(id), ['Cancelled']);
  ok(give(id, t2));
});

test('visits: no copy at the same time, none open after the job ends, no steps on an ended job', () => {
  const id = job(one); ok(send(id, one)); ok(give(id, t1));
  const when = at(8), v = ok(plan(id, t1, when)).id;
  assert.match(plan(id, t1, when).error, /already has a visit/);
  ok(Ops.transitionComplaint({ firm, complaintId: id, status: 'Cancelled', note: 'Customer said no', author }));
  assert.deepEqual(visits(id), ['Cancelled']);
  db.prepare("UPDATE service_visit_records SET status='Scheduled' WHERE id=?").run(v);
  assert.match(step(v, 'Started').error, /already cancelled/);
  ok(step(v, 'Cancelled'));
});

test('closing from the visit list: an empty code is no try, an admin writes why', () => {
  const id = job(one); ok(send(id, one)); ok(give(id, t1));
  const v = ok(plan(id, t1, at(1))).id; ok(step(v, 'Started')); ok(step(v, 'Completed'));
  const confirm = (more) => Ops.confirmServiceVisit({ firm, visitId: v, confirmation: 'Confirmed', author, ...more });
  assert.equal(confirm({ happyCode: '' }).ok, false);
  assert.equal(Number(row(id).happy_code_attempts || 0), 0);
  assert.match(confirm({ byAdmin: true }).error, /Write why/);
  assert.notEqual(row(id).status, 'Closed');
  ok(confirm({ byAdmin: true, note: 'Customer lost the code' }));
  assert.equal(row(id).status, 'Closed');
  assert.ok(Ops.listComplaintEvents(firm, id).rows.some((e) => /without/i.test(e.note || '') && /Customer lost the code/.test(e.note || '')));
});

test('a centre gets only jobs sent to it and only its own stock; the office gets all', () => {
  const waiting = job(one), sent = job(one); ok(send(sent, one));
  const spare = ok(Ops.upsertSpare({ firm, itemName: 'Driver', itemCode: 'DRV-2R', author })).id;
  ok(Ops.adjustWarehouseStock({ firm, spareId: spare, quantityDelta: 9, reason: 'seed', author }));
  const state = (actor) => { const s = readServiceState({ database: db, firm, actor }); return s.data || s; };
  const mine = state({ id: 'c1', name: 'C', email: 'c', role: 'member', serviceRole: 'SERVICE_CENTRE', serviceCentreId: one });
  const office = state({ id: 'o1', name: 'O', email: 'o', role: 'member', serviceRole: 'ADMIN' });
  const names = (s) => s.complaints.map((c) => c.customerName);
  assert.ok(names(mine).includes(row(sent).customer_name) && !names(mine).includes(row(waiting).customer_name));
  assert.ok(names(office).includes(row(waiting).customer_name));
  assert.ok(!mine.spareStocks.some((s) => s.locationType === 'ADMIN') && office.spareStocks.some((s) => s.locationType === 'ADMIN'));
});

test('centre names in Hindi and with & are not mixed up', () => {
  const item = (party, voucherId, qty) => ({ party, name: 'पंखा मोटर', cls: 'SALES', qty, date: '2026-12-01', voucherId });
  const books = [{ key: 'a', items: [item('राम ट्रेडर्स', 1, 4), item('श्याम ट्रेडर्स', 2, 7), item('A & B', 3, 9)] }];
  assert.deepEqual(['राम ट्रेडर्स', 'श्याम  ट्रेडर्स', 'A & B'].map((n) => tallyGivenToCentre(books, n).lines.reduce((t, l) => t + l.net, 0)), [4, 7, 9]);
});

test('spares held before the job has a centre stay held at the centre it goes to, and only there', () => {
  const spare = ok(Ops.upsertSpare({ firm, itemName: 'Regulator', itemCode: 'REG-1', author })).id;
  ok(Ops.adjustSpareStock({ firm, serviceCentreId: one, spareId: spare, quantityDelta: 5, reason: 'seed', author }));
  const held = () => db.prepare('SELECT reserved_quantity q FROM service_centre_stock WHERE service_centre_id=? AND spare_id=?').get(one, spare).q;
  const hold = (complaintId) => ok(Ops.reserveSpareForComplaint({ firm, serviceCentreId: one, spareId: spare, complaintId, quantity: 1, author }));
  const same = job(null); hold(same);
  assert.equal(ok(send(same, one)).sparesFreed, 0);
  assert.equal(held(), 1, 'sent to the centre that holds the spare');
  const byTech = job(null); hold(byTech); ok(give(byTech, t1));
  assert.equal(held(), 2, 'the technician works at the centre that holds the spare');
  const away = job(null); hold(away); ok(give(away, t2));
  assert.equal(held(), 2, 'the technician works at another centre');
});

test('another technician ends the visit of the first one, and work cannot start without a centre', () => {
  const id = job(one); ok(send(id, one)); ok(give(id, t1)); ok(plan(id, t1));
  ok(Ops.transitionComplaint({ firm, complaintId: id, status: 'Escalated', note: 'Not reached', author }));
  ok(give(id, loose));
  assert.deepEqual(visits(id), ['Cancelled']);
  const free = job(null);
  ok(Ops.transitionComplaint({ firm, complaintId: free, status: 'Escalated', note: 'Angry', author }));
  assert.match(Ops.transitionComplaint({ firm, complaintId: free, status: 'In progress', author }).error, /service centre first/i);
  ok(send(free, one));
});
