import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { configureLocalMetaDb } from './metaDbRuntime.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avatar-see-all-'));
configureLocalMetaDb(() => new Database(path.join(dir, 'meta.db')));
const { configureLocalWarehouse } = await import('./warehouseRuntime.mjs');
const Iam = await import('./iamStore.mjs');
const VisitAccess = await import('./visitAccess.mjs');
const Assignment = await import('./retailerAssignment.mjs');
const Perm = await import('./permissions.mjs');
const { resolveOrderSalesman } = await import('./firmScope.mjs');

const FIRM = 'A Co', SHUT = 'B Co';
const led = (name, group) => ({ name, norm: name.toLowerCase(), isCustomer: true, salesmen: group, directLedgerGroup: group });
const bookOf = (firm, shops) => ({ key: firm, name: firm, firm, ledgersArr: shops, ledgers: new Map(shops.map((l) => [l.norm, l])), stockSummary: [], ledgerHier: { chain: (g) => [g], hasGroup: () => true } });
const BOOKS = {
  [FIRM]: bookOf(FIRM, [led('Sharma Store', 'Route One'), led('Sharma Lights', 'Route Two'), led('Verma Traders', 'Route Two')]),
  [SHUT]: bookOf(SHUT, [led('Gupta Hardware', 'Route Two')]),
};
configureLocalWarehouse({
  listCompanies: () => ({ ok: true, companies: Object.keys(BOOKS).map((name) => ({ key: name, name })) }),
  getWarehouse: (firm) => BOOKS[firm],
  resolveWarehouses: (firm) => (firm === '__combined__' || !firm ? Object.values(BOOKS) : [BOOKS[firm]].filter(Boolean)),
});

let pass = 0; const fails = [];
function check(name, cond, detail) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); } }

const person = (username, role, group, firms = [FIRM]) => {
  const made = Iam.createUser({ name: username, username, password: 'Test-pass-12', role, firmAccess: firms, linkedLedgerGroup: group, author: 'test' });
  if (!made.ok) throw new Error(`${username}: ${made.error}`);
  return { id: made.id ?? made.user?.id, name: username, username, role, firmAccess: firms };
};
const ravi = person('ravi', 'Salesman', 'Route One');
const amit = person('amit', 'Salesman', 'Route Two', [FIRM, SHUT]);
const accountant = person('accountsone', 'Accountant');
const dispatcher = person('dispatchone', 'Dispatcher');
const retailer = { id: 777001, name: 'Sharma Lights', role: 'Retailer', firmAccess: [FIRM] };

const row = (firm, ledgerName, salesman, totalSales, outstanding) => ({ id: `${firm}::${ledgerName}`, firm, ledgerName, salesman, directLedgerGroup: salesman, totalSales, outstanding });
const ROWS = [
  row(FIRM, 'Sharma Store', 'Route One', 1000, 200),
  row(FIRM, 'Sharma Lights', 'Route Two', 5000, 0),
  row(FIRM, 'Verma Traders', 'Route Two', 3000, 900),
  row(SHUT, 'Gupta Hardware', 'Route Two', 7000, 100),
];
const sum = (rows, k) => rows.reduce((s, r) => s + (r[k] || 0), 0);
const names = (rows) => rows.map((r) => r.ledgerName).join('|');
const setSetting = (on) => Iam.saveSecuritySettings({ salesmen_see_all_shops: on ? 1 : 0 });

{
  check('setting: on by default (owner asked for it)', Iam.getSecuritySettings().salesmen_see_all_shops === 1 && VisitAccess.seeAllShopsSetting() === true, Iam.getSecuritySettings());
  setSetting(false);
  check('setting: the owner can turn it off', Iam.getSecuritySettings().salesmen_see_all_shops === 0 && VisitAccess.seeAllShopsSetting() === false);
  Iam.saveSecuritySettings({ salesmen_see_all_shops: 'false' });
  check('setting: the word "false" is off, not on', VisitAccess.seeAllShopsSetting() === false);
  setSetting(true);
  check('setting: and on again', VisitAccess.seeAllShopsSetting() === true);
  check('setting: only salesmen are widened', VisitAccess.seesAllShops(ravi) && VisitAccess.seesAllShops(amit)
    && !VisitAccess.seesAllShops(accountant) && !VisitAccess.seesAllShops(dispatcher) && !VisitAccess.seesAllShops(retailer));
}

