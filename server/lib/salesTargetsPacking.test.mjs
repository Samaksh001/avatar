import { openMetaDb } from './metaDb.mjs';
import { resolveWarehouses } from './warehouse.mjs';
import * as Store from './salesTargetsStore.mjs';
import * as OrderStore from './orderManagementStore.mjs';
import * as DispatchStore from './dispatchShortageStore.mjs';
import { computeActual, getTargetDrilldown } from './salesTargets.mjs';

const TAG = 'TEST-TARGET-PACKING';
const FIRM = 'Alpha Electricals Testing';
let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '->' + JSON.stringify(detail)); }
}

const db = openMetaDb();
OrderStore.listOrders({ firm: FIRM }); DispatchStore.listDispatches(FIRM); Store.listTargets({ firm: FIRM });
const orderIds = [];
const targetIds = [];
function insertOrder({ suffix, amount, salesman, status = 'Sent to Dispatch' }) {
  const r = db.prepare(`INSERT INTO orders
    (order_number, firm, retailer_ledger_name, salesman, order_date, status, total_amount, total_qty, created_by, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .run(`${TAG}-${suffix}`, FIRM, `${TAG} Retailer`, salesman, '20260410', status, amount, 10, 'test', new Date().toISOString(), new Date().toISOString());
  orderIds.push(r.lastInsertRowid);
  return `${TAG}-${suffix}`;
}
function insertDispatch({ orderNumber, packedQty, totalQty, packedAt }) {
  db.prepare(`INSERT INTO dispatches (firm, order_number, status, packed_at, packed_qty, total_qty, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?)`).run(FIRM, `APP-${orderNumber}`, 'Packed', packedAt, packedQty, totalQty, new Date().toISOString(), new Date().toISOString());
}
function cleanup() {
  for (const id of orderIds) db.prepare('DELETE FROM orders WHERE id=?').run(id);
  db.prepare("DELETE FROM dispatches WHERE order_number LIKE ?").run(`APP-${TAG}-%`);
  for (const id of targetIds) db.prepare('DELETE FROM sales_targets WHERE id=?').run(id);
}

console.log('\nsalesTargets: Packing Completed stage counts only the real packed share');
try {
  const salesman = `${TAG}-Salesman`;
  const on1 = insertOrder({ suffix: 'full', amount: 10000, salesman });
  insertDispatch({ orderNumber: on1, packedQty: 10, totalQty: 10, packedAt: '2026-04-12T10:00:00.000Z' }); 
  const on2 = insertOrder({ suffix: 'partial', amount: 10000, salesman });
  insertDispatch({ orderNumber: on2, packedQty: 4, totalQty: 10, packedAt: '2026-04-15T10:00:00.000Z' }); 
  const on3 = insertOrder({ suffix: 'unpacked', amount: 5000, salesman });

  const t = Store.createTarget({
    firm: FIRM, scopeType: 'salesman', scopeValue: salesman, metric: 'total_sales',
    periodStart: '20260401', periodEnd: '20260430', targetAmount: 100000, countStage: 'packing_completed', setBy: 'test',
  });
  check("target created", t.ok, t);
  targetIds.push(t.target.id);

  const whs = resolveWarehouses(FIRM);
  const target = Store.getTarget(t.target.id);
  const actual = computeActual(whs, target);
  check('actual counts full + proportional partial, excludes unpacked', actual === 14000, { actual });

  const drill = getTargetDrilldown(t.target.id);
  check('drilldown ok', drill.ok, drill);
  check('drilldown shows exactly 2 rows (full + partial, not unpacked)', (drill.rows || []).length === 2, drill.rows);
  const fullRow = (drill.rows || []).find((r) => r.orderNumber === on1);
  const partialRow = (drill.rows || []).find((r) => r.orderNumber === on2);
  check('full-packed row shows full amount', fullRow && fullRow.amount === 10000, fullRow);
  check('partially-packed row shows proportional amount', partialRow && partialRow.amount === 4000, partialRow);
  check('drilldown netAmount reconciles exactly to computeActual()', drill.netAmount === actual, { netAmount: drill.netAmount, actual });
} catch (e) { fails.push('packing stage: unexpected throw'); console.log('  FAIL unexpected throw', e); }
finally { cleanup(); }

console.log('\nsalesTargets: Packing Completed date range only counts events in-window');
try {
  const salesman = `${TAG}-Salesman2`;
  const on1 = insertOrder({ suffix: 'inwindow', amount: 7000, salesman });
  insertDispatch({ orderNumber: on1, packedQty: 10, totalQty: 10, packedAt: '2026-05-10T10:00:00.000Z' });
  const on2 = insertOrder({ suffix: 'outwindow', amount: 9000, salesman });
  insertDispatch({ orderNumber: on2, packedQty: 10, totalQty: 10, packedAt: '2026-06-02T10:00:00.000Z' }); 

  const t = Store.createTarget({
    firm: FIRM, scopeType: 'salesman', scopeValue: salesman, metric: 'total_sales',
    periodStart: '20260501', periodEnd: '20260531', targetAmount: 50000, countStage: 'packing_completed', setBy: 'test',
  });
  targetIds.push(t.target.id);
  const whs = resolveWarehouses(FIRM);
  const actual = computeActual(whs, Store.getTarget(t.target.id));
  check('only the in-window packing event counts', actual === 7000, { actual });
} catch (e) { fails.push('date range: unexpected throw'); console.log('  FAIL unexpected throw', e); }
finally { cleanup(); }

console.log('\nsalesTargets: order_created stage still reconciles with the new Credit Note deduction wired in');
try {
  const whs = resolveWarehouses('__combined__');
  const rows = db.prepare("SELECT DISTINCT salesman FROM orders WHERE salesman IS NOT NULL AND salesman != '' LIMIT 1").all();
  if (rows.length) {
    const salesman = rows[0].salesman;
    const t = Store.createTarget({
      firm: '__combined__', scopeType: 'salesman', scopeValue: salesman, metric: 'total_sales',
      periodStart: '20250401', periodEnd: '20270331', targetAmount: 1, countStage: 'order_created', setBy: 'test',
    });
    targetIds.push(t.target.id);
    const actual = computeActual(whs, Store.getTarget(t.target.id));
    const drill = getTargetDrilldown(t.target.id);
    check('order_created drilldown still reconciles exactly with deduction applied', drill.ok && drill.netAmount === actual, { netAmount: drill.netAmount, actual });
  } else {
    console.log('  SKIP no real orders with a salesman found to test against');
  }
} catch (e) { fails.push('order_created reconciliation: unexpected throw'); console.log('  FAIL unexpected throw', e); }
finally { cleanup(); }

console.log(`\nsalesTargetsPacking: ${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
