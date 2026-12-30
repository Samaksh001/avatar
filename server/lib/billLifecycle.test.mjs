import Database from 'better-sqlite3';
import * as Store from './billLifecycleStore.mjs';
import * as Engine from './billLifecycle.mjs';
import * as Plan from './dispatchPlanStore.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
}

const mirror = new Database(':memory:');
mirror.exec(`
  CREATE TABLE vouchers (
    voucher_number TEXT, voucher_type TEXT, voucher_date TEXT, party_ledger_name TEXT,
    external_key TEXT PRIMARY KEY, alter_id TEXT, is_optional TEXT, is_cancelled TEXT
  );
  CREATE TABLE voucher_items (
    voucher_external_key TEXT, item_name TEXT, quantity TEXT, amount TEXT
  );
`);
const insV = mirror.prepare(`INSERT INTO vouchers (voucher_number, voucher_type, voucher_date, party_ledger_name, external_key, alter_id, is_optional, is_cancelled) VALUES (@voucher_number,@voucher_type,@voucher_date,@party_ledger_name,@external_key,@alter_id,@is_optional,@is_cancelled)`);
const insI = mirror.prepare(`INSERT INTO voucher_items (voucher_external_key, item_name, quantity, amount) VALUES (?,?,?,?)`);
function setVoucher(v) {
  mirror.prepare('DELETE FROM vouchers WHERE external_key = ?').run(v.external_key);
  insV.run({ alter_id: '1', is_cancelled: 'No', ...v });
}
function setItems(externalKey, items) {
  mirror.prepare('DELETE FROM voucher_items WHERE voucher_external_key = ?').run(externalKey);
  for (const it of items) insI.run(externalKey, it.name, String(it.qty), String(it.amount));
}

Engine._setFirmDbsForTest((firm) => [{ firm: firm && firm !== '__combined__' ? firm : 'TestFirm', db: mirror }]);
Store._useDb(new Database(':memory:'));
Plan._useDb(new Database(':memory:'));

const FIRM = 'TestFirm';
const sync = () => Engine.syncBillLifecycle(FIRM);

setVoucher({ voucher_number: 'JUL/1', voucher_type: 'Sales', voucher_date: '20260702', party_ledger_name: 'Retailer A', external_key: 'EK-1', is_optional: 'Yes' });
setItems('EK-1', [{ name: 'Widget', qty: 10, amount: 1000 }]);
sync();
let snap = Store.getSnapshot(FIRM, 'EK-1');
check('optional SALES bill is snapshotted', !!snap, snap);
check('snapshot has the right item qty', snap?.items?.[0]?.qty === 10, snap?.items);
check('not yet confirmed', !Store.isConfirmed(FIRM, 'EK-1'));

setVoucher({ voucher_number: 'SO/1', voucher_type: 'Sales Order', voucher_date: '20260702', party_ledger_name: 'Retailer B', external_key: 'EK-SO', is_optional: 'Yes' });
setItems('EK-SO', [{ name: 'Widget', qty: 5, amount: 500 }]);
sync();
check('Sales Order type is never snapshotted (only real bills)', !Store.getSnapshot(FIRM, 'EK-SO'));

setItems('EK-1', [{ name: 'Widget', qty: 7, amount: 700 }]); 
sync();
snap = Store.getSnapshot(FIRM, 'EK-1');
check('snapshot refreshes to the latest still-optional state', snap?.items?.[0]?.qty === 7, snap?.items);

setVoucher({ voucher_number: 'JUL/1', voucher_type: 'Sales', voucher_date: '20260703', party_ledger_name: 'Retailer A', external_key: 'EK-1', is_optional: 'No' });
setItems('EK-1', [{ name: 'Widget', qty: 4, amount: 400 }]); 
sync();
check('now confirmed', Store.isConfirmed(FIRM, 'EK-1'));
const conf = Store.getConfirmation(FIRM, 'EK-1');
check('original qty frozen at the last still-optional snapshot (7, not the very first 10)', conf?.originalItems?.[0]?.qty === 7, conf?.originalItems);
check('final qty is what actually got billed', conf?.finalItems?.[0]?.qty === 4, conf?.finalItems);
check('snapshot is preserved, not deleted, after confirmation', !!Store.getSnapshot(FIRM, 'EK-1'));

