import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_ROOT } from '../../appPaths.mjs';
import * as P from './razorpay.mjs';
import { captureRawBody } from '../whatsappWebhookSecurity.mjs';
import '../metaDb.mjs';
import { keptMetaDb } from '../metaDbRuntime.mjs';
import { makeFake } from './fakeRazorpay.testutil.mjs';

const f = makeFake(); P._fetchWith(f.fetch);
const told = []; P.onPaid((r) => told.push(r.id));
const no = async (fn, re) => { try { await fn(); } catch (e) { assert.match(e.message, re); assert.ok(e.status, 'a plain refusal, not a crash'); return; } assert.fail(`should be refused: ${re}`); };
const FIRM = 'Firm T'; const shop = { firm: FIRM, ledger: 'Shop A', accountId: 7, source: 'shop', byName: 'a' };
const admin = { firm: FIRM, ledger: 'Shop A', source: 'staff', byName: 'Owner', role: 'Admin' }; const seller = { ...admin, byName: 'S', role: 'Salesman' };
const MIN = 60_000; let t = Date.now();

assert.equal(P.offeredTo({ accountId: 7 }), null); await no(() => P.makeLink(shop, 100), /not open/);
await no(() => P.saveConfig({ on: true }), /Save the Test Key/);
await no(() => P.saveConfig({ keyId: 'abc', keySecret: 'xxxxxxxxxx' }), /starts with/); await no(() => P.saveConfig({ keyId: 'rzp_test_FakeKey12345' }), /Key Secret/);
P.saveConfig({ keyId: 'rzp_test_FakeKey12345', keySecret: 'fake-secret-123', testShops: [7, '7', -1, 'x'], on: true });
assert.ok(!JSON.stringify(P.publicConfig('https://x')).includes('fake-secret-123'), 'the secret never reaches a screen');
assert.deepEqual(P.publicConfig().testShops, [7]);
assert.deepEqual(P.offeredTo({ accountId: 7 }), { mode: 'test' }); assert.equal(P.offeredTo({ accountId: 8 }), null, 'test: other shops see nothing');
assert.equal(P.offeredTo({ role: 'Salesman' }), null, 'test: salesmen see nothing'); assert.deepEqual(P.offeredTo({ role: 'Admin' }), { mode: 'test' });
await no(() => P.makeLink(seller, 100), /not open/); await no(() => P.makeLink({ ...shop, accountId: null, role: 'Admin' }, 100), /not open/);
await no(() => P.saveConfig({ mode: 'live', on: true }), /Save the Live Key/); assert.equal(P.config().mode, 'test', 'a refused save changes nothing');
assert.equal((await P.checkConnection()).ok, true);

for (const bad of [0, -5, '0.5', 'abc', '', null, '1e5', 'Infinity', '12.345', 500001]) await no(() => P.makeLink(shop, bad), /Enter the amount|at most/);
assert.equal(P.cleanAmount('1250.50'), 125050); assert.equal(P.cleanAmount(0.1 + 0.2 + 1 - 0.3), 100); assert.equal(f.posts.length, 0);

