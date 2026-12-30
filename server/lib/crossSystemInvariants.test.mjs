import fs from 'node:fs';
import Database from 'better-sqlite3';
import { buildWarehouseFromDb } from './warehouseCore.mjs';
import { groupedReport } from './reports.mjs';
import { diffBill } from './shortageDetection.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : ' -> ' + JSON.stringify(detail)); }
}
const eqAmount = (name, actual, expected) => check(name, Math.abs(Number(actual) - Number(expected)) < 0.01, { actual, expected });

const SCHEMA_SOURCES = [
  './data/companies/companies/Alpha Electricals Testing/avatar-sync.db',
  'D:/Avatar Sync Staging Test Data/companies/Alpha Electricals Testing/avatar-sync.db',
];
function realSchema() {
  for (const dbPath of SCHEMA_SOURCES) {
    if (!fs.existsSync(dbPath)) continue;
    const source = new Database(dbPath, { readonly: true });
    const sql = source
      .prepare("SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'")
      .all()
      .map((r) => r.sql)
      .join(';\n');
    source.close();
    return sql;
  }
  return null;
}
const schemaSql = realSchema();
if (!schemaSql) {
  console.log('No Tally mirror on this machine to take the schema from; skipping.');
  process.exit(0);
}

const FIRM = 'Invariant Fixture Co';
const ITEM = '3watt Spot Downlight';
let keySeq = 0;

function insert(db, table, values) {
  const columns = db.prepare(`PRAGMA table_info("${table}")`).all();
  const row = { ...values };
  for (const column of columns) {
    if (column.name in row) continue;
    if (column.pk || column.dflt_value !== null || !column.notnull) continue;
    keySeq += 1;
    if (column.name === 'company_id') row[column.name] = 1;
    else if (column.name === 'company_name') row[column.name] = FIRM;
    else if (column.name === 'normalized_name') row[column.name] = String(values.item_name || values.ledger_name || values.name || values.group_name || values.voucher_type_name || `row-${keySeq}`).toLowerCase();
    else if (column.name === 'external_key') row[column.name] = `fixture-${table}-${keySeq}`;
    else if (column.name.endsWith('_at')) row[column.name] = new Date().toISOString();
    else row[column.name] = column.type === 'INTEGER' ? 0 : '';
  }
  for (const name of Object.keys(row)) {
    if (!columns.some((c) => c.name === name)) {
      throw new Error(`${table} has no column "${name}" -- the mirror schema changed under this test`);
    }
  }
  const names = Object.keys(row);
  db.prepare(`INSERT INTO "${table}" (${names.map((n) => `"${n}"`).join(',')}) VALUES (${names.map(() => '?').join(',')})`)
    .run(...names.map((n) => row[n]));
}

function freshMirror() {
  const db = new Database(':memory:');
  db.exec(schemaSql);
  insert(db, 'companies', { company_name: FIRM, normalized_name: FIRM.toLowerCase(), external_key: 'fixture-company', is_connected: 1 });
  insert(db, 'voucher_types', { voucher_type_name: 'SALES PLS 2026-27', parent_group: 'Sales' });
  insert(db, 'voucher_types', { voucher_type_name: 'Receipt', parent_group: 'Receipt' });
  insert(db, 'ledger_groups', { group_name: 'Sundry Debtors', parent_group: '' });
  insert(db, 'ledger_groups', { group_name: 'Karan', parent_group: 'Sundry Debtors' });
  insert(db, 'stock_groups', { group_name: 'Downlights', parent_group: '' });
  insert(db, 'stock_items', {
    item_name: ITEM, normalized_name: '3watt spot downlight', parent_group: 'Downlights',
    stock_category: 'Lighting', base_unit: 'pcs', closing_balance_qty: '100.00 pcs',
  });
  insert(db, 'ledgers', {
    ledger_name: 'Verma Traders', normalized_name: 'verma traders', parent_group: 'Karan',
    opening_balance: '0', closing_balance: '0',
  });
  return db;
}

let voucherSeq = 0;
function addVoucher(db, { type, date, party, amount, optional = 'No', cancelled = 'No', items = [], ledgerEntries = [] }) {
  voucherSeq += 1;
  const key = `fixture-voucher-${String(voucherSeq).padStart(4, '0')}`;
  insert(db, 'vouchers', {
    voucher_number: `FIX/${voucherSeq}`, voucher_type: type, voucher_date: date,
    party_ledger_name: party, amount: String(amount), is_cancelled: cancelled,
    is_optional: optional, external_key: key, alter_id: String(1000 + voucherSeq),
  });
  const voucherId = db.prepare('SELECT id FROM vouchers WHERE external_key = ?').get(key).id;
  for (const item of items) {
    insert(db, 'voucher_items', {
      voucher_id: voucherId, voucher_external_key: key, item_name: item.name,
      normalized_item_name: item.name.toLowerCase(), quantity: `${item.qty}.00 pcs`, amount: String(item.amount),
    });
  }
  for (const entry of ledgerEntries) {
    insert(db, 'voucher_ledger_entries', {
      voucher_id: voucherId, voucher_external_key: key, ledger_name: entry.ledger,
      amount: String(entry.amount), is_deemed_positive: entry.deemedPositive ? 'Yes' : 'No',
    });
  }
  return key;
}

