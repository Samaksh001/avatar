// Replacement and pickup rules that must hold on the server, whatever a phone sends.
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { processMobileSyncBatch, readReplacementBundles } from '../../cloud/native/src/mobileSyncAdapter.mjs';
import { withScopedMetaDb } from './metaDbRuntime.mjs';
import * as Ops from './customerOperationsStore.mjs';
import { buildCompanyAliases, appFirmsFor, replacementIds, DEFAULT_FIRM_MAP } from './nativePhoneApi.mjs';
import { booksFor } from './replacementPickup.mjs';
import { SERVICE_COMMON_FIRM as FIRM } from './serviceFirm.mjs';

let passed = 0;
const check = (label, fn) => { fn(); passed += 1; console.log(`ok - ${label}`); };
const database = new Database(':memory:');
const run = (fn) => withScopedMetaDb(database, fn);
const aliases = buildCompanyAliases(DEFAULT_FIRM_MAP);
const who = (id, replacementRole, replacementCompany, role = 'member') => ({ id, name: `Person ${id}`, role, replacementRole, replacementCompany, aliases });
const alpha = who('a1', 'PICKUP', 'alphademo2'); const beta = who('b1', 'PICKUP', 'betademo2');
const office = who('o1', 'OFFICE', 'alphademo2'); const admin = who('x1', 'ADMIN', 'alphademo2', 'admin');
let clock = Date.now() - 60_000;
const send = (actor, entityType, uid, payload) => processMobileSyncBatch({ database, actor, body: { firm: FIRM, items: [{ idempotencyKey: `replacement:${entityType}:${uid}`, entityType, payload: { uid, updated_at: (clock += 10), ...payload } }] } }).results[0];
const parcel = (uid, code, extra = {}) => ({ code, party_name: `Shop ${uid}`, party_mobile: '9000000001', status: 'WITH_PICKUP', holding_location: 'WITH_PICKUP', ...extra });
const row = (code) => database.prepare('SELECT * FROM replacement_bundles WHERE code = ?').get(code);

