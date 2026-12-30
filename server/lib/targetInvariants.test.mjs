import './metaDb.mjs';
import { metaDb } from './orderManagementStore.mjs';
import { resolveWarehouses } from './warehouse.mjs';
import * as Store from './salesTargetsStore.mjs';
import { computeActual, listWithProgress } from './salesTargets.mjs';

const TAG = 'TEST-TARGET-INVARIANT';
const FIRM = 'Alpha Electricals Testing';
const OTHER_FIRM = 'Beta Pipes Testing';
const PERIOD = { start: '20260401', end: '20260430' };
const SALESMAN = `${TAG}-Salesman`;

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : ' -> ' + JSON.stringify(detail)); }
}
const eqAmount = (name, actual, expected) => check(name, Math.abs(Number(actual) - Number(expected)) < 0.01, { actual, expected });

const db = metaDb();
const orderIds = [];
const targetIds = [];

function addOrder({ suffix, amount, status = 'Approved', firm = FIRM, salesman = SALESMAN, date = '20260410' }) {
  const now = new Date().toISOString();
  const r = db.prepare(`INSERT INTO orders
    (order_number, firm, retailer_ledger_name, salesman, order_date, status, total_amount, total_qty, created_by, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .run(`${TAG}-${suffix}`, firm, `${TAG} Retailer`, salesman, date, status, amount, 10, 'test', now, now);
  orderIds.push(r.lastInsertRowid);
  return `${TAG}-${suffix}`;
}
function addTarget({ metric, countStage, amount = 1_000_000, firm = FIRM, scopeValue = SALESMAN }) {
  const created = Store.createTarget({
    firm, scopeType: 'salesman', scopeValue, metric,
    periodStart: PERIOD.start, periodEnd: PERIOD.end, targetAmount: amount,
    countStage, note: TAG, setBy: 'test',
  });
  const id = created.id ?? created.target?.id;
  if (id) targetIds.push(id);
  return Store.getTarget(id);
}
function cleanup() {
  for (const id of orderIds) { try { db.prepare('DELETE FROM orders WHERE id=?').run(id); } catch {  } }
  for (const id of targetIds) { try { db.prepare('DELETE FROM sales_targets WHERE id=?').run(id); } catch {  } }
  try { db.prepare('DELETE FROM sales_targets_audit_log WHERE note = ?').run(TAG); } catch {  }
}

try {
  const whs = resolveWarehouses(FIRM);

  console.log('\n--- 1. the taxonomy is what it claims to be ---');
  check('there are exactly three metrics', JSON.stringify(Store.METRICS) === JSON.stringify(['total_sales', 'avatar_sales', 'collection']), Store.METRICS);
  check('and five count stages', Store.COUNT_STAGES.length === 5, Store.COUNT_STAGES);
  check('tally_sales is the default, so a target counts confirmed sales unless told otherwise', Store.COUNT_STAGES[0] === 'tally_sales');
  check('there is no product or category metric', !Store.METRICS.some((m) => /product|category/i.test(m)), Store.METRICS);
  check('and no retailer scope', !Store.SCOPE_TYPES.includes('retailer'), Store.SCOPE_TYPES);

  console.log('\n--- 2. an app order counts toward an order-booking target ---');
  addOrder({ suffix: 'A', amount: 40_000, status: 'Approved' });
  const orderBooking = addTarget({ metric: 'total_sales', countStage: 'order_created' });
  const bookedActual = computeActual(whs, orderBooking);
  eqAmount('the order-booking target sees the order', bookedActual, 40_000);

  console.log('\n--- 3. the SAME order moves no billed-sales target ---');
  const billed = addTarget({ metric: 'total_sales', countStage: 'tally_sales' });
  const billedActual = computeActual(whs, billed);
  eqAmount('a billed-sales target stays at zero until Tally confirms it', billedActual, 0);
  check('so one order cannot be counted by both at once', bookedActual > 0 && billedActual === 0, { bookedActual, billedActual });

  console.log('\n--- 4. and it is reported as pending, not added ---');
  const rows = listWithProgress({ firm: FIRM, scopeType: 'salesman' }).rows.filter((r) => r.scopeValue === SALESMAN);
  const billedRow = rows.find((r) => r.countStage === 'tally_sales');
  check('the billed-sales row exists', !!billedRow, rows.map((r) => r.countStage));
  if (billedRow) {
    eqAmount('its achieved amount is still zero', billedRow.actual, 0);
    eqAmount('and the 40,000 shows up separately as pending', billedRow.pendingAppOrders, 40_000);
    check('pending is a different field from achieved, so nothing is silently added',
      billedRow.actual !== billedRow.pendingAppOrders, billedRow);
  }

  console.log('\n--- 5. a cancelled order counts toward nothing ---');
  addOrder({ suffix: 'CANCELLED', amount: 99_000, status: 'Cancelled' });
  eqAmount('the order-booking target ignores it', computeActual(whs, orderBooking), 40_000);
  const afterCancel = listWithProgress({ firm: FIRM, scopeType: 'salesman' }).rows
    .find((r) => r.scopeValue === SALESMAN && r.countStage === 'tally_sales');
  eqAmount('and so does the pending figure', afterCancel?.pendingAppOrders ?? -1, 40_000);

  console.log('\n--- 6. an order in the OTHER company stays in the other company ---');
  addOrder({ suffix: 'OTHERFIRM', amount: 77_000, status: 'Approved', firm: OTHER_FIRM });
  const stillOurs = listWithProgress({ firm: FIRM, scopeType: 'salesman' }).rows
    .find((r) => r.scopeValue === SALESMAN && r.countStage === 'tally_sales');
  eqAmount('the other company\'s order does not appear in this company\'s pending figure', stillOurs?.pendingAppOrders ?? -1, 40_000);
  eqAmount('nor in its order-booking achievement', computeActual(whs, orderBooking), 40_000);

  console.log('\n--- 7. an order never moves a collection target ---');
  const collection = addTarget({ metric: 'collection', countStage: 'tally_sales' });
  eqAmount('collection is money received, and no money was received', computeActual(whs, collection), 0);
  const collectionStaged = addTarget({ metric: 'collection', countStage: 'order_created', scopeValue: `${SALESMAN}-2` });
  eqAmount('even a collection target set to an app-native stage counts no orders', computeActual(whs, collectionStaged), 0);

  console.log('\n--- 8. one canonical calculation, not one per screen ---');
  const listed = listWithProgress({ firm: FIRM, scopeType: 'salesman' }).rows.filter((r) => r.scopeValue === SALESMAN || r.scopeValue === `${SALESMAN}-2`);
  for (const row of listed) {
    const direct = computeActual(whs, Store.getTarget(row.id));
    eqAmount(`the list and computeActual agree for ${row.metric}/${row.countStage}`, row.actual, direct);
  }
  check('every target screen reads the same function', listed.length >= 3, listed.length);
} finally {
  cleanup();
}

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log('FAILED:', fails.join(' | ')); process.exit(1); }
