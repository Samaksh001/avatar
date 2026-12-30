import Database from 'better-sqlite3';
import { configureLocalMetaDb } from './metaDbRuntime.mjs';

const mem = new Database(':memory:');
configureLocalMetaDb(() => mem);
const { configureLocalWarehouse } = await import('./warehouseRuntime.mjs');
const loading = () => { throw Object.assign(new Error('Test Co: the books are loading after a restart. Try again in a minute.'), { code: 'BOOKS_LOADING', status: 503 }); };
configureLocalWarehouse({ listCompanies: () => ({ companies: [{ key: 'Test Co', name: 'Test Co' }] }), getWarehouse: loading, resolveWarehouses: loading });
const Store = await import('./orderManagementStore.mjs');
const Orders = await import('./orderManagement.mjs');

let pass = 0; const fails = [];
function check(name, cond, detail) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); } }

function newOrder() {
  const r = Store.createOrder({
    firm: 'Test Co', tallyCompanyName: 'Test Co', retailerLedgerName: '12646 Test Shop', salesman: 'A', orderDate: '20261208', createdBy: 'A', role: 'Salesman', outstandingAmount: 0,
    items: [{ stockItemName: 'FAN 1200', displayProductName: 'FAN 1200', quantity: 2, unit: 'pcs', rate: 100, amount: 200 }],
  });
  Store.transitionStatus(r.id, 'Submitted', { author: 'A', role: 'Salesman' });
  return r.id;
}
const last = (id) => Store.listStatusHistory(id).map((h) => h.note || '').join(' | ');
const ready = () => ({ outstanding: 25429, creditLimit: 20000, creditLimitManual: false });

console.log('\n--- the books are loading ---');
Orders.setShopCreditLookup(loading);
const pc = Orders.paymentCheckFor({ firm: 'Test Co', retailer: '12646 Test Shop' });
check('the check is "Not Ready", not OK', pc.status === 'Not Ready' && pc.notReady === 'loading', pc);
check('what the shop owes is unknown, not 0', pc.owes === null && pc.limit === null, pc);
check('it says the books are loading', /books are still loading/i.test(pc.message), pc.message);
check('a known balance does not turn it into OK either', Orders.paymentCheckFor({ firm: 'Test Co', retailer: '12646 Test Shop', outstanding: 0 }).status === 'Not Ready');

const id = newOrder();
const detail = Orders.getOrderDetail(id, { withShop: true });
check('the order opens and carries the same answer', detail.ok && detail.paymentCheck.status === 'Not Ready' && detail.shop.status === 'Not Ready' && detail.shop.owes === null && detail.shop.overdue === null, detail.shop);

console.log('\n--- Approve and Send to dispatch wait ---');
const acc = Orders.approveOrder(id, { author: 'Acc', role: 'Accountant', overrideReason: 'trust me' });
check('the accountant is refused, reason or not', acc.ok === false && acc.notReady === 'loading' && acc.canOverride === false && Store.getOrder(id).status === 'Submitted', acc);
const own = Orders.approveOrder(id, { author: 'Owner', role: 'Admin' });
check('the owner is asked for a reason first', own.ok === false && own.canOverride === true && /owner can approve it anyway with a reason/.test(own.error) && Store.getOrder(id).status === 'Submitted', own);
check('a part approval is refused the same way', Orders.partialApproveOrder(id, { author: 'Acc', role: 'Accountant', items: [] }).notReady === 'loading');
const went = Orders.approveOrder(id, { author: 'Owner', role: 'Admin', overrideReason: 'Paid cash today' });
check('with a reason he goes ahead, and it is written on the order', went.ok !== false && Store.getOrder(id).status === 'Approved' && /before the payment check was ready.*Paid cash today/.test(last(id)), last(id));
const send = Orders.markSentToDispatch(id, { author: 'Acc', role: 'Accountant' });
check('Send to dispatch waits too', send.ok === false && send.notReady === 'loading' && /send it to dispatch anyway/.test(send.error) && Store.getOrder(id).status === 'Approved', send);