const warehouseOf = (db) => buildWarehouseFromDb({ meta: { name: FIRM, key: FIRM }, db });
const RANGE = { from: '20260901', to: '20260930' };

function salesmanSnapshot(db) {
  const wh = warehouseOf(db);
  const sales = groupedReport([wh], { classes: ['SALES', 'CREDIT_NOTE'], groupBy: 'salesmen', range: RANGE });
  const receipts = groupedReport([wh], { classes: ['RECEIPT'], groupBy: 'salesmen', range: RANGE });
  const total = (rows) => rows.reduce((sum, r) => sum + Number(r.amount || 0), 0);
  return { sales: total(sales.rows), collection: total(receipts.rows), salesRows: sales.rows.length };
}

function snapshot(db) {
  const wh = warehouseOf(db);
  const sales = groupedReport([wh], { classes: ['SALES', 'CREDIT_NOTE'], groupBy: 'ledger', range: RANGE });
  const receipts = groupedReport([wh], { classes: ['RECEIPT'], groupBy: 'ledger', range: RANGE });
  const partyRow = (rows, party) => rows.find((r) => String(r.name || '').toLowerCase() === party.toLowerCase());
  return {
    voucherCount: wh.vouchers.length,
    billedSales: partyRow(sales.rows, 'Verma Traders')?.amount || 0,
    collection: partyRow(receipts.rows, 'Verma Traders')?.amount || 0,
    postingEntries: wh.ledgerEntries.filter((e) => e.postsToLedger).length,
    itemFacts: (wh.items || []).length,
  };
}

console.log('\n--- 1. one 50,000 invoice ---');
{
  const db = freshMirror();
  const before = snapshot(db);
  addVoucher(db, {
    type: 'SALES PLS 2026-27', date: '20260910', party: 'Verma Traders', amount: -50000,
    items: [{ name: ITEM, qty: 100, amount: 50000 }],
    ledgerEntries: [{ ledger: 'Verma Traders', amount: 50000, deemedPositive: true }],
  });
  const after = snapshot(db);

  check('the warehouse gains exactly one voucher', after.voucherCount - before.voucherCount === 1, { before: before.voucherCount, after: after.voucherCount });
  eqAmount('billed sales for the party move by exactly 50,000', after.billedSales - before.billedSales, 50000);
  eqAmount('collection does not move -- an invoice is not a payment', after.collection - before.collection, 0);
  check('the invoice posts to the party ledger', after.postingEntries - before.postingEntries === 1, { before: before.postingEntries, after: after.postingEntries });
  check('the sold item is recorded as a fact for product and area reporting', after.itemFacts - before.itemFacts === 1, { before: before.itemFacts, after: after.itemFacts });
}

console.log('\n--- 2. then a 20,000 receipt ---');
{
  const db = freshMirror();
  addVoucher(db, {
    type: 'SALES PLS 2026-27', date: '20260910', party: 'Verma Traders', amount: -50000,
    items: [{ name: ITEM, qty: 100, amount: 50000 }],
    ledgerEntries: [{ ledger: 'Verma Traders', amount: 50000, deemedPositive: true }],
  });
  const before = snapshot(db);
  addVoucher(db, {
    type: 'Receipt', date: '20260912', party: 'Verma Traders', amount: 20000,
    ledgerEntries: [{ ledger: 'Verma Traders', amount: -20000, deemedPositive: false }],
  });
  const after = snapshot(db);

  eqAmount('collection moves by exactly 20,000', after.collection - before.collection, 20000);
  eqAmount('billed sales do NOT move -- a payment is not a sale', after.billedSales - before.billedSales, 0);
  check('no stock moves on a receipt', after.itemFacts === before.itemFacts, { before: before.itemFacts, after: after.itemFacts });
  check('the receipt posts to the party ledger', after.postingEntries - before.postingEntries === 1);
}