const mineBefore = Assignment.filterRowsBySalesmanScope(ROWS, Perm.visibleSalesmanUserIds(ravi));
{
  const mine = VisitAccess.scopeShopRows(ravi, ROWS);
  check('list: "My shops" is his own shop only, as before', names(mine.rows) === 'Sharma Store' && mine.all === false, mine.rows);
  check('list: "My shops" is exactly the old rule', names(mine.rows) === names(mineBefore));
  const all = VisitAccess.scopeShopRows(ravi, ROWS, { scope: 'all' });
  check('list: "All shops" lists every shop of his company', all.all === true && names(all.rows) === 'Sharma Store|Sharma Lights|Verma Traders', names(all.rows));
  check('list: never a company his login does not open', !all.rows.some((r) => r.firm === SHUT));
  const lights = all.rows.find((r) => r.ledgerName === 'Sharma Lights');
  check('list: a shop not his says whose it is ("of amit", his salesman name)', lights?.notMine === true && lights.ownerLabel === 'amit', lights);
  check('list: his own shop carries no label', !all.rows.find((r) => r.ledgerName === 'Sharma Store').notMine);
  const amitAll = VisitAccess.scopeShopRows(amit, ROWS, { scope: 'all' });
  check('list: a login opening two companies sees both', names(amitAll.rows) === 'Sharma Store|Sharma Lights|Verma Traders|Gupta Hardware', names(amitAll.rows));
  check('list: his own totals are unchanged -- the shops not labelled add up to the old list', sum(all.rows.filter((r) => !r.notMine), 'totalSales') === sum(mineBefore, 'totalSales')
    && sum(all.rows.filter((r) => !r.notMine), 'outstanding') === sum(mineBefore, 'outstanding'));
}

{
  setSetting(false);
  const off = VisitAccess.scopeShopRows(ravi, ROWS, { scope: 'all' });
  check('off: asking for "All shops" still gives his own shops only', names(off.rows) === 'Sharma Store' && off.all === false, names(off.rows));
  check('off: another salesman\'s shop does not open unless searched or visited', VisitAccess.accessTo(ravi, FIRM, 'Verma Traders') === null);
  check('off: an order there is refused as before', VisitAccess.mayActOnShop(ravi, FIRM, 'Verma Traders').ok === false);
  check('off: picking a shop not shown in a search is refused as before', VisitAccess.grantFromSearch({ user: ravi, firm: FIRM, ledger: 'Sharma Lights' }).ok === false);
  check('off: his own shop opens as before', VisitAccess.accessTo(ravi, FIRM, 'Sharma Store') === 'scope');
  setSetting(true);
}

{
  check('on: another salesman\'s shop opens without a search', VisitAccess.accessTo(ravi, FIRM, 'Verma Traders') === 'all');
  check('on: he may write an order or a promise there', VisitAccess.mayActOnShop(ravi, FIRM, 'Verma Traders').ok === true);
  check('on: picking it is fine and says whose it is', (() => { const g = VisitAccess.grantFromSearch({ user: ravi, firm: FIRM, ledger: 'Sharma Lights' }); return g.ok && g.inScope === false && g.underSalesman === 'Route Two'; })());
  check('on: his own shop is still "scope"', VisitAccess.accessTo(ravi, FIRM, 'Sharma Store') === 'scope');
  check('on: a shop of a company his login does not open stays shut', VisitAccess.accessTo(ravi, SHUT, 'Gupta Hardware') === null && VisitAccess.mayActOnShop(ravi, SHUT, 'Gupta Hardware').ok === false);
  check('on: a picked shop of a shut company is refused', VisitAccess.grantFromSearch({ user: ravi, firm: SHUT, ledger: 'Gupta Hardware' }).ok === false);
  check('on: a name that is no shop opens nothing', VisitAccess.accessTo(ravi, FIRM, 'Cash') === null);
  check('on: the offline queue lets his order there through', VisitAccess.shopAccessRefusal({ userId: ravi.id, role: ravi.role, userName: ravi.name, firmAccess: ravi.firmAccess }, FIRM, 'Verma Traders') === null);
}

