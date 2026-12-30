// Import, companies, codes and tags of the replacement register. All names are made up.
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { configureLocalMetaDb } from './metaDbRuntime.mjs';
import { mapRegisterRows, importRegisterEntries, parseCsv, withoutCodes } from './replacementImport.mjs';
import { replacementRatio } from './replacementRatio.mjs';
import { SERVICE_COMMON_FIRM as FIRM } from './serviceFirm.mjs';

let passed = 0;
const check = (label, fn) => { fn(); passed += 1; console.log(`ok - ${label}`); };
const mem = new Database(':memory:');
configureLocalMetaDb(() => mem);
const Ops = await import('./customerOperationsStore.mjs');
const oldFile = await import('./customerOperationsStore.mjs?old'); // a second copy, as after a restart
const now = new Date('2026-12-30T10:00:00+05:30');

check('an older data file loses the one-code rule and keeps every parcel', () => {
  Ops.listReplacementBundles(FIRM);
  const c = Ops.createReplacementCase({ firm: FIRM, customerName: 'Old Shop', requestedItemName: 'Fan', reason: 'x', author: 'Office' });
  assert.ok(Ops.createReplacementBundle({ firm: FIRM, replacementId: c.id, code: 'OLD1', partyName: 'Old Shop', author: 'Office' }).ok);
  const file = new Database(mem.serialize());
  const sql = file.prepare("SELECT sql FROM sqlite_master WHERE name='replacement_bundles'").get().sql;
  const extra = file.prepare("SELECT sql FROM sqlite_master WHERE tbl_name='replacement_bundles' AND type='index' AND sql IS NOT NULL").all();
  const rows = file.prepare('SELECT * FROM replacement_bundles').all();
  file.exec('DROP TABLE replacement_bundles'); file.exec(sql.replace(/\)\s*$/, ', UNIQUE(firm,code))'));
  for (const x of extra) file.exec(x.sql);
  for (const r of rows) file.prepare(`INSERT INTO replacement_bundles (${Object.keys(r)}) VALUES (${Object.keys(r).map(() => '?')})`).run(...Object.values(r));
  configureLocalMetaDb(() => file);
  oldFile.listReplacementBundles(FIRM);
  configureLocalMetaDb(() => mem);
  assert.doesNotMatch(file.prepare("SELECT sql FROM sqlite_master WHERE name='replacement_bundles'").get().sql, /UNIQUE\s*\(\s*firm\s*,\s*code/i);
  assert.deepEqual(file.prepare('SELECT * FROM replacement_bundles').all(), rows);
});
check('quoted commas, any heading, and dates that cannot be', () => {
  const rows = parseCsv('\uFEFFDate,Party,CN\r\n05/12/2026,"Sharma, Sons & Co",BP-1\r\n01/12/2099,Far Shop,BP-2\r\n31/02/2026,Bad Shop,BP-3\r\n06/12/2026,"The ""Big"" Shop",BP-4\r\n');
  const { entries, skipped } = mapRegisterRows(rows, { now });
  assert.deepEqual(entries.map((e) => [e.partyName, e.code]), [['Sharma, Sons & Co', 'BP-1'], ['The "Big" Shop', 'BP-4']]);
  assert.deepEqual(skipped.filter((s) => s.bad).map((s) => s.line), [3, 4]);
  assert.match(skipped.find((s) => s.line === 3).reason, /future/); assert.match(skipped.find((s) => s.line === 4).reason, /not a real date/);
});
check('the same CN in two companies is two parcels; a repeat names the row', () => {
  const { entries } = mapRegisterRows([['05/12/2026', 'दुकान 1', 'CN1']], { now });
  const none = () => [];
  const go = (mine) => importRegisterEntries({ entries, firm: FIRM, author: 'Office', CustomerOps: Ops, mine });
  assert.equal(go(none).created, 1); assert.equal(go(none).created, 1);
  const again = go((rows) => rows);
  assert.equal(again.created, 0); assert.deepEqual(again.duplicateRows.map((d) => [d.line, d.code, d.party]), [[1, 'CN1', 'दुकान 1']]);
});
check('a hidden code is hidden in every text', () => {
  const r = withoutCodes({ code: 'BP-1', notes: 'Kept BP-1 at the gate. BP-10 is another.', requested_item_name: 'Replacement lot CN BP-1' }, ['BP-1']);
  assert.equal(r.code, ''); assert.doesNotMatch(r.notes, /BP-1\b(?!0)/); assert.match(r.notes, /BP-10/); assert.doesNotMatch(r.requested_item_name, /BP-1/);
});
check('parcel pieces go up and down, the asked quantity stays', () => {
  const b = Ops.listReplacementBundles(FIRM).rows.find((x) => x.code === 'OLD1');
  const asked = () => { const c = Ops.listReplacementCases(FIRM).rows.find((x) => x.id === b.replacement_id); return [c.requested_quantity, c.parcel_pieces || 0]; };
  for (const [uid, quantity] of [['i1', 2], ['i2', 3]]) assert.ok(Ops.upsertReplacementBundleItem({ firm: FIRM, bundleId: b.id, uid, itemName: 'Fan', quantity }).ok);
  assert.deepEqual(asked(), [1, 5]);
  assert.ok(Ops.upsertReplacementBundleItem({ firm: FIRM, bundleId: b.id, uid: 'i2', itemName: 'Fan', quantity: 3, deleted: true }).ok);
  assert.deepEqual(asked(), [1, 2]);
});
check('a received parcel is no longer with the pickup person', () => {
  const b = Ops.listReplacementBundles(FIRM).rows.find((x) => x.code === 'OLD1');
  assert.equal(b.holding_location, 'WITH_PICKUP');
  assert.ok(Ops.moveReplacementBundle({ firm: FIRM, bundleId: b.id, status: 'Received', presentedCode: 'OLD1', author: 'Office' }).ok);
  assert.equal(Ops.listReplacementBundles(FIRM).rows.find((x) => x.code === 'OLD1').holding_location, 'AT_OFFICE');
});
check('a refused tag number leaves nothing behind', () => {
  const complaint = (n) => { const r = Ops.createComplaint({ firm: FIRM, customerName: `Buyer ${n}`, phone: `900000000${n}`, issueText: 'Noise', itemName: 'Fan', productName: 'Fan', author: 'Office' }); assert.ok(r.ok !== false && r.id, JSON.stringify(r)); return r.id; };
  const one = complaint(1), two = complaint(2);
  const issue = (id, tagNumber, quantity = 1) => Ops.issueReplacementTag({ firm: FIRM, complaintId: id, tagNumber, quantity, billNumber: 'B-1', author: 'Office' });
  assert.equal(issue(one, 7).ok, true);
  const count = () => ['service_replacement_tags', 'replacement_cases', 'complaint_events'].map((t) => mem.prepare(`SELECT count(*) n FROM ${t}`).get().n);
  const before = count();
  assert.match(issue(two, 7).error, /already used/); assert.deepEqual(count(), before);
  assert.equal(mem.prepare('SELECT invoice_number n FROM service_complaints WHERE id=?').get(two).n || '', '');
  for (const q of [0, 2.6, -1]) assert.match(issue(two, 8, q).error, /whole number/);
  assert.equal(issue(two, 8).ok, true);
  assert.equal(issue(two, 8).ok, true, 'the same request sent twice is fine');
  const kept = count();
  for (const again of [issue(two, 9), issue(two, 8, 3)]) assert.match(again.error, /already has a replacement tag 0008\/.* for 1 piece\. Nothing was changed/);
  assert.deepEqual(count(), kept);
});
check('companies whose names begin alike, or are in Hindi, have their own ratio', () => {
  const line = (date, qty, cls) => ({ date, name: 'Bulb', qty, mag: qty * 10, cls, signed: cls === 'OTHER' ? -1 : 1, voucherType: cls === 'OTHER' ? 'DIS/ REPLACEMENT' : 'Sales', rootStockGroup: 'G', party: 'Shop', voucherId: `${date}${cls}${qty}` });
  const books = [['Quasar Traders 1', 100, 2], ['Quasar Traders 2', 200, 5], ['शर्मा इलेक्ट्रिकल्स', 50, 1], ['वर्मा ट्रेडर्स', 70, 3]].map(([name, sold, back]) => ({ name, items: [line('20260501', sold, 'SALES'), line('20260601', back, 'OTHER')] }));
  for (const [firm, sold, back] of [['Quasar Traders 1', 100, 2], ['Quasar Traders 2', 200, 5], ['शर्मा इलेक्ट्रिकल्स', 50, 1], ['वर्मा ट्रेडर्स', 70, 3]]) {
    const t = replacementRatio(books, { from: '20260401', to: '20261230', firm }).total;
    assert.deepEqual([t.sold, t.replaced], [sold, back], firm);
  }
});
console.log(`${passed} checks passed`);
