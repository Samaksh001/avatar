import Database from 'better-sqlite3';
import { withScopedMetaDb } from './metaDbRuntime.mjs';
import { normName } from './util.mjs';
import { listWaitingOrders, addDays, windowFor } from './optionalOrders.mjs';
import * as BillFlow from './billFlow.mjs';
import * as Store from './dispatchShortageStore.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
}
const eq = (name, actual, expected) => check(name, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected });

const TODAY = '20261004';
const YESTERDAY = addDays(TODAY, -1);
const TOMORROW = addDays(TODAY, 1);
const EDGE = addDays(TODAY, -9); 
const OLD = addDays(TODAY, -10);

const bill = (id, key, date, party, mag, extra = {}) => ({ id, no: `S/${id}`, type: 'SALES 2026-27', cls: 'SALES', date, party, mag, externalKey: key, ...extra });
const wh = {
  name: 'Test Co',
  ledgersArr: [{ norm: normName('Party A'), salesmen: 'Ravi' }],
  vouchers: [
    bill(1, 'k1', TODAY, 'Party A', 1000),
    bill(2, 'k2', YESTERDAY, 'Party B', 500),
    bill(3, 'k3', EDGE, 'Party C', 300),
    bill(4, 'k4', OLD, 'Party D', 700),
    bill(5, 'k5', TODAY, 'Scheme Party', 0.04),
    { id: 6, no: 'R/1', type: 'Receipt', cls: 'RECEIPT', date: TODAY, party: 'Party A', mag: 900, externalKey: 'r1' },
    bill(7, null, TODAY, 'No Key Party', 400),
  ],
  items: [
    { voucherId: 1, name: 'Panel 8W', qty: -10, unit: 'pcs', mag: 800, amountGross: 944 },
    { voucherId: 1, name: 'Batten 20W', qty: -5, unit: 'pcs', mag: 47, amountGross: 56 },
    { voucherId: 2, name: 'Fan 1200', qty: -2, unit: 'nos', mag: 424, amountGross: 500 },
  ],
  optionalBills: [
    { id: 10, no: 'PLS/1', type: 'SALES PLS 2026-27', date: TOMORROW, party: 'Party A', amount: 2000, externalKey: 'o1', items: [{ name: 'Panel 8W', qty: 20, unit: 'pcs', amount: 1700 }] },
    { id: 11, no: 'PLS/2', type: 'SALES-PLS-2025-26', date: TODAY, party: 'Scheme Party', amount: 0.04, externalKey: 'o2', items: [] },
    { id: 12, no: 'OPT/3', type: 'SALES 2026-27', date: OLD, party: 'Party E', amount: 900, externalKey: 'o3', items: [] },
    { id: 13, no: 'OPT/4', type: 'SALES 2026-27', date: EDGE, party: 'Party F', amount: 600, externalKey: 'o4', items: [{ name: 'Fan 1200', qty: 1, unit: 'nos', amount: 250 }] },
  ],
};
const whs = [wh];

