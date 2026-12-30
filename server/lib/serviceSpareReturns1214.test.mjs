import test from 'node:test';
import assert from 'node:assert/strict';
import * as Ops from './customerOperationsStore.mjs';
import { openMetaDb } from './metaDb.mjs';
import { applyServiceOfficeAction, cancelSpareRequestFromPhone, decideSpareRequestFromPhone } from '../../cloud/native/src/serviceOfficeActions.mjs';
import { receiveSpareRequestFromPhone } from '../../cloud/native/src/serviceMobileAdapter.mjs';

assert.ok(process.env.AVATAR_UNDER_TEST === '1' && /test-data-roots/.test(process.env.AVATAR_DATA_ROOT || ''), 'run it through scripts/run-write-tests.mjs');
Ops.initialize();
const db = openMetaDb();
const FIRM = 'Returns 1214 test firm';
const centre = (name) => Ops.createServiceCentre({ firm: FIRM, ledgerName: name, ledgerKey: name.toLowerCase(), author: 'test' }).id;
const mine = centre('Own Centre 1214'); const other = centre('Other Centre 1214');
const OFFICE = { id: 'office-1', name: 'Office', email: 'office', role: 'member', serviceRole: 'ADMIN' };
const CENTRE = { id: 'centre-1', name: 'Centre', email: 'centre', role: 'member', serviceRole: 'SERVICE_CENTRE', serviceCentreId: mine };
const OTHER = { id: 'centre-2', name: 'Other', email: 'other', role: 'member', serviceRole: 'SERVICE_CENTRE', serviceCentreId: other };
const act = (actor, payload) => applyServiceOfficeAction({ database: db, firm: FIRM, actor, author: actor.name, payload: { stock: [], upserts: {}, deletes: {}, usageReplacements: [], ...payload } });
const used = (spare) => Number(db.prepare('SELECT used_quantity q FROM service_centre_stock WHERE service_centre_id=? AND spare_id=?').get(mine, spare)?.q || 0);
const fresh = (spare) => Number(db.prepare('SELECT quantity q FROM service_centre_stock WHERE service_centre_id=? AND spare_id=?').get(mine, spare)?.q || 0);
const officeUsed = (spare) => Number(db.prepare('SELECT sum(used_quantity) q FROM service_warehouse_stock WHERE firm=? AND spare_id=?').get(FIRM, spare)?.q || 0);
const officeFresh = (spare) => Number(db.prepare('SELECT sum(quantity) q FROM service_warehouse_stock WHERE firm=? AND spare_id=?').get(FIRM, spare)?.q || 0);
const spareId = (phoneId) => Number(db.prepare("SELECT canonical_id FROM service_legacy_identity_map WHERE firm=? AND entity_type='service_spare' AND legacy_id=?").get(FIRM, String(phoneId)).canonical_id);

const made = act(OFFICE, { upserts: { spares: [{ id: 9001, spareName: 'Capacitor 1214', unitValue: 40, active: true }, { id: 9002, spareName: 'Switch 1214', unitValue: 25, active: true }] },
  stock: [{ spareId: 9001, locationType: 'SERVICE_CENTRE', serviceCentreId: -mine, stockType: 'USED', delta: 5, reason: 'seed' }, { spareId: 9002, locationType: 'SERVICE_CENTRE', serviceCentreId: -mine, stockType: 'USED', delta: 5, reason: 'seed' },
    { spareId: 9001, locationType: 'ADMIN', serviceCentreId: null, stockType: 'FRESH', delta: 10, reason: 'seed' }] });
assert.equal(made.ok, true, made.error);
const A = spareId(9001), B = spareId(9002);
const ret = (id, spare, quantity, status = 'PENDING', centreId = -mine) => ({ id, fromLocationType: 'SERVICE_CENTRE', fromServiceCentreId: centreId, toLocationType: 'ADMIN', toServiceCentreId: null, spareId: spare, quantity, unitValue: 40, totalValue: 40 * quantity, transferType: 'CENTRE_USED_RETURN', status, remarks: '' });

test('a centre sends several used spares back in one change', () => {
  const r = act(CENTRE, {
    stock: [{ spareId: 9001, locationType: 'SERVICE_CENTRE', serviceCentreId: -mine, stockType: 'USED', delta: -2, reason: 'sent back' }, { spareId: 9002, locationType: 'SERVICE_CENTRE', serviceCentreId: -mine, stockType: 'USED', delta: -3, reason: 'sent back' }],
    upserts: { spareTransferLogs: [ret(7001, 9001, 2), ret(7002, 9002, 3)] },
  });
  assert.equal(r.ok, true, r.error);
  assert.deepEqual([used(A), used(B)], [3, 2]);
  assert.equal(r.records, 2);
});

