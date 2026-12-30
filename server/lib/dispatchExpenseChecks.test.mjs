// Dispatch, freight and expense checks: undo of several marks, holds, commas, Hindi names, dates and brand counts.
import Database from 'better-sqlite3';
import assert from 'node:assert/strict';
import { withScopedMetaDb } from './metaDbRuntime.mjs';
import * as Bills from './billFlow.mjs';
import * as Delivered from './dispatchShortageDelivered.mjs';
import * as Store from './dispatchShortageStore.mjs';
import * as TE from './transportExpenses.mjs';
import * as Credit from './creditControlStore.mjs';
import * as Ads from './advertisement.mjs';
import { shortageProblem, trimOther } from './shortageEngine.mjs';
import { planSave } from './dispatchProgress.mjs';
import { normTown } from './attendance/toursEngine.mjs';
import { townFromRouteGroup, saveFares, saveTours, listFares } from './attendance/toursStore.mjs';
import { saveStaff } from './attendance/store.mjs';
import { levelsOf } from './expenses/serviceCost.mjs';
import { setFirmNames } from './companyProfileCore.mjs';
import { ownBrandItems, todayIndiaYmd } from './util.mjs';

const T = todayIndiaYmd();
const sale = (id, party, date = T) => ({ id, no: `S/${id}`, type: 'SALES', cls: 'SALES', date, party, mag: 1000, externalKey: `s${id}` });
const wh = {
  name: 'Quasar Traders', ledgersArr: [], ledgerEntries: [], items: [],
  vouchers: [sale(1, 'Shop One'), sale(2, 'Shop Held'), sale(3, 'Shop Old', '20260101'), sale(4, 'दुकान & Sons'), sale(5, 'Shop Five'), { id: 9, no: 'P/1', type: 'PURCHASE', cls: 'PURCHASE', date: T, party: 'Maker', mag: 5000, externalKey: 'p1' }],
};
let pass = 0;
const ok = (name, fn) => { fn(); pass++; console.log('  PASS', name); };
setFirmNames(['Quasar Traders']);

