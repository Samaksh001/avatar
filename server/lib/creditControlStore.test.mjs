import { assertTestEnvironment } from './testEnvironmentGuard.mjs';
assertTestEnvironment();
import * as Credit from './creditControlStore.mjs';
import { openMetaDb } from './metaDb.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); } }

const FIRM = 'Alpha Electricals Testing';
const RET = `CC Test Retailer ${Date.now()}`;
const madeHoldIds = [];

function main() {
  console.log('\ncreditControlStore: a retried createHold (dropped response, double-click) never double-inserts');
  {
    const first = Credit.createHold({ firm: FIRM, retailerLedgerName: RET, orderRef: 'SO/RETRY-1', holdReason: 'High outstanding', outstandingAmount: 5000 });
    check('first hold succeeds', first.ok && !first.alreadyActive, first);
    madeHoldIds.push(first.id);

    const retry = Credit.createHold({ firm: FIRM, retailerLedgerName: RET, orderRef: 'SO/RETRY-1', holdReason: 'High outstanding', outstandingAmount: 5000 });
    check('retry is recognized, not a second insert', retry.ok && retry.alreadyActive === true, retry);
    check('retry returns the SAME hold id as the first request', retry.id === first.id, { first: first.id, retry: retry.id });

    const rows = openMetaDb().prepare("SELECT COUNT(*) c FROM payment_holds WHERE firm = ? AND retailer_ledger_name = ? AND order_ref = ? AND hold_status = 'Active'").get(FIRM, RET, 'SO/RETRY-1').c;
    check('exactly one Active hold row exists for this order, not two', rows === 1, rows);

    Credit.updateHold(first.id, { hold_status: 'Released', author: 'test' });
    const afterRelease = Credit.createHold({ firm: FIRM, retailerLedgerName: RET, orderRef: 'SO/RETRY-1', holdReason: 'High outstanding again', outstandingAmount: 6000 });
    check('once Released (no longer Active), a fresh hold on the same order is a real new one, not misdetected as a retry', afterRelease.ok && !afterRelease.alreadyActive && afterRelease.id !== first.id, afterRelease);
    madeHoldIds.push(afterRelease.id);

    const differentOrder = Credit.createHold({ firm: FIRM, retailerLedgerName: RET, orderRef: 'SO/RETRY-2', holdReason: 'Different order', outstandingAmount: 1000 });
    check('a hold on a DIFFERENT order for the same retailer is never blocked as a duplicate', differentOrder.ok && !differentOrder.alreadyActive, differentOrder);
    madeHoldIds.push(differentOrder.id);
  }

  const db = openMetaDb();
  for (const id of madeHoldIds) db.prepare('DELETE FROM payment_holds WHERE id = ?').run(id);
  const leftover = db.prepare(`SELECT COUNT(*) c FROM payment_holds WHERE id IN (${madeHoldIds.map(() => '?').join(',') || 'NULL'})`).get(...madeHoldIds).c;
  check('all test holds cleaned up', leftover === 0, leftover);
}

main();
console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log('FAILED:', fails.join(', ')); process.exit(1); }
