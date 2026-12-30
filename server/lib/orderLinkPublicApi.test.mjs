import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : ' -> ' + JSON.stringify(detail)); }
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..');
const TEST_ROOT = path.join(repoRoot, 'test-data-roots', 'order-link-tests');
const PREP_DB = path.join(repoRoot, 'test-data-roots', 'order-link-copy', 'avatar_meta.db');
const MIRRORS = path.join(repoRoot, 'test-data-roots', 'mirrors-testing');
const ALPHA = 'Alpha Electricals Testing';
const BETA = 'Beta Pipes Testing';

if (!fs.existsSync(MIRRORS) || (!fs.existsSync(path.join(TEST_ROOT, 'avatar_meta.db')) && !fs.existsSync(PREP_DB))) {
  console.log('  SKIP  the Testing mirrors or the prepared metadata copy are not on this PC; nothing to run against');
  process.exit(0);
}
fs.mkdirSync(TEST_ROOT, { recursive: true });
if (!fs.existsSync(path.join(TEST_ROOT, 'avatar_meta.db'))) fs.copyFileSync(PREP_DB, path.join(TEST_ROOT, 'avatar_meta.db'));
fs.writeFileSync(path.join(TEST_ROOT, '.avatar-test-root-marker.json'), JSON.stringify({
  purpose: 'disposable copy for orderLinkPublicApi.test.mjs',
  note: 'Safe to delete. A copy of test-data-roots/order-link-copy/avatar_meta.db; the test places orders in it.',
}, null, 2));
const SECRET = crypto.randomBytes(24).toString('base64url');
const COMPANY_MAP = { [ALPHA]: 'alphademo2', [BETA]: 'betademo2', default: 'alphademo2' };
function writeSettings({ map = true } = {}) {
  fs.writeFileSync(path.join(TEST_ROOT, 'settings.json'), JSON.stringify({
    dataPath: MIRRORS.replace(/\\/g, '/'),
    publicAppUrl: '',
    nativeCloudSyncSecret: SECRET,
    ...(map ? { nativeCloudCompanyMap: COMPANY_MAP } : {}),
  }, null, 2));
}
writeSettings();
process.env.NODE_ENV = 'test';
process.env.AVATAR_TEST_DATA_ROOT = TEST_ROOT;
process.env.AVATAR_DATA_ROOT = TEST_ROOT;
delete process.env.NATIVE_PREVIEW_SYNC_SECRET;

const { DATA_ROOT } = await import('../appPaths.mjs');
const { assertTestEnvironment } = await import('./testEnvironmentGuard.mjs');
assertTestEnvironment();
if (path.resolve(DATA_ROOT).toLowerCase() !== path.resolve(TEST_ROOT).toLowerCase()) throw new Error(`REFUSING TO RUN: DATA_ROOT is ${DATA_ROOT}`);
if (path.resolve(DATA_ROOT).toLowerCase().startsWith(path.join(repoRoot, 'data').toLowerCase())) throw new Error('REFUSING TO RUN: DATA_ROOT is the live data folder');

const { META_DB, openMetaDb } = await import('./metaDb.mjs');
if (path.resolve(META_DB).toLowerCase() !== path.join(path.resolve(TEST_ROOT), 'avatar_meta.db').toLowerCase()) throw new Error(`REFUSING TO RUN: metadata database is ${META_DB}`);
const WarehouseRuntime = await import('./warehouse.mjs');
const listed = WarehouseRuntime.listCompanies().companies || [];
if (listed.length === 0 || !listed.every((c) => /Testing$/.test(c.name) && path.resolve(c.dbPath).toLowerCase().startsWith(path.resolve(MIRRORS).toLowerCase()))) {
  throw new Error(`REFUSING TO RUN: the data path shows ${JSON.stringify(listed.map((c) => c.name))}`);
}

const Api = await import('./orderLinkPublicApi.mjs');
const OrderLink = await import('./orderLink.mjs');
const Orders = await import('./orderManagement.mjs');
const { sealOrderLink, openOrderLink } = await import('../../cloud/shared/orderLink.mjs');
const { PUBLIC_API, isPublicApiPath } = await import('./apiPolicy.mjs');
const { MAX_BODY_BYTES, ORDER_LINK_MESSAGES: MSG } = Api;
const ordersOf = (params) => Orders.listOrders(params).rows; 

