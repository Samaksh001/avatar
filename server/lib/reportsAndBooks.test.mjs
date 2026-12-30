// Reports, accounts and exports: the rules that decide money. No data folder and no network needed.
import assert from 'node:assert/strict';
import { classifyType, tallyTypeClass, previousPeriod } from './util.mjs';
import { csvCell } from './csvCell.mjs';
import { csvEscape } from './formulaImportCore.mjs';
import { withoutGoodsLedger } from './taxInvoicePdf.mjs';
import { purchaseFacts, expenseFacts } from './purchaseValue.mjs';
import { groupedReport } from './reports.mjs';
import { profitAndLossAll } from './accountsBooks.mjs';
import { promiseProblem } from './promiseRules.mjs';
import { fileHeader } from './fileHeader.mjs';

let pass = 0;
const test = (name, fn) => { fn(); pass++; console.log('  PASS', name); };

test('Tally\'s own type decides the class, whatever the voucher type is called', () => {
  assert.equal(tallyTypeClass('Credit Note'), 'CREDIT_NOTE');
  assert.equal(classifyType('Shop returns', 'Credit Note'), 'CREDIT_NOTE');
  assert.equal(classifyType('Purchase-2026-27', 'Purchase'), 'PURCHASE');
  assert.equal(classifyType('Sales Order', 'Sales Order'), 'SALES_ORDER');
});

test('A running month is compared with the same days of the month before', () => {
  const p = previousPeriod({ from: '20261201', to: '20261231' }, '20261229');
  assert.equal(p.from, '20261101'); assert.equal(p.to, '20261129');
});
test('A finished month is compared with the whole month before', () => {
  const p = previousPeriod({ from: '20261101', to: '20261130' }, '20261229');
  assert.equal(p.from, '20261001'); assert.equal(p.to, '20261031');
});
test('No earlier period for all dates or reversed dates', () => {
  assert.equal(previousPeriod({ from: '00000000', to: '99999999' }, '20261229'), null);
  assert.equal(previousPeriod({ from: '20261231', to: '20261201' }, '20261229'), null);
});