test('a centre cannot mark its own return accepted, nor touch office stock', () => {
  const before = [used(A), officeUsed(A)];
  const r = act(CENTRE, { upserts: { spareTransferLogs: [ret(7003, 9001, 1, 'APPROVED')] }, stock: [{ spareId: 9001, locationType: 'SERVICE_CENTRE', serviceCentreId: -mine, stockType: 'USED', delta: -1, reason: 'x' }] });
  assert.equal(r.ok, false);
  assert.match(r.error, /Only the office can accept/);
  const r2 = act(CENTRE, { stock: [{ spareId: 9001, locationType: 'ADMIN', serviceCentreId: null, stockType: 'USED', delta: 2, reason: 'x' }], upserts: { spareTransferLogs: [ret(7001, 9001, 2, 'APPROVED')] } });
  assert.equal(r2.ok, false);
  const r3 = act(CENTRE, { upserts: { ledgerEntries: [{ id: 8800, serviceCentreId: -mine, entryType: 'CREDIT', sourceType: 'USED_RETURN', amount: 80 }] } });
  assert.equal(r3.ok, false);
  assert.deepEqual([used(A), officeUsed(A)], before, 'a refused change moves no stock');
});

test('the office accepts all waiting returns in one change, with credit', () => {
  const r = act(OFFICE, {
    stock: [{ spareId: 9001, locationType: 'ADMIN', serviceCentreId: null, stockType: 'USED', delta: 2, reason: 'returned' }, { spareId: 9002, locationType: 'ADMIN', serviceCentreId: null, stockType: 'USED', delta: 3, reason: 'returned' }],
    upserts: { spareTransferLogs: [ret(7001, 9001, 2, 'APPROVED'), ret(7002, 9002, 3, 'APPROVED')], ledgerEntries: [{ id: 8801, serviceCentreId: -mine, entryType: 'CREDIT', sourceType: 'USED_RETURN', amount: 80 }, { id: 8802, serviceCentreId: -mine, entryType: 'CREDIT', sourceType: 'USED_RETURN', amount: 75 }] },
  });
  assert.equal(r.ok, true, r.error);
  assert.deepEqual([officeUsed(A), officeUsed(B)], [2, 3]);
  assert.equal(r.ledger, 2);
});

test('a centre cannot reopen a return the office has checked', () => {
  const r = act(CENTRE, { upserts: { spareTransferLogs: [ret(7001, 9001, 2, 'PENDING')] } });
  assert.equal(r.ok, false);
  assert.match(r.error, /already checked/);
});

test('the office deletes a request before it is sent; not after; stock stays right', () => {
  const ask = (n) => Ops.createSpareRequest({ firm: FIRM, serviceCentreId: mine, spareId: A, quantity: 2, urgency: 'Normal', idempotencyKey: `req-1214-${n}`, author: 'test' });
  const one = ask(1), two = ask(2);
  assert.equal(one.ok && two.ok, true);
  assert.equal(cancelSpareRequestFromPhone({ database: db, firm: FIRM, actor: OTHER, author: 'x', payload: { localId: -one.id } }).ok, false, 'another centre cannot delete it');
  const officeBefore = officeFresh(A);
  const gone = cancelSpareRequestFromPhone({ database: db, firm: FIRM, actor: OFFICE, author: 'Office', payload: { localId: -one.id } });
  assert.equal(gone.ok, true, gone.error);
  assert.equal(db.prepare('SELECT status FROM service_spare_requests WHERE id=?').get(one.id).status, 'Cancelled');
  assert.equal(officeFresh(A), officeBefore, 'deleting an unsent request moves no stock');
  const sent = decideSpareRequestFromPhone({ database: db, firm: FIRM, actor: OFFICE, author: 'Office', payload: { localId: -two.id, approve: true } });
  assert.equal(sent.ok, true, sent.error);
  assert.equal(officeFresh(A), officeBefore - 2);
  const late = cancelSpareRequestFromPhone({ database: db, firm: FIRM, actor: OFFICE, author: 'Office', payload: { localId: -two.id } });
  assert.equal(late.ok, false, 'a sent request cannot be deleted');
  assert.equal(officeFresh(A), officeBefore - 2);

  assert.equal(receiveSpareRequestFromPhone({ database: db, firm: FIRM, phoneRequestId: -two.id, actor: OTHER, author: 'x' }).ok, false);
  assert.equal(decideSpareRequestFromPhone({ database: db, firm: FIRM, actor: CENTRE, author: 'x', payload: { localId: -two.id, approve: true } }).ok, false, 'a centre cannot answer a request');
  const freshBefore = fresh(A);
  const got = receiveSpareRequestFromPhone({ database: db, firm: FIRM, phoneRequestId: -two.id, actor: OFFICE, author: 'Office' });
  assert.equal(got.ok, true, got.error);
  assert.equal(fresh(A), freshBefore + 2);
  assert.equal(db.prepare('SELECT status FROM service_spare_requests WHERE id=?').get(two.id).status, 'Received');
  const again = receiveSpareRequestFromPhone({ database: db, firm: FIRM, phoneRequestId: -two.id, actor: CENTRE, author: 'Centre' });
  assert.equal(again.ok, true);
  assert.equal(fresh(A), freshBefore + 2, 'received twice adds once');
});