withScopedMetaDb(new Database(':memory:'), () => {
  console.log('\n--- the window is the last 10 days, today included ---');
  eq('window', windowFor(TODAY), { today: TODAY, from: EDGE });

  console.log('\n--- Tally Orders: optional bills of the window, and any dated ahead ---');
  const waiting = listWaitingOrders(whs, { asOf: TODAY });
  eq('waiting orders', waiting.rows.map((r) => r.key).sort(), ['o1', 'o4']);
  check('one dated ahead is flagged', waiting.rows.find((r) => r.key === 'o1')?.upcoming === true);
  check('a 0.04 scheme placeholder is not an order', !waiting.rows.some((r) => r.key === 'o2'));
  check('an optional bill older than 10 days drops off', !waiting.rows.some((r) => r.key === 'o3'));
  eq('picked days show the older optional bill, and only those days (T126)', listWaitingOrders(whs, { asOf: TODAY, days: { from: OLD, to: OLD } }).rows.map((r) => r.key), ['o3']);
  eq('one day picked, no end: that day only', listWaitingOrders(whs, { asOf: TODAY, days: { from: EDGE } }).rows.map((r) => r.key), ['o4']);
  eq('salesman comes from the party', waiting.rows.find((r) => r.key === 'o1')?.salesman, 'Ravi');
  eq('total', waiting.total, { count: 2, amount: 2600 });
  check('a 1-rupee placeholder is not an order either', !listWaitingOrders([{ ...wh, optionalBills: [{ ...wh.optionalBills[0], externalKey: 'o9', amount: 1 }] }], { asOf: TODAY }).rows.length);

  console.log('\n--- billed: regular sales bills of the window, with where each stands ---');
  let list = BillFlow.listBills(whs, { asOf: TODAY });
  eq('bills listed', list.rows.map((r) => r.key).sort(), ['k1', 'k2', 'k3']);
  const k1 = list.rows.find((r) => r.key === 'k1');
  eq("today's bill is to send", [k1.status, k1.assumed], ['to_send', false]);
  eq('with its lines for the dispatcher', k1.items.map((it) => [it.name, it.qty]), [['Panel 8W', 10], ['Batten 20W', 5]]);
  const k2 = list.rows.find((r) => r.key === 'k2');
  eq("yesterday's unmarked bill is still to send", [k2.status, k2.assumed], ['to_send', false]);
  const k3row = list.rows.find((r) => r.key === 'k3');
  eq('a bill older than 3 days, unmarked, counts as sent', [k3row.status, k3row.assumed], ['sent', true]);
  check('a sent bill does not carry its lines in the list', k3row.items === undefined);
  eq('counts', [list.counts.toSend, list.counts.notSent, list.counts.sent, list.counts.sentAssumed], [2, 0, 1, 1]);
  eq('to-send value', list.counts.toSendValue, 1500);

  console.log('\n--- the dispatcher marks a bill not sent ---');
  eq('a reason is required', BillFlow.markBill(whs, { key: 'k1', sent: false, author: 'Dispatch', asOf: TODAY }).ok, false);
  eq('"other" needs words', BillFlow.markBill(whs, { key: 'k1', sent: false, reasonCode: 'other', author: 'Dispatch', asOf: TODAY }).ok, false);
  const held = BillFlow.markBill(whs, { key: 'k1', sent: false, reasonCode: 'stock_pending', note: '4 panels short', author: 'Dispatch', asOf: TODAY });
  eq('marked not sent with the reason', [held.status, held.reason, held.markedBy], ['not_sent', 'Stock not ready: 4 panels short', 'Dispatch']);
  check("it is filed under the company's Tally name and Tally's voucher key", Store.getDispatch('Test Co', 'k1')?.status === 'Not Sent');
  list = BillFlow.listBills(whs, { asOf: addDays(TODAY, 3) });
  eq('and it stays not sent after its day, unlike an unmarked bill', list.rows.find((r) => r.key === 'k1')?.status, 'not_sent');
  check('a not-sent bill keeps its lines in the list', (list.rows.find((r) => r.key === 'k1')?.items || []).length === 2);

  console.log('\n--- then marks it sent, with the vehicle ---');
  const sent = BillFlow.markBill(whs, { key: 'k1', sent: true, vehicleNumber: 'uk06 ab 1234', transporterName: 'Raju', author: 'Dispatch', asOf: TODAY });
  eq('sent, not assumed', [sent.status, sent.assumed, sent.reason], ['sent', false, undefined]);
  eq('vehicle kept, upper-cased', [sent.vehicleNumber, sent.transporterName], ['UK06 AB 1234', 'Raju']);
  eq('the old reason is cleared', Store.getDispatch('Test Co', 'k1')?.issue_reason, '');

  console.log('\n--- an assumed-sent bill can still be marked as not gone ---');
  const late = BillFlow.markBill(whs, { key: 'k2', sent: false, reasonCode: 'party_wait', author: 'Dispatch', asOf: TODAY });
  eq('yesterday\'s bill now not sent', [late.status, late.reason], ['not_sent', 'Party asked to wait']);

  console.log('\n--- what cannot be marked ---');
  eq('an optional bill is not the dispatcher\'s yet', BillFlow.markBill(whs, { key: 'o1', sent: true, author: 'x' }).ok, false);
  eq('an unknown key', BillFlow.markBill(whs, { key: 'nope', sent: true, author: 'x' }).ok, false);
  eq('a receipt', BillFlow.markBill(whs, { key: 'r1', sent: true, author: 'x' }).ok, false);

  console.log('\n--- one bill or order with its lines ---');
  const order = BillFlow.billDetail(whs, { key: 'o1', asOf: TODAY });
  eq('an order opens as an order', [order.ok, order.kind, order.items.length, order.amount], [true, 'order', 1, 2000]);
  const detail = BillFlow.billDetail(whs, { key: 'k2', asOf: TODAY });
  eq('a bill opens with its lines and state', [detail.kind, detail.items.length, detail.status], ['bill', 1, 'not_sent']);
  eq('a missing key says so', BillFlow.billDetail(whs, { key: 'gone' }).ok, false);

  console.log('\n--- 21 Nov 2026 fixes ---');
  BillFlow.markBill(whs, { key: 'k4', sent: false, reasonCode: 'no_vehicle', author: 'Dispatch', asOf: TODAY });
  list = BillFlow.listBills(whs, { asOf: TODAY });
  eq('an old not-sent bill is still listed', list.rows.find((r) => r.key === 'k4')?.status, 'not_sent');
  check('an old unmarked bill still drops off', !BillFlow.listBills(whs, { asOf: addDays(TODAY, 30) }).rows.some((r) => r.key === 'k3'));
  check('a picked range finds the old bill', BillFlow.listBills(whs, { asOf: addDays(TODAY, 30), from: EDGE, to: EDGE }).rows.some((r) => r.key === 'k3'));
  check('a range ending after today stops at today', !BillFlow.listBills(whs, { asOf: TODAY, from: addDays(TODAY, 1), to: addDays(TODAY, 5) }).rows.some((r) => r.date > TODAY && r.status !== 'not_sent'));
  const sentNow = BillFlow.markBill(whs, { key: 'k2', sent: true, author: 'Dispatch', asOf: TODAY });
  eq('a held bill sent now is sent', sentNow.status, 'sent');
  const todayIst = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()).replace(/-/g, '');
  list = BillFlow.listBills(whs, { asOf: TODAY });
  check('a bill marked sent carries the India day it was sent', list.rows.some((r) => r.key === 'k2' && r.sentOn === todayIst));
  const onTheDay = BillFlow.withRows({ today: todayIst }, list.rows);
  check('sent today counts a bill dated earlier but sent today', onTheDay.counts.sentToday >= 1, onTheDay.counts);
  BillFlow.markBill(whs, { key: 'k3', sent: true, vehicleNumber: 'UK07 X 1', transporterName: 'Hill Road', lrNumber: 'LR-9', author: 'Dispatch', asOf: TODAY });
  BillFlow.markBill(whs, { key: 'k3', sent: true, author: 'Dispatch', asOf: TODAY });
  const k3 = Store.getDispatch('Test Co', 'k3');
  eq('vehicle, transporter and LR kept', [k3.vehicle_number, k3.transporter_name, k3.lr_number], ['UK07 X 1', 'Hill Road', 'LR-9']);
  const cut = BillFlow.withRows({ today: TODAY }, list.rows.filter((r) => r.key === 'k1'));
  eq('counts from the given rows only', [cut.counts.toSend + cut.counts.notSent + cut.counts.sent], [1]);

console.log('\n--- 23 Nov 2026: the last 3 days, nothing ahead, and Packed ---');
  const wh2 = { name: 'Three Day Co', ledgersArr: [], items: [], optionalBills: [], vouchers: [
    bill(31, 'd0', TODAY, 'P0', 100), bill(32, 'd2', addDays(TODAY, -2), 'P2', 100),
    bill(33, 'd3', addDays(TODAY, -3), 'P3', 100), bill(34, 'ahead', TOMORROW, 'PA', 100),
  ] };
  const three = BillFlow.listBills([wh2], { asOf: TODAY });
  eq('to send = today and the 2 days before', three.rows.filter((r) => r.status === 'to_send').map((r) => r.key).sort(), ['d0', 'd2']);
  eq('3 days back counts as sent', [three.rows.find((r) => r.key === 'd3')?.status, three.rows.find((r) => r.key === 'd3')?.assumed], ['sent', true]);
  check('a bill dated ahead is not listed', !three.rows.some((r) => r.key === 'ahead'));
  eq('the list says where to send starts', [three.sendFrom, three.sendDays], [addDays(TODAY, -2), 3]);
  const pk = BillFlow.markBill([wh2], { key: 'd0', packed: true, author: 'Dispatch', asOf: TODAY });
  eq('marked packed, still to send', [pk.ok, pk.status, pk.packed], [true, 'to_send', true]);
  eq('packed count', BillFlow.listBills([wh2], { asOf: TODAY }).counts.packed, 1);
  const pkSent = BillFlow.markBill([wh2], { key: 'd0', sent: true, vehicleNumber: 'uk07 z 9', author: 'Dispatch', asOf: TODAY });
  eq('then sent: not packed any more', [pkSent.status, pkSent.packed, pkSent.vehicleNumber], ['sent', false, 'UK07 Z 9']);
  eq('a sent bill cannot go back to packed', BillFlow.markBill([wh2], { key: 'd0', packed: true, author: 'Dispatch', asOf: TODAY }).ok, false);
  check('a packed bill left alone counts as sent after 3 days', (() => { BillFlow.markBill([wh2], { key: 'd2', packed: true, author: 'Dispatch', asOf: TODAY }); const r = BillFlow.listBills([wh2], { asOf: addDays(TODAY, 1) }).rows.find((x) => x.key === 'd2'); return r?.status === 'sent' && r.assumed; })());

  console.log('\n--- search and status filter ---');
  console.log('\n--- no company starts on a date fixed in the code ---');
  const days = ['20261214', '20261215', '20261216', '20261217'];
  const co = (name) => ({ name, ledgersArr: [], items: [], optionalBills: [], vouchers: days.map((d, i) => bill(i + 1, `${name}:${d}`, d, 'Shop', 100)) });
  for (const name of ['Beta Pipes - 17', 'Alpha Electricals From 15-Sep']) {
    eq(`${name}: every bill of the picked days`, BillFlow.listBills([co(name)], { asOf: '20261217', from: '20261214' }).rows.map((r) => r.date).sort(), days);
  }

  eq('search by party', BillFlow.listBills(whs, { asOf: TODAY, search: 'party c' }).rows.map((r) => r.key), ['k3']);
  eq('status filter', BillFlow.listBills(whs, { asOf: TODAY, status: 'not_sent' }).rows.map((r) => r.key), ['k4']);
});

console.log(`\nbillFlow: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const name of fails) console.log('  FAILED:', name); process.exit(1); }