check('a code used in one company never touches the other company\'s parcel', () => {
  assert.equal(send(alpha, 'replacement_bundle', 'p1', parcel('p1', '4107')).status, 'Synced');
  // The same CN in the other company is a parcel of its own.
  const r = send(beta, 'replacement_bundle', 'p2', parcel('p2', '4107', { party_name: 'OTHER' }));
  assert.equal(r.status, 'Synced', r.error);
  assert.deepEqual(database.prepare("SELECT party_name FROM replacement_bundles WHERE code='4107' ORDER BY id").all().map((x) => x.party_name), ['Shop p1', 'OTHER']);
});
check('nor another shop\'s parcel in the same company', () => assert.equal(send(alpha, 'replacement_bundle', 'p3', parcel('p3', '4107')).status, 'Failed'));
check('another company cannot reach a parcel by its number', () => {
  const uid = `web-b${row('4107').id}`;
  assert.equal(send(beta, 'replacement_bundle', uid, parcel('x', '4107')).status, 'Failed');
  assert.equal(send(beta, 'replacement_bundle_item', 'i0', { bundle_uid: uid, item_name: 'Fan' }).status, 'Failed');
  assert.equal(send(beta, 'replacement_follow_up', 'f0', { bundle_uid: uid, note: 'hello' }).status, 'Failed');
  assert.equal(send(alpha, 'replacement_follow_up', 'f1', { bundle_uid: uid, note: 'hello' }).status, 'Synced');
});
check('a parcel without a code gets a free 4-digit one that its reference does not give away, and the shop of the case', () => run(() => {
  const made = Ops.createReplacementCase({ firm: FIRM, customerName: 'Counter Shop', requestedItemName: 'Fan', quantity: 1, reason: 'Dead', author: 'T' });
  assert.ok(made.ok, made.error);
  const seen = new Set();
  for (let i = 0; i < 3; i += 1) {
    const b = Ops.createReplacementBundle({ firm: FIRM, replacementId: made.id, author: 'T' });
    const r = database.prepare('SELECT * FROM replacement_bundles WHERE id=?').get(b.id);
    assert.match(r.code, /^\d{4}$/); assert.equal(r.party_name, 'Counter Shop'); seen.add(r.code);
  }
  assert.equal(seen.size, 3);
}));
check('the place and the status of a parcel always agree', () => run(() => {
  const made = Ops.createReplacementCase({ firm: FIRM, customerName: 'Counter Shop', requestedItemName: 'Fan', quantity: 1, reason: 'Dead', author: 'T' });
  const b = Ops.createReplacementBundle({ firm: FIRM, replacementId: made.id, code: '5511', author: 'T' });
  const r = Ops.moveReplacementBundle({ firm: FIRM, bundleId: b.id, status: 'Received', presentedCode: '5511', holdingLocation: 'WITH_PICKUP', author: 'T' });
  assert.ok(r.ok, r.error);
  assert.equal(database.prepare('SELECT holding_location h FROM replacement_bundles WHERE id=?').get(b.id).h, 'AT_OFFICE');
}));
check('a new parcel and a note always carry the signed-in name', () => {
  send(alpha, 'replacement_bundle', 'p4', parcel('p4', '4108', { picked_by_uid: 'x1', picked_by_name: 'Administrator' }));
  assert.equal(row('4108').picked_by_name, 'Person a1');
  send(alpha, 'replacement_follow_up', 'f2', { bundle_uid: 'p4', note: 'call back', by_name: 'Administrator' });
  assert.equal(database.prepare('SELECT actor_name FROM replacement_bundle_follow_ups ORDER BY id DESC').get().actor_name, 'Person a1');
});
check('pickup staff cannot mark a parcel received; the office needs the code', () => {
  assert.match(send(alpha, 'replacement_bundle', 'p4', parcel('p4', '4108', { status: 'RECEIVED' })).error, /Only the office/);
  assert.match(send(alpha, 'replacement_bundle', 'p4', parcel('p4', '4108', { status: 'PARTIAL' })).error, /Only the office/);
  assert.equal(send(office, 'replacement_bundle', 'p4', parcel('p4', '9999', { status: 'RECEIVED' })).status, 'Failed');
  assert.equal(row('4108').status, 'With pickup');
});
check('a partly received parcel stays open and can be finished', () => {
  assert.equal(send(office, 'replacement_bundle', 'p4', parcel('p4', '4108', { status: 'PARTIAL', status_note: 'One fan is missing' })).status, 'Synced');
  const seen = () => readReplacementBundles({ database, firm: FIRM, replacementCompany: 'alphademo2', aliases }).rows.find((r) => r.code === '4108');
  assert.equal(seen().received, false);
  assert.equal(send(office, 'replacement_bundle', 'p4', parcel('p4', '4108', { status: 'RECEIVED', holding_location: 'AT_OFFICE' })).status, 'Synced');
  assert.equal(seen().received, true);
});
check('a received parcel is locked until an Admin reopens it', () => {
  const r = send(alpha, 'replacement_bundle', 'p4', parcel('p4', '4108', { status: 'RECEIVED', party_name: 'CHANGED' }));
  assert.notEqual(r.status, 'Synced'); assert.match(r.error, /locked/);
  assert.equal(send(alpha, 'replacement_bundle_item', 'i9', { bundle_uid: 'p4', item_name: 'Late item' }).status, 'Failed');
  assert.match(send(office, 'replacement_bundle', 'p4', parcel('p4', '4108', { status: 'AT_OFFICE', holding_location: 'AT_OFFICE' })).error, /locked/);
  assert.equal(row('4108').party_name, 'Shop p4');
  assert.equal(send(admin, 'replacement_bundle', 'p4', parcel('p4', '4108', { status: 'AT_OFFICE', holding_location: 'AT_OFFICE' })).status, 'Synced');
  assert.equal(row('4108').status, 'At office'); assert.equal(row('4108').received_at, null);
});
check('open parcels move between places, and a refused change says why', () => {
  assert.equal(send(alpha, 'replacement_bundle', 'p1', parcel('p1', '4107', { status: 'AT_OFFICE', holding_location: 'AT_OFFICE' })).status, 'Synced');
  assert.equal(send(alpha, 'replacement_bundle', 'p1', parcel('p1', '4107', { status: 'AT_TRANSPORT', holding_location: 'AT_TRANSPORT' })).status, 'Synced');
  assert.equal(row('4107').holding_location, 'AT_TRANSPORT');
  assert.match(send(alpha, 'replacement_bundle', 'p1', parcel('p1', '4107', { status: 'PICKED' })).error, /cannot be changed/);
});
check('places, quantities and dates are checked', () => {
  assert.match(send(alpha, 'replacement_bundle', 'p1', parcel('p1', '4107', { status: 'AT_TRANSPORT', holding_location: '<b>MOON</b>' })).error, /place from the list/);
  for (const quantity of [-3, 0, 1.5, 10000, 'abc']) assert.match(send(alpha, 'replacement_bundle_item', 'q1', { bundle_uid: 'p1', item_name: 'Fan', quantity }).error, /whole number/);
  assert.equal(send(alpha, 'replacement_bundle_item', 'q1', { bundle_uid: 'p1', item_name: 'Fan', quantity: 2 }).status, 'Synced');
  assert.match(send(alpha, 'replacement_follow_up', 'f9', { bundle_uid: 'p1', note: 'x', next_at: 'soon' }).error, /real date/);
});

