import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { allowedPath, createLine, hashOf, mountOfflineBundle } from './offlineBundle.mjs';

const USERS = { 'Bearer a': { id: 1, role: 'Salesman' }, 'Bearer b': { id: 2, role: 'Senior Salesman' }, 'Bearer office': { id: 3, role: 'Accountant' } };
async function server({ enabled = () => true, line = createLine({ sleep: async () => {} }) } = {}) {
  const app = express(); app.use(express.json());
  const state = { signedIn: true, busy: 0, most: 0, asked: [], due: 100, wait: 0 };
  app.use((req, res, next) => { req.user = state.signedIn ? USERS[req.headers.authorization] : null; next(); });
  const auth = (req, res, next) => (req.user ? next() : res.status(401).json({ error: 'no' }));
  const http = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  mountOfflineBundle(app, {
    requireAuth: auth, port: http.address().port, enabled, line,
    mayOpenShop: (u, firm, shop) => shop === `shop-of-${u.id}`, shopRates: ({ retailerLedgerName }) => ({ level: 'A', own: { [retailerLedgerName]: 5 } }),
  });
  app.get('/api/retailers', auth, (req, res) => res.json({ rows: [`shop-of-${req.user.id}`], due: state.due }));
  app.get('/api/retailers/:id', auth, async (req, res) => {
    state.asked.push(req.params.id); state.busy += 1; state.most = Math.max(state.most, state.busy);
    if (state.wait) await new Promise((r) => setTimeout(r, state.wait));
    state.busy -= 1;
    if (req.params.id === 'loading') { res.set('X-Books-Loading', '1'); return res.json({ part: true }); }
    if (req.params.id === 'signout') { state.signedIn = false; return res.json({ ok: 1 }); }
    return req.params.id === `shop-of-${req.user.id}` ? res.json({ id: req.params.id, name: 'दुकान' }) : res.status(403).json({ error: 'not yours' });
  });
  const ask = (parts, token = 'Bearer a', signal) => fetch(`http://127.0.0.1:${http.address().port}/api/offline/bundle`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json', Authorization: token }, body: JSON.stringify({ parts }) });
  return { state, ask, line, base: `http://127.0.0.1:${http.address().port}`, close: () => { http.closeAllConnections(); http.close(); } };
}
function read(text) {
  const lines = text.split('\n').filter(Boolean); const parts = {}; let last = null;
  for (let i = 0; i < lines.length; i += 1) {
    const head = JSON.parse(lines[i]);
    if (head.i === undefined) last = head; else { parts[head.i] = head; if (head.s === 200) { i += 1; head.body = lines[i]; } }
  }
  return { parts, last };
}

test('each part is the caller\'s own answer, and a refusal stays one', async () => {
  const s = await server();
  try {
    const parts = [['/api/retailers', ''], ['/api/retailers/shop-of-1', ''], ['/api/retailers/shop-of-2', '']];
    const a = read(await (await s.ask(parts)).text());
    assert.deepEqual(JSON.parse(a.parts[0].body), { rows: ['shop-of-1'], due: 100 });
    assert.equal(JSON.parse(a.parts[1].body).name, 'दुकान');
    assert.equal(a.parts[2].s, 403); assert.equal(a.parts[2].body, undefined);
    assert.deepEqual(a.last, { end: 1 });
    const b = read(await (await s.ask(parts, 'Bearer b')).text());
    assert.deepEqual(JSON.parse(b.parts[0].body).rows, ['shop-of-2']);
    assert.equal(b.parts[1].s, 403);
  } finally { s.close(); }
});

test('only what changed comes back', async () => {
  const s = await server();
  try {
    const first = read(await (await s.ask([['/api/retailers', ''], ['/api/retailers/shop-of-1', '']])).text());
    assert.equal(first.parts[0].h, hashOf(first.parts[0].body));
    s.state.due = 250;
    const next = read(await (await s.ask([['/api/retailers', first.parts[0].h], ['/api/retailers/shop-of-1', first.parts[1].h]])).text());
    assert.equal(JSON.parse(next.parts[0].body).due, 250);
    assert.equal(next.parts[1].same, 1); assert.equal(next.parts[1].body, undefined);
  } finally { s.close(); }
});

test('office logins, a switched-off download, and books still loading', async () => {
  const s = await server();
  try {
    assert.equal((await s.ask([['/api/retailers', '']], 'Bearer office')).status, 403);
    assert.equal((await s.ask([['/api/retailers', '']], 'Bearer nobody')).status, 401);
    assert.equal(read(await (await s.ask([['/api/retailers/loading', '']])).text()).parts[0].s, 503);
  } finally { s.close(); }
  const off = await server({ enabled: () => false });
  try { const r = await off.ask([['/api/retailers', '']]); assert.equal(r.status, 503); assert.equal((await r.json()).off, true); } finally { off.close(); }
});

test('signed out halfway: nothing more is sent', async () => {
  const s = await server();
  try {
    const r = read(await (await s.ask([['/api/retailers/signout', ''], ['/api/retailers', '']])).text());
    assert.deepEqual(r.last, { stop: 401 }); assert.equal(r.parts[1], undefined);
  } finally { s.close(); }
});

test('one part at a time for everybody, with a rest after each', async () => {
  const rests = [];
  const s = await server({ line: createLine({ sleep: async (ms) => { rests.push(ms); } }) });
  s.state.wait = 15;
  try {
    const many = Array.from({ length: 5 }, () => ['/api/retailers/shop-of-1', '']);
    await Promise.all([s.ask(many).then((r) => r.text()), s.ask(many, 'Bearer b').then((r) => r.text())]);
    assert.equal(s.state.most, 1); assert.equal(rests.length, 10);
    assert.ok(rests.every((ms) => ms >= 40), `rests at least about three times the work: ${rests}`);
  } finally { s.close(); }
});

test('a second download of the same person ends his first', async () => {
  const s = await server(); s.state.wait = 20;
  try {
    const first = s.ask(Array.from({ length: 200 }, () => ['/api/retailers/shop-of-1', ''])).then((r) => r.text());
    await new Promise((r) => setTimeout(r, 80));
    await (await s.ask([['/api/retailers', '']])).text();
    await first; assert.ok(s.state.asked.length < 20, `${s.state.asked.length} parts asked`);
  } finally { s.close(); }
});

test('only the salesman screens\' reads can be asked', () => {
  for (const ok of ['/api/retailers?firm=A', '/api/retailers/abc?firm=A', '/api/ledger-statement?firm=A&ledger=B', '/api/orders/12?firm=A', '/api/voucher/A/3', '/api/report?firm=A', '/api/stock/by-code?firm=A%20B']) assert.ok(allowedPath(ok), ok);
  for (const no of ['/api/users', '/api/orders/export', '/api/offline/bundle', '/api/retailers/../users', '/api/retailers?token=x', '//evil/api/retailers', 'http://evil/api/retailers', '/api/voucher/A/3/pdf', '/api/retailers/a/online-pay', '/api/settings', '', null]) assert.ok(!allowedPath(no), String(no));
});

test('a shop\'s rates: only for a shop he may open', async () => {
  const s = await server();
  try {
    const ask = (shop, firm = 'F') => fetch(`${s.base}/api/offline/shop-rates?firm=${firm}&retailer=${shop}`, { headers: { Authorization: 'Bearer a' } });
    assert.deepEqual((await (await ask('shop-of-1')).json()).own, { 'shop-of-1': 5 });
    assert.equal((await ask('shop-of-2')).status, 403);
    assert.equal((await ask('shop-of-1', '__combined__')).status, 400);
  } finally { s.close(); }
});
