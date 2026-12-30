import { readRefusal, missingFirm, seesBooks, namesOnlyHierarchy, scopedMoneyRows, stockWithoutValue, syncTimesOnly, NOT_OPEN, PICK_COMPANY } from './readAccess.mjs';

let failed = 0;
function check(name, cond) { if (cond) console.log('  PASS', name); else { failed++; console.log('  FAIL', name); } }

const CAPS = {
  Accountant: new Set(['viewAllFirms', 'viewAllSalesmen', 'viewAllRetailers', 'manageCreditControl', 'approveOrders']),
  Salesman: new Set(['createOrders']),
  'Senior Salesman': new Set(['createOrders', 'manageProductTasks']),
  Dispatcher: new Set(['manageDispatch']),
};
const userOf = (role, firmAccess = []) => ({ id: 7, role, name: role, firmAccess });
const canOf = (role) => (cap) => role === 'Admin' || !!CAPS[role]?.has(cap);
const ask = (role, path, opts = {}) => readRefusal({
  user: userOf(role), method: opts.method || 'GET', path, query: opts.query || {}, body: opts.body || {},
  can: canOf(role), pageOpen: (pages) => pages.some((p) => (opts.grants || []).includes(p)),
});

console.log('\nBooks readers');
check('Admin and Accountant read the books', seesBooks(userOf('Admin'), canOf('Admin')) && seesBooks(userOf('Accountant'), canOf('Accountant')));
check('salesman, senior and dispatcher do not', !seesBooks(userOf('Salesman'), canOf('Salesman')) && !seesBooks(userOf('Senior Salesman'), canOf('Senior Salesman')) && !seesBooks(userOf('Dispatcher'), canOf('Dispatcher')));

console.log('\nT61: the money pages by typed address');
for (const p of ['/cashbank', '/daybook', '/dashboard', '/pnl', '/balance-sheet', '/trial-balance', '/voucher-types', '/item-movement', '/salesman-distribution/overview']) {
  check(`dispatcher refused ${p}`, ask('Dispatcher', p) === NOT_OPEN);
  check(`salesman refused ${p}`, ask('Salesman', p) === NOT_OPEN);
  check(`senior refused ${p}`, ask('Senior Salesman', p) === NOT_OPEN);
  check(`Accountant still reads ${p}`, ask('Accountant', p) === null);
  check(`Admin still reads ${p}`, ask('Admin', p) === null);
}
for (const p of ['/report', '/vouchers', '/outstanding', '/outstanding/ageing', '/top', '/inactive-customers', '/ledger-statement', '/ledgers', '/reconciliation']) {
  check(`dispatcher refused ${p}`, ask('Dispatcher', p) === NOT_OPEN);
  check(`salesman keeps ${p} (cut to his shops by the route)`, ask('Salesman', p) === null);
}
check('salesman keeps the Sales report', ask('Salesman', '/report', { query: { fact: 'sales' } }) === null);
check('salesman keeps Receipts', ask('Salesman', '/report', { query: { fact: 'receipt' } }) === null);
check('salesman refused the Purchase report', ask('Salesman', '/report', { query: { fact: 'purchase' } }) === NOT_OPEN);
check('salesman refused Payments vouchers', ask('Senior Salesman', '/vouchers', { query: { fact: 'payment' } }) === NOT_OPEN);
check('salesman refused Outstanding Payable', ask('Salesman', '/outstanding', { query: { type: 'payable' } }) === NOT_OPEN);
check('Accountant keeps Outstanding Payable and Purchases', ask('Accountant', '/outstanding', { query: { type: 'payable' } }) === null && ask('Accountant', '/report', { query: { fact: 'purchase' } }) === null);
check('compare (a POST read) is checked too', ask('Dispatcher', '/comparative', { method: 'POST', body: { fact: 'sales' } }) === NOT_OPEN && ask('Salesman', '/comparative', { method: 'POST', body: { fact: 'purchase' } }) === NOT_OPEN && ask('Salesman', '/comparative', { method: 'POST', body: { fact: 'sales' } }) === null);
check('writes are not this gate\'s business', ask('Dispatcher', '/daybook', { method: 'POST' }) === null);

console.log('\nThe owner\'s page grants still open a page');
check('dispatcher given Cash & Bank reads it', ask('Dispatcher', '/cashbank', { grants: ['/cash-bank'] }) === null);
check('salesman given Purchase reads purchases', ask('Salesman', '/report', { query: { fact: 'purchase' }, grants: ['/purchase'] }) === null);
check('dispatcher given Outstanding Receivable reads it', ask('Dispatcher', '/outstanding', { grants: ['/outstanding/receivable'] }) === null);
check('a grant for another page does not open this one', ask('Dispatcher', '/daybook', { grants: ['/cash-bank'] }) === NOT_OPEN);

