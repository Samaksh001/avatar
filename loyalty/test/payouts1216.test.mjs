import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHmac } from 'node:crypto';
const dir = mkdtempSync(path.join(tmpdir(), 'loy-pay-'));
Object.assign(process.env, { SCAN_DATA: dir, SCAN_DEV: '1', OTP_MODE: 'dev', SCAN_ADMIN_PHONES: '9811111111', SCAN_BRIDGE_SECRET: 'x' });
const { app } = await import('../server.mjs');
const { open, close, settings } = await import('../lib/db.mjs');
const R = await import('../lib/rules.mjs'); const K = await import('../lib/kyc.mjs'); const H = await import('../lib/razorpayx.mjs');
const realFetch = globalThis.fetch;
const server = app.listen(0); await new Promise((r) => server.once('listening', r)); const base = `http://127.0.0.1:${server.address().port}`;
const d = open();
let pass = 0, fail = 0;
const check = (n, ok, info = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${n}`, JSON.stringify(info)?.slice(0, 400)); } };
const no = async (fn, re) => { try { await fn(); return false; } catch (e) { return re.test(e.message) || (console.log('    got:', e.message), false); } };

// ---------- the pretend RazorpayX ----------
const bank = { pay: new Map(), keys: new Map(), posts: [], mode: 'processing', urls: [], broke: [] };
const J = (status, body) => ({ status, text: async () => JSON.stringify(body) });
const bad = (d0) => J(400, { error: { code: 'BAD_REQUEST_ERROR', description: d0 } });
const NAME = /^[A-Za-z0-9 ’\-_/().]{3,50}$/;
const rules = (b, key) => { // the limits in RazorpayX's docs
  const f0 = b.fund_account, k = f0?.contact, out = [];
  if (!/^[A-Za-z0-9 _-]{4,36}$/.test(key || '')) out.push('key');
  if (!/^\d+$/.test(b.account_number) || b.currency !== 'INR' || b.purpose !== 'payout') out.push('top');
  if (!Number.isInteger(b.amount) || b.amount < 100) out.push('amount');
  if (!b.reference_id || b.reference_id.length > 40) out.push('reference_id');
  if (!/^[A-Za-z0-9 ]{1,30}$/.test(b.narration)) out.push('narration');
  if (!NAME.test(k?.name) || !['vendor', 'customer', 'employee', 'self'].includes(k?.type) || k.reference_id.length > 40) out.push('contact');
  if (f0.account_type === 'vpa' ? b.mode !== 'UPI' || !f0.vpa.address.includes('@') : b.mode !== 'IMPS' || !NAME.test(f0.bank_account.name) || f0.bank_account.name.length < 4 || f0.bank_account.ifsc.length !== 11 || !/^[A-Za-z0-9]{5,35}$/.test(f0.bank_account.account_number)) out.push('fund_account');
  return out;
};
H._fetchWith(async (url, o) => {
  bank.urls.push(url); bank.auth = o.headers.Authorization; const u = new URL(url);
  if (bank.mode === 'badkey') return J(401, { error: { code: 'BAD_REQUEST_ERROR', description: 'Authentication failed' } });
  if (o.method === 'POST') {
    const b = JSON.parse(o.body), key = o.headers['X-Payout-Idempotency']; bank.posts.push({ ...b, key, raw: o.body });
    const wrong = rules(b, key); if (wrong.length) bank.broke.push([wrong, b]);
    if (bank.mode === 'lost') throw new Error('socket'); // never arrived
    if (bank.mode === 'busy') return bad('A request with this key is still being worked on');
    if (bank.keys.has(key)) { const was = bank.keys.get(key); return was.raw === o.body ? J(200, bank.pay.get(was.ref)) : bad('Different payload for the same key'); }
    if (bank.mode === 'invalid') return bad('Invalid VPA');
    const p = { id: `pout_${String(bank.pay.size + 1).padStart(14, '0')}`, entity: 'payout', amount: b.amount, status: 'processing', utr: null, reference_id: b.reference_id, status_details: {} };
    bank.pay.set(b.reference_id, p); bank.keys.set(key, { raw: o.body, ref: b.reference_id });
    if (bank.mode === 'timeout') throw Object.assign(new Error('x'), { name: 'AbortError' }); // arrived, answer lost
    if (bank.mode === '500') return J(500, { error: { description: 'Server error' } });
    return J(200, p);
  }
  if (u.pathname === '/v1/payouts') { const ref = u.searchParams.get('reference_id'); const items = [...bank.pay.values()].filter((x) => !ref || x.reference_id === ref); return J(200, { entity: 'collection', count: items.length, items }); }
  const p = [...bank.pay.values()].find((x) => x.id === u.pathname.split('/').pop()); return p ? J(200, p) : bad('The id provided does not exist');
});
const says = (ref, status, { utr = null, why = '', reason = '' } = {}) => Object.assign(bank.pay.get(ref), { status, utr: utr || bank.pay.get(ref).utr, status_details: { description: why, reason } });
const settle = async (fn) => { for (let i = 0; i < 100 && !fn(); i++) await new Promise((r) => setTimeout(r, 10)); return fn(); };

// ---------- people ----------
let n = 0;
const member = (role, amount, upi = 'ramesh@okhdfcbank') => {
  const id = d.prepare("INSERT INTO users(role, phone, name, shop_name, town, status, upi) VALUES (?,?,?,?,'T','approved',?)").run(role, `90000003${String(++n).padStart(2, '0')}`, 'Ramesh Kumar', 'Shop', upi).lastInsertRowid;
  if (amount) d.prepare("INSERT INTO points(user_id, role, code, part, amount, status) VALUES (?,?,?,'now',?,'available')").run(id, role, `T-${id}`, amount);
  return d.prepare('SELECT * FROM users WHERE id=?').get(id);
};
const pay0 = (id) => d.prepare('SELECT * FROM payouts WHERE id=?').get(id);
const pt = (id) => d.prepare('SELECT DISTINCT status FROM points WHERE payout_id=?').all(id).map((x) => x.status).join();
const ask = (amount = 500) => R.requestPayout(d, member('electrician', amount)).id;

// ---------- off, then the setup ----------
check('no big verification by default', Number(settings(d).kycForPayout) === 0);
check('off at the start', !H.live() && await no(() => H.pay(d, 1, 'boss'), /payouts are off/));
check('cannot turn on without keys', await no(() => H.saveConfig({ on: true }), /Key ID, the Key Secret and the account number/));
check('a wrong Key ID is refused', await no(() => H.saveConfig({ keyId: 'abc' }), /rzp_test_ or rzp_live_/));
H.saveConfig({ keyId: 'rzp_live_AbCdEf123456', keySecret: 'secret-for-tests-only', accountNumber: '2323230012345678', mode: 'test' }, 'boss');
check('a live key cannot run in Test', await no(() => H.saveConfig({ on: true }), /Test needs a rzp_test_/) && await no(() => H.testPay('boss'), /only in Test mode/));
H.saveConfig({ keyId: 'rzp_test_AbCdEf123456', on: true }, 'boss');
const pub = H.publicConfig('https://x');
check('the secret is never shown', pub.hasSecret && !JSON.stringify(pub).includes('secret-for-tests-only'), pub);
check('nor written to the log', !JSON.stringify(d.prepare('SELECT * FROM audit').all()).includes('secret-for-tests-only'));
check('the connection check', (await H.checkConnection()).ok);
bank.mode = 'badkey'; check('a wrong key says so', await no(() => H.checkConnection(), /refused the key: Authentication failed/)); bank.mode = 'processing';

const tp = (await H.testPay('boss')).test;
check('test payment: sent, ₹1, waiting', tp.status === 'processing' && bank.posts.at(-1).amount === 100 && bank.posts.at(-1).key === tp.order && !tp.hookAt, tp);
check('it touches no cash-out', d.prepare('SELECT COUNT(*) n FROM payout_sends').get().n === 0);
says(tp.order, 'processed', { utr: '612345678901' }); H.hook(d, { payload: { payout: { entity: { reference_id: tp.order } } } });
check('the webhook brings the answer', await settle(() => H.publicConfig().test.status === 'processed') && H.publicConfig().test.hookAt && H.publicConfig().test.utr === '612345678901', H.publicConfig().test);
bank.mode = 'invalid'; check('a refusal is shown', (await H.testPay('boss')).test.message === 'Invalid VPA'); bank.mode = 'processing';

// ---------- test mode never marks anything paid ----------
const t1 = ask(); await H.pay(d, t1, 'boss'); says(`LOYT${t1}N1`, 'processed', { utr: 'T123456' });
await H.refresh(d, H.lastSend(d, t1, 'test').id);
check('test: the bank said yes, the cash-out is still waiting', H.lastSend(d, t1, 'test').status === 'success' && pay0(t1).status === 'requested' && pt(t1) === 'requested', pay0(t1));
check('only RazorpayX is called, with the test key', bank.urls.every((u) => u.startsWith('https://api.razorpay.com/v1/')) && Buffer.from(bank.auth.slice(6), 'base64').toString() === 'rzp_test_AbCdEf123456:secret-for-tests-only');
H.saveConfig({ mode: 'live' }, 'boss');
check('changing to live turns it off first', H.config().on === false);
check('a test key cannot run Live', await no(() => H.saveConfig({ on: true }), /Live needs a rzp_live_/));
H.saveConfig({ keyId: 'rzp_live_AbCdEf123456', keySecret: 'live-secret-for-tests', on: true }, 'boss');
check('live is on', H.live()); check('no test payment in Live', await no(() => H.testPay('boss'), /only in Test mode/));

// ---------- live: the plain case ----------
const a = ask(500); bank.posts = []; const r1 = await H.pay(d, a, 'boss');
const b1 = bank.posts[0];
check('the live key', bank.auth === `Basic ${Buffer.from('rzp_live_AbCdEf123456:live-secret-for-tests').toString('base64')}`);
check('what RazorpayX is asked', b1.reference_id === `LOYP${a}N1` && b1.key === `LOYP${a}N1` && b1.amount === 50000 && b1.mode === 'UPI' && b1.fund_account.vpa.address === 'ramesh@okhdfcbank' && b1.fund_account.contact.name === 'Ramesh Kumar', b1);
check('approved, with the bank, not paid yet', r1.send.status === 'pending' && pay0(a).status === 'approved' && pt(a) === 'requested', r1);
check('pressing again: refused', await no(() => H.pay(d, a, 'boss'), /already with RazorpayX/) && bank.posts.length === 1);
check('nobody can mark it paid by hand meanwhile', await no(() => R.decidePayout(d, a, { status: 'paid', utr: 'HAND1234', by: 'x' }), /with RazorpayX/) && await no(() => R.decidePayout(d, a, { status: 'rejected', by: 'x' }), /with RazorpayX/));
says(`LOYP${a}N1`, 'processed', { utr: '544944873589' }); H.hook(d, { payload: { payout: { entity: { id: bank.pay.get(`LOYP${a}N1`).id } } } }); await settle(() => pay0(a).status === 'paid');
check('the bank says yes: paid, with the UTR', pay0(a).status === 'paid' && pay0(a).utr === '544944873589' && pt(a) === 'paid', pay0(a));
check('paid: cannot be sent again', await no(() => H.pay(d, a, 'boss'), /already paid/));
// ---------- the bank sends it back ----------
says(`LOYP${a}N1`, 'reversed', { why: 'Account closed' }); await H.refresh(d, H.lastSend(d, a).id);
check('sent back: on hold, points not lost, not paid', pay0(a).status === 'on_hold' && pay0(a).utr === '' && pt(a) === 'requested' && H.lastSend(d, a).status === 'reversed', pay0(a));
await H.pay(d, a, 'boss');
check('can be paid again, as a new payment', bank.posts.at(-1).reference_id === `LOYP${a}N2` && H.lastSend(d, a).status === 'pending');

// ---------- two taps at once ----------
const two = ask(); bank.posts = [];
const both = await Promise.allSettled([H.pay(d, two, 'boss'), H.pay(d, two, 'boss'), H.pay(d, two, 'boss2')]);
check('three taps at once: one payment', bank.posts.length === 1 && both.filter((x) => x.status === 'fulfilled').length === 1, both.map((x) => x.reason?.message));

// ---------- the answer is lost, but the bank has it ----------
const to = ask(); bank.mode = 'timeout'; bank.posts = []; const rt = await H.pay(d, to, 'boss');
check('no answer: not failed, not paid', rt.send.status === 'unknown' && pay0(to).status === 'approved');
bank.mode = 'processing'; const rt2 = await H.pay(d, to, 'boss');
check('pressing again only asks; no second payment', bank.posts.length === 1 && rt2.send.status === 'pending', rt2);
const e5 = ask(); bank.mode = '500'; bank.posts = []; await H.pay(d, e5, 'boss'); bank.mode = 'processing';
says(`LOYP${e5}N1`, 'processed', { utr: '999944873589' }); await H.poll(d, { now: Date.now() + 5 * 60000 });
check('a bank error settles itself by asking', pay0(e5).status === 'paid' && bank.posts.length === 1, pay0(e5));
// ---------- it never reached the bank ----------
const lost = ask(); bank.mode = 'lost'; bank.posts = []; await H.pay(d, lost, 'boss'); bank.mode = 'processing';
check('never arrived: unknown', H.lastSend(d, lost).status === 'unknown');
await H.pay(d, lost, 'boss');
check('sent again with the SAME key and the SAME body', bank.posts.length === 2 && bank.posts[0].raw === bank.posts[1].raw && bank.posts[0].key === bank.posts[1].key && bank.posts[0].reference_id === bank.posts[1].reference_id && H.lastSend(d, lost).status === 'pending', bank.posts.map((x) => x.reference_id));

// A repeat that is refused while the first may still be on its way in: no new key for 30 minutes.
const bz = ask(); bank.mode = 'lost'; await H.pay(d, bz, 'boss'); bank.mode = 'busy'; await H.pay(d, bz, 'boss');
check('a refused repeat is not called failed', H.lastSend(d, bz).status === 'unknown' && H.lastSend(d, bz).order_id === `LOYP${bz}N1`, H.lastSend(d, bz));
bank.mode = 'processing'; await H.pay(d, bz, 'boss'); check('and the next tap still uses the first key', bank.posts.at(-1).key === `LOYP${bz}N1` && H.lastSend(d, bz).status === 'pending');
const bo = ask(); bank.mode = 'lost'; await H.pay(d, bo, 'boss'); bank.mode = 'invalid'; await H.pay(d, bo, 'boss', { now: Date.now() + 31 * 60000 }); bank.mode = 'processing';
check('after 30 minutes a refusal is final', H.lastSend(d, bo).status === 'failed', H.lastSend(d, bo));
// ---------- no balance, or an approval inside RazorpayX ----------
const lb = ask(); await H.pay(d, lb, 'boss'); says(`LOYP${lb}N1`, 'queued', { reason: 'low_balance', why: 'Insufficient balance' }); await H.refresh(d, H.lastSend(d, lb).id);
check('no balance: says add money, not failed', H.lastSend(d, lb).status === 'review' && /Add money/.test(H.lastSend(d, lb).message));
says(`LOYP${lb}N1`, 'cancelled'); await H.refresh(d, H.lastSend(d, lb).id); check('cancelled there: back to pay', H.lastSend(d, lb).status === 'failed' && pay0(lb).status === 'approved');
// ---------- refused and failed ----------
const bk = ask(); bank.mode = 'badkey'; await H.pay(d, bk, 'boss'); bank.mode = 'processing';
check('wrong key: says so, still to pay', H.lastSend(d, bk).status === 'failed' && /Authentication failed/.test(H.lastSend(d, bk).message) && pay0(bk).status === 'approved');
await H.pay(d, bk, 'boss'); check('fixed key: goes at once', H.lastSend(d, bk).order_id === `LOYP${bk}N2` && H.lastSend(d, bk).status === 'pending');
const iv = ask(); bank.mode = 'invalid'; await H.pay(d, iv, 'boss'); bank.mode = 'processing';
check('refused details: failed, with the reason', H.lastSend(d, iv).status === 'failed' && /Invalid VPA/.test(H.lastSend(d, iv).message));
const f = ask(); await H.pay(d, f, 'boss'); says(`LOYP${f}N1`, 'failed', { why: 'Beneficiary bank down' }); await H.refresh(d, H.lastSend(d, f).id);
check('failed at the bank: back to pay', H.lastSend(d, f).status === 'failed' && pay0(f).status === 'approved' && pt(f) === 'requested');
check('not again within 30 minutes', await no(() => H.pay(d, f, 'boss'), /Wait 30 minutes/));
const later = Date.now() + 31 * 60000; await H.pay(d, f, 'boss', { now: later });
check('after that, a new try', H.lastSend(d, f).order_id === `LOYP${f}N2`);
says(`LOYP${f}N1`, 'processed', { utr: '111144873589' }); const old = d.prepare('SELECT id FROM payout_sends WHERE order_id=?').get(`LOYP${f}N1`).id; await H.refresh(d, old); await H.refresh(d, old);
check('an old failure turns into a success: shouted, once', /PAID AS WELL/.test(d.prepare('SELECT message FROM payout_sends WHERE id=?').get(old).message) && d.prepare("SELECT COUNT(*) n FROM audit WHERE what='payout.paid_twice'").get().n === 1 && pay0(f).status === 'approved');
const rj = ask(); await H.pay(d, rj, 'boss'); says(`LOYP${rj}N1`, 'failed'); await H.refresh(d, H.lastSend(d, rj).id); R.decidePayout(d, rj, { status: 'rejected', by: 'boss' });
says(`LOYP${rj}N1`, 'processed', { utr: '222244873589' }); await H.refresh(d, H.lastSend(d, rj).id);
check('success after a rejection: shouted, books not touched', pay0(rj).status === 'rejected' && /PAID AS WELL/.test(H.lastSend(d, rj).message));
// ---------- a wrong answer ----------
const wa = ask(); await H.pay(d, wa, 'boss'); Object.assign(bank.pay.get(`LOYP${wa}N1`), { amount: 500, status: 'processed' }); await H.refresh(d, H.lastSend(d, wa).id);
check('another amount is never taken as paid', pay0(wa).status === 'approved' && H.lastSend(d, wa).status === 'pending');

// ---------- limits, changed details, blocked ----------
H.saveConfig({ dailyMax: 100 }, 'boss'); const lim = ask(); bank.posts = [];
check('over the daily limit: refused, nothing sent, still only asked', await no(() => H.pay(d, lim, 'boss'), /today's limit/) && !bank.posts.length && pay0(lim).status === 'requested' && !H.lastSend(d, lim)); H.saveConfig({ dailyMax: 1000000 }, 'boss');
d.prepare("UPDATE users SET upi='other@upi' WHERE id=?").run(pay0(lim).user_id);
check('details changed after asking: refused', await no(() => H.pay(d, lim, 'boss'), /details changed/) && !bank.posts.length);
const bl = ask(); d.prepare("UPDATE users SET status='blocked' WHERE id=?").run(pay0(bl).user_id);
check('blocked member: refused', await no(() => H.pay(d, bl, 'boss'), /blocked/) && !bank.posts.length);

// ---------- TDS ----------
const big = member('electrician', 25000); check('above 20,000 a year a PAN is asked for', await no(() => R.requestPayout(d, big), /Add your PAN/));
d.prepare("UPDATE users SET pan='ABCDE1234F' WHERE id=?").run(big.id); const bp = R.requestPayout(d, d.prepare('SELECT * FROM users WHERE id=?').get(big.id)); await H.pay(d, bp.id, 'boss');
check('the bank is asked for the amount after TDS', bp.tds === 2500 && bank.posts.at(-1).amount === 2250000, bank.posts.at(-1));

// ---------- the short way in: shops ----------
const s1 = member('retailer', 700, '');
check('a shop picks: the bill credit needs nothing', (() => { const s = member('retailer', 300, ''); const r = R.requestPayout(d, s); return pay0(r.id).kind === 'bill_credit'; })());
check('money without a UPI: asks for it', await no(() => R.requestPayout(d, s1, Date.now(), { how: 'money' }), /UPI ID/));
check('a wrong UPI is refused', await no(() => K.savePayTo(d, s1, { pref: 'upi', upi: 'nonsense' }), /name@bank/));
check('account numbers must match', await no(() => K.savePayTo(d, s1, { pref: 'bank', bankHolder: 'Ramesh', accountNo: '123456789012', accountNo2: '', ifsc: 'SBIN0001234' }), /do not match/));
const saved = K.savePayTo(d, s1, { pref: 'bank', bankHolder: 'Ramesh Kumar', accountNo: '123456789012', accountNo2: '123456789012', ifsc: 'sbin0001234' });
check('an account is enough: no Aadhaar, PAN or photo', saved.ok && saved.kyc.account === '••••9012' && !saved.kyc.pan);
const sp = R.requestPayout(d, d.prepare('SELECT * FROM users WHERE id=?').get(s1.id), Date.now(), { how: 'money' }); await H.pay(d, sp.id, 'boss');
const det = bank.posts.at(-1);
check('a shop is paid to its account', pay0(sp.id).kind === 'bank' && det.mode === 'IMPS' && det.fund_account.bank_account.account_number === '123456789012' && det.fund_account.bank_account.ifsc === 'SBIN0001234' && !JSON.stringify(H.view(H.lastSend(d, sp.id))).includes('123456789012'), det);
const sn = member('retailer', 400, ''); K.savePayTo(d, sn, { pref: 'bank', bankHolder: 'Raj', accountNo: '123456789013', accountNo2: '123456789013', ifsc: 'SBIN0001234' });
const snp = R.requestPayout(d, d.prepare('SELECT * FROM users WHERE id=?').get(sn.id), Date.now(), { how: 'money' }); await H.pay(d, snp.id, 'boss');
check('every request kept RazorpayX\'s limits (a 3-letter name too)', bank.broke.length === 0, bank.broke[0]);

// ---------- over the wire ----------
const post = (p, body, h = {}) => realFetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify(body) });
const HOOK = '/api/razorpayx/payout-hook'; const sign = (raw, secret = H.config().hookSecret) => createHmac('sha256', secret).update(raw).digest('hex');
const knock = (raw, sig) => realFetch(base + HOOK, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(sig ? { 'X-Razorpay-Signature': sig } : {}) }, body: raw });
const wh = ask(); await H.pay(d, wh, 'boss');
const raw = JSON.stringify({ event: 'payout.processed', payload: { payout: { entity: { reference_id: `LOYP${wh}N1`, status: 'processed', amount: 50000, note: 'ह ₹' } } } }, null, 2);
check('the webhook needs its signature', (await knock(raw)).status === 401 && (await knock(raw, 'x')).status === 401 && (await knock(raw, sign(raw, 'wrong'))).status === 401 && (await knock(raw.replace('50000', '50001'), sign(raw))).status === 401);
const asked = bank.urls.length; const lie = await knock(raw, sign(raw)); await settle(() => bank.urls.length > asked);
check('a webhook saying "paid" is not believed: RazorpayX is asked', lie.status === 200 && bank.urls.length > asked && pay0(wh).status === 'approved');
says(`LOYP${wh}N1`, 'processed', { utr: '333344873589' }); await knock(raw, sign(raw)); check('once RazorpayX says so itself: paid', await settle(() => pay0(wh).status === 'paid'));
let held; H._fetchWith(() => new Promise((r) => { held = r; })); const w2 = JSON.stringify({ payload: { payout: { entity: { reference_id: `LOYP${bz}N1` } } } }); const t0 = Date.now(); const q = await knock(w2, sign(w2));
check('the webhook is answered at once, even when RazorpayX is slow', q.status === 200 && Date.now() - t0 < 2000); held?.(J(500, {}));
for (const p of ['/api/admin/razorpayx', '/api/admin/razorpayx/check', '/api/admin/razorpayx/test', `/api/admin/payouts/${wh}/razorpayx`]) check(`signed out: ${p}`, (await post(p, {})).status === 401);
check('the terms page is there', (await realFetch(base + '/terms')).status === 200);
// ---------- a restart while sending ----------
const rs = ask(); d.prepare("INSERT INTO payout_sends(payout_id, mode, order_id, amount, created_at, updated_at) VALUES (?, 'live', ?, 500, datetime('now'), datetime('now'))").run(rs, `LOYP${rs}N1`); H.startPolling(d);
check('a restart while sending is never taken as not sent', H.lastSend(d, rs).status === 'unknown');
const file = JSON.parse(readFileSync(path.join(dir, 'razorpayx.json'), 'utf8')); check('keys stay in their own file', file.keySecret === 'live-secret-for-tests');
server.close(); close?.(); try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows keeps it open */ }
console.log(`payouts1216: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
