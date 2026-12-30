import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { withScopedMetaDb } from './metaDbRuntime.mjs';
import { withScopedCombinedWarehouses } from './warehouseRuntime.mjs';
import { currentBooks, rebuildPhoneIndex, resolveIdentity } from './whatsappIdentity.mjs';
import * as Store from './whatsappStore.mjs';
import { encodeRetailerId } from './retailer360.mjs';

let passed = 0;
const check = (label, fn) => { fn(); passed += 1; console.log(`ok - ${label}`); };

const alphaLedgers = Array.from({ length: 10 }, (_, i) => ({ name: `Retailer ${i + 1}` }));
function company(firm, dates, ledgers) {
  return { key: firm, firm, name: firm, vouchers: dates.map((date) => ({ date })), ledgersArr: ledgers.map((l) => ({ ...l })) };
}
const now = new Date('2026-09-18T06:00:00Z');

const oldAlpha = company('Alpha Electricals 25-26', ['20250401', '20260912', '20261231'], [
  ...alphaLedgers, { name: 'Retailer 1 Old Only' },
]);
const newAlpha = company('Alpha Electricals 26-27', ['20260401', '20260917'], [...alphaLedgers, { name: 'Retailer 11' }]);
const testing = company('Alpha Electricals Testing', ['20260401', '20260809'], alphaLedgers);
const beta = company('BETA', ['20260401', '20260810'], [
  { name: 'Retailer 1' }, ...Array.from({ length: 12 }, (_, i) => ({ name: `Pipe Buyer ${i + 1}` })),
]);
const all = [oldAlpha, testing, beta, newAlpha];

check('copies of the same books collapse to the newest; another business stays', () => {
  const books = currentBooks(all, now);
  assert.deepEqual(books.current.map((wh) => wh.firm), ['Alpha Electricals 26-27', 'BETA']);
  assert.equal(books.newerCopy.get('Alpha Electricals 25-26').firm, 'Alpha Electricals 26-27');
  assert.equal(books.newerCopy.get('Alpha Electricals Testing').firm, 'Alpha Electricals 26-27');
  assert.equal(books.newerCopy.has('BETA'), false);
});

check('a post-dated voucher does not make old books look newest', () => {
  assert.equal(currentBooks([oldAlpha, newAlpha], now).current[0].firm, 'Alpha Electricals 26-27');
});

check('same last day: the copy whose entries start later wins (the split\'s new company)', () => {
  const a = company('Old', ['20250401', '20260917'], alphaLedgers);
  const b = company('New', ['20260401', '20260917'], alphaLedgers);
  assert.deepEqual(currentBooks([a, b], now).current.map((wh) => wh.firm), ['New']);
});

check('before the split is synced, the old books are current', () => {
  assert.deepEqual(currentBooks([oldAlpha, testing, beta], now).current.map((wh) => wh.firm), ['Alpha Electricals 25-26', 'BETA']);
});

const meta = new Database(':memory:');
const scoped = (fn) => withScopedMetaDb(meta, () => withScopedCombinedWarehouses(all, fn));
const phone = '+919876500001';

check('the phone index holds only the newest books, so a shared retailer is not ambiguous', () => {
  oldAlpha.ledgersArr[0].mobile = '9876500001';
  newAlpha.ledgersArr[0].mobile = '9876500001';
  testing.ledgersArr[0].mobile = '9876500001';
  scoped(() => {
    rebuildPhoneIndex();
    const rows = Store.phoneIndexMatches(phone);
    assert.deepEqual(rows.map((row) => [row.firm, row.status]), [['Alpha Electricals 26-27', 'active']]);
    const identity = resolveIdentity(phone, { autoLink: false });
    assert.equal(identity.status, 'needs_review');
    assert.equal(identity.suggested[0].firm, 'Alpha Electricals 26-27');
  });
});

check('a staff link made on the old books answers from the newest books', () => {
  scoped(() => {
    Store.upsertLink({ phoneNormalized: phone, firm: 'Alpha Electricals 25-26', retailerLedgerId: encodeRetailerId('Alpha Electricals 25-26', 'Retailer 1'), retailerLedgerName: 'Retailer 1', status: 'active', source: 'approved_link', approvedBy: 'test' });
    const identity = resolveIdentity(phone, {});
    assert.equal(identity.status, 'linked');
    assert.equal(identity.authorizedFirm, 'Alpha Electricals 26-27');
    assert.equal(identity.authorizedRetailerName, 'Retailer 1');
    assert.equal(identity.authorizedRetailerLedgerId, encodeRetailerId('Alpha Electricals 26-27', 'Retailer 1'));
  });
});

check('links on the old and new copies of one retailer are one retailer, not two', () => {
  scoped(() => {
    Store.upsertLink({ phoneNormalized: phone, firm: 'Alpha Electricals 26-27', retailerLedgerId: encodeRetailerId('Alpha Electricals 26-27', 'Retailer 1'), retailerLedgerName: 'Retailer 1', status: 'active', source: 'approved_link', approvedBy: 'test' });
    assert.equal(resolveIdentity(phone, {}).status, 'linked');
  });
});

check('a link to a ledger that only the old books have stays on the old books', () => {
  const only = '+919876500002';
  scoped(() => {
    Store.upsertLink({ phoneNormalized: only, firm: 'Alpha Electricals 25-26', retailerLedgerId: encodeRetailerId('Alpha Electricals 25-26', 'Retailer 1 Old Only'), retailerLedgerName: 'Retailer 1 Old Only', status: 'active', source: 'approved_link', approvedBy: 'test' });
    assert.equal(resolveIdentity(only, {}).authorizedFirm, 'Alpha Electricals 25-26');
  });
});

check('a link in another business is never moved', () => {
  const pipe = '+919876500003';
  scoped(() => {
    Store.upsertLink({ phoneNormalized: pipe, firm: 'BETA', retailerLedgerId: encodeRetailerId('BETA', 'Retailer 1'), retailerLedgerName: 'Retailer 1', status: 'active', source: 'approved_link', approvedBy: 'test' });
    assert.equal(resolveIdentity(pipe, {}).authorizedFirm, 'BETA');
  });
});

console.log(`\n${passed}/${passed} newest-books checks passed`);
