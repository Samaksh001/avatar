import { bookPL, figures, plGroupOf } from './tallyPL.mjs';
import { GroupHierarchy } from '../hierarchy.mjs';

let pass = 0; const fails = [];
const eq = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (ok) pass++; else fails.push(name); console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` got ${JSON.stringify(got)} want ${JSON.stringify(want)}`}`); };

eq('nested group finds its Tally top group', plGroupOf('Indirect Expenses / Salary / Staff'), 'indirect expenses');
eq('sales group', plGroupOf('Sales Accounts'), 'sales accounts');
eq('balance-sheet group is not P&L', plGroupOf('Current Assets / Sundry Debtors'), null);

const groups = { Sales: 'Sales Accounts', Purchase: 'Purchase Accounts', Freight: 'Direct Expenses', Salary: 'Indirect Expenses / Staff', Discount: 'Indirect Incomes', Bank: 'Bank Accounts' };
const wh = {
  vouchers: [{ id: 1, party: 'Shop A' }, { id: 2, party: 'Alpha Electricals' }, { id: 3, party: 'Supplier' }, { id: 4, party: '' }],
  ledgerEntries: [
    { voucherId: 1, ledger: 'Sales', amount: 1000 }, { voucherId: 2, ledger: 'Sales', amount: 200 },
    { voucherId: 3, ledger: 'Purchase', amount: -800 }, { voucherId: 3, ledger: 'Freight', amount: -20 },
    { voucherId: 4, ledger: 'Salary', amount: -90 }, { voucherId: 4, ledger: 'Discount', amount: 10 }, { voucherId: 4, ledger: 'Bank', amount: 80 },
    { voucherId: 4, ledger: 'Salary', amount: -5, postsToLedger: false },
  ],
  ledgerGroupOf: (l) => ({ path: groups[l] }),
  stockSummary: [{ openingVal: 500, closingVal: 600 }, { openingVal: 100, closingVal: 50 }],
};
const p = figures(bookPL(wh, (party) => /alpha/i.test(party || '')));
eq('P&L the Tally way', [p.sales, p.purchases, p.directExpenses, p.openingStock, p.closingStock, p.costOfGoods, p.gross, p.net], [1200, 800, 20, 600, 650, 770, 430, 350]);
eq('margins on sales', [p.grossPct, p.netPct, p.expensePct], [35.83, 29.17, 7.5]);
eq('sales to the other firm shown apart', p.interFirmSales, 200);

{
  const hier = new GroupHierarchy([
    { name: 'Sales Accounts', parent: 'Primary' }, { name: 'Purchase Accounts', parent: 'Primary' },
    { name: 'Interstate Purchase', parent: 'Purchase Accounts' }, { name: 'Current Assets', parent: 'Primary' },
    { name: 'Sundry Debtors', parent: 'Current Assets' },
  ], { skipPrimaries: true });
  const direct = { Sales: 'Sales Accounts', 'Other State @ 18%': 'Inter State Purchase', 'Odd Ledger': 'Gone Group', 'Shop A': 'Sundry Debtors' };
  const wh2 = {
    vouchers: [{ id: 1, party: 'Shop A' }, { id: 2, party: 'Supplier' }],
    ledgerEntries: [
      { voucherId: 1, ledger: 'Sales', amount: 1000 }, { voucherId: 1, ledger: 'Shop A', amount: -1000 },
      { voucherId: 2, ledger: 'Other State @ 18%', amount: -700 }, { voucherId: 2, ledger: 'Odd Ledger', amount: -50 },
    ],
    ledgerHier: hier,
    ledgerGroupOf: (l) => ({ direct: direct[l], path: hier.resolve(direct[l]).path }),
    stockSummary: [{ openingVal: 100, closingVal: 100 }],
  };
  const q = figures(bookPL(wh2));
  eq('renamed group spelling still counts as purchases', q.purchases, 700);
  eq('gross margin with it', [q.gross, q.grossPct], [300, 30]);
  eq('a ledger with no known group is named, not dropped quietly', q.unplaced, { ledgers: 1, amount: 50, names: ['Odd Ledger'] });
  eq('group chain ignores spaces in a renamed group', hier.chain('Inter State Purchase'), ['Interstate Purchase', 'Purchase Accounts']);
  eq('an unknown group stays unknown', hier.chain('Gone Group'), ['Gone Group']);
  const two = new GroupHierarchy([{ name: 'Inter State', parent: 'Primary' }, { name: 'Interstate', parent: 'Primary' }]);
  eq('two groups that differ only by spaces: no guessing', two.keyOf('inter  state'), 'inter state');
  eq('...and the one with no exact match is not guessed', two.keyOf('INTER-STATE'), 'inter-state');
}

console.log(`\ntallyPL: ${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
