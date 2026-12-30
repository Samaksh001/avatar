import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'loy-given-'));
process.env.SCAN_DATA = dir;
const { open, close, setSetting, coverDefaults } = await import('../lib/db.mjs');
const R = await import('../lib/rules.mjs');
const S = await import('../lib/sales.mjs');
const Pk = await import('../lib/pickup.mjs');
const { staffMay } = await import('../lib/gaps.mjs');

let pass = 0, fail = 0;
const check = (name, ok, info = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${name}`, info); } };
const throws = (fn, re) => { try { fn(); return false; } catch (e) { return re.test(e.message) ? true : (console.log('    got:', e.message), false); } };
const d = open(path.join(dir, 't.db'));
setSetting('kycForPayout', 0, d);
const now = Date.now();
const today = R.ymd(now);

const grp = (name) => d.prepare('INSERT INTO product_groups(name, retailer_pts, electrician_pts) VALUES (?,5,8)').run(name).lastInsertRowid;
const led = grp('LED'), acc = grp('Accessories');
const prod = (name, g) => d.prepare('INSERT INTO products(name, item_code, category, group_id, in_app) VALUES (?,?,?,?,1)').run(name, name.replace(/\W+/g, '-').slice(0, 20), 'x', g).lastInsertRowid;
const flood = prod('LED Floodlight 50W', led), bulb = prod('9W LED Bulb', led), plug = prod('6A Plug Top', acc);
coverDefaults(d); d.prepare("UPDATE product_groups SET guarantee_months=24, warranty_months=0 WHERE name='LED'").run(); d.prepare('UPDATE products SET guarantee_months=12, warranty_months=0 WHERE id=?').run(bulb); d.prepare("UPDATE product_groups SET guarantee_months=0, warranty_months=24 WHERE name='Appliances'").run(); // set by the admin
const user = (role, phone, more = {}) => {
  const id = d.prepare('INSERT INTO users(role, phone, name, shop_name, town, status, shop_key) VALUES (?,?,?,?,?,?,?)')
    .run(role, phone, `${role} ${phone.slice(-3)}`, more.shop || '', more.town || '', more.status || 'approved', more.key || '').lastInsertRowid;
  return d.prepare('SELECT * FROM users WHERE id=?').get(id);
};
const KEY = 'Beta Pipes Electricals From 15-Sep|Demo Lights (Nagpur)';
const shop = user('retailer', '9000000201', { shop: 'Demo Lights', town: 'Nagpur', key: KEY });
const shop2 = user('retailer', '9000000202', { shop: 'Other Shop', town: 'Bhopal' });
const pending = user('retailer', '9000000203', { shop: 'New Shop', status: 'pending' });
const ele = user('electrician', '9000000301', { town: 'Nagpur' });
const codes = (pid, n) => { R.makeBatch(d, { productId: pid, qty: n, by: 'test' }); return d.prepare('SELECT code FROM codes WHERE product_id=? ORDER BY rowid DESC LIMIT ?').all(pid, n).map((r) => r.code); };
const shopPts = (code) => d.prepare("SELECT COALESCE(SUM(amount),0) n FROM points WHERE code=? AND role='retailer'").get(code).n;
const elePts = (code) => d.prepare("SELECT COALESCE(SUM(amount),0) n FROM points WHERE code=? AND role='electrician'").get(code).n;

// ---------- the list check: nothing saved, no points shown ----------
const [b1, b2, b3] = codes(bulb, 3);
const [f1] = codes(flood, 1);
const [p1] = codes(plug, 1);
const c1 = S.checkGiven(d, shop, b1, now);
check('a new piece is checked for the list with 0 points', c1.ok && c1.code === b1 && c1.points === 0 && c1.product?.name === '9W LED Bulb' && c1.cover.months > 0, c1);
check('the check saves nothing', !d.prepare('SELECT 1 FROM warranties WHERE code=?').get(b1) && !d.prepare('SELECT 1 FROM repl_lines').get());
check('a points-only product is not a replacement', throws(() => S.checkGiven(d, shop, p1, now), /no guarantee or warranty/));
check('a code we never made is refused', throws(() => S.checkGiven(d, shop, 'ZZZZ9999ZZ', now), /not one we made|not an Avatar code/));
check('an electrician cannot use it', throws(() => S.checkGiven(d, ele, b1, now), /Avatar shops/));
check('a shop not approved yet cannot use it', throws(() => S.checkGiven(d, pending, b1, now), /not approved/));

// ---------- saving: the pieces earn nothing and wait for the pickup ----------
const written = R.addMonths(today, -3);
const pts0 = d.prepare('SELECT COUNT(*) n FROM points').get().n;
const g = S.recordGiven(d, shop, { codes: [b1, b2, f1, b1], writtenOn: written }, { now });
check('three new pieces saved (a repeat counted once), 0 points', g.ok && g.units === 3 && g.points === 0 && g.ids.length === 3, g);
check('no points row was written for anyone', d.prepare('SELECT COUNT(*) n FROM points').get().n === pts0 && shopPts(b1) === 0 && shopPts(f1) === 0);
const w1 = d.prepare('SELECT * FROM warranties WHERE code=?').get(b1);
check('each new piece is kept as a replacement for a piece with no QR', w1 && w1.replaces === S.NO_QR && w1.retailer_id === shop.id && w1.shop_key === KEY && w1.customer_phone === '', w1);
check('its cover runs from the date written on the faulty piece', w1.started_on === written && w1.ends_on === R.addMonths(written, w1.base_months) && w1.base_months > 0, w1);
check('the scan log says replacement', d.prepare("SELECT result FROM scans WHERE code=? ORDER BY id DESC").get(b1)?.result === 'replacement');
const lines = d.prepare("SELECT * FROM repl_lines WHERE retailer_id=? ORDER BY id").all(shop.id);
check('one faulty piece each waits for the pickup, by hand, with the new code', lines.length === 3 && lines.every((l) => l.how === 'hand' && l.qty === 1 && l.status === 'waiting' && l.written_on === written && l.shop_key === KEY) && lines.map((l) => l.new_code).sort().join() === [b1, b2, f1].sort().join(), lines);
const mine = Pk.myLines(d, shop, { now });
check('the shop list shows 2 bulbs and 1 floodlight', mine.units === 3 && mine.summary.find((s) => s.productId === bulb)?.qty === 2 && mine.summary.find((s) => s.productId === flood)?.qty === 1 && mine.waiting.every((l) => l.newCode), mine.summary);
check('Avatar sees the same pieces waiting', Pk.waitingFor(d, KEY, { now }).units === 3);

// ---------- it can never earn points afterwards ----------
check('the shop cannot then sell it for points', throws(() => S.recordSale(d, shop, { codes: [b1], phone: '9876500001' }, { now }), /given as a replacement/));
check('the sale list check refuses it too', throws(() => S.checkUnit(d, shop, b1, now), /given as a replacement/));
check('another shop cannot sell it either', throws(() => S.recordSale(d, shop2, { codes: [b2], phone: '9876500002' }, { now }), /given as a replacement/));
check('saving it twice is refused', throws(() => S.recordGiven(d, shop, { codes: [b1] }, { now }), /given as a replacement/));
const es = R.scan(d, { raw: b1, user: ele, geo: { lat: 29.3, lng: 79.6, acc: 10 }, now });
check('an electrician who fits it earns nothing', (es.total || 0) === 0 && elePts(b1) === 0, es);

S.recordSale(d, shop, { codes: [b3], phone: '9876500003' }, { now });
check('a piece already sold is not a new piece', throws(() => S.recordGiven(d, shop, { codes: [b3] }, { now }), /already sold/));
check('a bad lot saves nothing (all or none)', (() => {
  const before = d.prepare('SELECT COUNT(*) n FROM repl_lines').get().n;
  const [b4] = codes(bulb, 1);
  const t = throws(() => S.recordGiven(d, shop, { codes: [b4, b3] }, { now }), /already sold/);
  return t && d.prepare('SELECT COUNT(*) n FROM repl_lines').get().n === before && !d.prepare('SELECT 1 FROM warranties WHERE code=?').get(b4);
})());
check('no codes: refused', throws(() => S.recordGiven(d, shop, { codes: [] }, { now }), /Scan the new pieces/));
check('a date after today: refused', throws(() => S.recordGiven(d, shop, { codes: [codes(bulb, 1)[0]], writtenOn: R.addMonths(today, 1) }, { now }), /after today/));
const [b5] = codes(bulb, 1);
const nd = S.recordGiven(d, shop, { codes: [b5] }, { now });
check('no written date: the cover starts today', nd.ok && d.prepare('SELECT started_on FROM warranties WHERE code=?').get(b5).started_on === today);

// ---------- the shop removes a mistake: the piece is free to sell again ----------
const lineB5 = d.prepare('SELECT id FROM repl_lines WHERE new_code=?').get(b5).id;
Pk.removeLine(d, shop, lineB5);
check('removing the line frees the new piece', !d.prepare('SELECT 1 FROM warranties WHERE code=?').get(b5) && d.prepare('SELECT status FROM repl_lines WHERE id=?').get(lineB5).status === 'removed');
const sale5 = S.recordSale(d, shop, { codes: [b5], phone: '9876500005' }, { now });
check('then it sells in the usual way, with points', sale5.ok && shopPts(b5) > 0, sale5);

// ---------- staff, routes and pages ----------
check('a shop\'s staff may scan replacements', staffMay('POST', '/api/my/replacements/given/check') && staffMay('POST', '/api/my/replacements/given'));
const srv = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
check('the routes are there, for shops only', /'\/api\/my\/replacements\/given\/check', wrap\(\(req\) => S\.checkGiven\(db, need\(\.\.\.R\.SELLER_ROLES\)/.test(srv) && /'\/api\/my\/replacements\/given', wrap\(\(req\) => \{ const u = need\(\.\.\.R\.SELLER_ROLES\)/.test(srv));
const scanJs = readFileSync(new URL('../public/js/scan.js', import.meta.url), 'utf8');
check('the scanner has the replacement mode and posts to the right place', /'given'/.test(scanJs) && /\/api\/my\/replacements\/given\/check/.test(scanJs) && /\/api\/my\/replacements\/given'/.test(scanJs));
check('the sale scanner points to it', /mode=given/.test(scanJs));
const replJs = readFileSync(new URL('../public/js/replacements.js', import.meta.url), 'utf8');
check('the replacements page opens it', /\/scan\?mode=given/.test(replJs));

close(d);
rmSync(dir, { recursive: true, force: true });
console.log(`given1125: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
