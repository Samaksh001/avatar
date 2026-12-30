import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
process.env.AVATAR_DATA_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'item-identity-'));
const { default: Database } = await import('better-sqlite3');
const { HOT_TABLE_COLUMNS, HOT_TABLES } = await import('../../cloud/native/src/hotSchema.mjs');
await import('./metaDb.mjs');
const Core = await import('./warehouseCore.mjs');
const R = await import('./reports.mjs');
const { normName } = await import('./util.mjs');
const { addOlderBooks } = await import('./periodBooks.mjs');
const { useProfile } = await import('./companyProfileCore.mjs');
// These books belong to a company whose own brand is Avatar; a new company has no own brand.
useProfile({ brand: { mode: 'match', name: 'Avatar', words: ['avatar'], groups: ['avatar'] } });

let pass = 0; const fails = [];
const check = (name, cond, detail) => { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : JSON.stringify(detail)); } };

function book(name, { groups, tallyGroups, items, summary = [], lines }) {
  const db = new Database(':memory:');
  for (const t of HOT_TABLES) db.exec(`CREATE TABLE "${t}" (${HOT_TABLE_COLUMNS[t].map((c) => `"${c.name}" ${c.type}`).join(', ')})`);
  const put = (t, row) => db.prepare(`INSERT INTO ${t} (${Object.keys(row).join(',')}) VALUES (${Object.keys(row).map(() => '?').join(',')})`).run(...Object.values(row));
  put('ledger_groups', { group_name: 'Sundry Debtors', parent_group: '' });
  put('ledgers', { ledger_name: 'Shop A', normalized_name: 'shop a', parent_group: 'Sundry Debtors', opening_balance: '0', closing_balance: '0' });
  for (const [g, p] of groups) put('stock_groups', { group_name: g, parent_group: p });
  if (tallyGroups) {
    db.exec('CREATE TABLE tally_stock_group_index (name TEXT, guid TEXT, parent TEXT, is_deleted INTEGER)');
    db.exec('CREATE TABLE tally_stock_item_index (name TEXT, guid TEXT, parent TEXT, is_deleted INTEGER)');
    for (const [g, p] of tallyGroups) put('tally_stock_group_index', { name: g, guid: `sg-${g}`, parent: p, is_deleted: 0 });
  }
  for (const [n, guid, group, now, nowName] of items) {
    if (n) put('stock_items', { item_name: n, normalized_name: normName(n), parent_group: group, tally_guid: guid, base_unit: 'pcs' });
    if (tallyGroups && now !== undefined) put('tally_stock_item_index', { name: nowName || n, guid, parent: now, is_deleted: 0 });
  }
  for (const [n, guid] of summary) put('stock_summary_lines', { item_name: n, tally_guid: guid, parent_group: '' });
  let id = 0;
  for (const [no, date, item, amount, bill] of lines) {
    id++;
    put('vouchers', { id, voucher_number: no, voucher_type: 'Sales', voucher_date: date, party_ledger_name: 'Shop A', amount: String(amount), is_cancelled: 'No', is_optional: 'No', tally_guid: bill });
    put('voucher_ledger_entries', { voucher_id: id, ledger_name: 'Shop A', amount: String(-amount), is_deemed_positive: 'Yes' });
    put('voucher_items', { id, voucher_id: id, item_name: item, quantity: '10 pcs', rate: String(amount / 10), amount: String(amount), external_key: `${name}:VOUCHER:ID:${bill}:ITEM:0:${normName(item)}` });
  }
  return Core.buildWarehouseFromDb({ meta: { key: name, name, dbPath: ':memory:', sizeBytes: 0 }, db });
}
const brands = (whs, range) => Object.fromEntries(R.groupedReport(whs, { classes: ['SALES'], groupBy: 'rootStockGroup', range, compareWith: 'none', filters: [] }).rows.map((r) => [r.name, r.amount]));
const line = (wh, no) => wh.items.find((i) => i.voucherNo === no) || {};

