import Database from 'better-sqlite3';
import { configureLocalMetaDb } from './metaDbRuntime.mjs';

const mem = new Database(':memory:');
configureLocalMetaDb(() => mem);
const Store = await import('./orderManagementStore.mjs');
const Orders = await import('./orderManagement.mjs');

let pass = 0; const fails = [];
function check(name, cond, detail) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); } }

const FIRM = 'Unit Testing Co';
const make = (items) => Store.createOrder({ firm: FIRM, tallyCompanyName: FIRM, retailerLedgerName: 'SHOP', salesman: 'A', orderDate: '20261209', createdBy: 'A', outstandingAmount: 0, items }).id;
const a = make([
  { stockItemName: 'To match: bajaj pankha', displayProductName: 'bajaj pankha', quantity: 2, unit: 'PCS', rate: 0, amount: 0 },
  { stockItemName: 'Fan', displayProductName: 'Fan', quantity: 2, unit: 'PCS', rate: 0, amount: 0, availableStock: 5 },
  { stockItemName: 'Wire', displayProductName: 'Wire', quantity: 10, unit: 'COIL', rate: 900, amount: 9000, availableStock: 4, note: 'Check: he wrote 2 dibba' },
]);
const b = make([{ stockItemName: 'Bulb', displayProductName: 'Bulb', quantity: 1, unit: 'PCS', rate: 90, amount: 90 }]);
const c = make([{ stockItemName: 'Fan', displayProductName: 'Fan', quantity: 1, unit: 'PCS', rate: 0, amount: 0 }]);
Store.transitionStatus(c, 'Cancelled', { author: 'A' });

const rows = Orders.listOrders({ firm: FIRM }).rows;
rows.push({ id: 'tally:1', readOnly: true, status: 'Approved' });
Orders.withLineChecks(rows);
const by = (id) => rows.find((r) => r.id === id);
const ca = by(a).lineChecks;
check('order with 1 no product, 1 no rate, 1 short, 1 to double-check', ca && ca.lines === 3 && ca.noProduct === 1 && ca.noRate === 1 && ca.short === 1 && ca.doubleCheck === 1, ca);
check('a clean order has nothing to warn', by(b).lineChecks && by(b).lineChecks.noRate === 0 && by(b).lineChecks.lines === 1, by(b).lineChecks);
check('a cancelled order is not read', by(c).lineChecks === undefined, by(c).lineChecks);
check('a Tally-typed row is left alone', by('tally:1').lineChecks === undefined);
check('an empty list is fine', Array.isArray(Orders.withLineChecks([])));

const CreditStore = await import('./creditControlStore.mjs');
const one = (shop) => Store.createOrder({ firm: FIRM, tallyCompanyName: FIRM, retailerLedgerName: shop, salesman: 'A', orderDate: '20261209', createdBy: 'A', outstandingAmount: 0, items: [{ stockItemName: 'Bulb', displayProductName: 'Bulb', quantity: 1, unit: 'PCS', rate: 90, amount: 90 }] }).id;
const d = one('SHOP'), e = one('HELD SHOP');
for (const id of [b, d, e]) Store.transitionStatus(id, 'Submitted', { author: 'A' });
CreditStore.createHold({ firm: FIRM, retailerLedgerName: 'HELD SHOP', holdReason: 'Old bill unpaid', author: 'Acc' });
const ov = Orders.getOverview({ firm: FIRM });
check('tile: 2 need approval, 1 on hold (shop hold), old toCheck still 3', ov.needsApproval === 2 && ov.onHold === 1 && ov.toCheck === 3 && ov.tallyQueue === 0, ov);
check('the list rows are not changed by the count', Orders.listOrders({ firm: FIRM }).rows.every((r) => !r.hold));

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
