import fs from 'node:fs';
import express from 'express';
import './metaDb.mjs';
import * as ReadAccess from './readAccess.mjs';
import * as DispatcherMoney from './dispatcherMoney.mjs';
import * as ServiceAccess from './serviceAccess.mjs';
import * as Policy from './apiPolicy.mjs';
import { mountAccountsRoutes } from './accountsRoutes.mjs';

let pass = 0; const fails = [];
const check = (name, ok, got) => { if (ok) { pass++; console.log(`  ok  ${name}`); } else { fails.push(name); console.log(`  FAIL ${name}${got === undefined ? '' : ` -> ${JSON.stringify(got).slice(0, 600)}`}`); } };

const index = fs.readFileSync(new URL('../index.mjs', import.meta.url), 'utf8');
const routes = [...new Set([...index.matchAll(/^app\.get\('(\/api\/[^']+)'/gm)].map((m) => m[1]))];
check('the route list was read', routes.length > 250, routes.length);
check('index.mjs gives every gate the path as Express has it', /ReadAccess\.readRefusal\(\{ \.\.\.ask/.test(index) && /path: req\.path, query/.test(index) && /hidesMoneyOn\(req\.user, req\.path\)/.test(index) && /method: req\.method, path: req\.path, body: req\.body \|\| \{\} \}/.test(index) && /OWN_COMPANY_OPERATIONS_PATH\.test\(ReadAccess\.normalPath\(req\.path\)\)/.test(index));

const app = express();
const refuse = (res, r) => res.status(r.status).json({ error: r.error });
app.use('/api', (req, res, next) => {
  const r = ReadAccess.readRefusal({ user: req.user, method: req.method, path: req.path, query: req.query || {}, body: {}, can: (c) => (req.user.caps || []).includes(c), pageOpen: () => false });
  return r ? refuse(res, r) : next();
});
app.use('/api', (req, res, next) => {
  if (!DispatcherMoney.hidesMoneyOn(req.user, req.path)) return next();
  const json = res.json.bind(res); res.json = (b) => json(DispatcherMoney.withoutMoney(b)); return next();
});
app.use('/api/customer-operations', (req, res, next) => {
  const ask = { user: req.user, method: req.method, path: req.path, body: {} };
  const r = ServiceAccess.readRefusal({ ...ask, access: {} });
  if (r) return refuse(res, r);
  req.asked = ServiceAccess.caseAsked(ask);
  return next();
});
for (const p of routes) app.get(p, (req, res) => res.json({ route: p, id: req.params.id ?? null, asked: req.asked || null, rows: [{ party: 'X', amount: 12345, quantity: 3 }] }));

const hit = (user, url) => new Promise((done) => {
  const req = { method: 'GET', url, headers: {}, user };
  const res = { statusCode: 200, setHeader() {}, getHeader() {}, removeHeader() {}, end(b) { let body = null; try { body = JSON.parse(String(b)); } catch {  } done({ status: this.statusCode, body }); } };
  app.handle(req, res, () => done({ status: 404, body: null }));
});
const enc = (s) => s.replace(/[a-z0-9]/i, (c) => `%${c.charCodeAt(0).toString(16)}`);
const spellings = (p) => {
  const parts = p.split('/').slice(2); 
  const join = (x, api = '/api') => `${api}/${x.join('/')}`;
  return {
    upper: join(parts.map((x) => x.toUpperCase()), '/API'), mixed: join(parts.map((x) => x.replace(/^./, (c) => c.toUpperCase()))), slash: `${p}/`, mixedSlash: `${join(parts.map((x) => x.replace(/^./, (c) => c.toUpperCase())))}/`,
    two: join(['', ...parts]), twoEnd: `${p}//`, encodedFirst: join(parts.map((x, i) => (i ? x : enc(x)))), encodedLast: join(parts.map((x, i) => (i === parts.length - 1 ? enc(x) : x))), query: `${join(parts.map((x) => x.toUpperCase()))}?a=/b`,
  };
};

const dispatcher = { id: 5, role: 'Dispatcher' }, salesman = { id: 6, role: 'Salesman', name: 'S' }, accountant = { id: 7, role: 'Accountant', caps: ['viewAllSalesmen'] }, admin = { id: 1, role: 'Admin' };
const concrete = routes.map((p) => p.replace(/:[A-Za-z]+/g, '12'));
for (const user of [dispatcher, salesman]) {
  const leaks = []; let shut = 0, money = 0;
  for (const p of concrete) {
    const plain = await hit(user, p);
    if (plain.status === 403) shut++;
    const hidden = plain.status === 200 && plain.body.rows[0].amount === null;
    if (hidden) money++;
    for (const [how, url] of Object.entries(spellings(p))) {
      const r = await hit(user, url);
      if (plain.status === 403 && r.status === 200) leaks.push(`${how} ${url}`);
      if (hidden && r.status === 200 && r.body.rows[0].amount !== null) leaks.push(`money ${how} ${url}`);
    }
  }
  check(`${user.role}: no spelling opens a refused address or shows a hidden amount (${shut} refused, ${money} without money)`, shut > 20 && (user.role !== 'Dispatcher' || money > 10) && leaks.length === 0, leaks.slice(0, 8));
}
for (const user of [accountant, admin]) {
  const lost = [];
  for (const p of concrete) for (const how of ['upper', 'slash', 'mixed']) { const r = await hit(user, spellings(p)[how]); if (r.status !== 200 || r.body.rows[0].amount !== 12345) lost.push(`${how} ${p} ${r.status}`); }
  check(`${user.role}: every address still answers in every spelling Express knows`, lost.length === 0, lost.slice(0, 8));
}
for (const u of ['/api/DayBook', '/api/daybook/', '/api/CashBank', '/API/Trial-Balance/']) { check(`${u}: dispatcher refused, accountant passes`, (await hit(dispatcher, u)).status === 403 && (await hit(accountant, u)).status === 200); }

{
  const status = async (user, urls) => (await Promise.all(urls.map((u) => hit(user, u)))).map((r) => r.status);
  const shopMoney = ['/api/retailers', '/api/Retailers/', '/api/retailers/overview', '/api/retailers/12', '/api/retailers/12/unpaid-bills', '/api/RETAILERS/12/Sell-These/',
    '/api/home/needs-you', '/api/sales-order-lines?firm=Alpha&no=7', '/api/voucher/Alpha/12', '/api/voucher/Alpha/12/invoice.pdf', '/api/Voucher/Alpha/12/'];
  const d = await status(dispatcher, shopMoney);
  check('4: a dispatcher is refused the shop lists, shop page, unpaid bills, what to sell, needs-you, order lines and a bill with its PDF', d.every((s) => s === 403), d);
  const own = await status(dispatcher, ['/api/dispatch/orders', '/api/dispatch/orders/12', '/api/dispatch/bills/detail', '/api/shortages', '/api/stock', '/api/stock/item-prices']);
  check('4: his own screens still answer (dispatch, bills, shortages, stock)', own.every((s) => s === 200), own);
  const s = await status(salesman, shopMoney);
  check('4: a salesman still reads them (each route cuts them to his own shops)', s.every((x) => x === 200), s);
  const a = await status(accountant, shopMoney);
  check('4: an accountant still reads them', a.every((x) => x === 200), a);
  const analytics = ['/api/advanced-analytics/view', '/api/Advanced-Analytics/compare/', '/api/advanced-analytics/monthly-trend'];
  const an = [...await status(dispatcher, analytics), ...await status(salesman, analytics), ...await status(accountant, analytics), ...await status(admin, analytics)];
  check('4: Advanced Analytics (the whole business): dispatcher and salesman refused, accountant and Admin read it', an.join() === '403,403,403,403,403,403,200,200,200,200,200,200', an);
  const grant = (path, pages) => ReadAccess.readRefusal({ user: dispatcher, method: 'GET', path, can: () => false, pageOpen: (p) => p.some((x) => pages.includes(x)) }) ? 403 : 200;
  const g = [grant('/retailers/12', ['/retailer-360']), grant('/retailers/12/unpaid-bills', ['/retailer-360']), grant('/voucher/Alpha/12', ['/sales-orders']), grant('/home/needs-you', ['/priority-queue']), grant('/advanced-analytics/view', ['/advanced-analytics']), grant('/retailers', [])];
  check('4: the owner opening a page for the dispatcher opens what it reads; unpaid bills and what to sell stay shut', g.join() === '200,403,200,200,200,403', g);
  const one = { id: 7, role: 'Salesman', firmAccess: ['Alpha'] }, two = { id: 8, role: 'Salesman', firmAccess: ['Alpha', 'BETA'] };
  const fill = (user, path) => ReadAccess.missingFirm({ user, method: 'GET', path, query: {}, viewsAllFirms: false, namedFirms: user.firmAccess });
  check('4: needs-you and order lines with no company named: his one company, or "pick a company", never all', fill(one, '/home/needs-you')?.fill === 'Alpha' && fill(two, '/home/needs-you')?.status === 403 && fill(one, '/sales-order-lines')?.fill === 'Alpha' && fill(one, '/advanced-analytics/view')?.fill === 'Alpha', [fill(one, '/home/needs-you'), fill(two, '/home/needs-you')]);
}

const asked = async (url) => { const r = await hit(salesman, url); return [r.status, r.body?.asked?.kind || null, r.body?.asked?.id ?? null, Number(r.body?.id)].join(); };
for (const id of ['12', '%31%32', '12%20', '%2012', '012', '0xC', '1.2e1', '+12']) { const got = await asked(`/api/customer-operations/Complaints/${id}/Events`); check(`complaint "${id}" is asked for as number 12`, got === '200,complaint,12,12', got); }
check('a parcel and a file too', (await asked('/api/customer-operations/Replacement-Bundles/%31%32/items')) === '200,bundle,12,12' && (await asked('/api/customer-operations/ATTACHMENTS/12/download')) === '200,complaintFile,12,12');
{
  const r = await hit(dispatcher, '/api/customer-operations/COMPLAINTS/12/events');
  check('a dispatcher runs the service desk, so he reads it', r.status === 200 && Number(r.body?.id) === 12, r);
  const picker = await hit({ ...dispatcher, id: 9, role: 'Warehouse Picker' }, '/api/customer-operations/COMPLAINTS/12/events');
  check('a role without the service pages gets none of them', picker.status === 403, picker);
}
check('the lists under /documents, voice calls and candidates keep their own company in any spelling', ['/Voice-Calls/', '/voice-calls/5', '/Documents/3/download', '//ledger-candidates'].every((p) => /^\/(ledger-candidates|avatar-product-candidates|documents\/|voice-calls)/.test(ReadAccess.normalPath(p))));

const own = { id: 6, role: 'Salesman', firmAccess: ['Alpha'] };
const refused = (body, query, user = own, all = false) => Policy.askedFirms({ body, query }).some((f) => Policy.firmBoundaryViolation(user, f, all));
check('his own company in the body does not open another in the address, or the other way round', refused({ firm: 'Alpha' }, { firm: 'BETA' }) && refused({ firm: 'BETA' }, { firm: 'Alpha' }) && refused(undefined, { firm: ['Alpha', 'BETA'] }) && refused({ firm: 'Alpha' }, { firm: '__combined__' }));
check('his own company in both, in one, or nowhere is fine', !refused({ firm: 'Alpha' }, { firm: 'Alpha' }) && !refused(undefined, { firm: 'Alpha' }) && !refused({}, {}) && !refused({ firm: 'Alpha' }, {}));
check('a login for all companies may name two', !refused({ firm: 'BETA' }, { firm: '__combined__' }, { id: 1, role: 'Admin' }, true));

const askedBooks = [];
const acc = express();
acc.use('/api', (req, res, next) => {
  const all = Policy.viewsAllFirms(req.user, true);
  const bad = Policy.askedFirms(req).map((f) => Policy.firmBoundaryViolation(req.user, f, all)).find(Boolean)
    || ReadAccess.missingFirm({ user: req.user, method: req.method, path: req.path, query: req.query, viewsAllFirms: all, namedFirms: Policy.namedFirms(req.user) });
  if (bad?.fill) req.query.firm = bad.fill; else if (bad) return refuse(res, bad);
  return next();
});
mountAccountsRoutes(acc, { requireRole: () => (_q, _s, n) => n(), resolveWarehouses: (firm) => { askedBooks.push(firm); return []; } });
const books = (user, url) => new Promise((done) => {
  askedBooks.length = 0;
  const res = { statusCode: 200, setHeader() {}, getHeader() {}, removeHeader() {}, end() { done(askedBooks[0] || this.statusCode); } };
  acc.handle({ method: 'GET', url, headers: {}, user }, res, () => done('no route'));
});
const one = { id: 7, role: 'Accountant', firmAccess: ['Alpha'] }, two = { id: 8, role: 'Accountant', firmAccess: ['Alpha', 'BETA'] }, every = { id: 9, role: 'Accountant', firmAccess: [] };
for (const p of ['trial-balance', 'profit-loss', 'gst', 'gst/parties', 'gst/bills', 'gst/hsn', 'GST/HSN/']) {
  const got = [await books(one, `/api/accounts/${p}`), await books(two, `/api/accounts/${p}`), await books(every, `/api/accounts/${p}`), await books({ id: 1, role: 'Admin' }, `/api/accounts/${p}`)];
  check(`/accounts/${p}: one company = his own; two = asked to pick; all = all`, JSON.stringify(got) === JSON.stringify(['Alpha', 403, '__combined__', '__combined__']), got);
}
check('naming a company: his own opens, another and "all" do not', (await books(one, '/api/accounts/gst?firm=Alpha')) === 'Alpha' && (await books(one, '/api/accounts/gst?firm=BETA')) === 403 && (await books(one, '/api/accounts/gst?firm=__combined__')) === 403 && (await books(two, '/api/accounts/gst?firm=BETA')) === 'BETA');

console.log(`\ngatePaths: ${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log(fails.map((f) => ` - ${f}`).join('\n')); process.exit(1); }
process.exit(0);