const beforeCount = Store.listConfirmations(FIRM).length;
sync(); sync();
check('confirmation is not duplicated on repeat syncs', Store.listConfirmations(FIRM).length === beforeCount, Store.listConfirmations(FIRM).length);

setVoucher({ voucher_number: 'JUL/2', voucher_type: 'Sales', voucher_date: '20260702', party_ledger_name: 'Retailer C', external_key: 'EK-2', is_optional: 'Yes' });
setItems('EK-2', [{ name: 'Widget', qty: 3, amount: 300 }]);
sync();
check('EK-2 snapshotted while optional', !!Store.getSnapshot(FIRM, 'EK-2'));
setVoucher({ voucher_number: 'JUL/2', voucher_type: 'Sales', voucher_date: '20260702', party_ledger_name: 'Retailer C', external_key: 'EK-2', is_optional: 'No', is_cancelled: 'Yes' });
sync();
check('a cancelled bill is never confirmed', !Store.isConfirmed(FIRM, 'EK-2'));

setVoucher({ voucher_number: 'JUL/3', voucher_type: 'Sales', voucher_date: '20260701', party_ledger_name: 'Retailer D', external_key: 'EK-3', is_optional: 'No' });
setItems('EK-3', [{ name: 'Widget', qty: 20, amount: 2000 }]);
sync();
check('a bill never observed optional is never confirmed (no fabricated shortage)', !Store.isConfirmed(FIRM, 'EK-3'));
check('and no snapshot exists for it either', !Store.getSnapshot(FIRM, 'EK-3'));

setVoucher({ voucher_number: 'JUL/4', voucher_type: 'Sales', voucher_date: '20260704', party_ledger_name: 'Retailer E', external_key: 'EK-4', is_optional: 'Yes' });
setItems('EK-4', [{ name: 'Gadget', qty: 2, amount: 200 }]);
sync();
const pendingKeys = Store.listUnconfirmedSnapshots(FIRM).map((s) => s.external_key);
check('pending list has the still-optional bill', pendingKeys.includes('EK-4'), pendingKeys);
check('pending list does NOT have the already-confirmed bill', !pendingKeys.includes('EK-1'), pendingKeys);

const noReason = Store.holdBill({ firm: FIRM, externalKey: 'EK-4', voucherNumber: 'JUL/4', party: 'Retailer E', author: 'Accountant' });
check('hold without a reason is rejected', noReason.ok === false, noReason);
const held = Store.holdBill({ firm: FIRM, externalKey: 'EK-4', voucherNumber: 'JUL/4', party: 'Retailer E', reason: 'Overdue bills', author: 'Accountant' });
check('hold with a reason succeeds', held.ok === true, held);
check('hold status is Held', Store.getHold(FIRM, 'EK-4')?.status === 'Held');
const releaseNotHeld = Store.releaseBill({ firm: FIRM, externalKey: 'EK-1', author: 'Accountant' });
check('releasing a never-held bill is rejected', releaseNotHeld.ok === false, releaseNotHeld);
const released = Store.releaseBill({ firm: FIRM, externalKey: 'EK-4', author: 'Accountant' });
check('release succeeds', released.ok === true, released);
check('status is Released after release', Store.getHold(FIRM, 'EK-4')?.status === 'Released');
const rereleased = Store.releaseBill({ firm: FIRM, externalKey: 'EK-4', author: 'Accountant' });
check('re-releasing an already-released bill is rejected', rereleased.ok === false, rereleased);

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) { console.error('FAILED:', fails.join(', ')); process.exit(1); }
