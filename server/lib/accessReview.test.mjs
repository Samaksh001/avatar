import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { configureLocalMetaDb } from './metaDbRuntime.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avatar-access-review-'));
configureLocalMetaDb(() => new Database(path.join(dir, 'meta.db')));
const { configureLocalWarehouse } = await import('./warehouseRuntime.mjs');
const Iam = await import('./iamStore.mjs');
const Search = await import('./globalSearch.mjs');
const VisitAccess = await import('./visitAccess.mjs');
const FieldOrders = await import('./fieldOrders.mjs');
const Assignment = await import('./retailerAssignment.mjs');
const Perm = await import('./permissions.mjs');
Iam.saveSecuritySettings({ salesmen_see_all_shops: 0 });

const FIRM = 'A Co';
const led = (name, group) => ({ name, norm: name.toLowerCase(), isCustomer: true, salesmen: group, directLedgerGroup: group });
const bookOf = (firm, shops) => ({ key: firm, name: firm, firm, ledgersArr: shops, ledgers: new Map(shops.map((l) => [l.norm, l])), stockSummary: [], ledgerHier: { chain: (g) => [g], hasGroup: () => true } });
const BOOKS = { [FIRM]: bookOf(FIRM, [led('Sharma Store', 'Route One'), led('Sharma Lights', 'Route Two'), led('Verma Traders', 'Route Two')]) };
configureLocalWarehouse({
  listCompanies: () => ({ ok: true, companies: Object.keys(BOOKS).map((name) => ({ key: name, name })) }),
  getWarehouse: (firm) => BOOKS[firm],
  resolveWarehouses: (firm) => (firm === '__combined__' || !firm ? Object.values(BOOKS) : [BOOKS[firm]].filter(Boolean)),
});

let pass = 0; const fails = [];
function check(name, cond, detail) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); } }

const person = (username, role, group) => {
  const made = Iam.createUser({ name: username, username, password: 'Test-pass-12', role, firmAccess: [FIRM], linkedLedgerGroup: group, author: 'test' });
  if (!made.ok) throw new Error(`${username}: ${made.error}`);
  return { id: made.id ?? made.user?.id, name: username, username, role, firmAccess: [FIRM] };
};
const salesman = person('salesone', 'Salesman', 'Route One');
const other = person('salestwo', 'Salesman', 'Route Two');
const accountant = person('accountsone', 'Accountant');
const dispatcher = person('dispatchone', 'Dispatcher');
const admin = { id: 1, name: 'owner', role: 'Admin' };
const keepOf = (user) => (rows) => Assignment.filterRowsBySalesmanScope(rows, Perm.visibleSalesmanUserIds(user));
const index = fs.readFileSync(new URL('../index.mjs', import.meta.url), 'utf8');

{
  check('3: before any search, another salesman\'s shop does not open for him', VisitAccess.accessTo(salesman, FIRM, 'Sharma Lights') === null);
  const found = Search.globalSearch({ firm: FIRM, query: 'sharma', keepRows: keepOf(salesman), shopsOnly: true });
  check('3: the search lists his shop first and the other one too', found.retailers.map((r) => r.title).join('|') === 'Sharma Store|Sharma Lights', found.retailers);
  VisitAccess.recordOffered(salesman, found.retailers.map((r) => ({ firm: r.firm, ledgerName: r.title })));
  check('3: a shop the search only listed stays shut', VisitAccess.accessTo(salesman, FIRM, 'Sharma Lights') === null);
  VisitAccess.grantFromSearch({ user: salesman, firm: FIRM, ledger: 'Sharma Lights' });
  check('3: once he picks it, it opens, and the pick is on record', VisitAccess.accessTo(salesman, FIRM, 'Sharma Lights') === 'search');
  check('3: a shop it did not list still does not', VisitAccess.accessTo(salesman, FIRM, 'Verma Traders') === null);
  check('3: his own shop opens as before', VisitAccess.accessTo(salesman, FIRM, 'Sharma Store') === 'scope');
  check('3: an office login opens any shop as before', VisitAccess.accessTo(accountant, FIRM, 'Verma Traders') === 'scope');
  const route = index.match(/app\.get\('\/api\/search\/global'[\s\S]*?\n\}\)\);/)?.[0] || '';
  check('3: the route records what it listed', /VisitAccess\.recordOffered\(req\.user, found\.retailers\.map\(\(r\) => \(\{ firm: r\.firm, ledgerName: r\.title \}\)\)\)/.test(route), route);
}

