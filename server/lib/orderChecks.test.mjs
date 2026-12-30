// Credit, stock, rate and names on an order. Needs a data folder with books in it (AVATAR_DATA_ROOT / AVATAR_DATA_PATH), never the live one.
import './metaDb.mjs';
import './warehouse.mjs';
import assert from 'node:assert/strict';
if (!process.env.AVATAR_UNDER_TEST || !process.env.AVATAR_DATA_ROOT) { console.error('Set AVATAR_UNDER_TEST and AVATAR_DATA_ROOT to a temp folder first.'); process.exit(1); }
const Orders = await import('./orderManagement.mjs');
const Store = await import('./orderManagementStore.mjs');
const { resolveWarehouses } = await import('./warehouseRuntime.mjs');
const wh = resolveWarehouses('__combined__')[0];
const firm = wh.name;
const shop = wh.ledgersArr.find((l) => l.isCustomer).name;
const goods = wh.stockSummary.filter((s) => s.closingQty >= 20 && Orders.sellableQty(wh, s.name, s.closingQty) === s.closingQty);
const [a, b] = goods;
const line = (s, quantity, rate = 10) => ({ stockItemName: s.name, quantity, rate, amount: Math.round(quantity * rate * 100) / 100, unit: 'pcs' });
let limit = 1e9;
Orders.setShopCreditLookup(() => ({ outstanding: 40000, creditLimit: limit }));
const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
const make = (items, over = {}) => Orders.createOrder({ firm, retailerLedgerName: shop, orderDate: today, createdBy: 'Test', role: 'Admin', items, ...over });
const sent = (items) => { const r = make(items); assert.ok(r.ok, r.error); Orders.submitOrder(r.id, { author: 'Test' }); return r; };
const kinds = (id, o) => Orders.approvalAsks(id, o).map((x) => x.kind);

// Names, dates and amounts that cannot exist
for (const [why, items, over] of [
  ['shop', [line(a, 1)], { retailerLedgerName: 'Nobody Shop' }], ['item', [line({ name: 'Made up thing' }, 1)], {}],
  ['date', [line(a, 1)], { orderDate: '20269999' }], ['dispatch date', [line(a, 1)], { expectedDispatchDate: 'garbage' }],
  ['quantity', [line(a, 1e15)], {}], ['rate', [line(a, 1, 1e9)], {}],
]) assert.equal(make(items, over).ok, false, `a made-up ${why} is refused`);

// Stock: the same item on two lines, then promised to another order
const most = Math.floor(a.closingQty * 0.75);
const two = sent([line(a, most), line(a, most)]);
assert.equal(two.stockCheckStatus, 'Shortage Risk');
assert.deepEqual(kinds(two.id), ['stock'], 'two lines of one item are added up');
const first = sent([line(a, most)]);
assert.deepEqual(kinds(first.id), []);
assert.ok(Orders.approveOrder(first.id, { author: 'Test', role: 'Admin' }).ok);
const second = sent([line(a, most)]);
assert.deepEqual(kinds(second.id), ['stock'], 'goods approved for another order are taken off');
assert.deepEqual(kinds(second.id, { qtyOf: () => 1 }), [], 'part approval of what is left is fine');
assert.equal(Orders.getOrderDetail(second.id).items[0].free_stock, Math.round((a.closingQty - most) * 100) / 100);
assert.deepEqual(kinds(second.id, { said: ['stock'] }), []);

// A change after approval, and a hold released with too much on it
const lineId = Store.getOrderItems(first.id)[0].id;
assert.equal(Orders.editAsks(first.id, lineId, { quantity: 1 }).length, 0);
assert.equal(Orders.editAsks(first.id, lineId, { quantity: a.closingQty + 5 }).length, 1);
Orders.holdOrder(first.id, { author: 'Test', role: 'Admin', reason: 'test' });
Store.updateItemFields(lineId, { ordered_qty: a.closingQty + 5, approved_qty: a.closingQty + 5 });
assert.equal(Orders.releaseAsks(first.id).length, 1);

// No rate
assert.deepEqual(kinds(sent([line(b, 1, 0)]).id), ['free']);

// Credit: this order and the shop's other open orders count
const big = sent([line(b, 1, 5000)]);
const check = () => Orders.paymentCheckOf(Store.getOrder(big.id));
const other = check().openOrders;
assert.ok(other > 0 && check().after === 40000 + 5000 + other && check().status === 'OK');
limit = 40000 + other + 4000;
assert.deepEqual([check().over, check().afterOver, check().afterOverBy, check().status], [false, true, 1000, 'Hold Suggested']);
assert.deepEqual(kinds(big.id), ['credit']);

// Hold words go when the order is closed, and a reason of spaces is no reason
Orders.holdOrder(big.id, { author: 'Test', role: 'Admin', reason: 'old reason' });
assert.equal(Orders.rejectOrder(big.id, { author: 'Test', reason: '   ' }).ok, false);
assert.ok(Orders.rejectOrder(big.id, { author: 'Test', reason: 'Duplicate' }).ok);
assert.equal(Store.getOrder(big.id).payment_hold_reason, null);
console.log('orderChecks: all ok');
process.exit(0);