console.log('\n--- 3. an OPTIONAL bill moves nothing at all ---');
{
  const db = freshMirror();
  const before = snapshot(db);
  addVoucher(db, {
    type: 'SALES PLS 2026-27', date: '20260912', party: 'Verma Traders', amount: -30000, optional: 'Yes',
    items: [{ name: ITEM, qty: 60, amount: 30000 }],
    ledgerEntries: [{ ledger: 'Verma Traders', amount: 30000, deemedPositive: true }],
  });
  const after = snapshot(db);

  check('the optional bill never reaches the warehouse', after.voucherCount === before.voucherCount, { before: before.voucherCount, after: after.voucherCount });
  eqAmount('billed sales do not move', after.billedSales - before.billedSales, 0);
  eqAmount('collection does not move', after.collection - before.collection, 0);
  check('nothing posts to the party ledger', after.postingEntries === before.postingEntries);
  check('no stock fact is created', after.itemFacts === before.itemFacts);
}

console.log('\n--- 4. a CANCELLED voucher moves nothing either ---');
{
  const db = freshMirror();
  const before = snapshot(db);
  addVoucher(db, {
    type: 'SALES PLS 2026-27', date: '20260912', party: 'Verma Traders', amount: -15000, cancelled: 'Yes',
    items: [{ name: ITEM, qty: 30, amount: 15000 }],
    ledgerEntries: [{ ledger: 'Verma Traders', amount: 15000, deemedPositive: true }],
  });
  const after = snapshot(db);
  check('a cancelled voucher never reaches the warehouse', after.voucherCount === before.voucherCount);
  eqAmount('and never reaches billed sales', after.billedSales - before.billedSales, 0);
}

console.log('\n--- 5. optional becomes regular, short by 40 pieces ---');
{
  const db = freshMirror();
  const ordered = [{ name: ITEM, qty: 100, amount: 50000 }];
  const invoiced = [{ name: ITEM, qty: 60, amount: 30000 }];

  const before = snapshot(db);
  addVoucher(db, {
    type: 'SALES PLS 2026-27', date: '20260910', party: 'Verma Traders', amount: -30000, optional: 'No',
    items: invoiced.map((i) => ({ ...i })),
    ledgerEntries: [{ ledger: 'Verma Traders', amount: 30000, deemedPositive: true }],
  });
  const after = snapshot(db);

  eqAmount('billed sales move by what was INVOICED, not what was ordered', after.billedSales - before.billedSales, 30000);

  const diff = diffBill({ originalItems: ordered, finalItems: invoiced });
  const reduced = diff.shortageLines.filter((line) => line.change === 'reduced');
  check('the 40 pieces that disappeared are recorded, not lost', reduced.length === 1, diff.lines);
  eqAmount('and the shortage is exactly 40 pieces', reduced[0]?.shortageQty ?? 0, 40);
  eqAmount('worth exactly 20,000', reduced[0]?.shortageValue ?? 0, 20000);
}

console.log('\n--- 6. the same voucher synced twice is still one voucher ---');
{
  const db = freshMirror();
  const key = addVoucher(db, {
    type: 'SALES PLS 2026-27', date: '20260910', party: 'Verma Traders', amount: -50000,
    items: [{ name: ITEM, qty: 100, amount: 50000 }],
    ledgerEntries: [{ ledger: 'Verma Traders', amount: 50000, deemedPositive: true }],
  });
  const once = snapshot(db);
  let rejected = false;
  try {
    insert(db, 'vouchers', {
      voucher_number: 'FIX/dup', voucher_type: 'SALES PLS 2026-27', voucher_date: '20260910',
      party_ledger_name: 'Verma Traders', amount: '-50000', is_cancelled: 'No', is_optional: 'No',
      external_key: key, alter_id: '9999',
    });
  } catch { rejected = true; }
  const twice = snapshot(db);

  check('the mirror refuses a second row for one Tally GUID', rejected, { note: 'external_key must be unique in the mirror schema' });
  eqAmount('so billed sales are not doubled', twice.billedSales, once.billedSales);
}

console.log('\n--- 7. the salesman the money lands on ---');
{
  const db = freshMirror();
  const before = salesmanSnapshot(db);
  addVoucher(db, {
    type: 'SALES PLS 2026-27', date: '20260910', party: 'Verma Traders', amount: -50000,
    items: [{ name: ITEM, qty: 100, amount: 50000 }],
    ledgerEntries: [{ ledger: 'Verma Traders', amount: 50000, deemedPositive: true }],
  });
  const afterSale = salesmanSnapshot(db);

  eqAmount('billed sales land on a salesman, in full', afterSale.sales - before.sales, 50000);
  eqAmount('his collection figure does not move', afterSale.collection - before.collection, 0);

  addVoucher(db, {
    type: 'Receipt', date: '20260912', party: 'Verma Traders', amount: 20000,
    ledgerEntries: [{ ledger: 'Verma Traders', amount: -20000, deemedPositive: false }],
  });
  const afterReceipt = salesmanSnapshot(db);
  eqAmount('the receipt moves his collection by exactly 20,000', afterReceipt.collection - afterSale.collection, 20000);
  eqAmount('and leaves his billed sales alone', afterReceipt.sales - afterSale.sales, 0);
}

