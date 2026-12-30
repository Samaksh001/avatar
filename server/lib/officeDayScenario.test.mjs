import Database from 'better-sqlite3';
import * as Lifecycle from './billLifecycleStore.mjs';
import * as Plan from './dispatchPlanStore.mjs';
import * as Engine from './billLifecycle.mjs';
import { buildOrderFulfillment, flattenItems } from './orderFulfillment.mjs';
import { configureLocalWarehouse } from './warehouseRuntime.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
}
const eq = (name, actual, expected) => check(name, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected });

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
const FIRM = 'Alpha Testing';
Engine._setFirmDbsForTest(() => [{ firm: FIRM, db: mirror }]);
Lifecycle._useDb(new Database(':memory:'));
Plan._useDb(new Database(':memory:'));
configureLocalWarehouse({
  listCompanies: () => ({ ok: true, companies: [{ key: FIRM, name: FIRM }] }),
  getWarehouse: () => fixtureWarehouse,
  resolveWarehouses: () => [fixtureWarehouse],
});
const fixtureWarehouse = {
  key: FIRM, name: FIRM, firm: FIRM,
  ledgersArr: [
    { name: 'Verma Traders', norm: 'verma traders', salesmen: 'Karan', isCustomer: true, state: 'UP' },
    { name: 'Lakeview Electricals', norm: 'lakeview electricals', salesmen: 'Sohan', isCustomer: true, state: 'UP' },
  ],
  ledgerHier: { resolve: (n) => ({ salesmen: n }) },
};

function bill(key, { number, date, party, optional = 'Yes', cancelled = 'No', items }) {
  mirror.prepare('DELETE FROM vouchers WHERE external_key = ?').run(key);
  mirror.prepare('DELETE FROM voucher_items WHERE voucher_external_key = ?').run(key);
  mirror.prepare('INSERT INTO vouchers (voucher_number, voucher_type, voucher_date, party_ledger_name, external_key, alter_id, is_optional, is_cancelled) VALUES (?,?,?,?,?,?,?,?)')
    .run(number, 'SALES PLS 2026-27', date, party, key, '1', optional, cancelled);
  for (const it of items) {
    mirror.prepare('INSERT INTO voucher_items (voucher_external_key, item_name, quantity, amount) VALUES (?,?,?,?)')
      .run(key, it.name, `${it.qty}.00 pcs`, String(it.amount));
  }
}
function regularize(key, items) {
  mirror.prepare("UPDATE vouchers SET is_optional = 'No', alter_id = '2' WHERE external_key = ?").run(key);
  if (items) {
    mirror.prepare('DELETE FROM voucher_items WHERE voucher_external_key = ?').run(key);
    for (const it of items) {
      mirror.prepare('INSERT INTO voucher_items (voucher_external_key, item_name, quantity, amount) VALUES (?,?,?,?)')
        .run(key, it.name, `${it.qty}.00 pcs`, String(it.amount));
    }
  }
}
const sync = (asOf = SEP9) => Engine.syncBillLifecycle(FIRM, { asOf });
const SEP9 = '20260909', SEP10 = '20260910', SEP11 = '20260911', SEP12 = '20260912';

console.log('\n=== 9 SEPTEMBER: the day\'s orders are typed as optional bills for the 10th ===');
bill('A', { number: 'OPT/231', date: SEP10, party: 'Lakeview Electricals', items: [{ name: 'Item A', qty: 40, amount: 4000 }] });
bill('B', { number: 'OPT/234', date: SEP10, party: 'Verma Traders', items: [{ name: 'Item A', qty: 100, amount: 10000 }, { name: 'Item B', qty: 30, amount: 3000 }] });
bill('C', { number: 'OPT/235', date: SEP10, party: 'Gupta Agencies', items: [{ name: 'Item B', qty: 12, amount: 1200 }] });
bill('D', { number: 'OPT/236', date: SEP10, party: 'Khan Battery', items: [
  { name: 'Item C', qty: 32, amount: 3200 }, { name: 'Item C', qty: 5, amount: 500 }, { name: 'Item C', qty: 25, amount: 2500 },
  { name: 'Item C', qty: 24, amount: 2400 }, { name: 'Item C', qty: 10, amount: 1000 }, { name: 'Item C', qty: 4, amount: 400 },
] });
sync();

eq('all four bills are waiting to go out', Engine.listPendingBills(FIRM, { asOf: SEP9 }).length, 4);
eq('every one of them is planned for the day its bill is dated', Plan.listPlans(FIRM).every((p) => p.planned_dispatch_date === SEP10), true);
const dSnap = Lifecycle.getSnapshot(FIRM, 'D');
eq('the six godown lines are read as one item...', dSnap.items.length, 1);
eq('...totalling every line, not just the last one', dSnap.items[0].qty, 100);

console.log('\n=== still the 9th: one bill is held, with a reason ===');
const heldC = Plan.holdPlan({ firm: FIRM, externalKey: 'C', reasonCode: 'payment_pending', note: 'cheque not cleared', author: 'accountant' });
check('the hold is accepted', heldC.ok === true, heldC);
eq('and it is now meant for the 11th, not the 10th', heldC.plan.planned_dispatch_date, SEP11);

