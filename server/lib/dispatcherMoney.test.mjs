import { hidesMoneyOn, withoutFigures, withoutMoney } from './dispatcherMoney.mjs';
import { holdMessage } from './orderHolds.mjs';

let pass = 0; const fails = [];
const eq = (name, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, JSON.stringify({ a, b })); } };
const D = { role: 'Dispatcher' };

eq('his dispatch, shortage and waiting-order answers', ['/dispatch/bills', '/shortages', '/shortages/overview', '/sales-orders', '/orders/12', '/advertisement/for-retailer'].map((p) => hidesMoneyOn(D, p)), [true, true, true, true, true, true]);
eq('not other paths, and purchase bills keep their own rule', ['/dispatch/purchase-bills', '/dispatch/purchase-bills/save', '/stock', '/ordersx', '/sales-orders-x'].map((p) => hidesMoneyOn(D, p)), [false, false, false, false, false]);
eq('nobody else is touched', ['Admin', 'Accountant', 'Salesman'].map((role) => hidesMoneyOn({ role }, '/dispatch/bills')), [false, false, false]);

eq('a bill: amount gone, quantities and freight stay',
  withoutMoney({ rows: [{ no: 'NOV/1', amount: 14170, itemCount: 3, qty: 12, freightAmount: 250, freight_amount: 250, freightRate: 50, items: [{ name: 'Fan', qty: 2, unit: 'pc', amount: 900, rate: 450 }] }], counts: { toSend: 4, toSendValue: 5 } }),
  { rows: [{ no: 'NOV/1', amount: null, itemCount: 3, qty: 12, freightAmount: 250, freight_amount: 250, freightRate: 50, items: [{ name: 'Fan', qty: 2, unit: 'pc', amount: null, rate: null }] }], counts: { toSend: 4, toSendValue: null } });
eq('orders waiting in Tally: the count stays, the rupees go', withoutMoney({ total: { count: 31, amount: 1417000 } }), { total: { count: 31, amount: null } });
eq('status counts are not money', withoutMoney({ statusSplit: [{ label: 'Packed', value: 7 }], cards: { packed: 7, lostRevenue: 100, shortagePendingValue: 5 } }), { statusSplit: [{ label: 'Packed', value: 7 }], cards: { packed: 7, lostRevenue: null, shortagePendingValue: null } });
eq('a payment hold says why, not how much', withoutMoney({ paymentHold: { onHold: true, reason: 'cheque awaited', amount: 900 } }), { paymentHold: { onHold: true, reason: 'cheque awaited', amount: null } });
eq('nor the rupees typed in the reason', withoutMoney({ paymentHold: { onHold: true, reason: '₹1,99,994 due since June', amount: 900 } }).paymentHold.reason, 'due since June');
eq('reason words stay as they are', ['3 bills over 60 days', 'cheque 004512 bounced', 'Rs. 2 lakh pending', '₹34.89 L due', '(₹500) due'].map(withoutFigures), ['3 bills over 60 days', 'cheque 004512 bounced', 'pending', 'due', 'due']);
const hold = { kind: 'shop', reason: 'Payment due', amount: 199994 };
eq('a blocked step tells the dispatcher it is on hold, with no figure', holdMessage(hold, 'pack or send it', 'Dispatcher'), 'This shop is on payment hold: Payment due. Do not pack or send it until the office releases the hold.');
eq('the office still reads the figure', /owed ₹1,99,994 when it was held/.test(holdMessage(hold, 'pack or send it', 'Accountant')), true);
eq('quantities of a line', withoutMoney({ orderedQty: 5, shortageQty: 2, shortageValue: 90, total_qty: 5, pendingQty: 3 }), { orderedQty: 5, shortageQty: 2, shortageValue: null, total_qty: 5, pendingQty: 3 });
for (const note of ['Rs 5,000 less, balance 20,000 cash with Sohan', 'balance 20000', 'RATE 46.5 NET', 'cash with sohan']) {
  eq(`a Tally note never reaches him: ${note}`, withoutMoney({ rows: [{ no: 'DEC/1', narration: note, items: [{ qty: 2, Narration: note }] }], order: { tallyNarration: note } }), { rows: [{ no: 'DEC/1', narration: '', items: [{ qty: 2, Narration: '' }] }], order: { tallyNarration: '' } });
}
eq('null, text and lists pass through', withoutMoney([null, 'x', 3, { amount: null, value: 'abc' }]), [null, 'x', 3, { amount: null, value: 'abc' }]);

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
