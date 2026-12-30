import Database from 'better-sqlite3';
import { configureLocalMetaDb } from './metaDbRuntime.mjs';
import { normName } from './util.mjs';

const mem = new Database(':memory:');
const shared = new Proxy(mem, { get: (t, k) => (k === 'close' ? () => {} : typeof t[k] === 'function' ? t[k].bind(t) : t[k]) });
configureLocalMetaDb(() => shared);
const { configureLocalWarehouse } = await import('./warehouseRuntime.mjs');
const Store = await import('./orderManagementStore.mjs');
const Orders = await import('./orderManagement.mjs');
const { tallyOrderLines } = await import('./tallyOrderPayload.mjs');

let pass = 0; const fails = [];
function check(name, cond, detail) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); } }

const FIRM = 'Unit Testing Co', SHOP = '12627 LEVEL SHOP';
const WIRE = '45010 1.5mm Classy Wire Red', WIRE2 = '45011 2.5mm Classy Wire Red', FAN = '252106 Fan 400mm', NEW = '99999 New Lamp';
const units = { [WIRE]: 'coil', [WIRE2]: 'coil', [FAN]: 'PCS', [NEW]: 'PCS' };
const rates = { [WIRE]: 1593.84, [WIRE2]: 2500, [FAN]: 2348.55 };
const wh = {
  key: FIRM, name: FIRM, firm: FIRM, lastSyncedAt: '2026-12-09T00:00:00Z',
  ledgers: new Map([[normName(SHOP), { name: SHOP, priceLevel: 'Dealer' }]]), ledgersArr: [], itemPriceLevelRate: new Map(), items: [], vouchers: [], godowns: [], godownStock: new Map(),
  stockSummary: Object.keys(units).map((name) => ({ name, group: 'Goods', closingQty: 100, rate: 1, firm: FIRM })),
  itemMeta: new Map(Object.entries(units).map(([name, unit]) => [normName(name), { name, unit }])),
};
configureLocalWarehouse({ listCompanies: () => ({ ok: true, companies: [{ key: FIRM, name: FIRM }] }), getWarehouse: () => wh, resolveWarehouses: () => [wh], levelRate: ({ itemName }) => (rates[itemName] ? { rate: rates[itemName], asOfDate: '20260401' } : null) });
Orders.setShopCreditLookup(() => ({ outstanding: 0, creditLimit: 100000, creditLimitManual: false }));

const acc = { author: 'Acc', role: 'Accountant' };
function order(item, { submit = true } = {}) {
  const r = Store.createOrder({ firm: FIRM, tallyCompanyName: FIRM, retailerLedgerName: SHOP, salesman: 'A', orderDate: '20261209', createdBy: 'A', role: 'Salesman', outstandingAmount: 0,
    items: [{ stockItemName: WIRE, displayProductName: WIRE, quantity: 20, unit: 'pc', rate: 0, amount: 0, note: `Salesman wrote "wire 20 pc". Written as 20 pc, but this item is billed per coil at ₹1593.84 a coil. Set the quantity in coil and the rate.`, ...item }] });
  if (submit) Store.transitionStatus(r.id, 'Submitted', { author: 'A', role: 'Salesman' });
  return r.id;
}
const line = (id) => Store.getOrderItems(id)[0];
const edit = (id, patch, who = acc) => Orders.editOrderItem(id, line(id).id, patch, who);
const sent = (id) => tallyOrderLines(Store.getOrderItems(id)).map((l) => [l.quantity, l.unit, l.rate, l.amount]);

console.log('\n"20 pc" of a wire billed per coil');
let id = order();
const card = Orders.getOrderDetail(id).items[0];
check('the order card knows the item is billed per coil', card.billed_unit === 'coil' && card.unit === 'pc', card);
const fill = edit(id, { stockItemName: WIRE });
check('Fill rates refuses it and says what to set', fill.ok === false && fill.unitDiffers === true && /written as 20 pc/.test(fill.error) && /billed per coil/.test(fill.error) && /how many coil/.test(fill.error), fill);
check('nothing changed: still 20 pc without a rate', line(id).ordered_qty === 20 && line(id).unit === 'pc' && line(id).rate === 0 && Store.getOrder(id).total_amount === 0, line(id));
const rateOnly = edit(id, { rate: 1593.84 });
check('a rate alone is refused too: it would go on the 20', rateOnly.ok === false && /how many coil/.test(rateOnly.error), rateOnly);
const set = edit(id, { quantity: 2, rate: 1593.84 });
check('the office sets 2 and the rate: 2 coil, Rs 3,187.68', set.ok && line(id).ordered_qty === 2 && line(id).unit === 'coil' && line(id).amount === 3187.68, line(id));
check('the sentence about the unit is gone, his words stay', /Salesman wrote "wire 20 pc"/.test(line(id).note) && !/Written as/.test(line(id).note), line(id).note);
check('Tally gets 2 coil', JSON.stringify(sent(id)) === JSON.stringify([[2, 'coil', 1593.84, 3187.68]]), sent(id));
check('"What happened" says 20 pc became 2 coil', Store.listStatusHistory(id).some((h) => /qty 20 pc → 2 coil/.test(h.note || '')), Store.listStatusHistory(id).map((h) => h.note));
check('the card no longer asks', !Orders.getOrderDetail(id).items[0].billed_unit);