{
  const order = (retailer, salesmanGroup, extra = {}) => ({ firm: FIRM, orderNumber: 'SO/7', retailer, salesman: salesmanGroup, paymentHold: { reason: 'Payment due', amount: 52000 }, ...extra });
  const theirs = order('Verma Traders', 'Route Two', { alsoMatching: [{ retailer: 'Sharma Store', orderDate: '2026-12-01' }] });
  const refused = FieldOrders.ownOrderOnly(salesman, theirs);
  check('8: a salesman is refused another salesman\'s order, with its hold', refused.ok === false && !refused.paymentHold && /not one of your parties/.test(refused.error), refused);
  const mine = FieldOrders.ownOrderOnly(salesman, order('Sharma Store', 'Route One', { alsoMatching: [{ retailer: 'Verma Traders', orderDate: '2026-12-01' }] }));
  check('8: his own order opens, hold and all', mine.retailer === 'Sharma Store' && mine.paymentHold?.amount === 52000, mine);
  check('8: the note about another order with the same number leaves out another salesman\'s shop', !('alsoMatching' in mine), mine.alsoMatching);
  const both = FieldOrders.ownOrderOnly(other, theirs);
  check('8: the other salesman opens his, and sees only his own shops in the note', both.retailer === 'Verma Traders' && !both.alsoMatching, both);
  const searched = FieldOrders.ownOrderOnly(salesman, order('Sharma Lights', 'Route Two'));
  check('8: a shop he picked in a search opens, as its page does', searched.retailer === 'Sharma Lights', searched);
  for (const [who, user] of [['an accountant', accountant], ['a dispatcher', dispatcher], ['the Admin', admin]]) {
    const r = FieldOrders.ownOrderOnly(user, theirs);
    check(`8: ${who} still opens any order as before`, r === theirs, r);
  }
  const notFound = { ok: false, error: 'Order not found' };
  check('8: "not found" stays as it was', FieldOrders.ownOrderOnly(salesman, notFound) === notFound);
  const route = index.match(/app\.get\('\/api\/dispatch\/orders\/:orderNumber'[\s\S]*?\n\}\)\);/)?.[0] || '';
  check('8: the route passes the order through the rule', /return FieldOrders\.ownOrderOnly\(req\.user, detail\);/.test(route), route);
}

