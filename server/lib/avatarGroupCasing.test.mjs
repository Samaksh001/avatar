import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { HOT_TABLE_COLUMNS, HOT_TABLES } from '../../cloud/native/src/hotSchema.mjs';
import { buildWarehouseFromDb } from './warehouseCore.mjs';
import { buildRetailerIndex } from './retailer360FactsCore.mjs';
import { groupedReport, reconcileRetailer } from './reports.mjs';
import { isAvatarRootGroup, sameGroupName } from './util.mjs';
import { useProfile } from './companyProfileCore.mjs';

// These books belong to a company whose own brand is Avatar; a new company has no own brand.
useProfile({ brand: { mode: 'match', name: 'Avatar', words: ['avatar'], groups: ['avatar'] } });

let passed = 0;
const check = (label, fn) => { fn(); passed += 1; console.log(`ok - ${label}`); };

function company() {
  const db = new Database(':memory:');
  const quote = (name) => `"${String(name).replaceAll('"', '""')}"`;
  for (const table of HOT_TABLES) {
    db.exec(`CREATE TABLE ${quote(table)} (${HOT_TABLE_COLUMNS[table].map((column) => `${quote(column.name)} ${column.type}`).join(', ')})`);
  }
  db.prepare('INSERT INTO ledgers (id, ledger_name, normalized_name, parent_group, closing_balance) VALUES (?, ?, ?, ?, ?)').run(1, 'Retailer One', 'retailer one', 'Sundry Debtors', '0');
  const group = db.prepare('INSERT INTO stock_groups (id, group_name, normalized_name, parent_group) VALUES (?, ?, ?, ?)');
  group.run(1, 'AVATAR', 'avatar', 'Primary');
  group.run(2, 'Bulb AVATAR', 'bulb avatar', 'AVATAR');
  group.run(3, 'Bajaj', 'bajaj', 'Primary');
  const item = db.prepare('INSERT INTO stock_items (id, item_name, normalized_name, parent_group) VALUES (?, ?, ?, ?)');
  item.run(1, '9W Bulb Avatar', '9w bulb avatar', 'Bulb AVATAR');
  item.run(2, 'Bajaj Fan', 'bajaj fan', 'Bajaj');
  db.prepare('INSERT INTO vouchers (id, voucher_number, voucher_type, voucher_date, party_ledger_name, amount, is_cancelled, is_optional) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(1, 'S/1', 'Sales', '20260410', 'Retailer One', '300', 'No', 'No');
  const line = db.prepare('INSERT INTO voucher_items (id, voucher_id, voucher_number, voucher_type, voucher_date, item_name, normalized_item_name, quantity, amount) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  line.run(1, 1, 'S/1', 'Sales', '20260410', '9W Bulb Avatar', '9w bulb avatar', '10', '100');
  line.run(2, 1, 'S/1', 'Sales', '20260410', 'Bajaj Fan', 'bajaj fan', '1', '200');
  return buildWarehouseFromDb({ meta: { key: 'test', name: 'Test Co', dbPath: ':memory:', sizeBytes: 0 }, db });
}

const deps = { loadProductIntel: () => ({ statusByKey: new Map() }), now: () => new Date('2026-09-16T00:00:00Z') };
const one = (rows) => rows.find((row) => row.ledgerName === 'Retailer One');

check('group names compare as Tally compares them', () => {
  assert.equal(isAvatarRootGroup('AVATAR'), true);
  assert.equal(isAvatarRootGroup(' Avatar '), true);
  assert.equal(isAvatarRootGroup('avatar'), true);
  assert.equal(isAvatarRootGroup('Avatar Lights'), false);
  assert.equal(isAvatarRootGroup(''), false);
  assert.equal(isAvatarRootGroup(undefined), false);
  assert.equal(sameGroupName('FLOOD LIGHT  AVATAR', 'Flood Light Avatar'), true);
  assert.equal(sameGroupName('Bajaj', 'Bajaj Fans'), false);
});

const wh = company();

check('the warehouse keeps Tally\'s own spelling for display', () => {
  const bulb = wh.items.find((fact) => fact.name === '9W Bulb Avatar');
  assert.equal(bulb.rootStockGroup, 'AVATAR');
});

check('Avatar share counts a root group spelled AVATAR', () => {
  const row = one(buildRetailerIndex([wh], null, deps));
  assert.equal(row.totalSales, 300);
  assert.equal(row.avatarSales, 100);
  assert.equal(row.wholesaleSales, 200);
  assert.equal(row.avatarPenetration, 33.33);
});

check('a report filtered to "Avatar" finds the AVATAR group', () => {
  const report = groupedReport([wh], { classes: ['SALES'], groupBy: 'rootStockGroup', range: null, filters: [{ field: 'rootStockGroup', values: ['Avatar'] }], compareWith: 'none' });
  assert.deepEqual(report.rows.map((row) => [row.name, row.amount]), [['AVATAR', 100]]);
});

check('reconciliation scoped to "Avatar" includes AVATAR lines', () => {
  const result = reconcileRetailer([wh], { ledger: 'Retailer One', rootStockGroup: 'Avatar', range: null });
  const included = (result.rows || []).filter((row) => row.included);
  assert.equal(included.length, 1);
  assert.equal(included[0].itemName, '9W Bulb Avatar');
});

const archivedVouchers = [{ no: 'S/0', type: 'Sales', cls: 'SALES', date: '20250510', party: 'Retailer One', partyNorm: 'retailer one', mag: 50, firm: 'Test Co' }];
const archivedItems = [{ voucherNo: 'S/0', voucherType: 'Sales', name: '9W Bulb Avatar', directStockGroup: 'Bulb AVATAR', parentStockGroup: 'Bulb AVATAR', rootStockGroup: 'AVATAR', category: '(Uncategorised)', qty: 5, mag: 50, cls: 'SALES', date: '20250510', party: 'Retailer One', firm: 'Test Co' }];
const inRange = (date, range) => !range || ((!range.from || date >= range.from) && (!range.to || date <= range.to));
let calls = 0;
const historicalFacts = {
  vouchers: (_wh, range) => { calls += 1; return archivedVouchers.filter((fact) => inRange(fact.date, range)); },
  items: (_wh, range) => { calls += 1; return archivedItems.filter((fact) => inRange(fact.date, range)); },
};

check('All Time retailer figures include archived months', () => {
  const row = one(buildRetailerIndex([wh], null, { ...deps, historicalFacts }));
  assert.equal(row.totalSales, 350);
  assert.equal(row.avatarSales, 150);
  assert.equal(row.salesCount, 2);
  assert.ok(calls >= 3, 'both voucher passes and the item pass read the archive');
});

check('a range inside the hot months does not add archived facts', () => {
  const row = one(buildRetailerIndex([wh], { from: '20260401', to: '20270331' }, { ...deps, historicalFacts }));
  assert.equal(row.totalSales, 300);
  assert.equal(row.salesCount, 1);
});

check('a warehouse can carry its own archived facts (the cloud warehouse does)', () => {
  const withHistory = Object.assign(Object.create(Object.getPrototypeOf(wh)), wh, { historicalFacts });
  const row = one(buildRetailerIndex([withHistory], null, deps));
  assert.equal(row.totalSales, 350);
  assert.equal(row.avatarSales, 150);
});

check('sales by month add up to Billed', () => {
  const row = one(buildRetailerIndex([wh], null, { ...deps, historicalFacts }));
  const months = [...row._salesByMonth.entries()].sort();
  assert.deepEqual(months, [['202505', 50], ['202604', 300]]);
  assert.equal(months.reduce((sum, [, amount]) => sum + amount, 0), row.totalSales);
});

console.log(`\n${passed}/${passed} Avatar group casing and archived-facts checks passed`);
