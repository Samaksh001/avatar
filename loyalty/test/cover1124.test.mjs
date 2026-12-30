import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'loy-cover-'));
process.env.SCAN_DATA = dir;
const { open, close, settings, DEFAULT_SETTINGS, setSetting, coverDefaults } = await import('../lib/db.mjs');
const R = await import('../lib/rules.mjs');
const S = await import('../lib/sales.mjs');
const Bo = await import('../lib/boosts.mjs');

let pass = 0, fail = 0;
const check = (name, ok, info = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${name}`, info); } };
const throws = (fn, re) => { try { fn(); return false; } catch (e) { return re.test(e.message) ? true : (console.log('    got:', e.message), false); } };
const d = open(path.join(dir, 't.db'));
setSetting('kycForPayout', 0, d);

// ---------- the defaults: no holds, no blanket cover ----------
check('no wait on points by default', DEFAULT_SETTINGS.holdDays === 0 && DEFAULT_SETTINGS.holdPoints === 0);
check('the shop and the electrician get 100% at the scan', DEFAULT_SETTINGS.retailerNowPct === 100 && DEFAULT_SETTINGS.electricianNowPct === 100);
check('no blanket warranty or guarantee: only what a group or product has', DEFAULT_SETTINGS.defaultWarrantyMonths === 0 && DEFAULT_SETTINGS.defaultGuaranteeMonths === 0);
const now = Date.now();
check('fresh points are ready at once', R.freshStatus(now, { holdDays: 0 }).status === 'available');
check('a wait set in Rules still works', R.freshStatus(now, { holdDays: 7 }).status === 'pending' && !!R.freshStatus(now, { holdDays: 7 }).releaseAt);
check('holds only when Rules turn them on', !R.holdsOn({ holdPoints: 0 }) && R.holdsOn({ holdPoints: 1 }));

// ---------- the groups get their cover ----------
const grp = (name, pts = {}) => d.prepare('INSERT INTO product_groups(name, retailer_pts, electrician_pts) VALUES (?,?,?)').run(name, pts.r ?? null, pts.e ?? null).lastInsertRowid;
const led = grp('LED', { r: 5, e: 8 }), appl = grp('Appliances', { r: 10, e: 10 }), acc = grp('Accessories', { r: 2, e: 3 }), sig = grp('Signature'), wire = grp('Wires');
const prod = (name, g) => d.prepare('INSERT INTO products(name, item_code, category, group_id, in_app) VALUES (?,?,?,?,1)').run(name, name.replace(/\W+/g, '-').slice(0, 20), 'x', g).lastInsertRowid;
const panel = prod('LED Panel 18W Round', led), bulb = prod('9W LED Bulb', led), batten = prod('LED Batten 20W', led), rope = prod('LED Rope Light 5m', led);
const ropeNo = prod('LED Rope Light Non Warranty', led), iron = prod('Dry Iron 1000W', appl), plug = prod('6A Plug Top', acc);
coverDefaults(d);
const g = (id) => d.prepare('SELECT warranty_months w, guarantee_months gm FROM product_groups WHERE id=?').get(id);
check('no group gets a cover by itself: the admin sets it', [led, appl, acc, sig, wire].every((id) => !g(id).w && !g(id).gm));
d.prepare('UPDATE product_groups SET guarantee_months=24, warranty_months=0 WHERE id=?').run(led); d.prepare('UPDATE product_groups SET guarantee_months=0, warranty_months=24 WHERE id=?').run(appl); // set by the admin
d.prepare('UPDATE products SET guarantee_months=12, warranty_months=0 WHERE id IN (?,?,?)').run(bulb, batten, rope);
check('a later start changes no admin cover', (() => { coverDefaults(d); return g(led).gm === 24 && g(appl).w === 24; })());
const s = settings(d);
const cov = (id) => R.coverOf(R.effective(d, d.prepare('SELECT * FROM products WHERE id=?').get(id)), s);
check('an LED panel: 24 months guarantee', cov(panel).guarantee === 24 && cov(panel).warranty === 0 && cov(panel).kind === 'guarantee', cov(panel));
check('a product with its own cover: 1-year guarantee', [bulb, batten, rope].every((id) => cov(id).guarantee === 12), [bulb, batten, rope].map(cov));
check('"Non Warranty" in the name: points only', cov(ropeNo).months === 0, cov(ropeNo));
check('an appliance: 24 months warranty', cov(iron).warranty === 24 && cov(iron).guarantee === 0 && cov(iron).kind === 'warranty', cov(iron));
check('an accessory: no cover', cov(plug).months === 0);

// ---------- selling: the customer's number only when something is covered ----------
const user = (role, phone, more = {}) => {
  const id = d.prepare("INSERT INTO users(role, phone, name, shop_name, town, status) VALUES (?,?,?,?,?, 'approved')").run(role, phone, `${role} ${phone.slice(-3)}`, more.shop || '', more.town || '').lastInsertRowid;
  return d.prepare('SELECT * FROM users WHERE id=?').get(id);
};
const shop = user('retailer', '9000000201', { shop: 'Demo Lights', town: 'Nagpur' });
const shop2 = user('retailer', '9000000202', { shop: 'Other Shop', town: 'Bhopal' });
const ele = user('electrician', '9000000301', { town: 'Nagpur' });
const codes = (pid, n) => { R.makeBatch(d, { productId: pid, qty: n, by: 'test' }); return d.prepare('SELECT code FROM codes WHERE product_id=? ORDER BY rowid DESC LIMIT ?').all(pid, n).map((r) => r.code); };
const [p1, p2, p3] = codes(panel, 3), [i1, i2] = codes(iron, 2), [a1, a2] = codes(plug, 2);
const sell = (u, list, phone) => S.recordSale(d, u, { codes: list, phone }, { now });

const noPhone = sell(shop, [a1]);
check('points-only product: sold without a customer number', noPhone.ok && noPhone.phone === '', noPhone);
const w0 = d.prepare('SELECT * FROM warranties WHERE code=?').get(a1);
check('points-only sale: saved with no number and no cover', w0 && w0.customer_phone === '' && w0.base_months === 0, w0);
check('a covered product still needs the number', throws(() => sell(shop, [p1]), /Type the customer's number/));
check('a points-only unit with a covered one needs the number', throws(() => sell(shop, [a2, p1]), /Type the customer's number/));
const g1 = sell(shop, [p1], '9876500001');
const w1 = d.prepare('SELECT * FROM warranties WHERE code=?').get(p1);
check('guarantee sale: 24 months guarantee saved', w1.guarantee_months === 24 && w1.warranty_months === 0 && w1.base_months === 24 && !!w1.guarantee_ends, w1);
check('the sale reply names the cover', g1.units?.[0]?.kind === 'guarantee' || g1.done?.[0]?.kind === 'guarantee' || JSON.stringify(g1).includes('"kind":"guarantee"'), g1);
const pv = S.publicSale(d, p1, now);
check('the public check says guarantee', pv?.kind === 'guarantee' && pv?.guarantee?.months === 24, pv);
const g2 = sell(shop, [i1], '9876500002');
const w2 = d.prepare('SELECT * FROM warranties WHERE code=?').get(i1);
check('warranty sale: 24 months warranty saved', g2.ok && w2.warranty_months === 24 && (w2.guarantee_months || 0) === 0, w2);
const shopPts = d.prepare("SELECT status FROM points WHERE role='retailer' AND code IN (?,?,?)").all(a1, p1, i1);
check('shop points are ready at once (no 7-day hold)', shopPts.length >= 3 && shopPts.every((r) => r.status === 'available'), shopPts);

// ---------- replacing: a new unit of the same product carries the cover on ----------
check('a different product cannot be the replacement', throws(() => S.replace(d, shop, { old: p1, neu: i2 }), /same product/));
const rp = S.replace(d, shop, { old: p1, neu: p2 });
const wn = d.prepare('SELECT * FROM warranties WHERE code=?').get(p2);
check('the same product replaces it and keeps the guarantee', rp.ok && wn?.replaces === p1 && wn.guarantee_months === 24 && wn.ends_on === w1.ends_on, wn);
const site = { lat: 29.2, lng: 79.5, acc: 20 };
const er = R.scan(d, { raw: p2, user: ele, geo: site, now });
check('the electrician earns nothing on a replacement unit', er.total === 0 && !d.prepare("SELECT 1 FROM points WHERE code=? AND role='electrician'").get(p2), er);

// ---------- the electrician: all at the scan, ready at once ----------
const e1 = R.scan(d, { raw: p3, user: ele, geo: site, now });
const er1 = d.prepare("SELECT part, amount, status FROM points WHERE code=? AND role='electrician'").all(p3);
check('electrician: paid at his scan and ready now', e1.total === 8 && er1.length === 1 && er1[0].status === 'available', { e1, er1 });

// ---------- boosts ----------
const T = Bo.istParts(now);
const save = (b) => Bo.save(d, { startsOn: T.day, endsOn: T.day, ...b }, { by: 'test' });
const P = (id) => d.prepare('SELECT * FROM products WHERE id=?').get(id);
const bonus = (b) => Bo.bonusFor(d, { role: 'electrician', user: ele, product: P(panel), base: 8, when: now, ...b });
check('no boost: no bonus', bonus({}).amount === 0);
const hh = save({ name: 'Happy hour', kind: 'pct', value: 50, roles: 'electrician', fromHour: T.hour, toHour: (T.hour + 1) % 24 });
check('happy hour: +50% in its hours', hh.ok && bonus({}).amount === 4, bonus({}));
check('happy hour: nothing outside its hours', bonus({ when: now + 2 * 3600e3 }).amount === 0 || Bo.istParts(now + 2 * 3600e3).hour === T.hour);
check('happy hour: not for the shop', Bo.bonusFor(d, { role: 'retailer', user: shop, product: P(panel), base: 5, when: now }).amount === 0);
Bo.setActive(d, hh.id, false, 'test');
check('a boost switched off pays nothing', bonus({}).amount === 0);
const town = save({ name: 'Nagpur week', kind: 'flat', value: 5, place: 'nagpur' });
check('town bonus: +₹5 a unit in that town', bonus({}).amount === 5 && Bo.bonusFor(d, { role: 'retailer', user: shop2, product: P(panel), base: 5, when: now }).amount === 0);
check('a flat bonus skips products that pay no points', bonus({ product: P(ropeNo), base: 0 }).amount === 0);
Bo.setActive(d, town.id, false, 'test');
const one = save({ name: 'Demo Lights special', kind: 'pct', value: 100, userId: shop.id, budget: 7 });
check('one shop: double points, only for that shop', Bo.bonusFor(d, { role: 'retailer', user: shop, product: P(panel), base: 5, when: now }).amount === 5
  && Bo.bonusFor(d, { role: 'retailer', user: shop2, product: P(panel), base: 5, when: now }).amount === 0);
const paid = Bo.payBonus(d, { role: 'retailer', user: shop, code: p3, product: P(panel), base: 5, when: now, status: 'available' });
check('the bonus is its own points row', paid?.part === 'bonus' && paid.amount === 5 && !!d.prepare("SELECT 1 FROM points WHERE code=? AND part='bonus' AND role='retailer'").get(p3), paid);
check('the budget caps the bonus (₹7: ₹5 paid, ₹2 left)', Bo.bonusFor(d, { role: 'retailer', user: shop, product: P(panel), base: 5, when: now }).amount === 2);
Bo.setActive(d, one.id, false, 'test');
const other = (T.dow + 1) % 7;
save({ name: 'Weekend', kind: 'pct', value: 20, days: String(other) });
check('a day-of-week boost pays only on its days', bonus({}).amount === 0);
const grpB = save({ name: 'Appliance push', kind: 'flat', value: 3, groupId: appl });
check('a group boost pays only on that group', bonus({}).amount === 0 && bonus({ product: P(iron), base: 10 }).amount === 3);
check('bad input is refused in plain words', throws(() => save({ name: 'X' }), /name/) && throws(() => save({ name: 'Too much', kind: 'pct', value: 900 }), /1 to 500/)
  && throws(() => save({ name: 'Backwards', kind: 'flat', value: 2, startsOn: T.day, endsOn: '2020-01-01' }), /before the first day/));
const mine = Bo.forMemberNow(d, ele, now);
check('the member sees the boosts that are for him', mine.some((b) => b.id === grpB.id && b.live && /₹3/.test(b.what)) && !mine.some((b) => b.id === one.id), mine);
// a scan in a live boost adds the bonus to the electrician's total
const [i3] = codes(iron, 1);
const e2 = R.scan(d, { raw: i3, user: ele, geo: site, now });
check('a scan in a live boost pays the bonus with the points', e2.total === 13 && (e2.points || []).some((p) => p.part === 'bonus' && p.amount === 3), e2);

// ---------- the screens (source checks: they run in the phone) ----------
const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const me = read('public/js/me.js'), sale = read('public/js/sale.js'), app = read('public/js/app.js'), css = read('public/styles.css'), srv = read('server.mjs'), home = read('public/js/home.js');
check('Cash out shows the money and opens the KYC form', /id="cash-kyc" href="#kyc">\$\{esc\(t\.cashOnly\(/.test(me) && /as bill credit/.test(me) && /kycFirst:/.test(me));
check('sale form: the number box shows only when something is covered', /needPhone/.test(sale) && /nophone/.test(sale));
check('inside the Retailer app: its header and bar, Home goes back', /class="ehead"><b class="etitle">/.test(app) && /\[SHOP_APP, 'Home', 'home', false, 'shop'\]/.test(app) && /\.tabbar\.etabs a\.scan \.ring \{ width: 52px/.test(css));
check('inside the Retailer app: the bar is drawn before the session comes', /embedBar\(\{ role: 'retailer', status: 'approved', guess: true \}\)/.test(app));
check('boosts: owner-only to start, any admin to stop; members read theirs', /app\.post\('\/api\/admin\/boosts', wrap\(\(req\) => \{ const a = ownerAdmin\(req\)/.test(srv) && /app\.get\('\/api\/my\/boosts'/.test(srv));
check('boost cards on the electrician and shop homes', /api\('\/api\/my\/boosts'\)/.test(home) && /showBoosts\(t, '\/scan'\)/.test(home) && /showBoosts\(SHOP_BOOST_T/.test(home));
// The shop home draws at load, so its words must be declared before the first draw (a later const crashed it).
check('shop home words are set before the page draws', home.indexOf('const SHOP_BOOST_T') > -1 && home.indexOf('const SHOP_BOOST_T') < home.indexOf('else shopHome();'));
check('scripts and styles are re-checked on every load after a release', /\\\.\(m\?js\|css\)\$\/\.test\(file\)\) res\.setHeader\('Cache-Control', 'no-cache'\)/.test(srv));
check('no blocked words in new names', !/class="[^"]*\b(ad|ads|banner|sponsor)\b/.test(home + app));

close();
{
  const f2 = path.join(dir, 'faq.db');
  let d2 = open(f2);
  const OLD = 'Points wait a few days after the scan (the hold). Then they show as ready in your Wallet, and you can cash out once you have the minimum.';
  check('a new install starts with the no-hold answer', /ready as soon as you scan/.test(d2.prepare("SELECT a FROM faq WHERE q='When can I cash out my points?'").get()?.a || ''));
  d2.prepare("UPDATE faq SET a=? WHERE q='When can I cash out my points?'").run(OLD);
  d2.prepare("UPDATE faq SET a='Owner wrote this' WHERE q='Why are some points on hold?'").run();
  d2.prepare("DELETE FROM settings WHERE key='_faq1124'").run();
  close(); d2 = open(f2);
  const a1 = d2.prepare("SELECT a FROM faq WHERE q='When can I cash out my points?'").get()?.a || '';
  check('an old seeded answer moves to the no-hold text', /ready as soon as you scan/.test(a1) && !/the hold/.test(a1), a1);
  check('an answer the owner edited is left alone', d2.prepare("SELECT a FROM faq WHERE q='Why are some points on hold?'").get()?.a === 'Owner wrote this');
  close();
}
rmSync(dir, { recursive: true, force: true });
console.log(`cover 24 Nov:${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