console.log('\n=== 10 SEPTEMBER: what could go, goes ===');
regularize('A');                                                             
regularize('B', [{ name: 'Item A', qty: 90, amount: 9000 }, { name: 'Item B', qty: 30, amount: 3000 }]); 
regularize('D', [{ name: 'Item C', qty: 90, amount: 9000 }]);                
sync(SEP10);

const orders = buildOrderFulfillment(FIRM, { asOf: SEP10 });
eq('three bills were confirmed as dispatched', orders.size, 3);
eq('the held bill did not go', Plan.getPlan(FIRM, 'C').status, 'HELD');
eq('and the three that went are closed', ['A', 'B', 'D'].map((k) => Plan.getPlan(FIRM, k).status), ['DISPATCHED', 'DISPATCHED', 'DISPATCHED']);
eq('each records the day it actually went out', Plan.getPlan(FIRM, 'B').actual_dispatch_date, SEP10);

console.log('\n=== the point of the whole exercise: bill 234\'s missing ten pieces ===');
const b = flattenItems(orders.get(FIRM + '::B'));
const shortA = b.find((i) => i.name === 'Item A');
eq('the bill still shows 100 were ordered', shortA.orderedQty, 100);
eq('and 90 went out', shortA.billedQty, 90);
eq('so ten pieces are recorded as short', shortA.shortageQty, 10);
eq('valued at the rate the party was quoted', shortA.shortageValue, 1000);
eq('classified as a reduction', shortA.change, 'reduced');
eq('the item that went out in full raises nothing', b.find((i) => i.name === 'Item B').shortageQty, 0);
check('and Tally itself no longer knows any of this',
  mirror.prepare('SELECT SUM(CAST(quantity AS REAL)) q FROM voucher_items WHERE voucher_external_key = ? AND item_name = ?').get('B', 'Item A').q === 90);

console.log('\n=== the six-line bill: the case that used to read as one line ===');
const d = flattenItems(orders.get(FIRM + '::D'));
eq('a hundred were ordered across six lines', d[0].orderedQty, 100);
eq('ninety went out on one line', d[0].billedQty, 90);
eq('ten are short -- not "the last line shrank by nothing"', d[0].shortageQty, 10);
eq('and the split is reported', d[0].orderedLines, 6);

console.log('\n=== 11 SEPTEMBER: the held bill is due today, so nothing moves ===');
eq('a bill due today has not missed anything', Plan.rollForward(FIRM, { asOf: SEP11 }).length, 0);
eq('and it stays on the day it was held to', Plan.getPlan(FIRM, 'C').planned_dispatch_date, SEP11);

console.log('\n=== 12 SEPTEMBER: it did not go yesterday either, so it carries forward ===');
Plan.rollForward(FIRM, { asOf: '20260912' });
const c = Plan.getPlan(FIRM, 'C');
eq('the held bill, still not gone, is pushed a further day', c.planned_dispatch_date, Plan.rolledDateFor('20260912', { held: true }));
eq('it is counted as pushed once', c.roll_count, 1);
eq('but it still remembers it was first meant for the 10th', c.original_planned_date, SEP10);
check('and its reason survived the move', c.reason_code === 'payment_pending');
eq('a bill already dispatched is never dragged forward', Plan.getPlan(FIRM, 'A').status, 'DISPATCHED');

console.log('\n=== a shortage is never invented ===');
bill('E', { number: 'OPT/240', date: SEP11, party: 'New Party', optional: 'No', items: [{ name: 'Item A', qty: 20, amount: 2000 }] });
sync(SEP12);
eq('an unobserved bill produces no confirmation', buildOrderFulfillment(FIRM, { asOf: SEP12 }).has(FIRM + '::E'), false);

bill('F', { number: 'OPT/241', date: SEP11, party: 'Cancel Party', items: [{ name: 'Item A', qty: 15, amount: 1500 }] });
sync(SEP12);
mirror.prepare("UPDATE vouchers SET is_cancelled = 'Yes' WHERE external_key = 'F'").run();
sync(SEP12);
eq('a cancelled bill is never confirmed', buildOrderFulfillment(FIRM, { asOf: SEP12 }).has(FIRM + '::F'), false);
eq('and its plan is closed as cancelled, not dispatched', Plan.getPlan(FIRM, 'F').status, 'CANCELLED');

console.log('\n=== running the sync again changes nothing ===');
const before = JSON.stringify(Plan.listPlans(FIRM).map((p) => [p.external_key, p.status, p.planned_dispatch_date, p.roll_count]));
sync(SEP12); sync(SEP12);
eq('the sync is idempotent', JSON.stringify(Plan.listPlans(FIRM).map((p) => [p.external_key, p.status, p.planned_dispatch_date, p.roll_count])), before);
eq('and no duplicate confirmations appear', buildOrderFulfillment(FIRM, { asOf: SEP12 }).size, 3);

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log('FAILED:', fails.join(' | ')); process.exit(1); }
