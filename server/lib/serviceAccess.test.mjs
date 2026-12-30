import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { configureLocalMetaDb } from './metaDbRuntime.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avatar-service-access-'));
configureLocalMetaDb(() => new Database(path.join(dir, 'meta.db')));
const { configureLocalWarehouse } = await import('./warehouseRuntime.mjs');
const Iam = await import('./iamStore.mjs');
const CustomerOps = await import('./customerOperationsStore.mjs');
const Access = await import('./serviceAccess.mjs');

const led = (name, group) => ({ name, norm: name.toLowerCase(), isCustomer: true, salesmen: group, directLedgerGroup: group });
const bookOf = (firm, shops) => ({ key: firm, name: firm, ledgersArr: shops, ledgers: new Map(shops.map((l) => [l.norm, l])), ledgerHier: { chain: (g) => [g], hasGroup: () => true } });
const BOOKS = {
  'A Co': bookOf('A Co', [led('101 Sharma Store', 'Route One'), led('102 Verma Traders', 'Route Two'), led('103 Gupta Lights', 'Route Three')]),
  'A Co Testing': bookOf('A Co Testing', [led('102 Verma Traders', 'Route One')]),
};
let loading = false;
const bookGet = (firm) => { if (loading) throw Object.assign(new Error('The books are loading after a restart.'), { code: 'BOOKS_LOADING', status: 503 }); return BOOKS[firm]; };
configureLocalWarehouse({ listCompanies: () => ({ ok: true, companies: Object.keys(BOOKS).map((name) => ({ key: name, name })) }), getWarehouse: bookGet, resolveWarehouses: (firm) => (firm === '__combined__' ? ['A Co'] : [firm]).map(bookGet) });

let pass = 0; const fails = [];
function check(name, cond, detail) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); } }

const person = (username, role, group, seniorSalesmanId) => {
  const made = Iam.createUser({ name: username, username, password: 'Test-pass-12', role, firmAccess: ['A Co', 'A Co Testing'], linkedLedgerGroup: group, seniorSalesmanId, author: 'test' });
  if (!made.ok) throw new Error(`${username}: ${made.error}`);
  return { id: made.id ?? made.user?.id, name: username, username, role, firmAccess: ['A Co', 'A Co Testing'] };
};
const senior = person('seniorone', 'Senior Salesman', 'Route Two');
const salesman = person('salesone', 'Salesman', 'Route One', senior.id);
const accountant = person('accountsone', 'Accountant');
const dispatcher = person('dispatchone', 'Dispatcher');
const admin = { id: 1, name: 'owner', role: 'Admin' };
check('made-up people have numbers', [senior, salesman, accountant, dispatcher].every((u) => Number(u.id) > 0), [senior.id, salesman.id]);

const nav = fs.readFileSync(new URL('../../src/app/nav.ts', import.meta.url), 'utf8');
const opsRoles = [...(/const OPS_ROLES: Role\[\] = \[([^\]]*)\]/.exec(nav)?.[1] || '').matchAll(/'([^']+)'/g)].map((m) => m[1]);
check("the roles are the menu's own", [...opsRoles, 'Dispatcher'].join() === Access.SERVICE_PAGE_ROLES.join() && nav.includes("const SERVICE_ROLES: Role[] = [...OPS_ROLES, 'Dispatcher']"), opsRoles);
check('the three pages are in the menu for those roles', Access.SERVICE_PAGES.every((p) => nav.includes(`to: '${p}'`) && /roles: SERVICE_ROLES/.test(nav.slice(nav.indexOf(`to: '${p}'`)).split('\n')[0])));

const reads = (user, method, p, access = {}) => Access.readRefusal({ user, method, path: p, access });
check('salesman, senior, accountant and admin may read the lists', [salesman, senior, accountant, admin].every((u) => reads(u, 'GET', '/complaints') === null));
check('the dispatcher runs the service desk, so he may read too', reads(dispatcher, 'GET', '/complaints') === null && reads(dispatcher, 'POST', '/documents/generate') === null);
const packer = { ...dispatcher, role: 'Warehouse Picker' };
check('a role without these pages is refused', reads(packer, 'GET', '/complaints')?.status === 403 && reads(packer, 'GET', '/replacement-bundles')?.status === 403 && reads(packer, 'POST', '/documents/generate')?.status === 403);
check('opened for that role in page access, he may', reads(packer, 'GET', '/replacements', { '/replacement-management': true }) === null);
check('closed for the accountant on all three pages, he may not', reads(accountant, 'GET', '/complaints', Object.fromEntries(Access.SERVICE_PAGES.map((p) => [p, false])))?.status === 403);
check('one page left open is enough', reads(accountant, 'GET', '/complaints', { '/customer-operations': false, '/service-centres': false }) === null);
check('voice calls and saving keep their own permission', reads(dispatcher, 'GET', '/voice-calls') === null && reads(dispatcher, 'POST', '/complaints') === null);

const firm = 'A Co Testing';
const complaint = (retailerLedgerName, customerName, phone) => {
  const made = CustomerOps.createComplaint({ firm, retailerLedgerName, customerName, phone, issueText: 'Does not light up', productName: 'Bulb', author: 'test' });
  if (!made.ok) throw new Error(made.error);
  return Number(made.id ?? made.complaint?.id);
};
const c1 = complaint('101 Sharma Store', 'Mr One', '9000000001');
const c2 = complaint('102 Verma Traders', 'Mr Two', '9000000002');
const c3 = complaint('103 Gupta Lights', 'Mr Three', '9000000003');
const c4 = complaint('', '101 Sharma Store', '9000000004'); 
const c5 = complaint('', 'Walk-in customer', '9000000005');
const all = CustomerOps.listComplaints(firm).rows;
const idsOf = (rows) => rows.map((r) => Number(r.id)).sort((a, b) => a - b).join();
check('the list has the five', all.length === 5, all.length);
check('no Happy Code hash, attempts or key on any row', all.every((r) => !Object.keys(r).some((k) => /hash|happy_code_attempts|idempotency/.test(k))), Object.keys(all[0]).filter((k) => /hash|happy|idem/.test(k)));