console.log('\n--- 7b. a receipt must be attributable to a salesman at all ---');
{
  const db = freshMirror();
  addVoucher(db, {
    type: 'Receipt', date: '20260912', party: 'Verma Traders', amount: 20000,
    ledgerEntries: [{ ledger: 'Verma Traders', amount: -20000, deemedPositive: false }],
  });
  const wh = warehouseOf(db);
  const bySalesman = groupedReport([wh], { classes: ['RECEIPT'], groupBy: 'salesmen', range: RANGE });
  const byLedger = groupedReport([wh], { classes: ['RECEIPT'], groupBy: 'ledger', range: RANGE });
  const total = (r) => r.rows.reduce((sum, x) => sum + Number(x.amount || 0), 0);

  check('grouping receipts by salesman returns rows', bySalesman.rows.length > 0, bySalesman.rows);
  eqAmount('and the same total as grouping them by party', total(bySalesman), total(byLedger));
  check('the report drops out of item mode for a class with no stock lines', bySalesman.itemMode === false);

  const salesBySalesman = groupedReport([wh], { classes: ['SALES', 'CREDIT_NOTE'], groupBy: 'salesmen', range: RANGE });
  check('sales grouped by salesman stay at item granularity', salesBySalesman.itemMode === true);
}

console.log('\n--- 7c. what a receipt does and does not survive ---');
{
  const db = freshMirror();
  addVoucher(db, {
    type: 'SALES PLS 2026-27', date: '20260910', party: 'Verma Traders', amount: -50000,
    items: [{ name: ITEM, qty: 100, amount: 50000 }],
    ledgerEntries: [{ ledger: 'Verma Traders', amount: 50000, deemedPositive: true }],
  });
  const beforeReceipt = salesmanSnapshot(db);

  addVoucher(db, {
    type: 'Receipt', date: '20260912', party: 'Verma Traders', amount: 12000, cancelled: 'Yes',
    ledgerEntries: [{ ledger: 'Verma Traders', amount: -12000, deemedPositive: false }],
  });
  const afterCancelled = salesmanSnapshot(db);
  eqAmount('a cancelled receipt collects nothing', afterCancelled.collection - beforeReceipt.collection, 0);

  addVoucher(db, {
    type: 'Receipt', date: '20261015', party: 'Verma Traders', amount: 5000,
    ledgerEntries: [{ ledger: 'Verma Traders', amount: -5000, deemedPositive: false }],
  });
  const afterOutOfPeriod = salesmanSnapshot(db);
  eqAmount('a receipt dated outside the period is not in it', afterOutOfPeriod.collection - beforeReceipt.collection, 0);

  addVoucher(db, {
    type: 'Receipt', date: '20260912', party: 'Verma Traders', amount: 20000,
    ledgerEntries: [{ ledger: 'Verma Traders', amount: -20000, deemedPositive: false }],
  });
  const afterReal = salesmanSnapshot(db);
  eqAmount('a real receipt collects exactly its own amount', afterReal.collection - afterOutOfPeriod.collection, 20000);
  eqAmount('and the sale is untouched by all of it', afterReal.sales - beforeReceipt.sales, 0);

  const edited = db.prepare("SELECT external_key FROM vouchers WHERE voucher_type = 'Receipt' AND is_cancelled = 'No' AND voucher_date = '20260912'").get();
  db.prepare('UPDATE vouchers SET amount = ?, alter_id = ? WHERE external_key = ?').run('35000', '2000', edited.external_key);
  const afterEdit = salesmanSnapshot(db);
  eqAmount('an edited receipt collects the new amount, not both', afterEdit.collection - afterOutOfPeriod.collection, 35000);
}

console.log('\n--- 8. a credit note takes the sale back ---');
{
  const db = freshMirror();
  insert(db, 'voucher_types', { voucher_type_name: 'Credit Note', parent_group: 'Credit Note' });
  addVoucher(db, {
    type: 'SALES PLS 2026-27', date: '20260910', party: 'Verma Traders', amount: -50000,
    items: [{ name: ITEM, qty: 100, amount: 50000 }],
    ledgerEntries: [{ ledger: 'Verma Traders', amount: 50000, deemedPositive: true }],
  });
  const before = snapshot(db);
  addVoucher(db, {
    type: 'Credit Note', date: '20260915', party: 'Verma Traders', amount: 10000,
    items: [{ name: ITEM, qty: 20, amount: 10000 }],
    ledgerEntries: [{ ledger: 'Verma Traders', amount: -10000, deemedPositive: false }],
  });
  const after = snapshot(db);
  eqAmount('a 10,000 return reduces billed sales by 10,000', after.billedSales - before.billedSales, -10000);
  eqAmount('and does not touch collection', after.collection - before.collection, 0);
}

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log('FAILED:', fails.join(' | ')); process.exit(1); }