console.log('\nThe quantity alone (the salesman\'s own change) stays in what he wrote');
id = order();
check('25 pc, still without a rate', edit(id, { quantity: 25 }, { author: 'A', role: 'Salesman' }).ok && line(id).ordered_qty === 25 && line(id).unit === 'pc' && line(id).rate === 0, line(id));

console.log('\nAn approved order: the quantity is fixed, so it has to go on hold first');
id = order(); Orders.approveOrder(id, acc);
const late = edit(id, { quantity: 20, rate: 1593.84 });
check('refused, and it says to put the order on hold', late.ok === false && /on hold/.test(late.error) && line(id).rate === 0, late);

console.log('\nAnother product on the line');
id = order({ stockItemName: 'To match: lal taar', displayProductName: 'lal taar', note: 'Salesman wrote "lal taar 20 pc".' });
const picked = edit(id, { stockItemName: WIRE });
check('a coil item on "20 pc": matched, no rate yet, the line says why', picked.ok && picked.unitDiffers === true && line(id).stock_item_name === WIRE && line(id).rate === 0 && line(id).amount === 0 && line(id).unit === 'pc' && /billed per coil at ₹1593.84 a coil/.test(line(id).note), line(id));
check('the card asks how many coil', picked.item?.billed_unit === 'coil', picked.item);
check('then 3 coil', edit(id, { quantity: 3, rate: 1593.84 }).ok && line(id).unit === 'coil' && line(id).amount === 4781.52, line(id));
check('coil to another coil item: priced, unit kept', edit(id, { stockItemName: WIRE2 }).ok && line(id).rate === 2500 && line(id).unit === 'coil' && line(id).amount === 7500, line(id));
id = order({ unit: 'pc', note: null });
check('20 pc to an item billed per piece: priced, in the item\'s own unit', edit(id, { stockItemName: FAN }).ok && line(id).unit === 'PCS' && line(id).rate === 2348.55 && line(id).amount === 46971, line(id));
id = order({ stockItemName: 'To match: pankha', displayProductName: 'pankha', unit: 'dibba', quantity: 2, note: null });
check('"2 dibba" of a piece item: the item\'s unit and the check, as when the order is typed', edit(id, { stockItemName: FAN }).ok && line(id).unit === 'PCS' && /Check: he wrote "dibba"/.test(line(id).note), line(id));

console.log('\nA line that already had its coil rate but said PCS (added by the PC search until 9 Dec)');
id = order({ quantity: 2, unit: 'PCS', rate: 1593.84, amount: 3187.68, note: null });
check('changing it puts the item\'s unit right', edit(id, { quantity: 3, rate: 1593.84 }).ok && line(id).unit === 'coil' && line(id).amount === 4781.52, line(id));

console.log('\nAnother product with no price, and the unit from the search (r2 review 9)');
id = order({ stockItemName: FAN, displayProductName: FAN, quantity: 2, unit: 'PCS', rate: 2348.55, amount: 4697.1, note: null });
const lamp = edit(id, { stockItemName: NEW });
check('the fan\'s Rs 2,348.55 does not stay on the lamp: no rate', lamp.ok && line(id).stock_item_name === NEW && line(id).rate === 0 && line(id).amount === 0, line(id));
const found = Orders.stockItemSearch({ firm: FIRM, search: '1.5mm Classy' }).rows.find((r) => r.name === WIRE);
check('the PC search gives the wire\'s unit (coil), not PCS', found?.unit === 'coil', found);
const madeNoUnit = Orders.createOrder({ firm: FIRM, retailerLedgerName: SHOP, orderDate: '20261209', createdBy: 'A', role: 'Salesman', items: [{ stockItemName: WIRE, quantity: 2, unit: '', rate: 1593.84, amount: 3187.68 }] });
check('a line sent with no unit takes the item\'s own', madeNoUnit.ok && Store.getOrderItems(madeNoUnit.id)[0].unit === 'coil', [madeNoUnit, madeNoUnit.ok && Store.getOrderItems(madeNoUnit.id)[0]]);

console.log('\nApproved 10, held, changed to 4, released (r2 review 5)');
const Dispatch = await import('./dispatchEngine.mjs');
const fan = { stockItemName: FAN, displayProductName: FAN, quantity: 10, unit: 'PCS', rate: 2348.55, amount: 23485.5, note: null };
const packs = (id) => Dispatch.getOrderDetail({ firm: FIRM, orderNumber: Store.getOrder(id).order_number }).totalOrderedQty;
id = order(fan); Orders.approveOrder(id, acc);
check('held after approval', Orders.holdOrder(id, { ...acc, reason: 'Old bill unpaid' }).ok !== false && Store.getOrder(id).status === 'Payment Hold');
check('the quantity can be changed while held', edit(id, { quantity: 4 }).ok && line(id).ordered_qty === 4 && line(id).approved_qty === 4, line(id));
check('released: back to Approved', Orders.releaseHold(id, acc).ok !== false && Store.getOrder(id).status === 'Approved', Store.getOrder(id).status);
check('Tally gets 4, not 10', JSON.stringify(sent(id)) === JSON.stringify([[4, 'PCS', 2348.55, 9394.2]]), sent(id));
check('dispatch packs 4, not 10', packs(id) === 4, packs(id));

