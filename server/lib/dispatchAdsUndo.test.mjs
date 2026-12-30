// Undo of a bill mark, amounts and dates of freight, advertisement checks, and the replacement file import.
import Database from 'better-sqlite3';
import assert from 'node:assert/strict';
import { withScopedMetaDb } from './metaDbRuntime.mjs';
import * as Bills from './billFlow.mjs';
import * as Delivered from './dispatchShortageDelivered.mjs';
import * as TE from './transportExpenses.mjs';
import * as Ads from './advertisement.mjs';
import { importRegisterEntries } from './replacementImport.mjs';
import { todayIndiaYmd } from './util.mjs';

const T = todayIndiaYmd();
const wh = {
  name: 'Beta Pipes - 17', ledgersArr: [], ledgerEntries: [], items: [],
  vouchers: [
    { id: 1, no: 'S/1', type: 'SALES', cls: 'SALES', date: T, party: 'Test Shop', mag: 1000, externalKey: 's1' },
    { id: 2, no: 'P/1', type: 'PURCHASE', cls: 'PURCHASE', date: T, party: 'Test Maker', mag: 5000, externalKey: 'p1' },
  ],
};
let pass = 0;
const ok = (name, fn) => { fn(); pass++; console.log('  PASS', name); };

withScopedMetaDb(new Database(':memory:'), () => {
  const state = () => Bills.billDetail([wh], { key: 's1' });
  ok('undo puts a sent bill back to send, with its transport as it was', () => {
    Bills.markBill([wh], { key: 's1', sent: true, transporterName: 'Test Carrier', nag: '3', author: 'D' });
    assert.equal(state().status, 'sent'); assert.equal(state().transporterName, 'Test Carrier');
    assert.equal(Bills.undoMark([wh], { key: 's1', author: 'D' }).ok, true);
    assert.equal(state().status, 'to_send'); assert.equal(state().transporterName, ''); assert.equal(state().nag, null);
  });
  ok('undo of a wrong Delivered gives Sent back', () => {
    Bills.markBill([wh], { key: 's1', sent: true, author: 'D' });
    Delivered.markBillDelivered([wh], { key: 's1', author: 'D' });
    assert.equal(state().delivered, true);
    Bills.undoMark([wh], { key: 's1', author: 'D' });
    assert.equal(state().delivered, false); assert.equal(state().status, 'sent');
  });
  ok('marking a delivered bill sent keeps Delivered', () => {
    Delivered.markBillDelivered([wh], { key: 's1', author: 'D' });
    Bills.markBill([wh], { key: 's1', sent: true, vehicleNumber: 'TT01', author: 'D' });
    assert.equal(state().delivered, true); assert.equal(state().vehicleNumber, 'TT01');
  });
  ok('freight: comma is read, minus and text are refused', () => {
    const save = (freight) => TE.saveTransport([wh], { kind: 'purchase', key: 'p1', freight, payer: 'we', transporter: 'Test Carrier' });
    assert.equal(save('1,250').row.freight, 1250);
    for (const bad of ['-5', 'abc']) assert.equal(save(bad).ok, false, bad);
  });
  ok('goods cannot come before the bill date', () => {
    assert.match(TE.saveTransport([wh], { kind: 'purchase', key: 'p1', receivedDate: '20200101' }).error, /before the bill date/);
  });
  ok('a minus rate is refused, a comma is read', () => {
    const save = (perNag) => TE.saveRates({ company: 'BETA', rates: [{ name: 'Test Carrier', perNag }] });
    assert.equal(save(-60).ok, false); assert.equal(save('-60').ok, false);
    assert.equal(save('1,060').rates[0].perNag, 1060);
    assert.equal(save('Rs. 60').rates[0].perNag, 60);
  });
  ok('advertisement cost and status are checked', () => {
    Ads.listItemTypes();
    assert.throws(() => Ads.addItemType(''), (e) => e.status === 400);
    assert.throws(() => Ads.createRequest({ firm: '__combined__' }), (e) => e.status === 400);
  });
});

ok('import: a parcel that fails leaves no case behind; good ones are reported', () => {
  const cases = []; const told = []; let id = 0;
  const CustomerOps = {
    listReplacementBundles: () => ({ rows: [{ code: 'OLD1' }] }),
    createReplacementCase: () => { cases.push(++id); return { ok: true, id }; },
    createReplacementBundle: ({ code }) => (code === 'BAD' ? { ok: false, error: 'no' } : { ok: true, id: 9 }),
    deleteReplacementCase: ({ replacementId }) => { cases.splice(cases.indexOf(replacementId), 1); },
    setReplacementBundlePickedAt: () => {},
  };
  const entry = (code) => ({ code, partyName: 'Test Shop', notes: 'x', pickedAt: new Date() });
  const r = importRegisterEntries({ entries: ['OLD1', 'BAD', 'NEW'].map(entry), firm: 'F', author: 'A', CustomerOps, onCreated: (x) => told.push(x) });
  assert.deepEqual([r.created, r.duplicates, r.failed.length, cases, told], [1, 1, 1, [2], [2]]);
});
console.log(`${pass} passed`);
