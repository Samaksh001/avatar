import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'loy-scan-'));
process.env.SCAN_DATA = dir;
const { open, close, settings } = await import('../lib/db.mjs');
const R = await import('../lib/rules.mjs');
const S = await import('../lib/sales.mjs');
const { newCode, isWellFormed, normalize, checkChar } = await import('../lib/codes.mjs');

let pass = 0, fail = 0;
const check = (name, ok, info = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${name}`, info); } };
const throws = (fn, re) => { try { fn(); return false; } catch (e) { return re ? re.test(e.message) : true; } };
const d = open(path.join(dir, 't.db'));
d.prepare("INSERT INTO settings(key,value) VALUES ('kycForPayout','0')").run(); // KYC gate is tested in kyc.test.mjs
const oldRules = (db) => { for (const [k, v] of [['retailerPctOfRlp', 0.5], ['electricianPctOfRlp', 1.25], ['electricianNowPct', 70], ['retailerNowPct', 50], ['holdDays', 7], ['holdPoints', 1], ['defaultWarrantyMonths', 12]]) db.prepare('INSERT INTO settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, String(v)); };
oldRules(d);

const DAY = 86400000;
let now = Date.UTC(2026, 10, 21, 6, 0, 0);

// codes
const c1 = newCode();
check('a new code is well formed', isWellFormed(c1));
check('a typo is caught by the check letter', !isWellFormed(c1.slice(0, 3) + (c1[3] === 'A' ? 'B' : 'A') + c1.slice(4)));
check('typed with spaces, lower case, O for 0', normalize(`  ${c1.slice(0, 4).toLowerCase()} ${c1.slice(4)}  `) === c1);
check('the QR link reads back to the code', normalize(`https://scan.example/q/${c1}`) === c1);
check('check letter is stable', checkChar('00000000') === '0');

// setup
const pid = d.prepare("INSERT INTO products(name, category, rlp) VALUES ('9W LED Bulb', 'LED', 400)").run().lastInsertRowid;
d.prepare("INSERT INTO shops(key, ledger, firm, town) VALUES ('Beta Pipes|Sample Electricals', 'Sample Electricals', 'Beta Pipes', 'Indore'), ('Beta Pipes|Verma Traders', 'Verma Traders', 'Beta Pipes', 'Indore')").run();
const user = (role, phone, extra = {}) => {
  const id = d.prepare('INSERT INTO users(role, phone, name, status, lat, lng, referral_code) VALUES (?,?,?,?,?,?,?)')
    .run(role, phone, extra.name || role, extra.status || 'approved', extra.lat ?? null, extra.lng ?? null, role === 'customer' ? R.newReferralCode(d) : null).lastInsertRowid;
  return d.prepare('SELECT * FROM users WHERE id=?').get(id);
};
const shopAt = { lat: 21.3670, lng: 79.4304 };
const farAway = { lat: 21.3900, lng: 79.4600 };
const ret = user('retailer', '9000000001', { name: 'Sample', ...shopAt });
d.prepare("UPDATE users SET shop_key='Beta Pipes|Sample Electricals', shop_name='Sample Electricals' WHERE id=?").run(ret.id);
const ret2 = user('retailer', '9000000002', { name: 'Verma' });
const ele = user('electrician', '9000000003', { name: 'Ramesh' });
const ele2 = user('electrician', '9000000004', { name: 'Suresh' });
const cust = user('customer', '9000000005', { name: 'Anita' });
const cust2 = user('customer', '9000000006', { name: 'Bhavna' });

const batch = R.makeBatch(d, { productId: pid, qty: 6, by: 'test' });
check('a batch makes that many codes', d.prepare('SELECT COUNT(*) n FROM codes WHERE batch_id=?').get(batch.batchId).n === 6);
const [A, B, C, D, E, F] = d.prepare('SELECT code FROM codes ORDER BY rowid').all().map((r) => r.code);
const s = settings(d);
const pts = R.pointsFor({ rlp: 400 }, s);
check('default points from RLP (0.5% / 1.25%)', pts.retailer === 2 && pts.electrician === 5, pts);

// dispatch
const disp = R.dispatch(d, { codes: [A, B, C, 'ZZZZZZZZZ'], shopKey: 'Beta Pipes|Sample Electricals', billNo: 'SE/4471', by: 'godown', now });
check('dispatch ties codes to the bill', disp.done.length === 3 && disp.unknown.length === 1);
check('dispatching twice is caught', R.dispatch(d, { codes: [A], shopKey: 'Beta Pipes|Verma Traders', billNo: 'X', by: 'g', now }).already.length === 1);

// guest and fake
check('guest sees genuine', R.scan(d, { raw: A, now }).result === 'genuine');
check('a code we never made is a fake', R.scan(d, { raw: newCode(), now }).result === 'unknown');
check('the fake is flagged', d.prepare("SELECT COUNT(*) n FROM flags WHERE kind='counterfeit'").get().n === 1);
check('rubbish is a typo, not a fake', R.scan(d, { raw: 'hello', now }).result === 'bad_code');

// retailer: scanning alone earns nothing; the sale (customer's mobile) does
const sell = (code, u = ret, phone = '9123400005', o = {}) => S.recordSale(d, d.prepare('SELECT * FROM users WHERE id=?').get(u.id), { codes: [code], phone, phone2: phone, ...o }, { now });
const r1 = R.scan(d, { raw: A, user: ret, geo: shopAt, now });
check('retailer scan: sale ready, points shown, none given yet', r1.result === 'sale_ready' && r1.points === 2 && !d.prepare("SELECT 1 FROM points WHERE code=? AND role='retailer'").get(A), r1);
const rp = () => Object.fromEntries(d.prepare("SELECT part, status FROM points WHERE code=? AND role='retailer'").all(A).map((x) => [x.part, x.status]));
// electrician inside the shop before the sale: held
const e1 = R.scan(d, { raw: A, user: ele, geo: shopAt, now });
check('electrician inside the shop is held', e1.result === 'held', e1);
check('inside-shop is flagged', d.prepare("SELECT COUNT(*) n FROM flags WHERE kind='inside_shop'").get().n === 1);
// the shop records the sale: the handshake releases the electrician's held + 30%
const sale = sell(A);
check('retailer earns on the sale', sale.total === 2 && sale.units[0].points === 2, sale);
check('the sale is the proof: now and later both pending', rp().now === 'pending' && rp().later === 'pending', rp());
const w = S.saleView(d, A, { now, full: true });
check('warranty: 12 months from the date of sale', w.months === 12 && w.soldOn === '2026-11-21' && w.endsOn === '2027-11-21' && w.phone === '9123400005', w);
check('the electrician is on the warranty', w.electrician === 'Ramesh');
const ep = () => Object.fromEntries(d.prepare("SELECT part, status FROM points WHERE code=? AND role='electrician'").all(A).map((x) => [x.part, x.status]));
check('handshake: held and waiting become pending', ep().now === 'pending' && ep().handshake === 'pending', ep());
check('another shop cannot sell it again', throws(() => sell(A, ret2, '9123400006'), /already sold by Sample Electricals/));
check('same retailer scanning again: sold, his', (() => { const x = R.scan(d, { raw: A, user: ret, now }); return x.result === 'sold' && x.mine; })());
const r2 = R.scan(d, { raw: A, user: ret2, now });
check('another retailer: sold, not his', r2.result === 'sold' && r2.mine === false);
check('a guest sees the sale, the number masked', (() => { const g = R.scan(d, { raw: A, now }); return g.result === 'genuine' && g.sale.phone === '91•••••005' && g.sale.endsOn === '2027-11-21'; })());

// electrician far from shops: earns straight away
const e2 = R.scan(d, { raw: B, user: ele, geo: farAway, now });
check('electrician away from shops earns', e2.result === 'earned' && e2.total === 5);
check('a second electrician gets already', R.scan(d, { raw: B, user: ele2, geo: farAway, now }).result === 'already');
check('retailer after an electrician: still a sale to record', R.scan(d, { raw: B, user: ret, geo: shopAt, now }).result === 'sale_ready');
// a sale after an electrician scan: both retailer halves pending at once
R.scan(d, { raw: F, user: ele2, geo: farAway, now });
R.dispatch(d, { codes: [F], shopKey: 'Beta Pipes|Sample Electricals', billNo: 'SE/4472', by: 'godown', now });
sell(F, ret, '9123400007');
check('retailer sale after an electrician: later half already pending', d.prepare("SELECT status FROM points WHERE code=? AND role='retailer' AND part='later'").get(F).status === 'pending');

// approval counts earlier scans
const late = user('electrician', '9000000007', { name: 'New guy', status: 'pending' });
check('pending electrician: needs approval', R.scan(d, { raw: C, user: late, geo: farAway, now }).result === 'needs_approval');
check('no points before approval', d.prepare('SELECT COUNT(*) n FROM points WHERE user_id=?').get(late.id).n === 0);
const ap = R.approve(d, late.id, 'owner', { now: now + DAY });
check('approval counts the earlier scan', ap.counted === 1 && d.prepare('SELECT COUNT(*) n FROM points WHERE user_id=?').get(late.id).n === 2, ap);
check('retailer approval needs a real shop', (() => { const p = user('retailer', '9000000008', { status: 'pending' }); try { R.approve(d, p.id, 'o', { shopKey: 'nope' }); return false; } catch (e) { return e.status === 400; } })());

// hold, wallet, payout
const wNow = R.wallet(d, ele.id, now);
check('nothing ready during the hold', wNow.available === 0 && wNow.pending > 0, wNow);
const later = now + 8 * DAY;
const w8 = R.wallet(d, ele.id, later);
// A: 4 now + 1 handshake (the shop recorded the sale); B: 4 now (its 1 still waits for a sale).
check('after 7 days the points are ready', w8.available === 9 && w8.waiting === 1, w8);
check('cash-out needs ₹100', (() => { try { R.requestPayout(d, d.prepare('SELECT * FROM users WHERE id=?').get(ele.id), later); return false; } catch (e) { return /₹100/.test(e.message); } })());
d.prepare("UPDATE points SET amount=60 WHERE user_id=? AND status='available'").run(ele.id);
check('cash-out needs a UPI ID', (() => { try { R.requestPayout(d, d.prepare('SELECT * FROM users WHERE id=?').get(ele.id), later); return false; } catch (e) { return /UPI/.test(e.message); } })());
d.prepare("UPDATE users SET upi='ramesh@okaxis' WHERE id=?").run(ele.id);
const po = R.requestPayout(d, d.prepare('SELECT * FROM users WHERE id=?').get(ele.id), later);
check('payout asked for all ready points', po.amount === 180 && po.tds === 0, po);
check('paying needs a reference', (() => { try { R.decidePayout(d, po.id, { status: 'paid', by: 'o' }); return false; } catch { return true; } })());
R.decidePayout(d, po.id, { status: 'approved', by: 'o' });
R.decidePayout(d, po.id, { status: 'paid', ref: 'UPI123', by: 'o' });
check('paid points are marked paid', R.wallet(d, ele.id, later).paid === 180);
// cash-out tracking: the transfer date and the UTR
const paidRow = d.prepare('SELECT * FROM payouts WHERE id=?').get(po.id);
check('paid keeps the UTR and a transfer date (today by default)', paidRow.utr === 'UPI123' && /^\d{4}-\d{2}-\d{2}$/.test(paidRow.paid_on || ''), paidRow);
const wp = R.wallet(d, ele.id, later).payouts.find((x) => x.id === po.id);
check('the member sees status, date and UTR in Wallet', wp?.status === 'paid' && wp.utr === 'UPI123' && wp.paid_on === paidRow.paid_on, wp);
check('a paid payout cannot be paid again', throws(() => R.decidePayout(d, po.id, { status: 'paid', utr: 'UPI999', by: 'o' })));
// TDS: above ₹20,000 a year PAN is needed
const bonusBatch = R.makeBatch(d, { productId: pid, qty: 1, by: 't' });
const H = d.prepare('SELECT code FROM codes WHERE batch_id=?').get(bonusBatch.batchId).code;
d.prepare("INSERT INTO points(user_id, code, role, part, amount, status) VALUES (?,?,?,?,?,?)").run(ele.id, H, 'electrician', 'bonus', 25000, 'available');
check('over ₹20,000 a year needs PAN', (() => { try { R.requestPayout(d, d.prepare('SELECT * FROM users WHERE id=?').get(ele.id), later); return false; } catch (e) { return /PAN/.test(e.message); } })());
d.prepare("UPDATE users SET pan='ABCDE1234F' WHERE id=?").run(ele.id);
const po2 = R.requestPayout(d, d.prepare('SELECT * FROM users WHERE id=?').get(ele.id), later);
check('TDS worked out (10% of the year once past ₹20,000)', po2.tds === Math.round((180 + 25000) * 0.1), po2);
R.decidePayout(d, po2.id, { status: 'approved', by: 'o' });
const pay2 = (o) => () => R.decidePayout(d, po2.id, { status: 'paid', by: 'o', ...o });
check('marking paid needs the UTR', throws(pay2({ paidOn: '2026-11-22' }), /UTR/));
check('a UTR with odd characters is refused', throws(pay2({ utr: 'ab$%^', paidOn: '2026-11-22' }), /UTR/));
check('a transfer date in the future is refused', throws(pay2({ utr: '412345678901', paidOn: '2099-01-01' }), /future/));
check('a transfer date before the ask is refused', throws(pay2({ utr: '412345678901', paidOn: '2020-01-01' }), /before/));
check('a date that does not exist is refused', throws(pay2({ utr: '412345678901', paidOn: '2026-02-30' }), /date/));
check('a refused attempt changes nothing', d.prepare('SELECT status, utr FROM payouts WHERE id=?').get(po2.id).status === 'approved');
R.decidePayout(d, po2.id, { status: 'rejected', by: 'o' });
check('a rejected payout returns the points', R.wallet(d, ele.id, later).available === 25000);

// daily cap
d.prepare('UPDATE settings SET value=value').run();
d.prepare("INSERT INTO settings(key,value) VALUES ('electricianDailyCap','1') ON CONFLICT(key) DO UPDATE SET value='1'").run();
const capped = R.scan(d, { raw: D, user: ele2, geo: farAway, now: later });
check('first scan of the day earns', capped.result === 'earned');
const capped2 = R.scan(d, { raw: E, user: ele2, geo: farAway, now: later });
check('over the daily cap is held and flagged', capped2.result === 'held' && d.prepare("SELECT COUNT(*) n FROM flags WHERE kind='cap'").get().n === 1);
check('cap-held points are not auto-released', (R.releaseDue(d, later + 60 * DAY), d.prepare("SELECT status FROM points WHERE code=? AND part='now'").get(E).status === 'held'));

d.prepare("UPDATE settings SET value='40' WHERE key='electricianDailyCap'").run();
// inside-shop held points auto-release after 30 days if nobody objects
const lone = R.makeBatch(d, { productId: pid, qty: 1, by: 't' });
const G = d.prepare('SELECT code FROM codes WHERE batch_id=?').get(lone.batchId).code;
R.scan(d, { raw: G, user: ele, geo: shopAt, now });
R.releaseDue(d, now + 31 * DAY);
check('inside-shop hold released after 30 days', d.prepare("SELECT status FROM points WHERE code=? AND role='electrician' AND part='now'").get(G).status === 'pending');

// two cities
const far = { lat: 28.6139, lng: 77.2090 }; // Delhi
R.scan(d, { raw: F, user: null, geo: { lat: 21.367, lng: 79.43 }, now });
R.scan(d, { raw: F, user: cust2, geo: far, now });
check('same code 200 km apart is flagged', d.prepare("SELECT COUNT(*) n FROM flags WHERE kind='two_cities'").get().n === 1);

// purchase claims (claimMode 1)
const setS = (k, v) => d.prepare('INSERT INTO settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, String(v));
const fresh = (u) => d.prepare('SELECT * FROM users WHERE id=?').get(u.id);
const saved = []; const savePhoto = () => { const n = `bill-${saved.length}.jpg`; saved.push(n); return n; };
const claim = (u, o = {}) => () => R.submitClaim(d, fresh(u), { productId: pid, qty: 2, shop: 'Sample Electricals', photoHash: `h-${Math.random()}`, savePhoto, now, ...o });
check('claims are off by default (scan mode)', settings(d).claimMode === 0 && throws(claim(ele2), /off/));
const cb = R.makeBatch(d, { productId: pid, qty: 2, by: 't' });
const [J, K] = d.prepare('SELECT code FROM codes WHERE batch_id=? ORDER BY rowid').all(cb.batchId).map((r) => r.code);
setS('claimMode', 1);
const cm = R.scan(d, { raw: J, user: fresh(ele2), geo: farAway, now });
check('claim mode: a member scan still checks the product, no points', cm.result === 'claim_mode' && cm.product?.name === '9W LED Bulb' && !d.prepare('SELECT 1 FROM points WHERE code=?').get(J), cm);
check('claim mode: guest genuine check works', R.scan(d, { raw: J, now }).result === 'genuine');
check('claim mode: a shop\'s sale still starts the warranty, no points', (() => { const x = sell(J, ret, '9123400008'); return x.units[0].points === 0 && x.units[0].months === 12 && !d.prepare("SELECT 1 FROM points WHERE code=? AND role='retailer'").get(J); })());
const lateC = user('electrician', '9000000010', { name: 'Late', status: 'pending' });
R.scan(d, { raw: K, user: lateC, now });
check('claim mode: approving someone pays no old scans', R.approve(d, lateC.id, 'owner', { now }).counted === 0);
check('a customer cannot claim', throws(claim(cust), /retailers and electricians/));
check('a pending member cannot claim', throws(claim(user('retailer', '9000000011', { status: 'pending' })), /approval/));
check('too many units refused', throws(claim(ele2, { qty: 999 }), /Quantity/));
check('zero units refused', throws(claim(ele2, { qty: 0 }), /Quantity/));
check('a shop is needed', throws(claim(ele2, { shop: '' }), /shop/));
check('a bill photo is needed', throws(claim(ele2, { savePhoto: null }), /photo/));
check('an unknown product refused', throws(claim(ele2, { productId: 99999 }), /product/));
check('no photo is saved when a claim is refused', saved.length === 0);
const cl1 = claim(ele2, { qty: 3, photoHash: 'bill-A', points: 99999 })();
check('a claim gets a reference', /^CL-\d{5}$/.test(cl1.reference) && saved.length === 1, cl1);
check('no points until approved', !d.prepare("SELECT 1 FROM points WHERE part='claim'").get());
check('the same bill photo twice is refused', throws(claim(ele2, { photoHash: 'bill-A' }), /already/));
check('reject needs a reason', throws(() => R.decideClaim(d, cl1.id, { status: 'rejected', by: 'o' }), /why/));
check('cannot approve more units than claimed', throws(() => R.decideClaim(d, cl1.id, { status: 'approved', qty: 4, by: 'o' }), /between/));
const ok1 = R.decideClaim(d, cl1.id, { status: 'approved', qty: 2, by: 'o', now });
check('points = server rate × approved units (phone amount ignored)', ok1.points === pts.electrician * 2 && ok1.rate === pts.electrician, ok1);
const cpt = d.prepare("SELECT * FROM points WHERE part='claim' AND user_id=?").get(ele2.id);
check('claim points wait the usual hold', cpt?.status === 'pending' && cpt.amount === ok1.points && cpt.code === cl1.reference, cpt);
check('the wallet names it a purchase claim', R.wallet(d, ele2.id, now).history.some((h) => h.part === 'claim' && h.product === 'Purchase claim'));
check('a claim is decided once', throws(() => R.decideClaim(d, cl1.id, { status: 'approved', by: 'o' }), /already/));
const cl2 = claim(ele2, { photoHash: 'bill-B' })();
R.decideClaim(d, cl2.id, { status: 'rejected', note: 'Bill is from another brand', by: 'o', now });
check('a rejected claim adds nothing and keeps the reason', d.prepare("SELECT COUNT(*) n FROM points WHERE part='claim'").get().n === 1 && R.myClaims(d, ele2.id).find((x) => x.id === cl2.id).note === 'Bill is from another brand');
check('a retailer claim uses the retailer rate', R.decideClaim(d, claim(ret, { qty: 5, photoHash: 'bill-R' })().id, { status: 'approved', by: 'o', now }).points === pts.retailer * 5);
setS('claimDailyMax', 2);
claim(ele2, { photoHash: 'bill-C' })();
check('the daily claim limit holds (rejected ones do not count)', throws(claim(ele2, { photoHash: 'bill-D' }), /a day/));
setS('claimMode', 0); setS('claimDailyMax', 10);
check('back in scan mode, claims are refused again', throws(claim(ele2, { photoHash: 'bill-E' }), /off/));

close();
rmSync(dir, { recursive: true, force: true });
console.log(`rules: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
