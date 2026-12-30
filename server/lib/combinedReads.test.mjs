import Database from 'better-sqlite3';
import fs from 'node:fs';
import { buildWarehouseFromDb } from './warehouseCore.mjs';
import { groupedReport } from './reports.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : ' -> ' + JSON.stringify(detail)); }
}
const eqAmount = (name, actual, expected) => check(`${name} (${Math.round(actual)} vs ${Math.round(expected)})`, Math.abs(Number(actual) - Number(expected)) < 0.01, { actual, expected });

const SCHEMA_SOURCES = [
  './data/companies/companies/Alpha Electricals Testing/avatar-sync.db',
  'D:/Avatar Sync Staging Test Data/companies/Alpha Electricals Testing/avatar-sync.db',
];
function realSchema() {
  for (const dbPath of SCHEMA_SOURCES) {
    if (!fs.existsSync(dbPath)) continue;
    const source = new Database(dbPath, { readonly: true });
    const sql = source.prepare("SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'").all().map((r) => r.sql).join(';\n');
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

let keySeq = 0;
function insert(db, table, firm, values) {
  const columns = db.prepare(`PRAGMA table_info("${table}")`).all();
  const row = { ...values };
  for (const column of columns) {
    if (column.name in row) continue;
    if (column.pk || column.dflt_value !== null || !column.notnull) continue;
    keySeq += 1;
    if (column.name === 'company_id') row[column.name] = 1;
    else if (column.name === 'company_name') row[column.name] = firm;
    else if (column.name === 'normalized_name') row[column.name] = String(values.item_name || values.ledger_name || values.name || values.group_name || values.voucher_type_name || `row-${keySeq}`).toLowerCase();
    else if (column.name === 'external_key') row[column.name] = `fixture-${table}-${keySeq}`;
    else if (column.name.endsWith('_at')) row[column.name] = new Date().toISOString();
    else row[column.name] = column.type === 'INTEGER' ? 0 : '';
  }
  const names = Object.keys(row);
  db.prepare(`INSERT INTO "${table}" (${names.map((n) => `"${n}"`).join(',')}) VALUES (${names.map(() => '?').join(',')})`).run(...names.map((n) => row[n]));
}

function buildFirm(firm, { party, salesman, amount, voucherNumber }) {
  const db = new Database(':memory:');
  db.exec(schemaSql);
  insert(db, 'companies', firm, { company_name: firm, normalized_name: firm.toLowerCase() });
  insert(db, 'ledger_groups', firm, { group_name: salesman, normalized_name: salesman.toLowerCase(), parent_group: 'Sundry Debtors' });
  insert(db, 'ledgers', firm, { ledger_name: party, normalized_name: party.toLowerCase(), parent_group: salesman });
  const externalKey = `voucher-${firm}-1`;
  insert(db, 'vouchers', firm, {
    id: 1, 
    external_key: externalKey,
    voucher_number: voucherNumber,
    voucher_type: 'Sales',
    party_ledger_name: party,
    normalized_party_ledger_name: party.toLowerCase(),
    voucher_date: '20260901',
    amount,
    is_cancelled: 0,
    is_optional: 0,
  });
  insert(db, 'voucher_ledger_entries', firm, {
    id: 1,
    voucher_id: 1,
    voucher_external_key: externalKey,
    voucher_number: voucherNumber,
    ledger_name: party,
    amount: -amount,
  });
  insert(db, 'voucher_items', firm, { voucher_id: 1, voucher_external_key: externalKey, item_name: 'Bulb', normalized_item_name: 'bulb', quantity: '1.00 pcs', amount: String(amount) });
  return { key: firm, name: firm, db, warehouse: buildWarehouseFromDb({ meta: { key: firm, name: firm }, db }) };
}

const SALESMAN = 'MSME';
const alpha = buildFirm('Alpha Fixture', { party: 'Lotus Agencies', salesman: SALESMAN, amount: 125000, voucherNumber: 'S/1' });
const beta = buildFirm('BETA Fixture', { party: 'Bettara Traders', salesman: SALESMAN, amount: 74000, voucherNumber: 'S/1' });

const range = { from: '20260801', to: '20260930' };
const ask = (warehouses, groupBy) => groupedReport(warehouses, { classes: ['SALES'], groupBy, range, valueMode: 'amount' });

console.log('\n--- 1. the two companies, read one at a time ---');
const alphaOnly = ask([alpha.warehouse], 'ledger');
const betaOnly = ask([beta.warehouse], 'ledger');
eqAmount('Alpha on its own', alphaOnly.total.amount, 125000);
eqAmount('BETA on its own', betaOnly.total.amount, 74000);
check('and each sees only its own party',
  alphaOnly.rows.every((r) => !/bettara/i.test(String(r.name || ''))) && betaOnly.rows.every((r) => !/lotus/i.test(String(r.name || ''))),
  { alpha: alphaOnly.rows.map((r) => r.name), beta: betaOnly.rows.map((r) => r.name) });

console.log('\n--- 2. both at once: the total is the sum, not a double ---');
const combined = ask([alpha.warehouse, beta.warehouse], 'ledger');
eqAmount('Combined equals Alpha plus BETA exactly', combined.total.amount, 125000 + 74000);
check('and is NOT double-counted', Math.abs(combined.total.amount - 2 * (125000 + 74000)) > 1);
check('and has NOT dropped a company', Math.abs(combined.total.amount - 125000) > 1 && Math.abs(combined.total.amount - 74000) > 1);

console.log('\n--- 3. colliding primary keys: both vouchers survive ---');
{
  const parties = combined.rows.map((r) => String(r.name ?? '').toLowerCase());
  check('the Alpha party is present', parties.some((p) => p.includes('lotus')), parties);
  check('the BETA party is present', parties.some((p) => p.includes('bettara')), parties);
  check('and neither appears twice',
    new Set(parties).size === parties.length, parties);
}

console.log('\n--- 4. a party name that exists in BOTH companies ---');
{
  const shared = 'Shared Name Traders';
  const left = buildFirm('Left Fixture', { party: shared, salesman: SALESMAN, amount: 40000, voucherNumber: 'S/9' });
  const right = buildFirm('Right Fixture', { party: shared, salesman: SALESMAN, amount: 60000, voucherNumber: 'S/9' });

  const both = ask([left.warehouse, right.warehouse], 'ledger');
  const rows = both.rows.filter((r) => String(r.name ?? '').toLowerCase().includes('shared name'));
  check('the shared party name appears exactly once', rows.length === 1, both.rows.map((r) => r.name));
  if (rows.length === 1) {
    eqAmount('carrying both companies\' money, added once', rows[0].amount, 100000);
    check('and its voucher count is both vouchers, not one', Number(rows[0].voucherCount) === 2, rows[0].voucherCount);
  }
  eqAmount('and the overall total still matches', both.total.amount, 100000);
}

console.log('\n--- 5. the merged rows still add up to the stated total ---');
{
  const summed = combined.rows.reduce((n, r) => n + Number(r.amount || 0), 0);
  eqAmount('the sum of the rows equals the reported total', summed, combined.total.amount);
  check('and there is one row per party, not per company-party pair', combined.rows.length === 2, combined.rows.length);
}

console.log('\n--- 6. order of companies must not change the answer ---');
{
  const reversed = ask([beta.warehouse, alpha.warehouse], 'ledger');
  eqAmount('the total is the same whichever company is read first', reversed.total.amount, combined.total.amount);
  check('and the same parties come back',
    new Set(reversed.rows.map((r) => String(r.name ?? '').toLowerCase())).size === new Set(combined.rows.map((r) => String(r.name ?? '').toLowerCase())).size);
}

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
