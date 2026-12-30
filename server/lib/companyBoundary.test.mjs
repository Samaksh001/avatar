// Walks every /api route in index.mjs as a person who may open one company only.
import fs from 'node:fs';
import Database from 'better-sqlite3';
import { openFamilies, keepOpen, recordsAsked, companyRefusal as serviceRefusal } from './serviceCompany.mjs';
import { setCaseCompany } from './replacementCompany.mjs';
import { firmTag } from './companyProfileCore.mjs';
import { createCompanyBoundary, ALL_ONLY, CLOSED, NO_COMPANY, PICK_FIRST } from './companyBoundary.mjs';

let pass = 0; const fails = [];
const check = (name, ok, extra) => { if (ok) pass++; else { fails.push(name); console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); } };

const db = new Database(':memory:');
for (const t of ['orders', 'canonical_order_drafts', 'retailer_visits', 'payment_holds', 'collection_promises', 'scheme_notices', 'schemes', 'ad_requests', 'tasks', 'sales_targets', 'account_confirmation_requests', 'offline_sync_queue']) {
  db.exec(`CREATE TABLE ${t} (id INTEGER PRIMARY KEY, firm TEXT, tally_company_name TEXT); INSERT INTO ${t} VALUES (1, 'Mine', NULL), (2, 'Theirs', NULL);`);
}
const boundary = createCompanyBoundary({
  companies: () => [{ key: 'mine-key', name: 'Mine' }, { key: 'theirs-key', name: 'Theirs' }],
  companyOpen: (user, names) => names.every((n) => user.firmAccess.some((f) => n === f || n === `${f.toLowerCase()}-key`)),
  viewsAll: (user) => user.role === 'Accountant' && !user.firmAccess.length,
  named: (user) => user.firmAccess, db: () => db,
});
const person = (firmAccess, role = 'Salesman') => ({ id: 9, role, firmAccess });
const one = person(['Mine']), none = person([]), two = person(['Mine', 'Other']);
const ask = (user, method, path, { query = {}, body = {} } = {}) => { const req = { method, path, query: { ...query }, body: { ...body }, user }; return { bad: boundary.refusal(req), req }; };