test('A CSV cell can never start a formula, and numbers stay numbers', () => {
  for (const esc of [csvCell, csvEscape]) {
    for (const bad of ['=1+1', '+cmd', '@SUM(A1)', '-2+3', '\t=1']) assert.match(String(esc(bad)), /^"?'/, bad);
    assert.equal(String(esc(-125.5)), '-125.5');
    assert.equal(String(esc('Lamp, 9W "warm"')), '"Lamp, 9W ""warm"""');
  }
});

test('The goods ledger is not printed a second time on a bill', () => {
  const items = [{ amount: 1000 }];
  const charges = [{ name: 'Sales GST 18%', amount: 1000 }, { name: 'CGST', amount: 90 }, { name: 'SGST', amount: 90 }];
  assert.deepEqual(withoutGoodsLedger(charges, items, 1180).map((c) => c.name), ['CGST', 'SGST']);
});
test('Freight stays on the bill', () => {
  const charges = [{ name: 'Freight', amount: 50 }, { name: 'CGST', amount: 90 }, { name: 'SGST', amount: 90 }];
  assert.equal(withoutGoodsLedger(charges, [{ amount: 1000 }], 1230).length, 3);
});

// One made-up firm: a purchase bill of 1,000 + 180 GST, freight of 50, and 500 paid to the supplier.
const ledgers = [{ name: 'Purchase GST', group: 'Purchase Accounts' }, { name: 'Input GST', group: 'Duties & Taxes' }, { name: 'Maker One', group: 'Sundry Creditors' }, { name: 'Freight', group: 'Indirect Expenses' }, { name: 'Bank', group: 'Bank Accounts' }];
const vouchers = [
  { id: 1, no: 'P1', type: 'Purchase', cls: 'PURCHASE', date: '20261001', party: 'Maker One', mag: 1180, firm: 'One Traders' },
  { id: 2, no: 'E1', type: 'Payment', cls: 'PAYMENT', date: '20261002', party: 'Freight', mag: 50, firm: 'One Traders' },
  { id: 3, no: 'E2', type: 'Payment', cls: 'PAYMENT', date: '20261003', party: 'Maker One', mag: 500, firm: 'One Traders' },
];
const entry = (voucherId, ledger, amount) => ({ voucherId, ledger, amount, postsToLedger: true });
const wh = {
  name: 'One Traders', ledgers, ledgerByName: new Map(ledgers.map((l) => [l.name.toLowerCase(), l])), groupParent: new Map(), groupByName: new Map(),
  vouchers, voucherById: new Map(vouchers.map((v) => [v.id, v])),
  items: [{ voucherId: 1, cls: 'PURCHASE', name: 'Lamp', mag: 590 }, { voucherId: 1, cls: 'PURCHASE', name: 'Fan', mag: 590 }],
  ledgerEntries: [entry(1, 'Purchase GST', -1000), entry(1, 'Input GST', -180), entry(1, 'Maker One', 1180), entry(2, 'Freight', -50), entry(2, 'Bank', 50), entry(3, 'Maker One', -500), entry(3, 'Bank', 500)],
};
const sum = (list) => list.reduce((n, x) => n + x.mag, 0);
test('Purchases are counted before GST, and items add up to the bill', () => {
  assert.equal(sum(purchaseFacts(wh).vouchers), 1000);
  assert.equal(sum(purchaseFacts(wh).items), 1000);
});
test('Paying a supplier is not an expense', () => {
  assert.deepEqual(expenseFacts(wh).vouchers.map((v) => [v.party, v.mag]), [['Freight', 50]]);
});

test('A Stock Journal is not a sales return, whatever it is called', () => {
  assert.equal(classifyType('Replacement', 'Stock Journal'), 'OTHER');
  assert.equal(classifyType('Credit Note', 'Credit Note'), 'CREDIT_NOTE');
});
test('Picked dates that end later are cut at today, then go back the same number of days', () => {
  assert.deepEqual(previousPeriod({ from: '20261010', to: '20270331' }, '20261229'), { from: '20260721', to: '20261009' });
  assert.deepEqual(previousPeriod({ from: '20261210', to: '20261231' }, '20261229'), { from: '20261120', to: '20261209' });
});
test('One bill with two items is one bill in the total', () => {
  const r = groupedReport([wh], { classes: ['PURCHASE'], groupBy: 'stockItem', range: null, facts: (w) => purchaseFacts(w), compareWith: 'none' });
  assert.equal(r.rows.length, 2);
  assert.deepEqual(r.rows.map((x) => x.voucherCount), [1, 1]);
  assert.equal(r.total.voucherCount, 1);
});
test('Profit with stock is never added to profit without stock', () => {
  const book = (name, extra) => ({ ...wh, key: name, name, stockSummary: [{ openingVal: 100, closingVal: 400 }], ...extra });
  const both = profitAndLossAll([book('A'), book('B')]);
  assert.equal(both.total.stockMixed, false);
  assert.equal(both.total.net, Math.round(both.companies.reduce((a, c) => a + c.net, 0) * 100) / 100);
  const mixed = profitAndLossAll([book('A'), book('B', { stockSummary: [] })]);
  assert.equal(mixed.total.stockMixed, true);
  assert.equal(mixed.total.net, null);
});
test('A promise from a shop that owes nothing is asked about in plain words', () => {
  const p = promiseProblem({ promiseDate: '20261230', promiseAmount: 5000, balance: 0 }, { today: '20261229' });
  assert.equal(p.needsConfirm, true);
  assert.match(p.error, /^This shop owes nothing now\./);
});
test('A Hindi file name reaches the browser whole', () => {
  assert.equal(fileHeader('Bill 12.pdf'), 'attachment; filename="Bill 12.pdf"');
  const h = fileHeader('क्रिस्टल & Sons - S-3.pdf', 'inline');
  assert.match(h, /^inline; filename="[\x20-\x7e]+"; filename\*=UTF-8''/);
  assert.equal(decodeURIComponent(h.split("UTF-8''")[1]), 'क्रिस्टल & Sons - S-3.pdf');
  assert.ok(!/[\r\n]/.test(fileHeader('a\r\nSet-Cookie: x')));
});

console.log(`\n${pass} passed`);
