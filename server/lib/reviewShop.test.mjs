import express from 'express';
import fs from 'node:fs';
import { makeReviewShop, REVIEW_FILE, DEMO_NO } from './reviewShop.mjs';
import { mountRetailerPortal, listAccounts, RETAILER_API_PREFIX as API } from './retailerPortal.mjs';

if (!process.env.AVATAR_DATA_ROOT) { console.log('needs a throw-away AVATAR_DATA_ROOT (scripts/run-write-tests.mjs)'); process.exit(1); }
let pass = 0, fail = 0;
const check = (n, ok, i = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${n}`, JSON.stringify(i)?.slice(0, 300)); } };
const PW = 'demo-Pass-1234';
const app = express();
mountRetailerPortal(app);
const server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}${API}`;
const call = async (method, p, { body, token } = {}) => {
  const r = await fetch(base + p, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
};

let r = await call('POST', '/login', { body: { login: 'play.review', password: PW } });
check('off without the file', r.status === 401, r);
fs.writeFileSync(REVIEW_FILE, JSON.stringify(makeReviewShop('play.review', PW)));
check('no plain password in the file', !fs.readFileSync(REVIEW_FILE, 'utf8').includes(PW));
r = await call('POST', '/login', { body: { login: 'play.review', password: 'wrong-password' } });
check('wrong password refused', r.status === 401 && !r.body.token, r);
r = await call('POST', '/login', { body: { login: 'some.shop', password: PW } });
check('another login goes to the real check', r.status === 401 && /wrong/.test(r.body.error), r);
r = await call('POST', '/login', { body: { login: ' Play.Review ', password: PW } });
check('signs in', r.status === 200 && r.body.token?.startsWith('demo.'), r);
const token = r.body.token;

const src = fs.readFileSync(new URL('./retailerPortal.mjs', import.meta.url), 'utf8');
const routes = [...src.matchAll(/app\.(get|post)\(`\$\{RETAILER_API_PREFIX\}([^`]+)`/g)].map((m) => [m[1].toUpperCase(), m[2]]);
check('all routes seen', routes.length > 40, routes.length);
const may = new Set(['POST /logout', 'POST /search-log', 'POST /prices', 'POST /assistant', 'POST /login']);
const noGet = new Set(['/scan-sso', '/bills/:id/invoice.pdf']);
for (const [m, p] of routes) {
  const url = p.replace(':id', p.startsWith('/bills') ? '1003' : '1').replace(':mediaId', '1');
  if (p === '/login') continue;
  r = await call(m, url, { token, ...(m === 'POST' ? { body: { names: ['x'], amount: 10, items: [{ name: 'x', qty: 1 }] } } : {}) });
  const ok = m === 'GET' ? !noGet.has(p) : may.has(`${m} ${p}`);
  check(`${m} ${p} ${ok ? 'answers' : 'refused'}`, ok ? r.status === 200 && r.body.ok : r.status === 403 && r.body.error === DEMO_NO, r);
}
for (const [m, p] of [['POST', '/orders/'], ['POST', '/ORDERS'], ['PUT', '/orders'], ['DELETE', '/orders'], ['GET', '/scan-sso/'], ['GET', '/anything-new'], ['POST', '/support?x=1']]) {
  r = await call(m, p, { token }); check(`odd path refused: ${m} ${p}`, r.status === 403, r);
}
const get = async (p) => (await call('GET', p, { token })).body;
const me = await get('/me'); const st = await get('/statement?from=20200101&to=20991231'); const home = await get('/home');
check('statement, balance and unpaid bills agree', st.statement.closing === -me.account.balance && home.recentBills.reduce((s, b) => s + b.due, 0) === me.account.balance, [st.statement.closing, me.account.balance]);
check('part statement carries its opening', (await get(`/statement?from=${home.recentBills[0].date}&to=20991231`)).statement.closing === -me.account.balance);
for (const b of home.recentBills) { const one = await get(`/bills/${b.id}`); check(`bill ${b.no} opens and adds up`, one.bill.items.reduce((s, l) => s + l.amount, 0) === b.amount, one); }
const cat = await get('/catalogue');
const names = cat.items.map((i) => i.n);
const pr = (await call('POST', '/prices', { token, body: { names } })).body.prices;
check('every product has a price', names.length >= 6 && names.every((n) => pr[n] > 0), names.length);
check('no payment details', (await get('/pay')).upi === null && (await get('/pay-online')).on === false);

check('tampered token refused', (await call('GET', '/me', { token: `${token}x` })).status === 401);
const [a, exp, sig] = token.split('.');
check('longer life refused', (await call('GET', '/me', { token: `${a}.${Number(exp) + 1}.${sig}` })).status === 401);
check('no token = sign in', (await call('GET', '/me')).status === 401);
check('a real-looking token is not the demo', (await call('GET', '/me', { token: 'abcdef' })).status === 401);
check('no account row was made', !listAccounts().some((a) => a.login === 'play.review'), listAccounts());
fs.writeFileSync(REVIEW_FILE, JSON.stringify(makeReviewShop('play.review', PW)));
check('a new password ends old sessions', (await call('GET', '/me', { token })).status === 401);
fs.rmSync(REVIEW_FILE);
check('no file = demo ends', (await call('GET', '/me', { token })).status === 401);
server.close();
console.log(`reviewShop: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