id = order(fan); Orders.approveOrder(id, acc);
Orders.holdOrder(id, { ...acc, reason: 'Old bill unpaid' });
Store.updateOrderFields(id, { tally_export_status: 'Exported' });
const inTally = edit(id, { quantity: 4 });
check('held but already in Tally: refused, change it there', inTally.ok === false && /already in Tally/.test(inTally.error) && line(id).ordered_qty === 10, inTally);
check('and the card offers no edit', Orders.itemsEditable(Store.getOrder(id)) === false);

console.log('\nWaiting in the send line for Tally (approved orders send themselves, owner 9 Dec)');
const Attempts = await import('./tallyExportAttempts.mjs');
id = order(fan); Orders.approveOrder(id, acc);
Orders.recordTallyExport(id, { status: 'Queued', author: 'Acc' }); 
const queued = edit(id, { quantity: 4 });
check('approved 10, waiting in the line: changed to 4, and 4 is approved', queued.ok && line(id).ordered_qty === 4 && line(id).approved_qty === 4, [queued, line(id)]);
check('the send builds 4, not 10', JSON.stringify(sent(id)) === JSON.stringify([[4, 'PCS', 2348.55, 9394.2]]), sent(id));
check('the card offers the edit', Orders.itemsEditable(Store.getOrder(id)) === true);
let during = null;
await Attempts.whileSending(id, async () => { during = edit(id, { quantity: 3 }); });
check('while the send is out: refused, in words', during?.ok === false && /being sent to Tally right now/.test(during.error) && line(id).ordered_qty === 4, during);
check('and free again after it', !Attempts.isSending(id));
const tried = Attempts.beginAttempt({ orderId: id, sourceOrderId: 'APP-test', stage: 'push', author: 'Auto send' });
const unanswered = edit(id, { quantity: 3 });
check('Tally has not answered: refused, it may be in', unanswered.ok === false && /not answered yet/.test(unanswered.error) && line(id).ordered_qty === 4, unanswered);
Attempts.resolveAttempt(tried.id, { status: 'failed', errorMessage: 'Item not in Tally' });
Orders.recordTallyExport(id, { status: 'Failed', author: 'Auto send', reason: 'Item not in Tally' });
const failed = edit(id, { quantity: 5 });
check('Tally did not take it: changed here again, and approved as changed', failed.ok && line(id).ordered_qty === 5 && line(id).approved_qty === 5, [failed, line(id)]);
Orders.holdOrder(id, { ...acc, reason: 'Old bill unpaid' });
const heldNow = edit(id, { quantity: 2 });
check('held (out of the line): changed to 2', heldNow.ok && line(id).approved_qty === 2, [heldNow, line(id)]);
Orders.releaseHold(id, acc);
check('released: the send builds 2', JSON.stringify(sent(id)) === JSON.stringify([[2, 'PCS', 2348.55, 4697.1]]), sent(id));
const landed = Attempts.beginAttempt({ orderId: id, sourceOrderId: 'APP-test', stage: 'push', author: 'Auto send' });
Attempts.resolveAttempt(landed.id, { status: 'success', voucherNumber: 'SO-1' });
Orders.recordTallyExport(id, { status: 'Exported', voucherNumber: 'SO-1', author: 'Auto send' });
const exportedQty = edit(id, { quantity: 4 });
check('in Tally: refused, change it there', exportedQty.ok === false && /already in Tally/.test(exportedQty.error) && line(id).ordered_qty === 2, exportedQty);
check('and the card offers no edit', Orders.itemsEditable(Store.getOrder(id)) === false);

id = order(fan); Orders.approveOrder(id, acc);
const no = Store.getOrder(id).order_number;
const goes = Dispatch.saveOrder({ firm: FIRM, orderNumber: no, author: 'Godown', status: 'In Transport', transport: { lr_number: 'LR-1' }, items: [{ key: String(line(id).id), nowQty: 6 }] });
check('6 of the 10 fans have gone', goes.ok && goes.row.dispatchedQty === 6, goes);
Orders.holdOrder(id, { ...acc, reason: 'Old bill unpaid' });
const below = edit(id, { quantity: 4 });
check('held: not below the 6 that went', below.ok === false && /6 of .* have gone already/.test(below.error) && line(id).approved_qty === 10, below);
const other = edit(id, { stockItemName: NEW });
check('held: a line on its way keeps its product', other.ok === false && /product can't be changed/.test(other.error), other);
check('held: 7 is fine', edit(id, { quantity: 7 }).ok && line(id).approved_qty === 7, line(id));

console.log(`\n${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