const newCase = (qty = 2) => run(() => Ops.createReplacementCase({ firm: FIRM, customerName: 'Demo shop', requestedItemName: 'Fan', requestedQuantity: qty, reason: 'Noise', author: 'Office' }));
const move = (id, status, more = {}) => run(() => Ops.transitionReplacementCase({ firm: FIRM, replacementId: id, status, author: 'Office', ...more }));
const stock = () => run(() => Ops.listReplacementInventory(FIRM)).rows.find((r) => r.item_name === 'Fan');
check('no more than was asked can be approved', () => {
  const c = newCase(3); assert.ok(c.ok, c.error);
  move(c.id, 'Verification'); 
  for (const bad of [0, 4, 500, 1.5, 'abc']) assert.match(move(c.id, 'Approved', { approvedQuantity: bad }).error, /from 1 to 3/);
  assert.ok(move(c.id, 'Approved', { approvedQuantity: 2 }).ok);
});
check('cancelling gives the reserved stock back; sending without stock needs a reason', () => {
  assert.ok(run(() => Ops.adjustReplacementInventory({ firm: FIRM, itemName: 'Fan', quantityDelta: 10, author: 'Office' })).ok);
  const approved = () => { const c = newCase(4); move(c.id, 'Verification'); const a = move(c.id, 'Approved'); assert.ok(a.ok, a.error); return c.id; };
  const id = approved();
  const held = run(() => Ops.allocateReplacementInventory({ firm: FIRM, replacementId: id, action: 'reserve', inventoryId: stock().id, quantity: 4, author: 'Office' }));
  assert.ok(held.ok, held.error); assert.equal(stock().reserved, 4);
  const gone = move(id, 'Cancelled'); assert.ok(gone.ok, gone.error);
  assert.equal(stock().reserved, 0); assert.equal(stock().on_hand, 10);
  const other = approved();
  assert.match(move(other, 'Dispatched').error, /reserve/i);
  const sent = move(other, 'Dispatched', { note: 'Sent from the shop shelf, not from stock' }); assert.ok(sent.ok, sent.error);
});
check('parcel codes ignore capitals, a closed case takes no parcel, and "x" is not a reason', () => {
  const c = newCase(1);
  const b = run(() => Ops.createReplacementBundle({ firm: FIRM, replacementId: c.id, code: 'AB-1', items: [{ itemName: 'Fan' }] })); assert.ok(b.ok, b.error);
  assert.match(run(() => Ops.createReplacementBundle({ firm: FIRM, replacementId: c.id, code: 'ab-1' })).error, /already used/);
  assert.match(run(() => Ops.moveReplacementBundle({ firm: FIRM, bundleId: b.id, status: 'Received', overrideReason: 'x' })).error, /10 letters/);
  assert.ok(move(c.id, 'Cancelled').ok);
  assert.match(run(() => Ops.createReplacementBundle({ firm: FIRM, replacementId: c.id, code: 'AB-2' })).error, /cancelled/);
});
check('the phone app lists the companies this business really has', () => {
  const names = ['Sharma Traders 2025-26', 'Gupta Electric'];
  const map = appFirmsFor(DEFAULT_FIRM_MAP, names, names);
  assert.deepEqual(replacementIds(map, names).sort(), ['Gupta Electric', 'Sharma Traders']);
  assert.deepEqual(replacementIds(DEFAULT_FIRM_MAP, []), ['alphademo2', 'betademo2']);
  assert.equal(map['Sharma Traders'], 'Sharma Traders 2025-26');
  assert.deepEqual(booksFor(names, names, 'Sharma Traders').map((b) => b.name), ['Sharma Traders 2025-26']);
  assert.equal(buildCompanyAliases(map, names).get('Sharma Traders 2025-26'), 'Sharma Traders');
});
console.log(`\n${passed}/${passed} replacement safety checks passed`);