console.log('\nModules');
check('dispatcher refused Product Intelligence', ask('Dispatcher', '/product-intelligence/overview') === NOT_OPEN);
check('dispatcher refused the Pricing Workbook (costs and margins)', ask('Dispatcher', '/pricing/margins') === NOT_OPEN);
check('salesman keeps his area map, shops to visit and gone quiet', ask('Salesman', '/geo-distribution/my-area') === null && ask('Salesman', '/geo-distribution/shops-to-visit') === null && ask('Senior Salesman', '/market-intelligence/gone-quiet') === null);
check('salesman refused the whole-business geo lists', ask('Salesman', '/geo-distribution/territories') === NOT_OPEN && ask('Salesman', '/market-intelligence/overview') === NOT_OPEN);
check('a module page grant opens it', ask('Senior Salesman', '/market-intelligence/overview', { grants: ['/market-intelligence'] }) === null);
check('Accountant keeps every module', ask('Accountant', '/pricing/margins') === null && ask('Accountant', '/geo-distribution/territories') === null);
check('unknown routes are left to their own checks', ask('Dispatcher', '/dispatch/bills') === null && ask('Salesman', '/retailers') === null);

console.log('\nNo company named');
const mf = (role, path, firmAccess, query = {}, viewsAll = false) => missingFirm({ user: userOf(role, firmAccess), method: 'GET', path, query, body: {}, viewsAllFirms: viewsAll, namedFirms: firmAccess });
check('one-company salesman gets his company filled in', mf('Salesman', '/report', ['alpha'])?.fill === 'alpha');
check('a login with no company list is asked to pick one', mf('Dispatcher', '/stock', []) === PICK_COMPANY);
check('a login with two companies is asked to pick one', mf('Salesman', '/top', ['alpha', 'beta']) === PICK_COMPANY);
check('a named company is left alone', mf('Salesman', '/report', [], { firm: 'beta' }) === null);
check('an all-companies login is left alone', mf('Accountant', '/report', [], {}, true) === null);
check('routes outside the list are left alone', mf('Salesman', '/orders', []) === null);
for (const p of ['/retailers', '/search/global', '/outstanding', '/credit-control/outstanding-risk', '/Retailers/']) {
  check(`Q0: salesman, no company list, ${p}: every company (cut to his shops)`, mf('Salesman', p, [])?.fill === '__combined__');
  check(`Q0: senior, two companies, ${p}: every company (cut to his shops)`, mf('Senior Salesman', p, ['alpha', 'beta'])?.fill === '__combined__');
}
check('Q0: one company still means that company', mf('Salesman', '/retailers', ['alpha'])?.fill === 'alpha');
check('Q0: a page that is not cut to his shops still asks him to pick', mf('Salesman', '/stock', []) === PICK_COMPANY && mf('Salesman', '/report', ['alpha', 'beta']) === PICK_COMPANY);
check('Q0: payables are never his shops: pick a company', mf('Salesman', '/outstanding', [], { type: 'payable' }) === PICK_COMPANY);
check('Q0: a dispatcher or an accountant limited to two companies still picks one', mf('Dispatcher', '/retailers', []) === PICK_COMPANY && mf('Accountant', '/outstanding', ['alpha', 'beta']) === PICK_COMPANY);

console.log('\nWhat a non-books login receives');
const lvl = namesOnlyHierarchy({ groupName: null, path: '', groups: [{ name: 'A', amount: 5, qty: 2, voucherCount: 3, childrenCount: 1, descendantCount: 1, hasChildren: true }], leaves: [{ name: 'L', amount: 9, qty: 1, voucherCount: 1 }] });
check('group picker keeps names and tree shape, no amounts', lvl.groups[0].name === 'A' && lvl.groups[0].hasChildren && lvl.groups[0].amount === 0 && lvl.leaves[0].amount === 0 && lvl.leaves[0].qty === 0);
const stock = stockWithoutValue({ rows: [{ name: 'Fan', closingQty: 5, inwardQty: 9, rate: 400, closingVal: 2000 }, { name: '18%ITEM', closingQty: 0, closingVal: 6200000, valueOnlyVal: 6200000, valueOnly: true }], total: { closingVal: 6202000, closingQty: 5, items: 2, inStock: 1, valueOnly: { value: 6200000, items: 1, names: [{ name: '18%ITEM', value: 6200000 }] } } });
check('stock without values: quantities stay, no cost, value or value note is left (T134)', stock.valuesHidden && stock.rows[0].closingQty === 5 && stock.total.inStock === 1 && !/2000|400|62/.test(JSON.stringify(stock)));
check('dispatcher may read the stock list, not who bought an item', ask('Dispatcher', '/stock') === null && ask('Dispatcher', '/report', { query: { fact: 'sales' } }) === NOT_OPEN);
const money = { rows: [{ name: 'x', amount: 100, salesman: 'A' }, { name: 'y', amount: 250.5, salesman: 'B' }], total: { amount: 350.5, count: 2 } };
const cut = scopedMoneyRows(money, (rows) => rows.filter((r) => r.salesman === 'A'));
check('a salesman\'s total is his own rows\' total', cut.rows.length === 1 && cut.total.amount === 100 && cut.total.count === 1);
check('nobody to cut for: untouched (same object)', scopedMoneyRows(money, null) === money);
const sync = syncTimesOnly({ companies: [{ company: 'Alpha', lastSyncedAt: '2026-12-03', verdict: { code: 'REVIEW_REQUIRED', failed: 16894 }, counts: { vouchers: 1 }, coverageFailed: ['voucher_ledger_entries'], freshness: { latestVoucherDate: '20261202', balancesCoverTo: '20261202' }, syncRun: { status: 'ok', failed: 3 } }] });
check('sync times only: no verdict, counts or failed numbers', !sync.companies[0].verdict && !sync.companies[0].counts && sync.companies[0].syncRun.failed === undefined && sync.companies[0].lastSyncedAt === '2026-12-03');

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