const servers = [];
async function serve(app) {
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  servers.push(server);
  return `http://127.0.0.1:${server.address().port}`;
}
function makeApp(deps = {}, { globalJson = true } = {}) {
  const app = express();
  if (globalJson) app.use(express.json({ limit: '20mb' }));
  const api = Api.mountOrderLinkPublicApi(app, { log: { log() {}, warn() {}, error() {} }, ...deps });
  app.use('/api', (req, res) => res.status(404).json({ error: `No route: ${req.method} ${req.originalUrl}` }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => res.status(err.status || 500).json({ error: 'global handler' }));
  return { app, api };
}
async function call(base, method, route, { token, body, raw, headers = {} } = {}) {
  const res = await fetch(`${base}${route}`, {
    method,
    headers: { ...(token ? { 'x-avatar-order-link': token } : {}), ...(body !== undefined || raw !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
    body: raw !== undefined ? raw : (body === undefined ? undefined : JSON.stringify(body)),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {  }
  return { status: res.status, json, text, headers: res.headers };
}
const CATALOGUE = '/api/public/order-link/catalogue';
const PLACE = '/api/public/order-link/place';
const seal = (companyId, ledger, opts) => sealOrderLink({ companyId, ledger }, SECRET, opts);
const runId = crypto.randomBytes(6).toString('hex');
const rid = (label) => `t${runId}-${label}`.slice(0, 40);

console.log('\nThe page and the server agree on the paths, the header and the 401');
{
  const page = fs.readFileSync(path.join(repoRoot, 'src', 'pages', 'orderLink', 'OrderLinkPage.tsx'), 'utf8');
  check('the page calls the catalogue path we answer', page.includes(`'${CATALOGUE}'`));
  check('the page calls the place path we answer', page.includes(`'${PLACE}'`));
  check('the page sends the link in the header we read', page.includes(`'${Api.ORDER_LINK_HEADER}'`));
  check('the page reads HTTP 401 and expired:true as an expired link', /expired\s*=\s*!!data\?\.expired\s*\|\|\s*res\.status\s*===\s*401/.test(page));
  check('the page sends requestId, note and items as {name, qty}', /requestId:\s*requestId\.current,\s*note,\s*items:\s*lines\.map\(\(\[name, qty\]\)\s*=>\s*\(\{\s*name,\s*qty\s*\}\)\)/.test(page));
  check('the page GETs the catalogue and POSTs the order', /method:\s*body\s*\?\s*'POST'\s*:\s*'GET'/.test(page));
  check('both public paths are exported for the allowlist, relative to /api',
    Api.PUBLIC_ORDER_LINK_PATHS.length === 2 && Api.PUBLIC_ORDER_LINK_PATHS.every((p) => `/api${p}` === CATALOGUE || `/api${p}` === PLACE));
  check('the allowlist entries are exact paths, not a prefix', Api.PUBLIC_ORDER_LINK_PATHS.every((p) => !p.endsWith('/order-link') && !p.includes('*')));
  const wired = Api.PUBLIC_ORDER_LINK_PATHS.every((p) => PUBLIC_API.includes(p));
  if (!wired) console.log('  NOTE  apiPolicy.PUBLIC_API does not list the order-link paths yet (apply the proposed diff); the routes work without it only while mounted before the deny-by-default gate');
  else check('apiPolicy.PUBLIC_API lists exactly the exported paths', Api.PUBLIC_ORDER_LINK_PATHS.every((p) => isPublicApiPath(p)) && !isPublicApiPath('/public/order-link/other'));
}

console.log('\nA link\'s company slug becomes an office firm');
{
  const firms = [
    { key: 'Beta Pipes', name: 'Beta Pipes' },
    { key: 'Alpha Electricals From 15-Sep', name: 'Alpha Electricals From 15-Sep' },
    { key: 'Alpha Electricals 15', name: 'Alpha Electricals 15' },
    { key: ALPHA, name: ALPHA },
    { key: BETA, name: BETA },
    { key: 'Folder A', name: 'Acme Traders' },
  ];
  const all = () => ({ ok: true, companies: firms });
  const to = (id, extra = {}) => Api.resolveOrderLinkFirm(id, { listCompanies: all, ...extra });
  check('the table holds only the two demo ids', Object.keys(Api.DEFAULT_COMPANY_FIRMS).join() === 'alphademo2,betademo2');
  for (const [slug, firm] of [['beta-pipes', 'Beta Pipes'], ['alpha-electricals-from-15-sep', 'Alpha Electricals From 15-Sep'], ['alpha-electricals-15', 'Alpha Electricals 15']]) check(`${slug} is found in the company list`, to(slug)?.firm === firm);
  check('a company this app never heard of works too', Api.resolveOrderLinkFirm('nandan-traders', { listCompanies: () => ({ companies: [{ key: 'Nandan Traders', name: 'Nandan Traders' }] }) })?.firm === 'Nandan Traders');
  for (const [slug, firm] of Object.entries(Api.DEFAULT_COMPANY_FIRMS)) check(`${slug} -> ${firm}`, to(slug)?.firm === firm);
  check('a slug is read in any case', to('AlphaDemo2')?.firm === ALPHA);
  check('an office firm name is accepted directly', to('Alpha Electricals 15')?.firm === 'Alpha Electricals 15' && to('alpha electricals testing')?.firm === ALPHA);
  check('so is a company folder key, and the key is what comes back', to('Folder A')?.firm === 'Folder A' && to('Acme Traders')?.firm === 'Folder A' && to('Acme Traders')?.name === 'Acme Traders');
  check('the slug of an office name works (what the bot seals with no map entry)', to('alpha-electricals-testing')?.firm === ALPHA && to('acme-traders')?.firm === 'Folder A');
  check('an unknown slug maps to nothing', to('nobody-here') === null);
  check('the combined view and empty values map to nothing', to('__combined__') === null && to('') === null && to(undefined) === null && to('  ') === null);
  check('a mapped firm this server does not have maps to nothing', Api.resolveOrderLinkFirm('beta-pipes', { listCompanies: () => ({ ok: true, companies: [{ key: ALPHA, name: ALPHA }] }) }) === null);
  check('a company list that fails maps to nothing, not a throw', Api.resolveOrderLinkFirm('alphademo2', { listCompanies: () => { throw new Error('disk'); } }) === null);
  check('the table can be overridden (object)', to('brand-new', { companyFirms: { 'brand-new': 'Alpha Electricals 15' } })?.firm === 'Alpha Electricals 15');
  check('the table can be overridden (Map), and an override beats a default', to('alphademo2', { companyFirms: new Map([['alphademo2', 'Alpha Electricals 15']]) })?.firm === 'Alpha Electricals 15');
  check('an empty override switches a default off', to('betademo2', { companyFirms: { betademo2: '' } }) === null);
  check('an override naming an unknown firm maps to nothing', to('brand-new', { companyFirms: { 'brand-new': 'No Such Firm' } }) === null);
  check('the exported default table is frozen', Object.isFrozen(Api.DEFAULT_COMPANY_FIRMS));
}

console.log('\nEach slug reaches the right company (recording stand-in for the books)');
{
  const seen = [];
  const orderLink = {
    catalogueFor: (args) => { seen.push({ op: 'catalogue', ...args }); return { ok: true, shop: args.ledger, company: args.firm, items: [], usual: [], brands: [] }; },
    placeOrder: (args) => { seen.push({ op: 'place', ...args }); return { ok: true, orderNumber: 'SO-FAKE', lines: args.items.length, submitted: true }; },
  };
  const firms = Object.values(Api.DEFAULT_COMPANY_FIRMS).map((n) => ({ key: n, name: n }));
  const { app } = makeApp({ getSecret: () => SECRET, orderLink, listCompanies: () => ({ ok: true, companies: firms }), catalogueCacheMs: 0 });
  const base = await serve(app);
  for (const [slug, firm] of Object.entries(Api.DEFAULT_COMPANY_FIRMS)) {
    seen.length = 0;
    const r = await call(base, 'GET', CATALOGUE, { token: await seal(slug, 'Some Shop') });
    check(`catalogue for ${slug} asks for ${firm}`, r.status === 200 && seen.length === 1 && seen[0].firm === firm && seen[0].ledger === 'Some Shop', { status: r.status, seen });
  }
  seen.length = 0;
  const p = await call(base, 'POST', PLACE, { token: await seal('betademo2', 'Some Shop'), body: { requestId: rid('map-place'), items: [{ name: 'X', qty: 2 }] } });
  check('place for betademo2 goes to its Testing company and the sealed shop', p.status === 200 && seen.length === 1 && seen[0].firm === BETA && seen[0].ledger === 'Some Shop', { status: p.status, seen });
  seen.length = 0;
  const unknown = await call(base, 'GET', CATALOGUE, { token: await seal('no-such-company', 'Some Shop') });
  check('a valid link for a company this server lacks is "not valid any more" (404), and no books are read', unknown.status === 404 && unknown.json?.ok === false && unknown.json?.error === MSG.notValidAnyMore && seen.length === 0, unknown.json);
  check('and the page shows that as an error, not as an expired link', unknown.json?.expired !== true && unknown.status !== 401);
  const unknownPlace = await call(base, 'POST', PLACE, { token: await seal('no-such-company', 'Some Shop'), body: { requestId: rid('map-unknown'), items: [{ name: 'X', qty: 1 }] } });
  check('placing for it is a 400 and creates nothing', unknownPlace.status === 400 && unknownPlace.json?.ok === false && seen.length === 0, unknownPlace.json);
  const { app: overridden } = makeApp({ getSecret: () => SECRET, orderLink, listCompanies: () => ({ ok: true, companies: firms }), companyFirms: { 'my-slug': 'Alpha Electricals 15' } });
  const base2 = await serve(overridden);
  seen.length = 0;
  const viaOverride = await call(base2, 'GET', CATALOGUE, { token: await seal('my-slug', 'Some Shop') });
  check('deps.companyFirms adds a slug', viaOverride.status === 200 && seen[0]?.firm === 'Alpha Electricals 15');
}

console.log('\nThe real books (Alpha Electricals Testing, over the disposable copy)');
const [wh] = WarehouseRuntime.resolveWarehouses(ALPHA);
const shops = [];
for (const ledger of wh.ledgerByName.values()) {
  const c = OrderLink.catalogueFor({ firm: ALPHA, ledger: ledger.name });
  if (c.ok && c.usual.length >= 1) shops.push({ name: c.shop, usual: c.usual.map((u) => u.n), all: c.items });
  if (shops.length === 2) break;
}
const [shopA, shopB] = shops;
if (!shopA || !shopB) throw new Error('the Testing books have no two shops with a buying history');
{
  const db = openMetaDb();
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'retailer_link_orders'").get()) {
    db.prepare('DELETE FROM retailer_link_orders WHERE firm = ? AND ledger IN (?, ?)').run(ALPHA, shopA.name, shopB.name);
  }
  db.close();
}
const roomy = { catalogueIp: { windowMs: 60_000, max: 100000 }, placeIp: { windowMs: 60_000, max: 100000 }, invalidIp: { windowMs: 60_000, max: 100000 } };
const { app: realApp, api: realApi } = makeApp({ rateLimits: roomy });
const base = await serve(realApp);

console.log('\nA valid link opens the catalogue');
{
  const token = await seal('alphademo2', shopA.name);
  const r = await call(base, 'GET', CATALOGUE, { token });
  check('200 with ok:true', r.status === 200 && r.json?.ok === true, { status: r.status, body: r.text.slice(0, 200) });
  check('names the shop from the link and the company', r.json?.shop === shopA.name && r.json?.company === ALPHA, { shop: r.json?.shop, company: r.json?.company });
  check('items are {n, b, c, u} and nothing else (no prices, no stock)', r.json?.items?.length > 100 && r.json.items.every((i) => Object.keys(i).sort().join() === 'b,c,n,u'));
  check('usual is [{n, q}] of items on the list', r.json?.usual?.length >= 1 && r.json.usual.every((u) => typeof u.n === 'string' && typeof u.q === 'number' && r.json.items.some((i) => i.n === u.n)));
  check('brands is a list of strings', Array.isArray(r.json?.brands) && r.json.brands.length > 0 && r.json.brands.every((b) => typeof b === 'string'));
  check('the answer is not cached by anyone downstream', /no-store/.test(r.headers.get('cache-control') || ''));
  check('it is the same answer the office function gives', JSON.stringify(r.json?.usual) === JSON.stringify(OrderLink.catalogueFor({ firm: ALPHA, ledger: shopA.name }).usual));
  check('no price or stock fields anywhere in the answer', !/"(rate|price|sellingPrice|closingQty|stock|amount|outstanding|balance)"\s*:/i.test(r.text));
  const again = await call(base, 'GET', CATALOGUE, { token: await seal('alphademo2', shopA.name) });
  check('asked again with a fresh link for the same shop, it answers the same (from the short cache)', again.status === 200 && again.text === r.text && realApi.catalogueCache.size >= 1);
}

console.log('\nAnother shop\'s link shows only that shop');
{
  const a = await call(base, 'GET', CATALOGUE, { token: await seal('alphademo2', shopA.name) });
  const b = await call(base, 'GET', CATALOGUE, { token: await seal('alphademo2', shopB.name) });
  check('shop B\'s link says shop B', b.json?.shop === shopB.name);
  check('B\'s answer never names A (and A\'s never names B)', !b.text.includes(shopA.name) && !a.text.includes(shopB.name));
  check('"my items" are each shop\'s own', JSON.stringify(a.json.usual.map((u) => u.n)) === JSON.stringify(OrderLink.catalogueFor({ firm: ALPHA, ledger: shopA.name }).usual.map((u) => u.n))
    && JSON.stringify(b.json.usual.map((u) => u.n)) === JSON.stringify(OrderLink.catalogueFor({ firm: ALPHA, ledger: shopB.name }).usual.map((u) => u.n)));
  const spoof = await call(base, 'GET', `${CATALOGUE}?ledger=${encodeURIComponent(shopB.name)}&firm=${encodeURIComponent('Alpha Electricals 15')}`, { token: await seal('alphademo2', shopA.name), headers: { 'x-ledger': shopB.name } });
  check('a ledger or firm in the query or headers changes nothing', spoof.status === 200 && spoof.json?.shop === shopA.name && spoof.json?.company === ALPHA);
  const gone = await call(base, 'GET', CATALOGUE, { token: await seal('alphademo2', 'No Such Retailer Ltd') });
  check('a link whose shop is not in the books is "not valid any more" (404)', gone.status === 404 && gone.json?.ok === false && gone.json?.error === MSG.notValidAnyMore, gone.json);
  check('and says nothing about any shop', !/items|usual|brands/.test(gone.text));
}

console.log('\nAn expired or wrong link is the "link expired" the page shows');
{
  const stale = await seal('alphademo2', shopA.name, { now: Date.now() - 8 * 86400000 });
  const late = await call(base, 'GET', CATALOGUE, { token: stale });
  check('expired: HTTP 401', late.status === 401);
  check('expired: {ok:false, expired:true} with the WhatsApp sentence', late.json?.ok === false && late.json?.expired === true && late.json?.error === 'This order link has expired. Send "order" to Avatar on WhatsApp for a new one.', late.json);
  const latePlace = await call(base, 'POST', PLACE, { token: stale, body: { requestId: rid('stale'), items: [{ name: shopA.all[0].n, qty: 1 }] } });
  check('expired: placing is refused the same way', latePlace.status === 401 && latePlace.json?.expired === true);
  const wrongSecret = await sealOrderLink({ companyId: 'alphademo2', ledger: shopA.name }, 'another-secret');
  const tampered = (await seal('alphademo2', shopA.name)).replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'));
  const invalid = [
    ['a token sealed with another secret', wrongSecret],
    ['a tampered token', tampered],
    ['rubbish', 'not a token!'],
    ['a made-up token', crypto.randomBytes(48).toString('base64url')],
    ['no token at all', ''],
    ['an over-long token', 'A'.repeat(1100)],
  ];
  for (const [label, token] of invalid) {
    const get = await call(base, 'GET', CATALOGUE, { token });
    const post = await call(base, 'POST', PLACE, { token, body: { requestId: rid('bad'), items: [{ name: 'X', qty: 1 }] } });
    check(`${label}: 401 "not valid", not expired (catalogue and place)`,
      get.status === 401 && post.status === 401 && get.json?.ok === false && post.json?.ok === false && !get.json?.expired && !post.json?.expired
      && get.json?.error === 'This order link is not valid. Ask Avatar on WhatsApp for a new one.', { get: get.json, post: post.json });
  }
  check('a staff Bearer token is no substitute for a link', (await call(base, 'GET', CATALOGUE, { headers: { authorization: 'Bearer abc' } })).status === 401);
  const books = OrderLink.catalogueFor({ firm: ALPHA, ledger: shopA.name });
  check('none of that opened or changed the books', books.ok === true);
}

console.log('\nPlacing an order');
const placed = [];
{
  const token = await seal('alphademo2', shopA.name);
  const items = [{ name: shopA.all[0].n, qty: 3 }, { name: shopA.all[1].n, qty: 2.5 }];
  const idOne = rid('one');
  const before = ordersOf({ firm: ALPHA, retailerLedgerName: shopA.name }).length;
  const otherBefore = ordersOf({ firm: ALPHA, retailerLedgerName: shopB.name }).length;
  const r = await call(base, 'POST', PLACE, { token, body: { requestId: idOne, note: 'send by Tuesday', items, ledger: shopB.name, firm: 'Alpha Electricals 15', retailer: shopB.name } });
  check('200 {ok, orderNumber, lines, submitted}', r.status === 200 && r.json?.ok === true && /\S/.test(r.json?.orderNumber || '') && r.json?.lines === 2 && r.json?.submitted === true, r.json);
  check('and nothing more than that is sent back', Object.keys(r.json || {}).sort().join() === 'lines,ok,orderNumber,submitted', Object.keys(r.json || {}));
  const rows = ordersOf({ firm: ALPHA, retailerLedgerName: shopA.name });
  const mine = rows.find((o) => o.order_number === r.json?.orderNumber);
  check('the order is readable through the office order reader', !!mine && rows.length === before + 1, { rows: rows.length, before });
  const detail = mine ? Orders.getOrderDetail(mine.id) : null;
  check('it is Submitted for the accountant, filed by the order page, for the sealed company and shop',
    detail?.ok && detail.order.status === 'Submitted' && detail.order.created_by === 'Retailer (order page)' && detail.order.firm === ALPHA && detail.order.retailer_ledger_name === shopA.name,
    detail?.order && { status: detail.order.status, by: detail.order.created_by, firm: detail.order.firm, shop: detail.order.retailer_ledger_name });
  const lines = (detail?.items || []).map((i) => [i.stock_item_name, Number(i.ordered_qty)]);
  check('its lines are the items and quantities sent', JSON.stringify(lines.sort()) === JSON.stringify([[items[0].name, 3], [items[1].name, 2.5]].sort()), lines);
  check('the note travels on the first line', /send by Tuesday/.test(detail?.items?.map((i) => i.note || '').join(' ') || ''));
  check('another shop and another company got nothing', ordersOf({ firm: ALPHA, retailerLedgerName: shopB.name }).length === otherBefore
    && !ordersOf({ firm: 'Alpha Electricals 15' }).some((o) => o.order_number === r.json?.orderNumber));
  check('the history shows who sent it', (detail?.statusHistory || []).some((h) => /Retailer \(order page\)/.test(h.changed_by || h.author || JSON.stringify(h))));
  placed.push({ id: mine?.id, orderNumber: r.json?.orderNumber, token, requestId: idOne, items });
}

console.log('\nA double tap or a retry does not make a second order');
{
  const first = placed[0];
  const count = () => ordersOf({ firm: ALPHA, retailerLedgerName: shopA.name }).length;
  const before = count();
  const again = await call(base, 'POST', PLACE, { token: first.token, body: { requestId: first.requestId, items: first.items } });
  check('the same link and request id answers the first order', again.status === 200 && again.json?.ok === true && again.json?.repeated === true && again.json?.orderNumber === first.orderNumber, again.json);
  check('and the repeat carries no lines count (as on the cloud)', !('lines' in (again.json || {})));
  check('no second order exists', count() === before);
  const sameBody = await call(base, 'POST', PLACE, { token: first.token, body: { requestId: first.requestId, items: [{ name: shopA.all[2].n, qty: 9 }] } });
  check('even when the second request carries different lines, the first order stands', sameBody.json?.repeated === true && sameBody.json?.orderNumber === first.orderNumber && count() === before);
  const freshLink = await call(base, 'POST', PLACE, { token: await seal('alphademo2', shopA.name), body: { requestId: first.requestId, items: first.items } });
  check('a freshly sealed link for the same shop with the same id (a redelivered WhatsApp cart) is also the first order', freshLink.json?.repeated === true && freshLink.json?.orderNumber === first.orderNumber && count() === before, freshLink.json);
  const parallel = await Promise.all([1, 2, 3].map(() => call(base, 'POST', PLACE, { token: first.token, body: { requestId: rid('parallel'), items: [{ name: shopA.all[3].n, qty: 1 }] } })));
  const numbers = new Set(parallel.map((p) => p.json?.orderNumber));
  check('three simultaneous sends of one request id make exactly one order', numbers.size === 1 && count() === before + 1, { numbers: [...numbers], delta: count() - before });
  const other = await call(base, 'POST', PLACE, { token: await seal('alphademo2', shopB.name), body: { requestId: first.requestId, items: [{ name: shopB.all[0].n, qty: 1 }] } });
  check('another shop sending the SAME request id is not handed shop A\'s order', other.status === 200 && other.json?.orderNumber !== first.orderNumber && !other.json?.repeated, other.json);
  const ownerOfOther = ordersOf({ firm: ALPHA, retailerLedgerName: shopB.name }).find((o) => o.order_number === other.json?.orderNumber);
  check('it made shop B its own order', !!ownerOfOther);
  const fresh = await call(base, 'POST', PLACE, { token: first.token, body: { requestId: rid('two'), items: first.items } });
  check('a new request id from the same shop is a new order', fresh.json?.ok === true && fresh.json?.orderNumber !== first.orderNumber && fresh.json?.repeated !== true);
}

console.log('\nThe WhatsApp cart posts the same way');
{
  const botRequestId = crypto.createHash('sha256').update('wa-cart|wamid.TEST' + runId).digest('hex').slice(0, 40);
  const before = ordersOf({ firm: ALPHA, retailerLedgerName: shopA.name }).length;
  const body = { requestId: botRequestId, items: [{ name: shopA.all[4].n, qty: 4 }], note: 'WhatsApp cart: jaldi bhejna' };
  const r = await call(base, 'POST', PLACE, { token: await seal('alphademo2', shopA.name), body });
  check('a bot-shaped cart is accepted and returns what the bot reads (ok, orderNumber, lines)', r.status === 200 && r.json?.ok === true && !!r.json?.orderNumber && r.json?.lines === 1, r.json);
  const redelivered = await call(base, 'POST', PLACE, { token: await seal('alphademo2', shopA.name), body });
  check('Meta redelivering the webhook (new token, same message) is the first order', redelivered.json?.repeated === true && redelivered.json?.orderNumber === r.json?.orderNumber
    && ordersOf({ firm: ALPHA, retailerLedgerName: shopA.name }).length === before + 1);
}

console.log('\nA link the office bot itself made works');
{
  const { orderPageLink } = await import('./whatsappOrderLink.mjs');
  const identity = { status: 'linked', authorizedFirm: ALPHA, authorizedRetailerName: shopA.name };
  const link = await orderPageLink(identity);
  const botToken = link?.split('/o/')[1];
  const opened = botToken ? await openOrderLink(botToken, SECRET) : { ok: false };
  check('the bot seals the Testing firm as alphademo2 (the map in settings)', opened.ok && opened.companyId === 'alphademo2' && opened.ledger === shopA.name, { opened: opened.ok && opened.companyId });
  const r = await call(base, 'GET', CATALOGUE, { token: botToken });
  check('and the catalogue opens for it', r.status === 200 && r.json?.shop === shopA.name && r.json?.company === ALPHA);
  writeSettings({ map: false }); 
  const plain = await orderPageLink(identity);
  const plainToken = plain?.split('/o/')[1];
  const plainOpened = await openOrderLink(plainToken, SECRET);
  const r2 = await call(base, 'GET', CATALOGUE, { token: plainToken });
  check('with no map entry the bot seals the firm\'s own slug, and that opens too', plainOpened.companyId === 'alpha-electricals-testing' && r2.status === 200 && r2.json?.company === ALPHA, { slug: plainOpened.companyId, status: r2.status });
  writeSettings({ map: true });
}

console.log('\nA bad request is a 400 and makes nothing');
{
  const fresh = () => seal('alphademo2', shopA.name); 
  const count = () => ordersOf({ firm: ALPHA, retailerLedgerName: shopA.name }).length;
  const before = count();
  const good = [{ name: shopA.all[0].n, qty: 1 }];
  const cases = [
    ['not JSON (the server\'s own parser refuses it)', { raw: '{"requestId": ' }, 400, MSG.unreadable],
    ['an empty body', { raw: '' }, 400, MSG.unreadable],
    ['a JSON array', { raw: '[1,2]' }, 400, MSG.unreadable],
    ['JSON null', { raw: 'null' }, 400, MSG.unreadable],
    ['a text body that is not JSON', { raw: 'hello', headers: { 'content-type': 'text/plain' } }, 400, MSG.unreadable],
    ['no request id', { body: { items: good } }, 400, MSG.refresh],
    ['a request id that is a number', { body: { requestId: 12345678, items: good } }, 400, MSG.refresh],
    ['a request id with spaces', { body: { requestId: 'has spaces in it', items: good } }, 400, MSG.refresh],
    ['a request id that is too short', { body: { requestId: 'abc', items: good } }, 400, MSG.refresh],
    ['no items', { body: { requestId: rid('noitems') } }, 400, MSG.addItem],
    ['items that is not a list', { body: { requestId: rid('notlist'), items: 'milk' } }, 400, MSG.addItem],
    ['an empty list', { body: { requestId: rid('empty'), items: [] } }, 400, MSG.addItem],
    ['a line that is not an object', { body: { requestId: rid('nonobj'), items: ['milk'] } }, 400, MSG.unreadable],
    ['a note that is not text', { body: { requestId: rid('note'), items: good, note: { a: 1 } } }, 400, MSG.unreadable],
    ['an item that is not on the list', { body: { requestId: rid('unknown'), items: [{ name: 'Definitely Not An Item 12345', qty: 1 }] } }, 400, null],
    ['quantity zero', { body: { requestId: rid('zero'), items: [{ name: good[0].name, qty: 0 }] } }, 400, null],
    ['a negative quantity', { body: { requestId: rid('neg'), items: [{ name: good[0].name, qty: -2 }] } }, 400, null],
    ['a quantity of words', { body: { requestId: rid('words'), items: [{ name: good[0].name, qty: 'lots' }] } }, 400, null],
    ['a quantity over 100000', { body: { requestId: rid('big'), items: [{ name: good[0].name, qty: 100001 }] } }, 400, null],
    ['more than 150 lines', { body: { requestId: rid('many'), items: Array.from({ length: 151 }, () => good[0]) } }, 400, null],
  ];
  for (const [label, req, status, message] of cases) {
    const r = await call(base, 'POST', PLACE, { token: await fresh(), ...req });
    check(`${label}: ${status} {ok:false, error}${message ? ' "' + message + '"' : ''}`, r.status === status && r.json?.ok === false && typeof r.json?.error === 'string' && (!message || r.json.error === message), { status: r.status, body: r.text.slice(0, 160) });
  }
  const huge = await call(base, 'POST', PLACE, { token: await fresh(), body: { requestId: rid('huge'), items: good, note: 'x'.repeat(MAX_BODY_BYTES + 10) } });
  check(`a body over ${MAX_BODY_BYTES / 1024} KB is refused (413)`, huge.status === 413 && huge.json?.ok === false && huge.json?.error === MSG.tooLarge, { status: huge.status, body: huge.text.slice(0, 120) });
  const badThenToken = await call(base, 'POST', PLACE, { token: 'rubbish', raw: '{"nope": ' });
  check('a broken body with a bad link is still the 401 (the link is checked first)', badThenToken.status === 401 && badThenToken.json?.expired === false, badThenToken.json);
  const hugeBadLink = await call(base, 'POST', PLACE, { token: await seal('alphademo2', shopA.name, { now: Date.now() - 9 * 86400000 }), body: { requestId: rid('huge2'), note: 'x'.repeat(MAX_BODY_BYTES + 10) } });
  check('a big body with an expired link is the expired 401', hugeBadLink.status === 401 && hugeBadLink.json?.expired === true);
  check('none of the bad requests created an order', count() === before);
  const forged = await call(base, 'POST', PLACE, { token: await fresh(), body: { requestId: rid('lines'), items: [{ name: good[0].name, qty: 1, rate: 0.01, amount: 0.01, price: 1, ledger: shopB.name }] } });
  const forgedOrder = ordersOf({ firm: ALPHA, retailerLedgerName: shopA.name }).find((o) => o.order_number === forged.json?.orderNumber);
  const forgedLine = forgedOrder ? Orders.getOrderDetail(forgedOrder.id).items[0] : null;
  check('a rate or price in a line is ignored (the page never sends one; the office prices the line)', forged.status === 200 && !!forgedLine && Number(forgedLine.rate) !== 0.01, forgedLine && { rate: forgedLine.rate });
}

console.log('\nOnly the two routes, only the right methods');
{
  const token = await seal('alphademo2', shopA.name);
  const wrongPost = await call(base, 'POST', CATALOGUE, { token, body: {} });
  check('POST to the catalogue: 405 {ok:false, "Method not allowed"}', wrongPost.status === 405 && wrongPost.json?.ok === false && wrongPost.json?.error === 'Method not allowed' && wrongPost.headers.get('allow') === 'GET', wrongPost.json);
  const wrongGet = await call(base, 'GET', PLACE, { token });
  check('GET to place: 405', wrongGet.status === 405 && wrongGet.json?.error === 'Method not allowed' && wrongGet.headers.get('allow') === 'POST');
  for (const method of ['PUT', 'DELETE', 'PATCH']) check(`${method} to place: 405`, (await call(base, method, PLACE, { token })).status === 405);
  const head = await fetch(`${base}${CATALOGUE}`, { method: 'HEAD', headers: { 'x-avatar-order-link': token } });
  check('HEAD is not answered with data', head.status === 405);
  const unknown = await call(base, 'GET', '/api/public/order-link/other', { token });
  check('another path under the prefix is a JSON 404, not the deny gate\'s 401', unknown.status === 404 && unknown.json?.ok === false);
  const slash = await call(base, 'GET', `${CATALOGUE}/`, { token });
  check('a trailing slash still reaches the catalogue', slash.status === 200 && slash.json?.ok === true);
  const upper = await call(base, 'GET', '/API/Public/Order-Link/Catalogue', { token });
  check('and so does a different letter case (Express matches the prefix that way)', upper.status === 200);
}

console.log('\nWithout a global JSON parser in front (mounted first) it reads the body itself');
{
  const { app } = makeApp({ catalogueCacheMs: 0 }, { globalJson: false });
  const b = await serve(app);
  const token = await seal('alphademo2', shopA.name);
  const ok = await call(b, 'POST', PLACE, { token, body: { requestId: rid('noparser'), items: [{ name: shopA.all[5].n, qty: 1 }] } });
  check('a normal order is placed', ok.status === 200 && ok.json?.ok === true && !!ok.json?.orderNumber, ok.json);
  const broken = await call(b, 'POST', PLACE, { token, raw: '{"requestId":' });
  check('broken JSON is 400', broken.status === 400 && broken.json?.error === MSG.unreadable);
  const huge = await call(b, 'POST', PLACE, { token, body: { requestId: rid('noparser2'), items: [], note: 'x'.repeat(MAX_BODY_BYTES + 10) } });
  check('an oversize body is 413', huge.status === 413 && huge.json?.error === MSG.tooLarge);
  const text = await call(b, 'POST', PLACE, { token, raw: JSON.stringify({ requestId: rid('noparser3'), items: [{ name: shopA.all[5].n, qty: 1 }] }), headers: { 'content-type': 'text/plain' } });
  check('JSON sent as text/plain is still read (as on the cloud)', text.status === 200 && text.json?.ok === true, text.json);
  const stale = await call(b, 'POST', PLACE, { token: 'rubbish', raw: '{"requestId":' });
  check('a bad link is still 401 first', stale.status === 401);
}

console.log('\nWhen the secret is missing nothing is guessed');
{
  const { app } = makeApp({ getSecret: () => '' });
  const b = await serve(app);
  const r = await call(b, 'GET', CATALOGUE, { token: await seal('alphademo2', shopA.name) });
  check('503 "not set up", never an "expired" the retailer would chase', r.status === 503 && r.json?.ok === false && !r.json?.expired && r.json?.error === MSG.notSetUp, r.json);
}

console.log('\nRate limits (recording stand-in, fake clock)');
{
  let clock = 1_000_000;
  const orderLink = {
    catalogueFor: ({ ledger }) => ({ ok: true, shop: ledger, company: 'C', items: [], usual: [], brands: [] }),
    placeOrder: () => ({ ok: true, orderNumber: 'SO-1', lines: 1, submitted: true }),
  };
  const firms = [{ key: ALPHA, name: ALPHA }];
  const limits = {
    catalogueIp: { windowMs: 60_000, max: 1000 }, placeIp: { windowMs: 60_000, max: 1000 },
    catalogueLink: { windowMs: 60_000, max: 3 }, placeLink: { windowMs: 60_000, max: 2 },
    invalidIp: { windowMs: 60_000, max: 3 },
  };
  const make = (over = {}) => makeApp({ getSecret: () => SECRET, orderLink, listCompanies: () => ({ ok: true, companies: firms }), rateLimits: { ...limits, ...over }, now: () => clock, catalogueCacheMs: 0 });
  {
    const { app } = make();
    const b = await serve(app);
    const token = await seal('alphademo2', 'Shop One', { now: clock });
    const codes = [];
    for (let i = 0; i < 5; i++) codes.push((await call(b, 'GET', CATALOGUE, { token })).status);
    check('a link may open the catalogue 3 times a minute, then 429', JSON.stringify(codes) === JSON.stringify([200, 200, 200, 429, 429]), codes);
    const limited = await call(b, 'GET', CATALOGUE, { token });
    check('429 is {ok:false, error, retryAfterSec} with Retry-After, and not "expired"', limited.status === 429 && limited.json?.ok === false && !limited.json?.expired && limited.json?.retryAfterSec > 0 && Number(limited.headers.get('retry-after')) > 0, limited.json);
    const other = await call(b, 'GET', CATALOGUE, { token: await seal('alphademo2', 'Shop Two', { now: clock }) });
    check('another shop\'s link is not slowed by it', other.status === 200, other.status);
    clock += 61_000;
    const later = await call(b, 'GET', CATALOGUE, { token: await seal('alphademo2', 'Shop One', { now: clock }) });
    check('the next minute it opens again', later.status === 200, later.status);
  }
  {
    const { app } = make();
    const b = await serve(app);
    const token = await seal('alphademo2', 'Shop One', { now: clock });
    const body = (n) => ({ requestId: `rate-limit-${n}-${runId}`, items: [{ name: 'X', qty: 1 }] });
    const codes = [];
    for (let i = 0; i < 3; i++) codes.push((await call(b, 'POST', PLACE, { token, body: body(i) })).status);
    check('a link may send 2 orders a minute, then 429', JSON.stringify(codes) === JSON.stringify([200, 200, 429]), codes);
  }
  {
    const { app } = make();
    const b = await serve(app);
    const junk = [];
    for (let i = 0; i < 5; i++) junk.push((await call(b, 'GET', CATALOGUE, { token: 'junk-' + i })).status);
    check('junk links get 401 until the invalid-link allowance is spent, then 429', JSON.stringify(junk) === JSON.stringify([401, 401, 401, 429, 429]), junk);
    const good = await call(b, 'GET', CATALOGUE, { token: await seal('alphademo2', 'Shop Three', { now: clock }) });
    check('a valid link still opens while junk is being refused', good.status === 200, good.status);
  }
  {
    const { app } = make({ catalogueIp: { windowMs: 60_000, max: 5 } });
    const b = await serve(app);
    const token = await seal('alphademo2', 'Shop Four', { now: clock });
    const results = [];
    for (let i = 0; i < 6; i++) results.push((await call(b, 'GET', CATALOGUE, { token: i % 2 ? token : await seal('alphademo2', `Shop ${i}`, { now: clock }) })).status);
    check('the per-IP ceiling stops the sixth catalogue call in a minute', results[5] === 429, results);
  }
  check('the recommended limits are exported and frozen', Object.isFrozen(Api.ORDER_LINK_RATE_LIMITS) && Api.ORDER_LINK_RATE_LIMITS.placeLink.max > 0 && Api.ORDER_LINK_RATE_LIMITS.invalidIp.windowMs >= 60_000);
  const shared = (await import('./rateLimit.mjs')).createStore();
  const { app: sharedApp, api: sharedApi } = makeApp({ getSecret: () => SECRET, orderLink, listCompanies: () => ({ ok: true, companies: firms }), rateStore: shared, now: () => clock, catalogueCacheMs: 0 });
  await call(await serve(sharedApp), 'GET', CATALOGUE, { token: await seal('alphademo2', 'Shop Five', { now: clock }) });
  check('it can share the server\'s own rate-limit store', sharedApi.rateStore === shared && shared.size >= 2 && [...shared.keys()].every((k) => k.startsWith('olink:')));
}

console.log('\nThe second Testing company, over its own books (Beta Pipes Testing)');
{
  const [beta] = WarehouseRuntime.resolveWarehouses(BETA);
  let shop = null;
  for (const ledger of beta.ledgerByName.values()) {
    const c = OrderLink.catalogueFor({ firm: BETA, ledger: ledger.name });
    if (c.ok && c.items.length) { shop = { name: c.shop, n: c.items.length }; break; }
  }
  check('the books have a shop to try', !!shop);
  if (shop) {
    const r = await call(base, 'GET', CATALOGUE, { token: await seal('betademo2', shop.name) });
    check('betademo2 opens the Beta Pipes Testing catalogue', r.status === 200 && r.json?.company === BETA && r.json?.shop === shop.name && r.json?.items?.length === shop.n, { status: r.status, company: r.json?.company });
    if (!OrderLink.catalogueFor({ firm: ALPHA, ledger: shop.name }).ok) {
      const crossed = await call(base, 'GET', CATALOGUE, { token: await seal('alphademo2', shop.name) });
      check('and that shop\'s name under the other company\'s slug finds nothing (404)', crossed.status === 404, crossed.status);
    }
  }
}

for (const server of servers) server.close();
console.log(`\norderLinkPublicApi: ${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log('FAILED:\n  ' + fails.join('\n  ')); process.exit(1); }
process.exit(0);
