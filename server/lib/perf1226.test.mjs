import { assertTestEnvironment } from './testEnvironmentGuard.mjs';
assertTestEnvironment();
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { indiaIsoDate, normName } from './util.mjs';
import { productRowsOf } from './productRows.mjs';
import { ledgerStatement } from './reports.mjs';
import { listComplaints, createComplaint } from './customerOperationsStore.mjs';
import { SERVICE_COMMON_FIRM } from './serviceFirm.mjs';

const intl = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });
for (let ms = Date.UTC(1990, 0, 1); ms < Date.UTC(2060, 0, 1); ms += 86_400_000 * 13 + 3_607_000) assert.equal(indiaIsoDate(new Date(ms)), intl.format(ms));
for (const t of ['2026-12-25T18:29:59.999Z', '2026-12-25T18:30:00Z', '2027-02-28T18:30:00Z', '2028-02-28T18:30:00Z']) assert.equal(indiaIsoDate(new Date(t)), intl.format(new Date(t)));

const db = new Database(':memory:');
db.exec('CREATE TABLE product_intelligence (id INTEGER PRIMARY KEY, item_key TEXT UNIQUE, firm TEXT)');
const add = db.prepare('INSERT INTO product_intelligence (item_key, firm) VALUES (?,?)');
for (const [k, f] of [['shri a::zz', 'Shri A'], ['shri ab::fan', 'Shri AB'], ['shri a::bulb', 'Shri A'], ['shri a:x', 'odd'], ['other::fan', 'Other'], ['shri a::~é', 'Shri A']]) add.run(k, f);
assert.deepEqual(productRowsOf(db, ['Shri A']).map((r) => r.id), [1, 3, 6]);
assert.deepEqual(productRowsOf(db, ['Shri A', 'SHRI A ', 'Other']).map((r) => r.id), [1, 3, 6, 5]);
assert.deepEqual(productRowsOf(db, []), []);

const v = (id) => ({ id, no: `B${id}`, type: 'Sales' });
const entry = (id, ledger, amount, postsToLedger = true) => ({ voucherId: id, ledger, amount, date: `2026120${id}`, cls: 'Sales', postsToLedger });
const wh = { name: 'Test', ledgerByName: new Map([[normName('Ram Stores'), { opening: -100, isRevenue: false }]]), voucherById: new Map([1, 2, 3, 4].map((i) => [i, v(i)])),
  items: [{ voucherId: 1, party: 'Ram Stores', name: 'Fan', group: 'G' }, { voucherId: 2, party: 'Shyam', name: 'Bulb', group: 'G' }],
  ledgerEntries: [entry(1, 'Ram Stores', -50), entry(2, 'Shyam', -9), entry(3, ' ram  stores', 20), entry(4, 'Ram Stores', -7, false)] };
const say = () => { const s = ledgerStatement([wh], { ledger: 'RAM STORES', range: null }); return [s.opening, s.closing, s.lines.map((l) => [l.voucherId, l.balance, l.products.join()])]; };
assert.deepEqual(say(), [-100, -130, [[1, -150, 'Fan'], [3, -130, '']]]);
wh.ledgerEntries.push(entry(2, 'Ram Stores', -1));
assert.deepEqual(say()[1], -131, 'a line added to the book shows');
assert.deepEqual(ledgerStatement([wh], { ledger: 'Nobody', range: null }).lines, []);

const before = new Set(listComplaints(SERVICE_COMMON_FIRM).rows.map((r) => r.id));
for (const [shop, serial] of [['Ram Stores', 'S1'], ['Shyam', 'S1'], ['ram stores', 'S2'], ['Ram Stores', 'S1']]) {
  const r = createComplaint({ firm: SERVICE_COMMON_FIRM, retailerLedgerName: shop, customerName: 'C', phone: '9000000001', productName: 'Fan', serialNumber: serial, issueText: 'does not run', idempotencyKey: `${shop}-${serial}-${Math.random()}` });
  assert.ok(r.ok !== false, r.error);
}
const mine = (r) => normName(r.retailer_ledger_name || r.customer_name || '') === 'ram stores';
const all = listComplaints(SERVICE_COMMON_FIRM).rows;
const added = all.filter((r) => !before.has(r.id));
assert.equal(added.length, 4);
assert.equal(all.length, before.size + 4);
assert.deepEqual(listComplaints(SERVICE_COMMON_FIRM, { ofShop: mine }).rows, all.filter(mine));
assert.equal(added.filter(mine).length, 3);
assert.deepEqual(listComplaints(SERVICE_COMMON_FIRM, { ofShop: () => false }).rows, []);
console.log('perf1226: all same');
