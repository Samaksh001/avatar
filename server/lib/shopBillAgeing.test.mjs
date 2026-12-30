import assert from 'node:assert/strict';
import { openBills, ageBills, dueDateOf, monthlySummary, slabOf } from './shopBillAgeing.mjs';
import { productSales } from './productSales.mjs';
let n = 0; const check = (name, fn) => { fn(); n++; console.log('ok', name); };
const ref = (bill, date, owed, old = false, period = '30 Days') => ({ bill, date, amount: -owed, type: 'New Ref', period, old });
const paid = (bill, date, amount, old = false) => ({ bill, date, amount, type: 'Agst Ref', period: '', old });

const rows = [
  ref('AUG/2406', '20260820', 70524, true), paid('AUG/2406', '20260901', 100, true), ref('AUG/2458', '20260822', 20010, true), ref('SEP/2644', '20260904', 3527, true),
  ref('AUG/2255', '20260811', 35548, true), paid('AUG/2255', '20261209', 35548), paid('AUG/2406', '20261217', 9178),
  ref('SEP/112', '20260922', 9532), ref('SEP/235', '20260929', 49956), ref('OCT/516', '20261015', 14858), ref('OCT/633', '20261021', 16350), ref('OCT/710', '20261023', 16569), ref('OCT/760', '20261026', 48610),
  ref('NOV/904', '20261101', 34598), ref('NOV/928', '20261102', 11075), ref('NOV/1022', '20261105', 5472), ref('NOV/1247', '20261125', 20254), ref('NOV/431', '20261125', 3581), ref('NOV/1316', '20261128', 34967),
  ref('DEC/1376', '20261203', 23295), ref('DEC/1494', '20261212', 33245), ref('DEC/1518', '20261214', 8975), ref('BEL/757', '20261217', 3188), ref('DEC/1602', '20261219', 15392), ref('DEC/686', '20261219', 10636),
];
check('the photo: bills, days overdue, ageing and on account', () => {
  const { open, unknown } = openBills(rows); const a = ageBills(open, '20261219', 448085.39);
  assert.equal(unknown, 0); assert.equal(a.bills.length, 21);
  assert.deepEqual([a.bills[0].opening, a.bills[0].pending, a.bills[0].dueDate, a.bills[0].overdueDays], [70424, 61246, '20260919', 91]);
  assert.deepEqual([a.openingTotal, a.pendingTotal, a.onAccount, a.total], [454514, 445336, 2749.39, 448085.39]);
  assert.deepEqual(a.byBill, { notDue: 0, d0: 153533, d30: 132674, d60: 74346, d90: 84783 });
  assert.deepEqual(a.byDue, { notDue: 153533, d0: 132674, d30: 74346, d60: 23537, d90: 61246 });
  assert.equal(a.bills.find((b) => b.bill === 'NOV/1247').overdueDays, 0);
});
check('columns change on day 30, 60 and 90', () => assert.deepEqual([29, 30, 59, 60, 89, 90].map(slabOf), ['d0', 'd30', 'd30', 'd60', 'd60', 'd90']));
check('credit period: days, none, a date, months', () => assert.deepEqual([dueDateOf('20261130', '30 Days'), dueDateOf('20261130', ''), dueDateOf('20261130', '4-Jan-27'), dueDateOf('20260131', '1 Months')], ['20261230', '20261130', '20270104', '20260228']));
check('a bill in neither book is counted, not guessed', () => { const { open, unknown } = openBills([paid('OLD/1', '20261001', 500)]); assert.equal(open.length, 0); assert.equal(unknown, 1); });
check('a name used again after it was paid is a new bill', () => { const { open } = openBills([ref('A/1', '20260401', 100), paid('A/1', '20260501', 100), ref('A/1', '20260601', 70)]); assert.deepEqual([open[0].date, open[0].opening, open[0].pending], ['20260601', 70, 70]); });
check('months: opening carried, later months blank', () => {
  const m = monthlySummary({ opening: -1000, lines: [{ date: '20260320', debit: 50, credit: 0 }, { date: '20260905', debit: 200, credit: 0 }, { date: '20260910', debit: 0, credit: 300 }] }, '20261221');
  assert.deepEqual([m.year, m.opening, m.debit, m.credit, m.closing], ['2026-27', 1050, 200, 300, 950]);
  assert.equal(m.rows.length, 12); assert.equal(m.rows[4].closing, 1050); assert.equal(m.rows[5].closing, 950); assert.equal(m.rows[9].closing, null);
});
check('product: every split adds to the total; returns, scope, own firm, dates', () => {
  const it = (name, party, date, qty, mag, id, cls = 'SALES') => ({ name, party, date, qty, mag, voucherId: id, cls, unit: 'pcs' });
  const wh = { name: 'S', ledgers: new Map([['a', { town: 'Jaipur' }], ['b', { town: '' }]]), ledgerGroupOf: (p) => ({ salesmen: p === 'A' ? 'X' : 'Y' }),
    items: [it('Fan', 'A', '20261001', 10, 1000, 1), it('FAN', 'B', '20261101', 5, 500, 2), it('Fan', 'A', '20261102', 2, 200, 3, 'CREDIT_NOTE'), it('Fan', 'BETA', '20261102', 50, 5000, 4), it('Bulb', 'A', '20261102', 1, 9, 5), it('Fan', 'A', '20250101', 1, 100, 6)] };
  const ask = (o) => productSales([wh], { item: 'fan', range: { from: '20260401', to: '20261231' }, isOwnFirm: (p) => p === 'BETA', townsFor: () => (l) => l.town, ...o });
  const p = ask(); assert.deepEqual(p.total, { qty: 13, value: 1300, bills: 2, shops: 2 });
  for (const k of ['months', 'shops', 'towns', 'salesmen', 'bills']) assert.equal(p[k].reduce((a, r) => a + r.value, 0), 1300, k);
  assert.deepEqual(p.towns.map((t) => t.name), ['Jaipur', 'Town not known']); assert.equal(p.lastSold, '20261101');
  assert.equal(ask({ keep: (x) => x.party === 'B' }).total.value, 500);
});
check('what was received against a bill: opening less received = pending', () => {
  const { open } = openBills(rows);
  for (const b of open) assert.ok(Math.abs(b.opening - b.parts.reduce((a, p) => a + p.amount, 0) - b.pending) < 0.005, b.bill);
  assert.deepEqual(open.find((b) => b.bill === 'AUG/2406').parts.map((p) => [p.date, p.amount]), [['20261217', 9178]]);
});
check('product opened down to one party, city or salesman', () => {
  const it = (party, id) => ({ name: 'Fan', party, date: '20261001', qty: 1, mag: 100, voucherId: id, cls: 'SALES', unit: 'pcs' });
  const wh = { name: 'S', ledgers: new Map([['a', { town: 'Jaipur' }], ['b', { town: 'Agra' }], ['c', { town: 'Agra' }]]), ledgerGroupOf: (p) => ({ salesmen: p === 'A' ? 'X' : 'Y' }), items: [it('A', 1), it('B', 2), it('C', 3)] };
  const ask = (only) => productSales([wh], { item: 'Fan', townsFor: () => (l) => l.town, only }).total.value;
  assert.deepEqual([ask({}), ask({ shop: 'b' }), ask({ town: 'agra' }), ask({ salesman: 'X' }), ask({ town: 'Agra', shop: 'A' })], [300, 100, 200, 100, 0]);
});
const two = [ref('DEV-94', '20260411', 970, true), ref('MAG-879', '20260729', 455800, true), paid('MAG-879', '20260817', 400000, true), ref('MAG-896', '20260731', 74200, true), ref('LOT-7', '20260905', 16078, true), paid('LOT-7', '20260925', 15900), paid('Advance', '20261012', -400000), ref('NEW-1', '20261201', 500)];
check('an old bill paid after our copy of the old book was taken is not open', () => {
  const r = openBills(two, { closing: 147048, opening: -378000 });
  assert.deepEqual(r.open.map((b) => [b.bill, b.pending]), [['LOT-7', 178], ['NEW-1', 500]]); assert.deepEqual(r.paidBefore, { bills: 3, amount: 130970 });
});
check('a copy that agrees with the opening balance changes nothing', () => assert.equal(openBills(two, { closing: 147048, opening: 147048 }).open.length, 5));
check('no opening balance to compare with changes nothing', () => assert.equal(openBills(two).open.length, 5));
check('one set of bills fits the missing money: those, else oldest first and a part-covered bill is not listed', () => {
  const old = [ref('A', '20260401', 100, true), ref('B', '20260501', 250, true), ref('C', '20260601', 400, true)];
  assert.deepEqual(openBills(old, { closing: 750, opening: 500 }).open.map((b) => b.bill), ['A', 'C']);
  assert.deepEqual(openBills(old, { closing: 750, opening: 550 }).open.map((b) => b.bill), ['C']);
  assert.deepEqual(openBills(old, { closing: 750, opening: 900 }).open.length, 3);
});
console.log(`${n} checks passed`);