const index = fs.readFileSync(new URL('../index.mjs', import.meta.url), 'utf8');
const routes = [...index.matchAll(/app\.(get|post|put|patch|delete)\('\/api(\/[^']+)'/g)].map((m) => [m[1].toUpperCase(), m[2]]);
check('the routes were found', routes.length > 700, routes.length);
const wide = [], half = [];
for (const [method, route] of routes) {
  const path = route.replace(/:firm\b/g, 'Mine').replace(/:[A-Za-z]+/g, '999');
  for (const name of ['Theirs', 'theirs-key']) {
    if (ask(one, method, path, { query: { firm: name } }).bad?.status !== 403) wide.push(`${method} ${route} ?firm`);
    if (ask(one, method, path, { query: { firm: 'Mine', company: name } }).bad?.status !== 403) wide.push(`${method} ${route} ?company`);
    if (method !== 'GET' && route !== '/sync/batch' && ask(one, method, path, { body: { rows: [{ firm: name }] } }).bad?.status !== 403) wide.push(`${method} ${route} body row`);
  }
  if (/:firm\b/.test(route) && ask(one, method, route.replace(/:firm\b/g, 'Theirs').replace(/:[A-Za-z]+/g, '999')).bad?.status !== 403) half.push(`${method} ${route}`);
}
check('no route takes another company, by name or key, in the address, the query or a row', !wide.length, wide);
check('no route takes another company in its path', !half.length, half);

for (const path of ['/dispatch/transport-report', '/dispatch/firm-wise', '/shortages/lost-revenue', '/shortages/breakdown', '/retailers/overview', '/orders/overview', '/orders/stock-items', '/credit-control/overview', '/sales-targets', '/replacement-ratio', '/outstanding/ageing', '/audit/unified']) {
  if (!routes.some(([m, r]) => m === 'GET' && r === path)) continue;
  const mine = ask(one, 'GET', path);
  check(`${path}: the company left out means his one company`, !mine.bad && (mine.req.query.firm === 'Mine'), mine.bad || mine.req.query);
  check(`${path}: no company ticked is refused`, ask(none, 'GET', path).bad?.error === NO_COMPANY.error);
  check(`${path}: two companies ticked must pick one`, ask(two, 'GET', path).bad?.error === PICK_FIRST.error);
}
const wrote = ask(one, 'POST', '/orders', { body: { retailer: 'X' } });
check('a new order without a company goes to his own', !wrote.bad && wrote.req.body.firm === 'Mine');

for (const base of ['/orders', '/order-drafts', '/field-force/visits', '/credit-control/payment-holds', '/schemes/notices', '/schemes', '/advertisement/requests', '/tasks', '/sales-targets', '/account-confirmation/requests', '/sync/queue']) {
  check(`${base}/2 of another company is refused`, ask(one, 'POST', `${base}/2/status`).bad?.error === CLOSED.error || ask(one, 'GET', `${base}/2`).bad?.error === CLOSED.error);
  check(`${base}/1 of his own opens`, !ask(one, 'GET', `${base}/1`).bad);
}
check('an order number in the body is checked too', ask(one, 'POST', '/collections/queue', { body: { firm: 'Mine', orderId: 2 } }).bad?.error === CLOSED.error);
const shop = Buffer.from('Theirs::Some Shop').toString('base64url');
check('a shop number of another company is refused in the path', ask(one, 'GET', `/retailers/${shop}`).bad?.error === CLOSED.error);
check('and in a list', ask(one, 'POST', '/retailers/formula-recalculate', { body: { firm: 'Mine', retailerIds: [shop] } }).bad?.error === CLOSED.error);

const list = { rows: [{ firm: 'Mine', n: 1 }, { firm: 'Theirs', n: 2 }], total: 2 };
check('rows of another company are left out of an answer', boundary.cleaned(one, list).rows.length === 1 && list.rows.length === 2);
check('the Admin is never stopped', !ask(person([], 'Admin'), 'GET', '/orders/2').bad);
check('a login with all-company rights is not stopped', !ask(person([], 'Accountant'), 'GET', '/dispatch/firm-wise', { query: { firm: 'Theirs' } }).bad);

{ // the service book is shared, but each replacement and complaint keeps its own company
  const book = new Database(':memory:');
  book.exec(`CREATE TABLE service_complaints (id INTEGER PRIMARY KEY, company TEXT NOT NULL DEFAULT '');
    CREATE TABLE replacement_cases (id INTEGER PRIMARY KEY, firm TEXT); CREATE TABLE replacement_bundles (id INTEGER PRIMARY KEY, firm TEXT, replacement_id INTEGER);
    CREATE TABLE service_attachments (id INTEGER PRIMARY KEY, complaint_id INTEGER); CREATE TABLE replacement_attachments (id INTEGER PRIMARY KEY, replacement_id INTEGER);
    CREATE TABLE service_visit_records (id INTEGER PRIMARY KEY, complaint_id INTEGER); CREATE TABLE service_spare_requests (id INTEGER PRIMARY KEY, complaint_id INTEGER); CREATE TABLE service_spare_reservations (id INTEGER PRIMARY KEY, complaint_id INTEGER);
    CREATE TABLE customer_operation_documents (id INTEGER PRIMARY KEY, entity_type TEXT, entity_id TEXT);
    INSERT INTO service_complaints VALUES (1, 'Mine Traders'), (2, 'शर्मा & Sons'), (3, '');
    INSERT INTO replacement_cases VALUES (1, '__service__'), (2, '__service__'), (3, '__service__'); INSERT INTO replacement_bundles VALUES (1, '__service__', 1), (2, '__service__', 2);`);
  for (const t of ['service_attachments', 'replacement_attachments', 'service_visit_records', 'service_spare_requests', 'service_spare_reservations']) book.exec(`INSERT INTO ${t} VALUES (1, 1), (2, 2)`);
  book.exec("INSERT INTO customer_operation_documents VALUES (1, 'replacement', '1'), (2, 'replacement', '2')");
  setCaseCompany(1, 'Mine Traders', book); setCaseCompany(2, 'शर्मा & Sons', book);
  const firms = [{ key: 'Mine Traders', name: 'Mine Traders' }, { key: 'शर्मा & Sons', name: 'शर्मा & Sons' }];
  const mine = openFamilies(firms, (n) => n === 'Mine Traders');
  check('a login that opens every company is not cut', openFamilies(firms, () => true) === null);
  check('only cases of his own company are listed', keepOpen([{ id: 1 }, { id: 2 }, { id: 3 }], mine, 'case', undefined, book).map((r) => r.id).join() === '1');
  check('a complaint with no company is shared', keepOpen([{ id: 1 }, { id: 2 }, { id: 3 }], mine, 'complaint', undefined, book).map((r) => r.id).join() === '1,3');
  const to = (path, body = {}) => serviceRefusal({ path, body }, mine, book)?.status || 0;
  for (const p of ['/replacements/N/company', '/replacements/N/edit', '/replacement-bundles/N/follow-ups', '/complaints/N/status', '/attachments/N/download', '/replacement-attachments/N/download', '/service-visits/N/status', '/spare-requests/N/status', '/spare-reservations/N/finish', '/documents/N/download']) {
    check(`${p}: of another company is refused, his own opens`, to(p.replace('N', '2')) === 403 && to(p.replace('N', '1')) === 0);
  }
  check('a case number in the body is checked too', to('/replacement-bundles', { replacementId: 2 }) === 403 && to('/spare-requests', { complaintId: 2 }) === 403 && to('/documents/generate', { kind: 'replacement-label', entityId: 2 }) === 403);
  check('a number that does not exist is left to the page', to('/replacements/99/edit') === 0);
  // Any new route with a record number must say which record it is.
  const SHARED = /^\/customer-operations\/(service-centres|service-products|complaint-trash|replacement-trash|voice-calls)\//;
  const open = routes.filter(([, r]) => /^\/customer-operations\/[^:]+\/:/.test(r) && !SHARED.test(r)).filter(([, r]) => { let hit = 0; try { hit = recordsAsked({ path: r.replace('/customer-operations', '').replace(/:[A-Za-z]+/, '2') }, book).length; } catch { hit = 1; } return !hit; }).map((x) => x.join(' '));
  check('every service route with a record number is checked', !open.length, open);
}

// Pages that add up every company, and the records found through another record.
for (const p of ['/price-book/margins', '/price-book/links/auto', '/expense-ratio', '/expense-ratio/tally', '/service-cost/lists', '/distribution-scheme', '/product-link', '/invoice-letterheads', '/retailer-insights']) {
  check(`${p}: a login of one company is told it adds up every company`, ask(one, 'GET', p, { query: { firm: 'Mine' } }).bad?.error === ALL_ONLY.error);
  check(`${p}: a login that opens every company gets it`, !ask(person(['Mine', 'Theirs']), 'GET', p).bad && !ask(person([], 'Accountant'), 'GET', p).bad);
}
check('the salesman still opens his own scheme page', !ask(one, 'GET', '/distribution-scheme/mine').bad);
db.exec(`CREATE TABLE IF NOT EXISTS wa_conversations (id INTEGER PRIMARY KEY, firm TEXT); INSERT OR REPLACE INTO wa_conversations (id, firm) VALUES (1, 'Mine'), (2, 'Theirs');
  CREATE TABLE wa_handovers (id INTEGER PRIMARY KEY, conversation_id INTEGER); INSERT INTO wa_handovers VALUES (11, 1), (12, 2);
  CREATE TABLE wa_intent_log (id INTEGER PRIMARY KEY, conversation_id INTEGER); INSERT INTO wa_intent_log VALUES (11, 1), (12, 2);
  CREATE TABLE competitor_reports (id INTEGER PRIMARY KEY, firm TEXT); INSERT INTO competitor_reports VALUES (11, 'Mine'), (12, 'Theirs');`);
for (const [p, end] of [['/whatsapp/handovers', '/resolve'], ['/whatsapp/intents', '/review'], ['/competitor-reports', '/move'], ['/competitor-reports', '/media/1']]) {
  check(`${p}/12${end} of another company is refused, his own opens`, ask(one, 'POST', `${p}/12${end}`).bad?.error === CLOSED.error && !ask(one, 'POST', `${p}/11${end}`).bad);
}
{ // the list as it leaves the server; Express puts /api back into req.path before the answer goes out
  let sent; const res = { statusCode: 200, status() { return this; }, json: (b) => { sent = b; } };
  const req = { method: 'GET', path: '/whatsapp/handovers', query: {}, body: {}, user: one };
  boundary.middleware(req, res, () => { req.path = '/api/whatsapp/handovers'; res.json({ rows: [{ id: 11, conversationId: 1 }, { id: 12, conversationId: 2 }] }); });
  check('handovers of another company\'s chats are not listed', sent.rows.length === 1 && sent.rows[0].id === 11, sent);
}
for (const as of ['THEIRS', ' theirs ', 'Theirs-Key']) check(`"${as}" is still the other company`, ask(one, 'GET', '/orders', { query: { company: as } }).bad?.error === CLOSED.error);
check('his own company in capitals stays open', !ask(one, 'GET', '/dispatch/firm-wise', { query: { firm: 'MINE' } }).bad);
const names = boundary.cleaned(one, { books: ['Mine', 'Theirs'], byFirm: { Mine: 1, Theirs: 2 }, users: [{ firms: ['Theirs', 'Mine'] }], notes: ['Theirs'] });
check('company names and figures per company go out without the closed ones', names.books.join() === 'Mine' && names.byFirm.Theirs === undefined && names.byFirm.Mine === 1 && names.users[0].firms.join() === 'Mine' && names.notes.length === 1, names);
for (const r of ["app.post('/api/service-logins', requirePerm('manageUsers'), serviceLoginRoute((S, req) => { phoneAppsMore(", "app.post('/api/service-logins/:id', requirePerm('manageUsers'), serviceLoginRoute((S, req) => { mayChangeLogins("]) check('a service login needs a login that opens every company', index.includes(r));
check('phone app companies are checked with every saved login', index.includes('phoneAppsMore(req, target?.id, body.phoneApps || null)'));

// The year in a Tally company name is not another company; a town or a number is.
for (const [name, tag] of [['Quasar Traders - (from 1-Apr-25)', 'Quasar Traders'], ['Quasar Traders (2025-26)', 'Quasar Traders'], ['गुप्ता & सन्स - (from 1-Apr-26)', 'गुप्ता & सन्स'], ['Quasar Traders (Jaipur)', 'Quasar Traders (Jaipur)'], ['Quasar Traders 2', 'Quasar Traders 2']]) {
  check(`"${name}" is the company "${tag}"`, firmTag(name) === tag, firmTag(name));
}

// What is written on a shop is only for a shop in that company's books.
for (const r of ["app.post(['/api/retailers/:id/:part(profile|notes|tags|score-override)', '/api/retailers/:id/tags/delete'], requireAuth, (req, res, next) => {", 'needsShop(req.body.firm, req.body.retailerLedgerName) || Collections.schedule(', 'needsShop(req.body.firm, req.body.retailerLedgerName) || Collections.upsertContactPreference(', 'needsShop(req.body.firm, req.body.retailerLedgerName)) || Assignment.setManualAssignment(', 'needsShop(req.body.firm, req.body.retailerLedgerName)) || WhatsApp.linkRetailer(']) {
  check(`shop checked: ${r.slice(0, 60)}`, index.includes(r));
}

// Shop logins and shop messages: the company of every shop named is checked.
for (const r of ['/api/retailer-accounts/:id/edit', '/api/retailer-accounts/:id/active', '/api/retailer-notifications']) {
  check(`${r}: another company's shop is refused`, index.includes(`app.post('${r}', requirePerm('manageUsers'), shopLoginOpen,`));
}

console.log(`companyBoundary: ${pass} passed, ${fails.length} failed (${routes.length} routes)`);
if (fails.length) process.exit(1);
