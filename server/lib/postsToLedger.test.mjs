import { postsToLedger, NON_ACCOUNTING_CLASSES, classifyType } from './util.mjs';
import { ledgerStatement } from './reports.mjs';

let pass = 0; const fails = [];
function check(name, cond) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name); } }

console.log('\nOrder / inventory vouchers must NOT post to a ledger balance');
for (const cls of ['SALES_ORDER', 'PURCHASE_ORDER', 'DELIVERY_NOTE', 'RECEIPT_NOTE']) {
  check(`${cls} does not post`, postsToLedger({ cls }) === false);
}

console.log('\nReal accounting vouchers MUST post');
for (const cls of ['SALES', 'PURCHASE', 'RECEIPT', 'PAYMENT', 'CONTRA', 'JOURNAL', 'CREDIT_NOTE', 'DEBIT_NOTE', 'OTHER']) {
  check(`${cls} posts`, postsToLedger({ cls }) === true);
}

console.log('\nOptional and cancelled vouchers never post, whatever their class');
check('optional SALES does not post', postsToLedger({ cls: 'SALES', isOptional: true }) === false);
check('cancelled SALES does not post', postsToLedger({ cls: 'SALES', isCancelled: true }) === false);
check('optional RECEIPT does not post', postsToLedger({ cls: 'RECEIPT', isOptional: true }) === false);
check('a plain SALES still posts', postsToLedger({ cls: 'SALES', isOptional: false, isCancelled: false }) === true);

console.log('\nThe real voucher-type names from the two live companies classify correctly');
const nonAccounting = ['Sales Order', 'Sales Order 2026-27', 'Sales Order (Closed)', 'Delivery Challan'];
for (const t of nonAccounting) {
  const cls = classifyType(t, '');
  check(`"${t}" -> ${cls} -> excluded`, postsToLedger({ cls }) === false);
}
const accounting = ['SALES 2026-27', 'SALES 2026-27(S)', 'SALES BAJAJ 2026-27', 'Receipt', 'Payment',
  'Journal', 'Contra', 'Purchase-2026-27', 'DIS/ REPLACEMENT', 'Debit Note', 'CHEQUE BOUNSE'];
for (const t of accounting) {
  const cls = classifyType(t, '');
  check(`"${t}" -> ${cls} -> included`, postsToLedger({ cls }) === true);
}

console.log('\nGuards on the exclusion set');
check('exactly the 4 intended non-accounting classes', NON_ACCOUNTING_CLASSES.size === 4);
check('SALES is not in the exclusion set', !NON_ACCOUNTING_CLASSES.has('SALES'));
check('RECEIPT is not in the exclusion set', !NON_ACCOUNTING_CLASSES.has('RECEIPT'));
check('unknown/missing class still posts (fail open, never hide real money)', postsToLedger({}) === true);

console.log('\nIncome/expense ledgers do not carry a stored opening (real Alpha Testing figures, 23 Sep 2026)');
{
  const wh = (isRevenue, opening) => ({
    name: 'Alpha Electricals Testing',
    ledgerByName: new Map([['freight(mohan)', { opening, isRevenue }]]),
    items: [],
    ledgerEntries: [{ ledger: 'Freight(Mohan)', postsToLedger: true, date: '20260530', amount: -100, voucherId: 20064 }],
    voucherById: new Map([[20064, { no: '1168', type: 'Payment' }]]),
  });
  const expense = ledgerStatement([wh(true, 17190)], { ledger: 'Freight(Mohan)', range: null });
  check('an expense ledger closes at Tally\'s -100, not 17,090', expense.opening === 0 && expense.closing === -100);
  const party = ledgerStatement([wh(false, 17190)], { ledger: 'Freight(Mohan)', range: null });
  check('any other ledger still carries its opening', party.opening === 17190 && party.closing === 17090);
  const later = ledgerStatement([wh(true, 17190)], { ledger: 'Freight(Mohan)', range: { from: '20260601', to: '20260630' } });
  check('an expense ledger\'s earlier entries still roll into a later range\'s opening', later.opening === -100 && later.closing === -100);
}

console.log(`\npostsToLedger: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.log('  FAILED:', f); process.exit(1); }
