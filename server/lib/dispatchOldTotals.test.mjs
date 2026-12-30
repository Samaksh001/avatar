import Database from 'better-sqlite3';
import { withScopedMetaDb } from './metaDbRuntime.mjs';
import * as OrderStore from './orderManagementStore.mjs';
import * as Dispatch from './dispatchEngine.mjs';
import { mergeItems, planSave } from './dispatchProgress.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
}

console.log('--- the rules: 10 ordered (6 fans, 4 bulbs), 6 sent as one total ---');
{
  const lines = [{ key: 'a', name: 'Fan', unit: 'PCS', orderedQty: 6 }, { key: 'b', name: 'Bulb', unit: 'PCS', orderedQty: 4 }];
  const cur = { status: 'Partially Dispatched', dispatched_qty: 6, pending_qty: 4, packed_at: 'x', transporter_name: 'T', dispatched_at: 'x', last_sent_at: 'x' };
  const m = mergeItems(lines, [], cur);
  check('which items went is not known', m.itemsKnown === false && m.items.every((i) => i.sentQty === 0), m);
  const plan = (input, over = {}) => planSave({ row: { status: cur.status, orderDate: '20261101' }, items: m.items, itemsKnown: m.itemsKnown, cur, input, today: '20261209', nowIso: 'now', author: 'x', columns: [], ...over });
  const short = plan({ items: [{ key: 'b', sentQty: 0, shortQty: 1 }] });
  check('a short note leaves the sent total, the status and the dates alone', short.ok && short.sentAfter === 6 && short.fields.dispatched_qty === 6 && short.fields.pending_qty === 4
    && short.fields.status === undefined && short.fields.dispatched_at === undefined && short.fields.last_sent_at === undefined && short.shortAdded.length === 1, short);
  const now = plan({ status: 'In Transport', items: [{ key: 'a', sentQty: 0, nowQty: 0, shortQty: 0 }, { key: 'b', sentQty: 4, nowQty: 4, shortQty: 0 }] });
  check('phone "Sending now" 4 bulbs: 6 + 4 = all 10, every item marked sent', now.ok && now.sentAfter === 10 && now.fields.pending_qty === 0 && now.itemWrites.map((i) => i.sentQty).join() === '6,4', now);
  const some = plan({ status: 'In Transport', items: [{ key: 'b', nowQty: 2 }] });
  check('phone "Sending now" 2 bulbs: 8 of 10', some.ok && some.sentAfter === 8 && some.fields.pending_qty === 2, some);
  check('phone: more than is left is refused', /Only 4 in all are left/.test(plan({ status: 'In Transport', items: [{ key: 'a', nowQty: 5 }] }).error));
  check('PC: part of the items typed is refused, nothing goes down', /6 of 10 went before.*every item/.test(plan({ items: [{ key: 'b', sentQty: 4, shortQty: 0 }] }).error));
  const whole = plan({ items: [{ key: 'a', sentQty: 5 }, { key: 'b', sentQty: 3 }] });
  check('PC: every item typed (8) is taken as it stands', whole.ok && whole.sentAfter === 8 && whole.itemWrites.map((i) => i.sentQty).join() === '5,3', whole);
  check('more short than is left is refused', /Only 4 in all can be short/.test(plan({ items: [{ key: 'a', shortQty: 5 }] }).error));
  const all = plan({ status: 'In Transport', sendAll: true });
  check('"send everything" sends the rest', all.ok && all.sentAfter === 10, all);
  const one = mergeItems([lines[0]], [], { status: 'Partially Dispatched', dispatched_qty: 2 });
  check('an order with one item: the total is that item\'s', one.itemsKnown && one.items[0].sentQty === 2 && one.items[0].leftQty === 4, one);
  const normal = mergeItems(lines, [{ item_key: 'a', item_name: 'Fan', sent_qty: 6 }, { item_key: 'b', item_name: 'Bulb', sent_qty: 1 }], { status: 'In Transport', dispatched_qty: 7 });
  check('an order with item records reads as before', normal.itemsKnown && normal.items.map((i) => i.sentQty).join() === '6,1', normal);
}

