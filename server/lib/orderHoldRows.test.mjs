import Database from 'better-sqlite3';
import { configureLocalMetaDb } from './metaDbRuntime.mjs';
import { normName } from './util.mjs';

const mem = new Database(':memory:');
configureLocalMetaDb(() => mem);
const { configureLocalWarehouse } = await import('./warehouseRuntime.mjs');
const Store = await import('./orderManagementStore.mjs');
const Orders = await import('./orderManagement.mjs');
const CreditStore = await import('./creditControlStore.mjs');
const OrderHolds = await import('./orderHolds.mjs');
const Dispatch = await import('./dispatchEngine.mjs');

let pass = 0; const fails = [];
function check(name, cond, detail) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); } }

const FIRM = 'Unit Testing Co', SHOP = '12627 HOLD SHOP', FAN = '252106 Fan 400mm';
const wh = {
  key: FIRM, name: FIRM, firm: FIRM, lastSyncedAt: '2026-12-09T00:00:00Z',
  ledgers: new Map([[normName(SHOP), { name: SHOP }]]), itemPriceLevelRate: new Map(), items: [], vouchers: [], godowns: [], godownStock: new Map(),
  stockSummary: [{ name: FAN, group: 'Goods', closingQty: 100, rate: 1, firm: FIRM }],
  itemMeta: new Map([[normName(FAN), { name: FAN, unit: 'PCS' }]]),
};
configureLocalWarehouse({ listCompanies: () => ({ ok: true, companies: [{ key: FIRM, name: FIRM }] }), getWarehouse: () => wh, resolveWarehouses: () => [wh], levelRate: () => null });
Orders.setShopCreditLookup(() => ({ outstanding: 0, creditLimit: 100000, creditLimitManual: false }));
const acc = { author: 'Acc', role: 'Accountant' };
function order() {
  const r = Store.createOrder({ firm: FIRM, tallyCompanyName: FIRM, retailerLedgerName: SHOP, salesman: 'A', orderDate: '20261209', createdBy: 'A', role: 'Salesman', outstandingAmount: 0,
    items: [{ stockItemName: FAN, displayProductName: FAN, quantity: 2, unit: 'PCS', rate: 2348.55, amount: 4697.1 }] });
  Store.transitionStatus(r.id, 'Submitted', { author: 'A', role: 'Salesman' });
  return r.id;
}
const active = (id) => OrderHolds.activeOrderHolds(Store.getOrder(id)).length;
const rowFor = (id, at) => {
  const o = Store.getOrder(id);
  const h = CreditStore.createHold({ firm: FIRM, orderRef: o.order_number, retailerLedgerName: SHOP, holdReason: 'Old bill unpaid', author: 'Acc' });
  if (at) mem.prepare('UPDATE payment_holds SET created_at = ? WHERE id = ?').run(at, h.id);
  return h.id;
};

console.log('Review 7: reject and cancel end the order\'s own hold');
let id = order();
Orders.holdOrder(id, { ...acc, reason: 'Old bill unpaid' });
check('held: one active row', active(id) === 1);
check('rejected', Orders.rejectOrder(id, { ...acc, reason: 'shop closed down' }).ok !== false && Store.getOrder(id).status === 'Rejected');
check('its hold row is released', active(id) === 0, CreditStore.listHolds(FIRM));
check('reopened, it is not held by the old row', (Orders.reopenOrder(id, acc), !OrderHolds.holdForOrder(Store.getOrder(id))), OrderHolds.holdForOrder(Store.getOrder(id)));
id = order();
Orders.holdOrder(id, { ...acc, reason: 'Old bill unpaid' });
check('cancelled: its hold row is released', Orders.cancelOrder(id, acc).ok !== false && active(id) === 0);

console.log('\nReview 7: Release works on a row left on an order that is not "Payment Hold"');
id = order(); Orders.approveOrder(id, acc);
rowFor(id); 
const o1 = Store.getOrder(id);
check('the card shows the order hold', OrderHolds.holdForOrder(o1)?.kind === 'order');
check('and it stops send to dispatch', Orders.markSentToDispatch(id, acc).ok === false);
const rel = Orders.releaseHold(id, acc);
check('Release clears it (it used to say "Order is not on hold")', rel.ok === true && active(id) === 0 && !OrderHolds.holdForOrder(Store.getOrder(id)), rel);
check('send to dispatch goes now', Orders.markSentToDispatch(id, acc).ok !== false && Store.getOrder(id).status === 'Sent to Dispatch');
check('with no row at all it still says so', Orders.releaseHold(order(), acc).error === 'Order is not on hold');

console.log('\nReview 11: approved AFTER the hold was placed (the old app left the row)');
id = order();
rowFor(id, '2026-12-01T10:00:00.000Z'); 
Orders.approveOrder(id, { author: 'Owner', role: 'Admin', overrideReason: 'Paid cash' }); 
const o2 = Store.getOrder(id);
check('approved', o2.status === 'Approved' && o2.approved_at > '2026-12-01T10:00:00.000Z', o2);
check('the stale row no longer holds the order', !OrderHolds.holdForOrder(o2), OrderHolds.holdForOrder(o2));
check('nor packing at dispatch', !OrderHolds.holdForParty(FIRM, SHOP, o2.order_number));
const pack = Dispatch.saveOrder({ firm: FIRM, orderNumber: o2.order_number, author: 'Godown', role: 'Dispatcher', status: 'Packed' });
check('packing goes', pack.ok === true && pack.row.status === 'Packed', pack);
const shop = CreditStore.createHold({ firm: FIRM, retailerLedgerName: SHOP, holdReason: 'Shop over limit', author: 'Acc' });
check('a shop hold still stops it', !!OrderHolds.holdForParty(FIRM, SHOP, o2.order_number) && Dispatch.saveOrder({ firm: FIRM, orderNumber: o2.order_number, author: 'Godown', role: 'Dispatcher', status: 'In Transport', transport: { lr_number: 'L' } }).ok === false);
CreditStore.updateHold(shop.id, { hold_status: 'Released', author: 'Acc' });
id = order(); Orders.approveOrder(id, acc);
rowFor(id); 
check('a row placed after the approval still holds', OrderHolds.holdForParty(FIRM, SHOP, Store.getOrder(id).order_number)?.kind === 'order');

console.log(`\n${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