{
  const SyncQueue = await import('./syncQueue.mjs');
  const BillAccess = await import('./billAccess.mjs');
  let n = 0;
  const send = (user, entityType, payload) => SyncQueue.enqueueOne({ clientId: 'access-review', idempotencyKey: `ar-${Date.now()}-${n++}`, entityType, firm: payload.firm, userId: user.id, userName: user.name, role: user.role, payload });
  const refusedFor = (q) => /Firm access denied/.test(JSON.stringify(q));
  const away = send(dispatcher, 'dispatch_save', { firm: 'B Co', orderNumber: 'SO/7', transport: { vehicle_number: 'UK06AB1234' } });
  check('9: a dispatcher\'s queued dispatch save for another company is refused', away.status !== 'Synced' && refusedFor(away), away);
  const home = send(dispatcher, 'dispatch_save', { firm: FIRM, orderNumber: 'SO/7', transport: { vehicle_number: 'UK06AB1234' } });
  check('9: his own company passes the company check (the order itself is then looked up)', !refusedFor(home), home);
  const adminAway = send(admin, 'dispatch_save', { firm: 'B Co', orderNumber: 'SO/7' });
  check('9: the Admin passes the company check for any company', !refusedFor(adminAway), adminAway);
  const promise = send(salesman, 'collection_promise', { firm: 'B Co', retailerLedgerName: 'Sharma Store', amount: 1000, promisedDate: '2026-12-20' });
  check('9: a salesman\'s queued promise for another company is refused too', promise.status !== 'Synced' && refusedFor(promise), promise);
  check('9: the bilty photo rule: his own company yes, another no', BillAccess.companyOpen(dispatcher, [FIRM]) && !BillAccess.companyOpen(dispatcher, ['B Co']));
  const route = index.match(/app\.post\('\/api\/dispatch\/:orderNumber\/bilty-photo'[\s\S]*?\n\}\);/)?.[0] || '';
  check('9: the bilty photo route checks the company it saves to, and drops the photo when refused', /requireDispatchWriter, dropRefusedFile,/.test(route) && /if \(!firm \|\| !BillAccess\.companyOpen\(req\.user, \[firm\]\)\) return res\.status\(403\)/.test(route) && /setBiltyPhoto\(\{ firm, orderNumber/.test(route), route);
}

{
  BOOKS['Broken Co'] = { ...bookOf('Broken Co', []), ledgers: { get: () => { throw new Error('the book could not be read'); } } };
  const run = (user, pick) => {
    const res = { statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
    let passed = false;
    VisitAccess.shopAccessMiddleware(pick)({ user, body: {} }, res, () => { passed = true; });
    return { passed, status: res.statusCode, body: res.body };
  };
  const broken = () => ({ firm: 'Broken Co', ledger: 'Any Shop' });
  const quiet = console.warn; console.warn = () => {};
  const a = run(salesman, broken);
  check('13: a salesman is stopped with 503 when the check itself fails', !a.passed && a.status === 503 && /Try again/.test(a.body?.error), a);
  const b = run(salesman, () => { throw new Error('draft table missing'); });
  check('13: a shop that cannot be worked out is a 503 too', !b.passed && b.status === 503, b);
  console.warn = quiet;
  check('13: his own shop still passes', run(salesman, () => ({ firm: FIRM, ledger: 'Sharma Store' })).passed);
  const c = run(salesman, () => ({ firm: FIRM, ledger: 'Verma Traders' }));
  check('13: another salesman\'s shop is still a 403', !c.passed && c.status === 403 && c.body?.notYourParty, c);
  check('13: a request that names no shop still passes', run(salesman, () => ({ firm: FIRM })).passed);
  check('13: office logins still pass, even on a broken book', run(accountant, broken).passed && run(admin, broken).passed);
  const ctx = (u) => ({ userId: u.id, role: u.role, userName: u.name, firmAccess: u.firmAccess });
  const q = VisitAccess.shopAccessRefusal(ctx(salesman), 'Broken Co', 'Any Shop');
  check('13: the offline queue refuses on a failed check instead of letting it through', q?.ok === false && /Try again/.test(q.error), q);
  check('13: the offline queue still lets his own shop through', VisitAccess.shopAccessRefusal(ctx(salesman), FIRM, 'Sharma Store') === null);
  delete BOOKS['Broken Co'];
}

{
  const Collector = await import('./repCollector.mjs');
  const Pickup = await import('./replacementPickup.mjs');
  const Directory = await import('./iamDirectory.mjs');
  const { forgetSuccession } = await import('./companySuccession.mjs');
  const party = (ledger, group) => ({ key: `${FIRM}|${ledger}`, ledger, firm: FIRM, salesman: group, directLedgerGroup: group });
  const parties = [party('Sharma Store', 'Route One'), party('Gupta Store', 'Route Two'), party('Verma Traders', 'Route Two')];
  Directory.upsertRetailerMapping({ firm: FIRM, retailerLedgerName: 'Gupta Store', assignedSalesmanUserId: salesman.id, source: 'manual_override', confidence: 'High' }, { keepManual: false });
  const names = (ids) => Collector.myParties(parties, ids).map((p) => p.ledger).join('|');
  check('12: his shops include one given to him by hand', names([salesman.id]) === 'Sharma Store|Gupta Store', names([salesman.id]));
  check('12: the other salesman no longer has the shop given away, keeps his own', names([other.id]) === 'Verma Traders', names([other.id]));
  check('12: the office (no limit) has every shop', names(null) === 'Sharma Store|Gupta Store|Verma Traders');

  const shop = (name) => led(name, 'Route One');
  BOOKS['Alpha Electricals - (from 1-Apr-25)'] = bookOf('Alpha Electricals - (from 1-Apr-25)', [shop('North Shop')]);
  BOOKS['Alpha Electricals - (from 1-Apr-26)'] = bookOf('Alpha Electricals - (from 1-Apr-26)', [shop('South Shop')]);
  forgetSuccession();
  let loaded = new Set(['Alpha Electricals - (from 1-Apr-25)']);
  const deps = { listCompanies: () => ({ companies: ['Alpha Electricals - (from 1-Apr-25)', 'Alpha Electricals - (from 1-Apr-26)'].map((n) => ({ key: n, name: n })) }), getWarehouse: (k) => BOOKS[k], isCompanyLoaded: (k) => loaded.has(k), loadCompanyInBackground: async () => {} };
  const half = await Pickup.loadParties(deps, 'Alpha', { now: 1e12 });
  check('12: one of two books read: the list says it is still loading', half.ok && half.loading === true && half.parties.length === 1, { ok: half.ok, loading: half.loading, n: half.parties.length });
  loaded = new Set(['Alpha Electricals - (from 1-Apr-25)', 'Alpha Electricals - (from 1-Apr-26)']);
  const whole = await Pickup.loadParties(deps, 'Alpha', { now: 1e12 + 1000 });
  check('12: the half list was not kept: both books are read now', whole.ok && whole.loading === false && whole.parties.length === 2, { ok: whole.ok, loading: whole.loading, n: whole.parties.length });
  check('12: the parties carry the shop\'s own Tally group (for hand-given and sub-group shops)', whole.parties.every((p) => p.directLedgerGroup === 'Route One'), whole.parties);
  loaded = new Set();
  const none = await Pickup.loadParties(deps, 'Alpha', { now: 2e12 }); 
  check('12: no book of the company read yet: loading, not "no shops"', none.ok === false && none.loading === true, none);
  delete BOOKS['Alpha Electricals - (from 1-Apr-25)']; delete BOOKS['Alpha Electricals - (from 1-Apr-26)']; forgetSuccession();

  const api = fs.readFileSync(new URL('./nativePhoneApi.mjs', import.meta.url), 'utf8');
  const fn = api.match(/async function collectorParties[\s\S]*?\n {2}\}/)?.[0] || '';
  check('12: the phone API answers 503 while a book loads, for the salesman only', /if \(r\.loading\) throw new HttpError\(503,/.test(fn) && /const own = s\.role === 'COLLECT' \? await collectorParties/.test(api), fn);
}

{
  const PriceLevels = await import('./pricing/priceLevels.mjs');
  const levels = new Map([['rural', { level: 'Rural', rate: 410, asOfDate: '20261101', costRate: 300 }], ['urban', { level: 'URBAN', rate: 430, asOfDate: '20261101' }]]);
  const prices = PriceLevels.orderPrices(levels, ['urban', 'rural']);
  check('6: "All Tally prices" carries the level, its selling rate and date only', JSON.stringify(prices) === JSON.stringify([{ level: 'URBAN', rate: 430, asOfDate: '20261101' }, { level: 'Rural', rate: 410, asOfDate: '20261101' }]), prices);
  const stockRoute = index.match(/app\.get\('\/api\/stock', [\s\S]*?\n\}\)\);/)?.[0] || '';
  check('6: the stock list drops cost rate and stock value for the dispatcher', /DispatcherMoney\.seesNoMoney\(req\.user\)[^\n]*out = ReadAccess\.stockWithoutValue\(out\)/.test(stockRoute), stockRoute.slice(0, 300));
  const itemRoute = index.match(/app\.get\('\/api\/stock\/item-prices'[\s\S]*?\n\}\)\);/)?.[0] || '';
  check('6: the item sheet sends company, name, quantity, selling prices and godowns only', /rows\.push\(\{ firm: wh\.name, name: [^\n]*qty: [^\n]*prices, \.\.\.\(split/.test(itemRoute) && !/closingVal|\.rate\b|cost/i.test(itemRoute.replace(/\/\/[^\n]*/g, '')), itemRoute);
}

{
  const head = (no, key, party) => ({ no, key, party, firm: FIRM });
  const line = (no, key, name) => ({ order_number: no, sales_order_external_key: key, item_name: name, quantity: 2, rate: 100, amount: 200 });
  const wh = { name: FIRM, salesOrders: [head('SO/1', 'k1', 'Sharma Store'), head('SO/1', 'k2', 'Verma Traders'), head('SO/2', 'k3', 'Sharma Lights')],
    soItems: [line('SO/1', 'k1', 'Fan'), line('SO/1', 'k2', 'Wire'), line('SO/1', 'k2', 'Switch'), line('SO/2', 'k3', 'Bulb')] };
  const lines = (user, ask) => { const r = FieldOrders.orderLinesOf(user, wh, ask); return r.refused ? r.refused.error : r.items.map((i) => i.item_name).join('|'); };
  check('lines: a salesman opens his own shop\'s order', lines(salesman, { key: 'k1' }) === 'Fan', lines(salesman, { key: 'k1' }));
  check('lines: another salesman\'s shop\'s order is refused', lines(salesman, { key: 'k2' }) === 'This order is not one of your parties.', lines(salesman, { key: 'k2' }));
  check('lines: asked by a number two shops use, he gets his own shop\'s lines only', lines(salesman, { no: 'SO/1' }) === 'Fan', lines(salesman, { no: 'SO/1' }));
  check('lines: a shop he picked in a search opens, as its shop page does', lines(salesman, { key: 'k3' }) === 'Bulb', lines(salesman, { key: 'k3' }));
  check('lines: the other salesman gets his own, and his half of the shared number', lines(other, { key: 'k2' }) === 'Wire|Switch' && lines(other, { no: 'SO/1' }) === 'Wire|Switch', [lines(other, { key: 'k2' }), lines(other, { no: 'SO/1' })]);
  check('lines: an order nobody can place is refused to a salesman', lines(salesman, { key: 'k9' }) === 'This order is not one of your parties.');
  for (const [who, user] of [['an accountant', accountant], ['the Admin', admin]]) check(`lines: ${who} gets every line as before`, lines(user, { no: 'SO/1' }) === 'Fan|Wire|Switch', lines(user, { no: 'SO/1' }));
  const route = index.match(/app\.get\('\/api\/sales-order-lines'[\s\S]*?\n\}\)\);/)?.[0] || '';
  check('lines: the route passes the order through the rule', /const got = FieldOrders\.orderLinesOf\(req\.user, wh, \{ key, no \}\);\s*if \(got\.refused\) return got\.refused;\s*return \{ ok: true, rows: got\.items\.map\(/.test(route), route);
}

console.log(`accessReview: ${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