{
  const amitMineOn = VisitAccess.scopeShopRows(amit, ROWS);
  setSetting(false);
  const amitMineOff = VisitAccess.scopeShopRows(amit, ROWS);
  const raviMineOff = VisitAccess.scopeShopRows(ravi, ROWS);
  setSetting(true);
  const raviMineOn = VisitAccess.scopeShopRows(ravi, ROWS);
  check('credit: Amit\'s own shops and sales are the same with the switch on or off', names(amitMineOn.rows) === names(amitMineOff.rows) && sum(amitMineOn.rows, 'totalSales') === sum(amitMineOff.rows, 'totalSales'), [names(amitMineOn.rows), names(amitMineOff.rows)]);
  check('credit: Ravi\'s own shops and sales are the same with the switch on or off', names(raviMineOn.rows) === names(raviMineOff.rows) && sum(raviMineOn.rows, 'totalSales') === sum(raviMineOff.rows, 'totalSales'));
  check('credit: the team scope (visibleSalesmanUserIds) is not widened', JSON.stringify(Perm.visibleSalesmanUserIds(ravi)) === JSON.stringify([ravi.id]));
  check('credit: the old scope filter still keeps Ravi to his own shop', names(Assignment.filterRowsBySalesmanScope(ROWS, Perm.visibleSalesmanUserIds(ravi))) === 'Sharma Store');
  const filed = resolveOrderSalesman({ user: ravi, requestedSalesman: 'Route Two', profileFor: (id) => Iam.getSalesmanProfileByUserId(id) });
  check('credit: an order he writes there is filed under him, who wrote it', filed.salesman === 'Route One', filed);
  check('credit: the shop is still Amit\'s afterwards', VisitAccess.scopeShopRows(amit, ROWS).rows.some((r) => r.ledgerName === 'Verma Traders')
    && !VisitAccess.scopeShopRows(ravi, ROWS).rows.some((r) => r.ledgerName === 'Verma Traders'));
}

{
  setSetting(true);
  const ctx = { userId: ravi.id, role: ravi.role, userName: ravi.name };
  check('queue: an order for a shop not his goes through with the switch on', VisitAccess.shopAccessRefusal(ctx, FIRM, 'Verma Traders') === null, VisitAccess.shopAccessRefusal(ctx, FIRM, 'Verma Traders'));
}

{
  check('others: an office login gets every row, unlabelled, as before', VisitAccess.scopeShopRows(accountant, ROWS, { scope: 'all' }).rows === ROWS);
  check('others: a dispatcher gets the rows as before', VisitAccess.scopeShopRows(dispatcher, ROWS, { scope: 'all' }).rows === ROWS);
  check('others: a shop login is not a field user, and opens nothing new here', !VisitAccess.isFieldUser(retailer) && VisitAccess.accessTo(retailer, FIRM, 'Verma Traders') === 'scope'
    && VisitAccess.mayActOnShop(retailer, FIRM, 'Verma Traders').access === 'office');
}

{
  const index = fs.readFileSync(new URL('../index.mjs', import.meta.url), 'utf8');
  const list = index.match(/app\.get\('\/api\/retailers', wrap[\s\S]*?\n\}\)\);/)?.[0] || '';
  check('route: /api/retailers lists through scopeShopRows, mine unless ?scope=all', /VisitAccess\.scopeShopRows\(req\.user, rows, \{ scope: req\.query\.scope === 'all' \? 'all' : 'mine' \}\)/.test(list), list.slice(0, 200));
  check('route: the list tells the phone whether "All shops" may be shown', /canSeeAll: VisitAccess\.seesAllShops\(req\.user\)/.test(list));
  const overview = index.match(/app\.get\('\/api\/field-force\/overview'[^\n]*/)?.[0] || '';
  check('route: the field-force dashboard still counts his own team only', /Perm\.visibleSalesmanUserIds\(req\.user\)/.test(overview), overview);
}

console.log(`salesmanSeeAll: ${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