let a = (await P.makeLink(shop, '1250.50', { now: t })).payment;
assert.equal(a.status, 'open'); assert.equal(a.amount, 1250.5); assert.equal(a.test, true); assert.match(a.url, /^https:\/\/rzp\.io\//); assert.equal(f.posts[0].amount, 125050);
assert.equal((await P.makeLink(shop, 1250.5, { now: t })).payment.id, a.id, 'same amount: the same link'); assert.equal(f.posts.length, 1);
const two = await Promise.all([P.makeLink(shop, 900, { now: t }), P.makeLink(shop, 900, { now: t })]);
assert.equal(two[0].payment.id, two[1].payment.id, 'pressed twice: one link'); assert.equal(P.get(a.id).status, 'cancelled', 'the old amount is closed'); a = two[0].payment;
assert.equal((await P.makeLink(admin, 900, { now: t })).payment.id, a.id, 'the owner sees the same open link');

assert.equal((await P.refresh(a.id)).status, 'open');
f.pay(P.get(a.id).link_id);
const [p1, p2] = await Promise.all([P.refresh(a.id), P.refresh(a.id)]);
assert.equal(p1.status, 'paid'); assert.equal(p2.status, 'paid'); assert.deepEqual(told, [a.id], 'told once');
assert.equal(p1.fee, 2124); assert.match(p1.payment_id, /^pay_/); assert.equal(p1.method, 'upi');
await no(() => P.markEntered(a.id, { entered: true, receiptNo: '5', by: 'x' }), /test payment/);

let b = (await P.makeLink(shop, 500, { now: t })).payment; f.pay(P.get(b.id).link_id);
const again = await P.makeLink(shop, 600, { now: t }); assert.equal(again.alreadyPaid, true); assert.equal(again.payment.id, b.id); assert.equal(again.payment.status, 'paid');

b = (await P.makeLink(shop, 800, { now: t })).payment; f.pay(P.get(b.id).link_id); await P.refresh(b.id, { now: t });
{ const told = await P.makeLink({ ...shop, seen: [] }, 900, { now: t }); assert.equal(told.alreadyPaid, true); assert.equal(told.payment.status, 'paid');
  const all = P.forShop(shop.firm, shop.ledger, { mode: 'test' }).filter((r) => r.status === 'paid').map((r) => r.id);
  const next = await P.makeLink({ ...shop, seen: all }, 900, { now: t }); assert.equal(next.alreadyPaid, undefined); assert.equal(next.payment.status, 'open'); }

b = (await P.makeLink(shop, 700, { now: t })).payment; const l = f.links.get(P.get(b.id).link_id);
Object.assign(l, { status: 'paid', amount_paid: 100, amount: 100 }); assert.equal((await P.refresh(b.id)).status, 'open', 'wrong amount: not paid');
Object.assign(l, { amount: 70000, amount_paid: 69999 }); assert.equal((await P.refresh(b.id)).status, 'open', 'short: not paid');
Object.assign(l, { reference_id: 'other', amount_paid: 70000 }); assert.equal((await P.refresh(b.id)).status, 'open', 'other reference: not paid');
Object.assign(l, { reference_id: P.get(b.id).ref, status: 'expired', amount_paid: 0 }); assert.equal((await P.refresh(b.id)).status, 'expired');

f.mode = 'lost'; await no(() => P.makeLink(shop, 800, { now: t }), /did not answer/); f.mode = 'ok';
const made = f.links.size; const back = (await P.makeLink(shop, 800, { now: t })).payment;
assert.equal(back.status, 'open'); assert.equal(f.links.size, made, 'the link Razorpay had made is found by its reference');
f.mode = 'down'; await no(() => P.makeLink(shop, 850, { now: t }), /Try again/); assert.equal(P.get(back.id).status, 'open', 'no answer: nothing changes'); f.mode = 'ok';
let c = { firm: FIRM, ledger: 'Shop C', accountId: 7, source: 'shop' };
f.mode = '500'; await no(() => P.makeLink(c, 50, { now: t }), /did not answer/); f.mode = 'ok';
await no(() => P.makeLink(c, 50, { now: t + 1000 }), /not answered yet/); 
assert.equal((await P.makeLink(c, 50, { now: t + 3 * MIN })).payment.status, 'open');
await no(async () => { P.saveConfig({ keyId: 'rzp_test_WrongKey9999', keySecret: 'wrong-secret' }); await P.makeLink({ ...c, ledger: 'Shop D' }, 50); }, /refused the key/);
P.saveConfig({ keyId: 'rzp_test_FakeKey12345', keySecret: 'fake-secret-123' });

f.pay(P.get(back.id).link_id); await P.poll({ now: t + 5 * MIN }); assert.equal(P.get(back.id).status, 'paid'); assert.equal(await P.poll({ now: t + 5 * MIN + 1000 }), 0, 'not asked again at once');
const g = (await P.makeLink(shop, 61, { now: t })).payment; keptMetaDb().prepare("UPDATE online_payments SET status='cancelled', updated_at=? WHERE id=?").run(new Date(t).toISOString(), g.id);
f.pay(P.get(g.id).link_id); await P.poll({ now: t + 40 * MIN }); assert.equal(P.get(g.id).status, 'paid');

const h = (await P.makeLink(shop, 62)).payment; const ent = f.links.get(P.get(h.id).link_id);
const raw = Buffer.from(JSON.stringify({ event: 'payment_link.paid', payload: { payment_link: { entity: { ...ent, status: 'paid', amount_paid: ent.amount } } } }));
const sig = createHmac('sha256', P.config().hookSecret).update(raw).digest('hex');
const req = { originalUrl: '/api/retailer/razorpay-hook?x=1' }; captureRawBody(req, raw); assert.ok(req.rawBody?.equals(raw)); const other = { originalUrl: '/api/retailer/login' }; captureRawBody(other, raw); assert.equal(other.rawBody, undefined);
assert.equal(P.hookAllowed(raw, sig), true); for (const bad of ['', undefined, sig.slice(1), sig.replace(/^./, (x) => (x === '0' ? '1' : '0'))]) assert.equal(P.hookAllowed(raw, bad), false);
assert.equal(P.hookAllowed(Buffer.concat([raw, Buffer.from(' ')]), sig), false); assert.equal(P.hookAllowed(undefined, sig), false);
P.hook(JSON.parse(raw)); await new Promise((r) => { setTimeout(r, 50); }); assert.equal(P.get(h.id).status, 'open', 'a webhook saying "paid" proves nothing');
f.pay(ent.id); P.hook(JSON.parse(raw)); await new Promise((r) => { setTimeout(r, 50); }); assert.equal(P.get(h.id).status, 'paid'); assert.ok(P.get(h.id).hook_at);
assert.deepEqual(P.hook({}), { ok: true }); assert.deepEqual(P.hook({ payload: { payment_link: { entity: { id: 'plink_x' } } } }), { ok: true });

assert.equal(P.oneOfShop(h.id, FIRM, 'Shop B'), null); assert.equal(P.oneOfShop(h.id, 'Firm U', 'Shop A'), null); assert.equal(P.oneOfShop(h.id, FIRM, 'shop a').id, h.id);
P.saveConfig({ mode: 'live' }); assert.equal(P.config().on, false, 'switching turns it off'); assert.equal(P.offeredTo({ role: 'Admin' }), null);
const fl = makeFake({ key: 'rzp_live_FakeKey12345', secret: 'live-secret-1' }); P._fetchWith(async (u, o) => (o.headers.Authorization === `Basic ${Buffer.from('rzp_live_FakeKey12345:live-secret-1').toString('base64')}` ? fl : f).fetch(u, o));
P.saveConfig({ keyId: 'rzp_live_FakeKey12345', keySecret: 'live-secret-1', on: true });
assert.deepEqual(P.offeredTo({ accountId: 99 }), { mode: 'live' }); assert.deepEqual(P.offeredTo({ role: 'Salesman' }), { mode: 'live' });
assert.equal(P.forShop(FIRM, 'Shop A', { mode: 'live' }).length, 0, 'no test payment shows in Live');
const L = (await P.makeLink(seller, 2000)).payment; assert.equal(L.test, false); fl.pay(P.get(L.id).link_id); await P.refresh(L.id);
await no(() => P.markEntered(L.id, { entered: true, receiptNo: ' ', by: 'Acc' }), /Receipt number/);
const e = P.markEntered(L.id, { entered: true, receiptNo: 'R-12', by: 'Acc' }); assert.equal(e.receipt_no, 'R-12'); assert.equal(P.markEntered(L.id, { entered: true, receiptNo: 'R-13', by: 'B' }).receipt_no, 'R-12', 'never overwritten');
assert.equal(P.markEntered(L.id, { entered: false }).entered_at, null); await no(() => P.markEntered(99999, { entered: true, receiptNo: '1' }), /No such/);
assert.equal(P.office()[0].id, L.id, 'what the office must enter comes first');

assert.deepEqual(f.broke.filter((x) => Array.isArray(x[0]) === false), [], 'Razorpay is never asked to message the customer'); assert.deepEqual(f.broke, []); assert.deepEqual(fl.broke, []);
if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(DATA_ROOT, 'secrets', 'razorpay.json')).mode & 0o777, 0o600);
console.log('onlinePay/razorpay.test: all passed');