const NEW = 'BETA 26-27', OLD = 'BETA';
const newSpec = {
  groups: [['AVATAR', ''], ['BAJAJ', ''], ['CELLO', ''], ['OTHER ITEMS SIGNATURE', '']],
  tallyGroups: [['AVATAR', ''], ['BAJAJ', ''], ['CELLO', ''], ['HOLDER & TOP SIGNATURE', 'AVATAR']],
  items: [
    ['Fan New', 'g-fan', 'AVATAR', 'AVATAR'],                                 
    ['Iron X', 'g-iron', 'AVATAR', 'BAJAJ'],                                    
    ['Holder 6A', 'g-hold', 'OTHER ITEMS SIGNATURE', 'HOLDER & TOP SIGNATURE'],  
    ['Loose Wire', '', 'BAJAJ', 'AVATAR'],                                      
    ['Wire Roll 90m', 'g-wire', 'AVATAR', 'AVATAR'],
    ['Cello Jar', 'g-jar', 'CELLO', 'CELLO'],
  ],
  summary: [['Fan Old', 'g-fan']],
  lines: [
    ['S1', '20260501', 'Fan Old', 2000, 'b1'],
    ['S2', '20260502', 'Iron X', 3000, 'b2'],
    ['S3', '20260503', 'Holder 6A', 1000, 'b3'],
    ['S4', '20260504', 'Loose Wire', 700, 'b4'],
    ['S5', '20260505', 'Wire Roll 90 m', 500, 'b5'],   
    ['S6', '20260506', 'Switch Plate Z', 900, 'b6'],   
  ],
};
const oldSpec = {
  groups: [['AVATAR', ''], ['Unused Products', '']],
  tallyGroups: [['AVATAR', ''], ['Unused Products', '']],
  items: [
    [null, 'g-jar', '', 'Unused Products', 'Cello Jar'],  
    ['Switch Plate A', 'g-sw', 'AVATAR', 'AVATAR'],
  ],
  lines: [
    ['O1', '20260301', 'Cello Jar', 400, 'b9'],
    ['S6', '20260506', 'Switch Plate A', 900, 'b6'],     
  ],
};
const RANGE = { from: '20260401', to: '20261209' };

console.log('One book');
const wh = book(NEW, newSpec);
const one = brands([wh], RANGE);
check('a renamed item is under its brand and today\'s name, by Tally\'s ID (Rs 2,000)', line(wh, 'S1').rootStockGroup === 'AVATAR' && line(wh, 'S1').name === 'Fan New', line(wh, 'S1'));
check('an item moved in Tally counts under its new brand (Rs 3,000 to BAJAJ)', line(wh, 'S2').rootStockGroup === 'BAJAJ', line(wh, 'S2'));
check('a stock group renamed in Tally sits in its brand (Rs 1,000 to AVATAR)', line(wh, 'S3').rootStockGroup === 'AVATAR' && line(wh, 'S3').directStockGroup === 'HOLDER & TOP SIGNATURE', line(wh, 'S3'));
check('an item with no ID takes Tally\'s list by its exact name; a look-alike name stays unplaced', line(wh, 'S4').rootStockGroup === 'AVATAR' && line(wh, 'S5').rootStockGroup === '(Ungrouped)', [line(wh, 'S4'), line(wh, 'S5')]);
check('brand totals of the one book', one.AVATAR === 3700 && one.BAJAJ === 3000 && one['(Ungrouped)'] === 1400 && !one['OTHER ITEMS SIGNATURE'], one);
const plain = brands([book(NEW, { ...newSpec, tallyGroups: null })], RANGE);
check('without Tally\'s lists the groups of our copy stay (as before)', plain.AVATAR === 3000 && plain.BAJAJ === 700 && plain['(Ungrouped)'] === 3400 && plain['OTHER ITEMS SIGNATURE'] === 1000, plain);

console.log('Two books of the business');
const old = book(OLD, oldSpec);
const companies = [{ key: OLD, name: OLD }, { key: NEW, name: NEW }];
const both = addOlderBooks([wh], { companies, firstOf: (c) => (c.name === OLD ? '20250401' : '20260401'), isLoaded: () => true, get: (k) => (k === OLD ? old : wh), load: () => {} });
const two = brands(both, { from: '20250401', to: '20261209' });
check('an old-book item keeps its own book\'s group, not today\'s (Rs 400 in Unused Products)', two['Unused Products'] === 400 && !two.CELLO, two);
check('a line no list knows takes the brand of the same line of the same bill in the other book (Rs 900)', two.AVATAR === 4600 && two['(Ungrouped)'] === 500, two);
check('the firm total does not move', Object.values(two).reduce((a, b) => a + b, 0) === 8500, two);

{
  const st = book(NEW, { groups: [['AVATAR', ''], ['BAJAJ', '']], tallyGroups: [['AVATAR', ''], ['BAJAJ', '']],
    items: [['Fan Old', 'g-fan', 'BAJAJ', 'AVATAR', 'Fan New']],
    lines: [['S1', '20260501', 'Fan Old', 2000, 'b1'], ['S2', '20261101', 'Fan New', 3000, 'b2']] });
  const fans = [...new Set(st.itemMeta.values())].filter((m) => /fan/i.test(m.name)).map((m) => `${m.name}/${m.rootStockGroup}`);
  check("a stale old-name row is today's item once in the pickers", fans.length === 1 && fans[0] === 'Fan New/AVATAR', fans);
  check("...and both bills show it under today's name and brand", [line(st, 'S1'), line(st, 'S2')].every((l) => l.name === 'Fan New' && l.rootStockGroup === 'AVATAR'), [line(st, 'S1'), line(st, 'S2')]);
  const k = st.itemOldNames?.get('fan old');
  check('...and the old name still finds it', (st.itemMeta.get('fan old') || st.itemMeta.get(k))?.name === 'Fan New');
}

console.log(`\n${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