const seen = (user, pageFirm = 'A Co') => idsOf(Access.keepOwn(user, all, { pageFirm }));
check('the salesman gets his own shop, also when only its name was typed', seen(salesman) === idsOf([{ id: c1 }, { id: c4 }]), seen(salesman));
check("the senior gets his own and his junior's", seen(senior) === idsOf([{ id: c1 }, { id: c2 }, { id: c4 }]), seen(senior));
check('accountant and admin get all', [accountant, admin].every((u) => Access.keepOwn(u, all, { pageFirm: 'A Co' }).length === 5));
check("a shop's place in a Testing copy does not widen the real page", !seen(salesman).split(',').includes(String(c2)), seen(salesman));
check('a visit hangs on its complaint', idsOf(Access.keepWhereOwn(salesman, [{ id: 1, complaint_id: c1 }, { id: 2, complaint_id: c2 }, { id: 3, complaint_id: null }], 'complaint_id', all, { pageFirm: 'A Co' })) === '1');

const one = (user, method, p, body) => Access.caseRefusal(user, Access.caseAsked({ user, method, path: p, body }), { pageFirm: 'A Co' });
check('his own case opens', one(salesman, 'GET', `/complaints/${c1}/events`) === null && one(salesman, 'GET', `/complaints/${c4}/events`) === null);
check("another shop's is refused, reading and changing", one(salesman, 'GET', `/complaints/${c2}/events`)?.status === 403 && one(salesman, 'POST', `/complaints/${c3}/status`)?.status === 403);
check('a walk-in customer is nobody\'s shop: office only', one(salesman, 'GET', `/complaints/${c5}/events`)?.status === 403 && one(accountant, 'GET', `/complaints/${c5}/events`) === null);
check('a number that does not exist is refused the same way', one(salesman, 'GET', '/complaints/99999/events')?.error === Access.NOT_YOUR_CASE.error);
check("a PDF of another shop's case is refused, of his own is not", one(salesman, 'POST', '/documents/generate', { kind: 'service_acknowledgement', entityId: c2 })?.status === 403 && one(salesman, 'POST', '/documents/generate', { kind: 'service_acknowledgement', entityId: c1 }) === null);
const ownCentre = CustomerOps.createServiceCentre({ firm, ledgerName: 'Spare Centre', ledgerKey: 'spare centre', author: 'test' }).id;
const askedSpare = CustomerOps.upsertSpare({ firm, itemName: 'Access motor', itemCode: 'ACC-1', author: 'test' }).id;
const spareAsk = CustomerOps.createSpareRequest({ firm, serviceCentreId: ownCentre, spareId: askedSpare, quantity: 1, urgency: 'Normal', idempotencyKey: 'access-1', author: 'test' });
check("a centre's spare request is not a salesman's to read; the office reads it", spareAsk.ok && one(salesman, 'GET', `/spare-requests/${spareAsk.id}/events`)?.status === 403 && one(accountant, 'GET', `/spare-requests/${spareAsk.id}/events`) === null, spareAsk);
check('the accountant opens any', one(accountant, 'POST', `/complaints/${c3}/status`) === null);
check("the Replacement app's photo upload is left alone", one(salesman, 'POST', '/replacements/99999/attachments') === null);
const rep = CustomerOps.createReplacementCase({ firm, complaintId: c2, reason: 'Broken again', requestedItemName: 'Bulb', author: 'test' });
const repId = Number(rep.id ?? rep.replacement?.id);
check('a replacement case follows its shop', rep.ok && one(salesman, 'GET', `/replacements/${repId}/events`)?.status === 403 && one(senior, 'GET', `/replacements/${repId}/events`) === null, rep);

const whole = CustomerOps.overview(firm), his = CustomerOps.overview(firm, { complaintIds: new Set([c1, c4]), replacementIds: new Set() });
check('the headline: the office all five, he his two', whole.openComplaints === 5 && his.openComplaints === 2 && whole.replacements === 1 && his.replacements === 0, [whole, his]);

loading = true;
const thrown = (fn) => { try { fn(); return null; } catch (e) { return e; } };
check('books loading: the salesman is told so, never an empty list', thrown(() => Access.keepOwn(salesman, all, { pageFirm: 'A Co' }))?.status === 503 && thrown(() => one(salesman, 'GET', `/complaints/${c1}/events`))?.status === 503);
check('books loading: the office list still opens', Access.keepOwn(accountant, all, { pageFirm: 'A Co' }).length === 5);

{
  loading = false;
  const walkIn = (authorId) => { const made = CustomerOps.createComplaint({ firm: 'A Co Testing', customerName: 'Walk In', phone: '9000000009', issueText: 'No light', productName: 'Bulb', author: 'x', authorId }); return CustomerOps.listComplaints('A Co Testing').rows.find((r) => Number(r.id) === Number(made.id)); };
  const mine = walkIn(salesman.id), theirs = walkIn(senior.id);
  const seen = Access.keepOwn(salesman, [mine, theirs], { pageFirm: 'A Co Testing' }).map((r) => r.id);
  check('a salesman sees the walk-in complaint he wrote, not another person\'s', seen.length === 1 && seen[0] === mine.id, seen);
}
console.log(`\nserviceAccess: ${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
