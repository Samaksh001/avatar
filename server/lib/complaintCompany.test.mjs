import { tagCompany, ofShop } from './complaintCompany.mjs';

let pass = 0; const fails = [];
const check = (name, cond, detail) => { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, JSON.stringify(detail)); } };

const book = (name, shops) => ({ name, ledgers: new Map(shops.map((s) => [s.toLowerCase(), { name: s, isCustomer: !/SUPPLIER/.test(s) }])) });
const alpha = book('Alpha Electricals Testing', ['ONLY ALPHA SHOP', 'BOTH SHOP', 'A SUPPLIER']);
const bettara = book('Beta Pipes Testing', ['ONLY BETTARA SHOP', 'BOTH SHOP']);
const books = [alpha, bettara];
const of = (row, b = books) => tagCompany([{ id: 1, ...row }], b)[0].company_family;

const S = of({ retailer_ledger_name: 'ONLY ALPHA SHOP' }), K = of({ retailer_ledger_name: 'ONLY BETTARA SHOP' });
check('the only company that has the shop', !!S && !!K && S !== K, { S, K });
check('the shop decides, even when the claim was typed under the other company', of({ retailer_ledger_name: 'ONLY BETTARA SHOP', company: 'Alpha Electricals Testing' }) === K);
check('both companies have the shop: the one it was typed under', of({ retailer_ledger_name: 'BOTH SHOP', company: 'Beta Pipes' }) === K);
check('both have it and nothing was kept: not known, never a guess', of({ retailer_ledger_name: 'BOTH SHOP' }) === '');
check('a walk-in customer: the company it was typed under', of({ customer_name: 'Ramesh', company: 'Alpha Electricals' }) === S);
check('a walk-in customer with nothing kept: not known', of({ customer_name: 'Ramesh' }) === '');
check('a supplier of the same name is not a shop', of({ retailer_ledger_name: 'A SUPPLIER' }) === '');
check('the customer name is used when there is no ledger', of({ customer_name: 'Only Alpha Shop' }) === S);
check('books still loading: the kept company, no crash', of({ retailer_ledger_name: 'ONLY ALPHA SHOP', company: 'Beta Pipes' }, null) === K && of({ retailer_ledger_name: 'ONLY ALPHA SHOP' }, null) === '');
check('the row itself is not edited, and a failed read passes through', (() => { const row = { id: 2, retailer_ledger_name: 'ONLY ALPHA SHOP' }; tagCompany([row], books); return !('company_family' in row) && tagCompany(undefined, books) === undefined; })());

const ALPHA = 'Alpha Electricals Testing', BETTARA = 'Beta Pipes Testing';
const all = [
  { id: 1, retailer_ledger_name: 'BOTH SHOP', company: ALPHA }, { id: 2, retailer_ledger_name: 'Both  Shop', company: BETTARA }, { id: 3, retailer_ledger_name: 'BOTH SHOP' },
  { id: 4, retailer_ledger_name: 'ONLY ALPHA SHOP' }, { id: 5, retailer_ledger_name: 'ONLY ALPHA SHOP', company: BETTARA }, { id: 6, retailer_ledger_name: 'ONLY BETTARA SHOP', company: BETTARA },
];
const ids = (firm, ledger, b = books) => ofShop(all, { firm, ledger }, b).map((r) => r.id).join();
check('a name in both companies: each shop gets only its own company', ids(ALPHA, 'BOTH SHOP') === '1' && ids(BETTARA, 'BOTH SHOP') === '2', [ids(ALPHA, 'BOTH SHOP'), ids(BETTARA, 'BOTH SHOP')]);
check('an old row with no company keeps working when one company has the name', ids(ALPHA, 'ONLY ALPHA SHOP') === '4,5', ids(ALPHA, 'ONLY ALPHA SHOP'));
check('the same name asked from the other company gets nothing', ids(BETTARA, 'ONLY ALPHA SHOP') === '' && ids(ALPHA, 'ONLY BETTARA SHOP') === '');
check('books still loading: only rows that kept their company', ids(ALPHA, 'BOTH SHOP', null) === '1' && ids(ALPHA, 'ONLY ALPHA SHOP', null) === '');
check('no firm or no name: nothing', ofShop(all, { ledger: 'BOTH SHOP' }, books).length === 0 && ofShop(all, { firm: ALPHA }, books).length === 0);

console.log(`\ncomplaintCompany: ${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
