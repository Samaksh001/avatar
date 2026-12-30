import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { HOT_TABLE_COLUMNS, HOT_TABLES } from '../../cloud/native/src/hotSchema.mjs';
import { buildWarehouseFromDb } from './warehouseCore.mjs';
import { groupedReport } from './reports.mjs';

let passed = 0;
const check = (label, fn) => { fn(); passed += 1; console.log(`ok - ${label}`); };

const db = new Database(':memory:');
for (const table of HOT_TABLES) db.exec(`CREATE TABLE "${table}" (${HOT_TABLE_COLUMNS[table].map((c) => `"${c.name}" ${c.type}`).join(', ')})`);
db.prepare('INSERT INTO ledgers (id, ledger_name, normalized_name, parent_group, closing_balance) VALUES (?, ?, ?, ?, ?)').run(1, 'Retailer One', 'retailer one', 'Sundry Debtors', '0');
const sale = db.prepare('INSERT INTO vouchers (id, voucher_number, voucher_type, voucher_date, party_ledger_name, amount, is_cancelled, is_optional) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
sale.run(1, 'S/1', 'Sales', '20230410', 'Retailer One', '100', 'No', 'No'); 
sale.run(2, 'S/2', 'Sales', '20231015', 'Retailer One', '40', 'No', 'No'); 
sale.run(3, 'S/3', 'Sales', '20240412', 'Retailer One', '250', 'No', 'No'); 
sale.run(4, 'S/4', 'Sales', '20980601', 'Retailer One', '70', 'No', 'No'); 
const line = db.prepare('INSERT INTO voucher_items (voucher_id, item_name, quantity, amount) VALUES (?, ?, ?, ?)');
[[1, '100'], [2, '40'], [3, '250'], [4, '70']].forEach(([id, amount]) => line.run(id, 'Bulb', '1 pcs', amount));
const wh = buildWarehouseFromDb({ meta: { key: 'test', name: 'Test Co', dbPath: ':memory:', sizeBytes: 0 }, db });
const monthly = (range, compareWith) => groupedReport([wh], { classes: ['SALES'], groupBy: 'month', range, compareWith, filters: [] }).rows.map((row) => [row.name, row.amount, row.prev]);

check('last year\'s months sit on this year\'s rows, never as their own', () => {
  assert.deepEqual(monthly({ from: '20240401', to: '20250331' }, 'prev_period'), [['Apr 2024', 250, 100], ['Oct 2024', 0, 40]]);
});

check('the same with a previous-year comparison', () => {
  assert.deepEqual(monthly({ from: '20240401', to: '20250331' }, 'prev_year'), [['Apr 2024', 250, 100], ['Oct 2024', 0, 40]]);
});

check('without a comparison only current months appear', () => {
  assert.deepEqual(monthly({ from: '20240401', to: '20250331' }, 'none'), [['Apr 2024', 250, 0]]);
});

check('a month that has not happened yet is not a row', () => {
  assert.deepEqual(monthly({ from: '20990401', to: '21000331' }, 'prev_year'), []);
});


check('a piece taken back on a sales bill comes off its value and its pieces', () => {
  sale.run(5, 'S/5', 'Sales', '20240510', 'Retailer One', '70', 'No', 'No');
  line.run(5, 'Fan', '1 pcs', '100'); line.run(5, 'Bulb', '-1 pcs', '-30');
  const back = buildWarehouseFromDb({ meta: { key: 'test', name: 'Test Co', dbPath: ':memory:', sizeBytes: 0 }, db });
  const may = groupedReport([back], { classes: ['SALES', 'CREDIT_NOTE'], groupBy: 'stockItem', range: { from: '20240501', to: '20240531' }, compareWith: 'none', filters: [] });
  assert.equal(may.total.amount, 70);
  assert.deepEqual(may.rows.map((r) => [r.name, r.amount, r.qty]).sort(), [['Bulb', -30, -1], ['Fan', 100, 1]]);
});

check('All Time lists every month the books hold', () => {
  assert.deepEqual(monthly(null).map(([name]) => name), ['Apr 2023', 'Oct 2023', 'Apr 2024', 'Jun 2098']);
});

console.log(`\n${passed}/${passed} month comparison checks passed`);