console.log('\n--- the books could not be read for another reason ---');
Orders.setShopCreditLookup(() => { throw new Error('database is locked'); });
const bad = Orders.paymentCheckFor({ firm: 'Test Co', retailer: '12646 Test Shop' });
check('also not ready, without blaming a restart', bad.status === 'Not Ready' && bad.notReady === 'failed' && !/restart/.test(bad.message), bad);

console.log('\n--- other answers while the books load ---');
const id2 = newOrder();
const line = Store.getOrderItems(id2)[0];
const swap = Orders.editOrderItem(id2, line.id, { stockItemName: 'FAN 1400' }, { author: 'Acc', role: 'Accountant' });
check('changing the product says the books are loading, not "no such item"', swap.ok === false && /books are loading/.test(swap.error), swap);
const Link = await import('./orderLink.mjs');
const cat = Link.catalogueFor({ firm: 'Test Co', ledger: '12646 Test Shop' });
check('the shop\'s order link asks for a minute, it is not "not valid"', cat.ok === false && cat.loading === true && !/not valid/.test(cat.error), cat);
const placed = Link.placeOrder({ firm: 'Test Co', ledger: '12646 Test Shop', requestId: 'abcdefgh1234', items: [{ name: 'FAN 1200', qty: 1 }] });
check('its order too', placed.ok === false && placed.loading === true && /again in a minute/.test(placed.error), placed);
const Tasks = await import('./productTaskEngine.mjs');
const made = Tasks.createProductTask({ firm: 'Test Co', title: 'Win back shops', goal: 'buyers', scopeType: 'any', scope: {}, targetQuantity: 2, pointsValue: 50, assignedToName: 'A', periodStart: '20261101', periodEnd: '20261130', createdBy: 'Owner' });
check('a finished task is not closed as missed on books nobody could read', made.ok && Tasks.refreshActiveTasks('Test Co').length === 0 && Tasks.getProductTask(made.task.id).status === 'Active', made);

console.log('\n--- the books are loaded ---');
Orders.setShopCreditLookup(ready);
const ok = Orders.paymentCheckFor({ firm: 'Test Co', retailer: '12646 Test Shop' });
check('the same shop is over its limit', ok.status === 'Hold Suggested' && ok.owes === 25429 && ok.overBy === 5429 && !ok.notReady, ok);
check('Send to dispatch goes on', Orders.markSentToDispatch(id, { author: 'Acc', role: 'Accountant' }).ok !== false && Store.getOrder(id).status === 'Sent to Dispatch');
Orders.setShopCreditLookup(() => null);
check('a shop with no account in the loaded books owes nothing there, as before', Orders.paymentCheckFor({ firm: 'Test Co', retailer: 'New Shop' }).status === 'OK');

console.log('\n--- approving 0 of every line (8 Dec 2026) ---');
const zero = (orderId) => Store.getOrderItems(orderId).map((it) => ({ orderItemId: it.id, approvedQty: 0 }));
const id3 = newOrder();
for (const it of Store.getOrderItems(id3)) Store.updateItemFields(it.id, { available_stock: 50 });
const lineBefore = JSON.stringify(Store.getOrderItems(id3));
const none = Orders.partialApproveOrder(id3, { author: 'Acc', role: 'Accountant', items: zero(id3) });
check('with the stock there it is refused, with Reject named', none.ok === false && /use Reject/.test(none.error) && Store.getOrder(id3).status === 'Submitted' && JSON.stringify(Store.getOrderItems(id3)) === lineBefore, none);
const id4 = newOrder();
for (const it of Store.getOrderItems(id4)) Store.updateItemFields(it.id, { available_stock: 0 });
const short = Orders.partialApproveOrder(id4, { author: 'Acc', role: 'Accountant', items: zero(id4) });
check('with nothing in stock it is Shortage Pending, as before', short.ok !== false && Store.getOrder(id4).status === 'Shortage Pending' && Store.getOrderItems(id4)[0].shortage_qty === 2, short);

console.log(`\npaymentNotReady: ${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log('FAILED:', fails.join(', ')); process.exit(1); }
