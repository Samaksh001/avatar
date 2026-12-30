import { listStuckExports, checkStuckExports } from './tallyExportWatcher.mjs';
import { metaDb } from './orderManagementStore.mjs';

const TAG = 'TEST-WATCHER';
let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '->' + JSON.stringify(detail)); }
}

check('new books with no order table yet: nothing is stuck, no crash', listStuckExports().length === 0);
const db = metaDb();
const nowIso = (msAgo) => new Date(Date.now() - msAgo).toISOString();
let orderIds = [];

function insertOrder({ suffix, status, approvedAt, exportStatus }) {
  const r = db.prepare(`INSERT INTO orders
    (order_number, firm, retailer_ledger_name, order_date, status, approval_status, approved_at, tally_export_status, created_by, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .run(`${TAG}-${suffix}`, 'Alpha Electricals', `${TAG} Retailer`, '20260801', status, status, approvedAt, exportStatus, 'test', nowIso(0), nowIso(0));
  orderIds.push(r.lastInsertRowid);
  return r.lastInsertRowid;
}
function cleanup() {
  for (const id of orderIds) {
    db.prepare("DELETE FROM notifications WHERE entity_type='order_tally_export' AND entity_id=?").run(String(id));
    db.prepare('DELETE FROM orders WHERE id=?').run(id);
  }
  orderIds = [];
}

console.log('\ntallyExportWatcher: only genuinely stuck orders are flagged');
try {
  const stuckId = insertOrder({ suffix: 'stuck-3h', status: 'Approved', approvedAt: nowIso(3 * 3600 * 1000), exportStatus: 'Not Exported' });
  const freshId = insertOrder({ suffix: 'fresh-5m', status: 'Approved', approvedAt: nowIso(5 * 60 * 1000), exportStatus: 'Not Exported' });
  const exportedId = insertOrder({ suffix: 'exported-3h', status: 'Approved', approvedAt: nowIso(3 * 3600 * 1000), exportStatus: 'Exported' });
  const draftId = insertOrder({ suffix: 'draft-3h', status: 'Draft', approvedAt: null, exportStatus: 'Not Exported' });

  const stuck = listStuckExports();
  const stuckIds = stuck.map((o) => o.id);
  check('the genuinely old, unexported order is flagged', stuckIds.includes(stuckId), stuckIds);
  check('a freshly-approved order (5m) is NOT flagged — normal case, not stuck', !stuckIds.includes(freshId), stuckIds);
  check('an already-Exported order is NOT flagged even though it is old', !stuckIds.includes(exportedId), stuckIds);
  check('a Draft (never approved, no approved_at) is NOT flagged', !stuckIds.includes(draftId), stuckIds);
} finally { cleanup(); }

console.log('\ntallyExportWatcher: notifies Admin once, never spams on repeat checks');
try {
  const id = insertOrder({ suffix: 'notify-once', status: 'Approved', approvedAt: nowIso(4 * 3600 * 1000), exportStatus: 'Failed' });
  const r1 = checkStuckExports();
  const r2 = checkStuckExports();
  const r3 = checkStuckExports();
  check('first check notifies for the new stuck order', r1.notified >= 1, r1);
  check('second check does not re-notify the same order', r2.notified === 0, r2);
  check('third check still does not re-notify', r3.notified === 0, r3);

  const notif = db.prepare("SELECT * FROM notifications WHERE entity_type='order_tally_export' AND entity_id=?").get(String(id));
  check('notification targets Admin (the only role with exportToTally)', notif?.role_target === 'Admin', notif?.role_target);
  check('notification names the real order number', (notif?.message || '').includes(`${TAG}-notify-once`), notif?.message);
  check('notification firm matches the order firm', notif?.firm === 'Alpha Electricals', notif?.firm);
} finally { cleanup(); }

console.log('\ntallyExportWatcher: priority escalates for very old stuck orders');
try {
  const id = insertOrder({ suffix: 'very-old-30h', status: 'Sent to Dispatch', approvedAt: nowIso(30 * 3600 * 1000), exportStatus: 'Not Exported' });
  checkStuckExports();
  const notif = db.prepare("SELECT * FROM notifications WHERE entity_type='order_tally_export' AND entity_id=?").get(String(id));
  check('an order stuck 24h+ gets High priority, not Normal', notif?.priority === 'High', notif?.priority);
} finally { cleanup(); }

console.log(`\ntallyExportWatcher: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.log('  FAILED:', f); process.exit(1); }