withScopedMetaDb(new Database(':memory:'), () => {
  const see = (key) => Bills.billDetail([wh], { key });
  const mark = (key, body) => Bills.markBill([wh], { key, sent: true, author: 'D', role: 'Dispatcher', ...body });
  const undo = (key) => Bills.undoMark([wh], { key, author: 'D' });

  ok('two marks need two undos, and freight goes with them', () => {
    mark('s1', { transporterName: 'First Cargo', nag: '3', freightAmount: '1,250', freightPayer: 'we' });
    assert.equal(see('s1').freightAmount, 1250);
    mark('s1', { transporterName: 'Second Cargo', freightAmount: '900' });
    assert.equal(see('s1').transporterName, 'Second Cargo');
    assert.equal(undo('s1').ok, true);
    assert.deepEqual([see('s1').status, see('s1').transporterName, see('s1').freightAmount], ['sent', 'First Cargo', 1250]);
    undo('s1');
    assert.deepEqual([see('s1').status, see('s1').transporterName, see('s1').freightAmount, see('s1').nag], ['to_send', '', null, null]);
  });
  ok('undo keeps what somebody typed after the mark', () => {
    mark('s1', { transporterName: 'First Cargo' });
    Store.updateDispatch('Quasar Traders', 's1', { lr_number: 'LR-77', author: 'Accounts' });
    undo('s1');
    assert.equal(see('s1').status, 'to_send'); assert.equal(see('s1').lrNumber, 'LR-77'); assert.equal(see('s1').transporterName, '');
  });
  ok('a cleared box is cleared, a box not sent stays', () => {
    mark('s1', { transporterName: 'First Cargo', vehicleNumber: 'TT01' });
    mark('s1', { vehicleNumber: '' });
    assert.equal(see('s1').transporterName, 'First Cargo'); assert.equal(see('s1').vehicleNumber, '');
  });
  ok('a shop on payment hold: refused for dispatch, and Admin needs a reason', () => {
    assert.equal(Credit.createHold({ firm: 'Quasar Traders', retailerLedgerName: 'Shop Held', holdReason: 'Payment due', outstandingAmount: 5000, author: 'Accounts' }).ok, true);
    const no = mark('s2', {}); assert.equal(no.ok, false); assert.equal(see('s2').status, 'to_send');
    assert.equal(!!see('s2').paymentHold, true);
    assert.equal(Delivered.markBillDelivered([wh], { key: 's2', author: 'D', role: 'Dispatcher' }).ok, false);
    assert.equal(mark('s2', { role: 'Admin' }).ok, false);
    assert.equal(mark('s2', { role: 'Admin', overrideReason: 'Paid by cash today' }).status, 'sent');
    assert.notEqual(mark('s1', { vehicleNumber: 'TT02' }).ok, false);
  });
  ok('an old bill marked delivered does not say it was sent today', () => {
    Delivered.markBillDelivered([wh], { key: 's3', author: 'D' });
    assert.equal(see('s3').delivered, true);
    assert.notEqual(String(see('s3').sentOn || '').replace(/-/g, '').slice(0, 8), T);
  });
  ok('bills with transport are on the Transport list, others are not', () => {
    mark('s4', { transporterName: 'गति कार्गो' });
    const rows = Bills.transportBills([wh]);
    assert.deepEqual(rows.map((r) => r.orderVoucherNo).sort(), ['S/1', 'S/2', 'S/4'].filter((n) => rows.some((r) => r.orderVoucherNo === n)));
    assert.equal(rows.find((r) => r.orderVoucherNo === 'S/4').transporterName, 'गति कार्गो');
    assert.equal(rows.some((r) => r.orderVoucherNo === 'S/3'), false);
  });

  ok('shortage follow-up: wrong values are refused, right ones pass', () => {
    const line = { name: 'Fan', shortageQty: 5 };
    for (const p of [{ recovery_status: 'zzz' }, { recovered_qty: -1 }, { recovered_qty: 6 }, { lost_qty: 'abc' }, { follow_up_date: '20261345' }, { note: { a: 1 } }]) assert.notEqual(shortageProblem(p, line, null), '', JSON.stringify(p));
    for (const p of [{ recovery_status: 'Recovered', recovered_qty: '5' }, { lost_value: '1,200' }, { note: 'ठीक है' }, {}]) assert.equal(shortageProblem(p, line, null), '', JSON.stringify(p));
    assert.notEqual(shortageProblem({}, null, null), '');
  });
  ok('shortage: an empty status is refused, and a piece is never both recovered and lost', () => {
    const line = { name: 'Fan', shortageQty: 5 };
    for (const p of [{ recovery_status: '' }, { recovery_status: null }, { recovered_qty: 3, lost_qty: '3' }]) assert.notEqual(shortageProblem(p, line, null), '', JSON.stringify(p));
    assert.equal(shortageProblem({ recovered_qty: 3, lost_qty: 2 }, line, null), '');
    assert.deepEqual(trimOther({ recovered_qty: 5 }, line, { lost_qty: 5, lost_value: 500 }), { recovered_qty: 5, lost_qty: 0, lost_value: 0 });
    assert.deepEqual(trimOther({ lost_qty: 2 }, line, { recovered_qty: 3, recovered_value: 300 }), { lost_qty: 2 });
  });
  ok('the same mark pressed twice needs one undo', () => {
    mark('s5', { transporterName: 'First Cargo' }); mark('s5', { transporterName: 'First Cargo' });
    undo('s5'); assert.equal(see('s5').status, 'to_send'); assert.equal(undo('s5').ok, false);
  });
  ok('a freight form that is no longer fresh does not overwrite the newer save', () => {
    for (const [kind, key] of [['purchase', 'p1'], ['sales', 's5']]) {
      const save = (b) => TE.saveTransport([wh], { kind, key, transporter: 'गति कार्गो', payer: 'we', author: 'Asha', ...b });
      const at = TE.listTransport([wh], { kind, from: T, to: T, company: 'all' }).rows.find((r) => r.key === key).at;
      const first = save({ freight: 100, baseAt: at }); assert.equal(first.ok, true, first.error);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3);
      const late = save({ freight: 200, baseAt: at }); assert.equal(late.ok, false); assert.match(late.error, /^Asha saved this bill after you opened it/);
      assert.equal(save({ freight: 300, baseAt: first.row.at }).row.freight, 300);
    }
  });

  ok('a fully sent order cannot go back to Packed, a part-sent one can', () => {
    const run = (sent) => planSave({ row: { status: 'Dispatched' }, items: [{ key: 'a', name: 'Fan', orderedQty: 5, packedQty: 5, sentQty: sent }], itemsKnown: true, cur: { status: sent === 5 ? 'Dispatched' : 'Partially Dispatched' }, input: { status: 'Packed' }, today: T, nowIso: new Date().toISOString(), author: 'D' });
    assert.equal(run(5).ok, false); assert.equal(run(5).badInput, true); assert.notEqual(run(2).ok, false);
  });

  ok('transport entry: part nags and unknown payers are refused, commas are read', () => {
    const save = (b) => TE.saveTransport([wh], { kind: 'purchase', key: 'p1', transporter: 'गति कार्गो', ...b });
    assert.equal(save({ transporter: { a: 1 } }).ok, false); assert.equal(save({ nag: [3] }).ok, false); assert.equal(save({ lr: 'x'.repeat(61) }).ok, false);
    assert.equal(save({ nag: 2.4 }).ok, false); assert.equal(save({ nag: '-2' }).ok, false); assert.equal(save({ payer: 'zzz' }).ok, false); assert.equal(save({ payer: 'toString' }).ok, false);
    const r = save({ nag: '1,200', freight: '12,500', payer: 'we' });
    assert.equal(r.ok, true); assert.equal(r.row.nag, 1200); assert.equal(r.row.freight, 12500);
    assert.equal(save({ payer: 'own' }).row.status, 'done');
  });

  ok('towns in Hindi stay, and text without letters never clears a day', () => {
    assert.equal(normTown(' जयपुर. '), 'जयपुर'); assert.equal(normTown('kota-2'), 'KOTA 2');
    assert.equal(townFromRouteGroup('जयपुर MONDAY राम', 'राम'), 'जयपुर'); assert.equal(townFromRouteGroup('MONDAY RAMPUR RAM', 'Ram'), 'RAMPUR');
    const staff = saveStaff({ name: 'Mohan', kind: 'sales', company: '' });
    saveFares(staff.id, [{ town: 'जयपुर', ta: 100 }, { town: 'Kota', ta: 50 }]);
    assert.deepEqual(listFares(staff.id).map((f) => f.town).sort(), ['KOTA', 'जयपुर']);
    assert.equal(saveTours([{ staffId: staff.id, date: '2026-12-01', town: 'कोटा' }]).saved, 1);
    assert.throws(() => saveTours([{ staffId: staff.id, date: '2026-12-01', town: '???' }]), /not a town name/);
    assert.equal(saveTours([{ staffId: staff.id, date: '2026-12-01', town: '' }]).removed, 1);
  });
  ok('staff belong to a real company or to none', () => {
    assert.throws(() => saveStaff({ name: 'Y', kind: 'office', company: 'Alpha' }), /not one of your companies/);
    assert.equal(saveStaff({ name: 'Z', kind: 'office', company: 'Quasar Traders' }).company, 'Quasar Traders');
  });

  ok('one level of Tally groups is the group itself', () => {
    assert.equal(levelsOf({ stockGroupPath: 'Quasar Gold Fans', rootStockGroup: 'Quasar Gold Fans', directStockGroup: 'Quasar Gold Fans' }).group, 'Quasar Gold Fans');
    assert.equal(levelsOf({ stockGroupPath: 'Top / Fans', rootStockGroup: 'Top', directStockGroup: 'Fans' }).group, 'Fans');
    assert.equal(levelsOf({}).group, '(no group)');
  });
  ok('items are counted once over all books', () => {
    assert.equal(ownBrandItems([{ items: [{ name: 'Fan' }, { name: 'Lamp' }] }, { items: [{ name: 'FAN' }] }]).items, 2);
  });
});

// The issue date is the India date, also between midnight and 5:30 in the morning.
const db = new Database(':memory:');
withScopedMetaDb(db, () => {
  const RealDate = Date; const at = RealDate.parse('2026-12-29T18:49:00.000Z'); // 00:19 on 30 December in India
  globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [at])); } static now() { return at; } };
  try {
    ok('issued after midnight has today\'s date in India', () => {
      Ads.listRequests({}); // makes the tables
      const id = db.prepare("INSERT INTO ad_requests (firm, retailer_ledger_name, requested_by_name, item_type, status, created_at, updated_at) VALUES ('Quasar Traders', 'Shop One', 'Asha', 'Board', 'Approved', 'x', 'x')").run().lastInsertRowid;
      assert.equal(Ads.markIssued(id, { author: 'Owner' }).request.date_issued, '20261230');
    });
  } finally { globalThis.Date = RealDate; }
});
console.log(`${pass} checks passed`);