console.log('\n--- saved and read back (SO-000069: 100 battens + 3 boxes, 50 sent) ---');
const FIRM = 'Unit Testing Co';
const db = new Database(':memory:');
withScopedMetaDb(db, () => {
  const make = (items, dispatch) => {
    const made = OrderStore.createOrder({ firm: FIRM, retailerLedgerName: 'Dayal Kitchenmart', orderDate: '20260801', createdBy: 'tester', items });
    db.prepare('UPDATE order_items SET approved_qty = ordered_qty WHERE order_id = ?').run(made.id);
    OrderStore.transitionStatus(made.id, 'Approved', { author: 'owner' });
    Dispatch.saveOrder({ firm: FIRM, orderNumber: made.orderNumber, author: 'old app', transport: { transporter_name: 'Sharma' } }); 
    const cols = Object.keys(dispatch);
    db.prepare(`UPDATE dispatches SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE order_number = ?`).run(...cols.map((c) => dispatch[c]), `APP-${made.orderNumber}`);
    return made.orderNumber;
  };
  const read = (no) => Dispatch.getOrderDetail({ firm: FIRM, orderNumber: no });
  const raw = (no) => db.prepare('SELECT status, dispatched_qty, pending_qty, dispatched_at FROM dispatches WHERE order_number = ?').get(`APP-${no}`);
  const two = [{ stockItemName: '75116 Batten', quantity: 100, unit: 'pc.', rate: 150, amount: 15000 }, { stockItemName: '689031 Metal Box', quantity: 3, unit: 'pc.', rate: 40, amount: 120 }];
  const part = { status: 'Partially Dispatched', total_qty: 103, dispatched_qty: 50, pending_qty: 53, dispatched_at: '2026-08-02T15:32:15.970Z' };

  const no = make(two, part);
  const batten = read(no).items[0], box = read(no).items[1];
  const s1 = Dispatch.saveOrder({ firm: FIRM, orderNumber: no, author: 'Godown Phone', items: [{ key: box.key, shortQty: 1, shortNote: 'kal' }] });
  check('1 box short: still 50 sent, 53 left, part sent, same date', s1.ok && s1.row.dispatchedQty === 50 && s1.row.pendingQty === 53 && s1.row.shortQty === 1 && s1.row.itemsKnown === false && raw(no).status === 'Partially Dispatched' && raw(no).dispatched_at === part.dispatched_at, [s1, raw(no)]);
  const s2 = Dispatch.saveOrder({ firm: FIRM, orderNumber: no, author: 'Godown Phone', status: 'In Transport', items: [{ key: batten.key, sentQty: 20, nowQty: 20, shortQty: 0 }, { key: box.key, sentQty: 2, nowQty: 2, shortQty: 1 }] });
  check('22 more go: 72 sent, 31 left', s2.ok && s2.row.dispatchedQty === 72 && s2.row.pendingQty === 31 && s2.row.itemsKnown === false, s2);
  const s3 = Dispatch.saveOrder({ firm: FIRM, orderNumber: no, author: 'Office PC', items: [{ key: batten.key, sentQty: 70, shortQty: 0 }] });
  check('PC types every item (70 + 2 = 72): from now on the items are known', s3.ok && s3.row.dispatchedQty === 72 && s3.row.itemsKnown === true && s3.row.items.map((i) => i.leftQty).join() === '30,1', s3);
  const u = Dispatch.undoLast({ firm: FIRM, orderNumber: no, author: 'Office PC' });
  check('undo puts the step before back', u.ok && u.row.dispatchedQty === 72 && u.row.itemsKnown === false, u);

  console.log('\n--- Shortages: 50 of 103 sent, then Delivered ---');
  const owedOf = (n) => Dispatch.appShortageLines(FIRM).filter((l) => l.orderVoucherNo === n);
  const gone = make(two, part);
  check('not delivered yet and nothing marked short: no line', owedOf(gone).length === 0, owedOf(gone));
  Dispatch.saveOrder({ firm: FIRM, orderNumber: gone, author: 'Godown Phone', status: 'Delivered' });
  let owed = owedOf(gone);
  check('53 owed in one line, not 103', owed.length === 1 && owed[0].shortageQty === 53 && owed[0].orderedQty === 103 && owed[0].billedQty === 50 && owed[0].itemName === Dispatch.ITEMS_NOT_RECORDED && owed[0].unit === 'pc.', owed);
  check('items at different rates: no made-up value', owed[0].shortageValue === 0, owed[0]);
  check('the status line and the list say 53 too', /^Delivered: 50 of 103 pc\., 53 pc\. to come$/.test(read(gone).statusLine) && read(gone).pendingQty === 53, read(gone).statusLine);
  const seen = Dispatch.appDispatchIndex(FIRM).get(`${FIRM}::${gone}`);
  check('the shop and the order card get the total, not "100 battens and 3 boxes to come"', seen.leftQty === 53 && seen.items.length === 0 && seen.leftText === '53 pc.', seen);
  check('the same in the shop\'s Updates', Dispatch.listOrders({ firm: FIRM, source: 'app', withItems: true }).rows.find((r) => r.orderNumber === gone).items.length === 0);
  Dispatch.saveOrder({ firm: FIRM, orderNumber: gone, author: 'Godown Phone', items: [{ key: read(gone).items[1].key, shortQty: 3 }] });
  owed = owedOf(gone);
  check('3 boxes marked short: 3 boxes + 50 not recorded = 53', owed.length === 2 && owed[0].itemName === '689031 Metal Box' && owed[0].shortageQty === 3 && owed[1].shortageQty === 50, owed);
  const single = make([two[0]], { status: 'Partially Dispatched', total_qty: 100, dispatched_qty: 40, pending_qty: 60 });
  Dispatch.saveOrder({ firm: FIRM, orderNumber: single, author: 'Godown Phone', status: 'Delivered' });
  owed = owedOf(single);
  check('one item on the order: that item, 60 owed, with its value', owed.length === 1 && owed[0].itemName === '75116 Batten' && owed[0].shortageQty === 60 && owed[0].shortageValue === 9000, owed);
});

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log('FAILED:', fails.join(' | ')); process.exit(1); }
