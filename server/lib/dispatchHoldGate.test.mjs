import Database from 'better-sqlite3';
import { withScopedMetaDb } from './metaDbRuntime.mjs';
import * as OrderStore from './orderManagementStore.mjs';
import * as Dispatch from './dispatchEngine.mjs';
import * as Credit from './creditControlStore.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
}
const FIRM = 'Unit Testing Co';
const SHOP = 'Dayal Kitchenmart';
const db = new Database(':memory:');

withScopedMetaDb(db, () => {
  const make = () => {
    const made = OrderStore.createOrder({ firm: FIRM, retailerLedgerName: SHOP, orderDate: '20261209', createdBy: 'tester', items: [
      { stockItemName: '20MM PVC Pipe Heavy', quantity: 5, unit: 'Coil', rate: 50, amount: 250 },
      { stockItemName: '25MM Anchor', quantity: 2, unit: 'Bnd', rate: 200, amount: 400 },
    ] });
    db.prepare('UPDATE order_items SET approved_qty = ordered_qty WHERE order_id = ?').run(made.id);
    OrderStore.transitionStatus(made.id, 'Approved', { author: 'owner' });
    return made.orderNumber;
  };
  const sent = (no) => Dispatch.getOrderDetail({ firm: FIRM, orderNumber: no }).dispatchedQty;
  const overrides = () => db.prepare("SELECT COUNT(*) n FROM order_audit_log WHERE action = 'Payment hold overridden at dispatch'").get().n;

  const a = make();
  Dispatch.saveOrder({ firm: FIRM, orderNumber: a, author: 'Godown', status: 'Packed', transport: { transporter_name: 'Sharma Roadways' } });
  const b = make();
  Dispatch.saveOrder({ firm: FIRM, orderNumber: b, author: 'Godown', status: 'Packed', transport: { transporter_name: 'Sharma Roadways' } });
  const hold = Credit.createHold({ firm: FIRM, retailerLedgerName: SHOP, holdReason: 'Payment due', outstandingAmount: 5000, author: 'Accounts' });
  check('the shop is on hold', hold.ok);

  console.log('--- review 6: a status that is not "sending" no longer lets goods out ---');
  const delivered = Dispatch.saveOrder({ firm: FIRM, orderNumber: a, author: 'Godown', role: 'Dispatcher', status: 'Delivered' });
  check('"Delivered" on a packed order is stopped (it used to send 7)', delivered.ok === false && !!delivered.onHold && sent(a) === 0, [delivered, sent(a)]);
  const detail = Dispatch.getOrderDetail({ firm: FIRM, orderNumber: a });
  const issue = Dispatch.saveOrder({ firm: FIRM, orderNumber: a, author: 'Godown', role: 'Dispatcher', status: 'Delivery Issue', issueReason: 'shop shut', items: [{ key: detail.items[0].key, sentQty: 5 }] });
  check('"Delivery Issue" with quantities sent is stopped', issue.ok === false && !!issue.onHold && sent(a) === 0, [issue, sent(a)]);
  const noStatus = Dispatch.saveOrder({ firm: FIRM, orderNumber: a, author: 'Godown', role: 'Dispatcher', items: [{ key: detail.items[0].key, nowQty: 2 }] });
  check('"sending now" with no status is stopped', noStatus.ok === false && !!noStatus.onHold, noStatus);
  const shortOnly = Dispatch.saveOrder({ firm: FIRM, orderNumber: a, author: 'Godown', role: 'Dispatcher', items: [{ key: detail.items[1].key, shortQty: 1 }] });
  check('a short note still saves', shortOnly.ok === true && shortOnly.row.shortQty === 1, shortOnly);
  const lrOnly = Dispatch.saveOrder({ firm: FIRM, orderNumber: a, author: 'Godown', role: 'Dispatcher', transport: { lr_number: 'LR-7' } });
  check('transport details alone still save', lrOnly.ok === true && sent(a) === 0, lrOnly);
  const back = Dispatch.saveOrder({ firm: FIRM, orderNumber: a, author: 'Godown', role: 'Dispatcher', status: 'Packing Pending' });
  check('back to packing still saves', back.ok === true && back.row.status === 'Packing Pending', back);

  console.log('\n--- review 8: the older routes take the owner\'s go-ahead ---');
  check('status route, dispatcher: stopped', Dispatch.updateStatus({ firm: FIRM, orderNumber: b, status: 'In Transport', author: 'Godown', role: 'Dispatcher' }).onHold);
  check('an accountant\'s reason is not a go-ahead', Dispatch.updateStatus({ firm: FIRM, orderNumber: b, status: 'In Transport', author: 'Acc', role: 'Accountant', overrideReason: 'paid' }).ok === false);
  const before = overrides();
  const owner = Dispatch.updateStatus({ firm: FIRM, orderNumber: b, status: 'In Transport', author: 'Owner', role: 'Admin', overrideReason: 'Paid cash today' });
  check('status route, owner with a reason: goes', owner.ok === true && owner.row.status === 'In Transport' && sent(b) === 7, owner);
  check('his reason is logged once', overrides() === before + 1, overrides() - before);
  const c = make();
  check('transport route with a status: stopped', Dispatch.updateTransport({ firm: FIRM, orderNumber: c, patch: { transporter_name: 'X', status: 'In Transport' }, author: 'Godown', role: 'Dispatcher' }).onHold);
  const t = Dispatch.updateTransport({ firm: FIRM, orderNumber: c, patch: { transporter_name: 'X', status: 'In Transport' }, author: 'Owner', role: 'Admin', overrideReason: 'Paid cash today' });
  check('transport route, owner with a reason: goes', t.ok === true && sent(c) === 7, t);
  const d = make();
  check('packing route with a sent total: stopped', Dispatch.updatePacking({ firm: FIRM, orderNumber: d, dispatchedQty: 7, author: 'Godown', role: 'Dispatcher' }).onHold);
  const p = Dispatch.updatePacking({ firm: FIRM, orderNumber: d, packedQty: 7, author: 'Owner', role: 'Admin', overrideReason: 'Paid cash today' });
  check('packing route, owner with a reason: goes', p.ok === true, p);

  Credit.updateHold(hold.id, { hold_status: 'Released', author: 'Accounts' });
  const free = Dispatch.saveOrder({ firm: FIRM, orderNumber: a, author: 'Godown', role: 'Dispatcher', status: 'In Transport' });
  check('once released, it goes', free.ok === true && sent(a) === 6, free);
});

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log('FAILED:', fails.join(' | ')); process.exit(1); }
