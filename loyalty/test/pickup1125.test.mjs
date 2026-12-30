import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'loy-pickup-'));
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

check('the table is made', !!d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='repl_lines'").get());

const grp = (name) => d.prepare('INSERT INTO product_groups(name, retailer_pts, electrician_pts) VALUES (?,5,8)').run(name).lastInsertRowid;
const led = grp('LED'), acc = grp('Accessories');
const prod = (name, g) => d.prepare('INSERT INTO products(name, item_code, category, group_id, in_app) VALUES (?,?,?,?,1)').run(name, name.replace(/\W+/g, '-').slice(0, 20), 'x', g).lastInsertRowid;
const flood = prod('LED Floodlight 50W', led), bulb = prod('9W LED Bulb', led), plug = prod('6A Plug Top', acc);
coverDefaults(d); d.prepare("UPDATE product_groups SET guarantee_months=24, warranty_months=0 WHERE name='LED'").run(); d.prepare('UPDATE products SET guarantee_months=12, warranty_months=0 WHERE id=?').run(bulb); d.prepare("UPDATE product_groups SET guarantee_months=0, warranty_months=24 WHERE name='Appliances'").run(); // set by the admin

const user = (role, phone, more = {}) => {
  const id = d.prepare("INSERT INTO users(role, phone, name, shop_name, town, status, shop_key) VALUES (?,?,?,?,?,?,?)")
    .run(role, phone, `${role} ${phone.slice(-3)}`, more.shop || '', more.town || '', more.status || 'approved', more.key || '').lastInsertRowid;
  return d.prepare('SELECT * FROM users WHERE id=?').get(id);
};
const KEY = 'Beta Pipes Electricals From 15-Sep|Demo Lights (Nagpur)';
const KEY2 = 'Beta Pipes Electricals From 15-Sep|Other Shop';
const shop = user('retailer', '9000000201', { shop: 'Demo Lights', town: 'Nagpur', key: KEY });
const shop2 = user('retailer', '9000000202', { shop: 'Other Shop', town: 'Bhopal', key: KEY2 });
const waitingShop = user('retailer', '9000000203', { shop: 'New Shop', status: 'pending' });
const ele = user('electrician', '9000000301', { town: 'Nagpur' });

// ---------- what a shop can add ----------
const list = Pk.replaceableProducts(d);
check('only products with a guarantee or warranty are listed', list.some((p) => p.id === flood) && list.some((p) => p.id === bulb) && !list.some((p) => p.id === plug), list.map((p) => p.name));
check('each product says its cover', list.find((p) => p.id === bulb)?.cover?.kind === 'guarantee');

// ---------- by hand: a lot of pieces with the date written on them ----------
const old = R.addMonths(today, -2);
const h = Pk.addHandLines(d, shop, { items: [{ productId: bulb, qty: 20 }, { productId: flood, qty: 1 }], writtenOn: old }, { now });
check('a lot of hand lines is saved', h.ok && h.ids.length === 2 && h.units === 21, h);
const rows = d.prepare('SELECT * FROM repl_lines WHERE retailer_id=? ORDER BY id').all(shop.id);
check('hand lines carry the shop key and the written date', rows.every((r) => r.how === 'hand' && r.shop_key === KEY && r.written_on === old && r.status === 'waiting'), rows);
check('no products: refused', throws(() => Pk.addHandLines(d, shop, { items: [] }, { now }), /Pick the products/));
check('a points-only product: refused', throws(() => Pk.addHandLines(d, shop, { items: [{ productId: plug, qty: 1 }] }, { now }), /no guarantee or warranty/));
check('0 pieces: refused', throws(() => Pk.addHandLines(d, shop, { items: [{ productId: bulb, qty: 0 }] }, { now }), /1 to 500/));
check('501 pieces: refused', throws(() => Pk.addHandLines(d, shop, { items: [{ productId: bulb, qty: 501 }] }, { now }), /1 to 500/));
check('a date after today: refused', throws(() => Pk.addHandLines(d, shop, { items: [{ productId: bulb, qty: 1 }], writtenOn: R.addMonths(today, 1) }, { now }), /after today/));
check('a bad date: refused', throws(() => Pk.addHandLines(d, shop, { items: [{ productId: bulb, qty: 1 }], writtenOn: '15/08/2026' }, { now }), /looks like/));
check('a date 7 years back: refused', throws(() => Pk.addHandLines(d, shop, { items: [{ productId: bulb, qty: 1 }], writtenOn: R.addMonths(today, -84) }, { now }), /6 years/));
check('a bad line saves nothing (all or none)', (() => {
  const before = d.prepare('SELECT COUNT(*) n FROM repl_lines').get().n;
  const t = throws(() => Pk.addHandLines(d, shop, { items: [{ productId: bulb, qty: 2 }, { productId: plug, qty: 1 }] }, { now }), /no guarantee/);
  return t && d.prepare('SELECT COUNT(*) n FROM repl_lines').get().n === before;
})());
check('an electrician cannot add', throws(() => Pk.addHandLines(d, ele, { items: [{ productId: bulb, qty: 1 }] }, { now }), /Avatar shops/));
check('a shop not approved yet cannot add', throws(() => Pk.addHandLines(d, waitingShop, { items: [{ productId: bulb, qty: 1 }] }, { now }), /not approved/));
const noDate = Pk.addHandLines(d, shop, { items: [{ productId: bulb, qty: 3 }] }, { now });
check('the date is optional', noDate.ok && d.prepare('SELECT written_on FROM repl_lines WHERE id=?').get(noDate.ids[0]).written_on === null);
const late = Pk.addHandLines(d, shop2, { items: [{ productId: bulb, qty: 4 }], writtenOn: R.addMonths(today, -18) }, { now });
check('another shop can add its own', late.ok && late.units === 4);

// ---------- by QR: a replacement from Warranty check lands on the list ----------
const codes = (pid, n) => { R.makeBatch(d, { productId: pid, qty: n, by: 'test' }); return d.prepare('SELECT code FROM codes WHERE product_id=? ORDER BY rowid DESC LIMIT ?').all(pid, n).map((r) => r.code); };
const [f1, f2] = codes(flood, 2);
S.recordSale(d, shop, { codes: [f1], phone: '9876500001' }, { now });
const rp = S.replace(d, shop, { old: f1, neu: f2 }, { now });
const qr = d.prepare("SELECT * FROM repl_lines WHERE how='qr'").get();
check('a QR replacement adds one waiting line', rp.ok && qr && qr.qty === 1 && qr.old_code === f1 && qr.new_code === f2 && qr.product_id === flood && qr.shop_key === KEY && qr.retailer_id === shop.id, qr);

// ---------- the shop's own page ----------
const mine = Pk.myLines(d, shop, { now });
check('the shop sees what waits: 23 bulbs, 2 floodlights', mine.units === 25 && mine.summary[0].name === '9W LED Bulb' && mine.summary[0].qty === 23 && mine.summary.find((s) => s.productId === flood)?.qty === 2, mine.summary);
check('the shop sees only its own lines', mine.waiting.every((l) => l.id !== late.ids[0]));
const stale = Pk.myLines(d, shop2, { now }).waiting[0];
check('a piece dated 18 months back on a 1-year guarantee shows past guarantee', stale.inCover === false && !!stale.coverEndsOn, stale);
check('a piece dated 2 months back is in cover', Pk.myLines(d, shop, { now }).waiting.find((l) => l.id === h.ids[0])?.inCover === true);

// ---------- the shop removes its own mistake ----------
check('a QR line cannot be removed', throws(() => Pk.removeLine(d, shop, qr.id), /stays on the record/));
check('another shop\'s line cannot be removed', throws(() => Pk.removeLine(d, shop2, noDate.ids[0]), /No such/));
const rm = Pk.removeLine(d, shop, noDate.ids[0]);
check('a hand line is removed', rm.ok && d.prepare('SELECT status FROM repl_lines WHERE id=?').get(noDate.ids[0]).status === 'removed');
check('a removed line is gone from the list', Pk.myLines(d, shop, { now }).units === 22);

const counts = Pk.waitingCounts(d);
check('waiting counts by party key', counts.shops.find((s) => s.key === KEY)?.units === 22 && counts.shops.find((s) => s.key === KEY2)?.units === 4, counts);
check('a party key must be firm|ledger', throws(() => Pk.waitingFor(d, 'Demo Lights', { now }), /firm\|ledger/));
const wf = Pk.waitingFor(d, KEY, { now });
check('one party: the summary the pickup person sees', wf.units === 22 && wf.member?.name === 'Demo Lights' && wf.summary.length === 2 && wf.lines.length === 3, wf);
check('one party with nothing waiting: empty, not an error', Pk.waitingFor(d, 'Beta Pipes Electricals From 15-Sep|Nobody', { now }).units === 0);
check('collect needs the CN number', throws(() => Pk.collect(d, { key: KEY, ids: wf.lines.map((l) => l.id), cn: ' ' }), /CN number/));
check('collect needs lines', throws(() => Pk.collect(d, { key: KEY, ids: [], cn: 'RPL/1' }), /Nothing to collect/));
const ids = [...wf.lines.map((l) => l.id), late.ids[0], 99999];
const col = Pk.collect(d, { key: KEY, ids, cn: 'RPL/25-26/0042', parcel: 'R123', by: 'Ramesh (pickup)', lat: 22.21, lng: 79.51, now });
check('collect takes only this party\'s waiting lines', col.ok && col.collected === 3 && col.units === 22 && col.skipped === 2, col);
const c1 = d.prepare('SELECT * FROM repl_lines WHERE id=?').get(wf.lines[0].id);
check('a collected line keeps the CN, parcel, who and where', c1.status === 'collected' && c1.cn_no === 'RPL/25-26/0042' && c1.parcel === 'R123' && c1.collected_by === 'Ramesh (pickup)' && c1.lat === 22.21 && !!c1.collected_at, c1);
check('the other shop\'s line is still waiting', d.prepare('SELECT status FROM repl_lines WHERE id=?').get(late.ids[0]).status === 'waiting');
const again = Pk.collect(d, { key: KEY, ids: wf.lines.map((l) => l.id), cn: 'RPL/2', now });
check('collecting twice changes nothing', again.collected === 0 && again.skipped === 3);
check('the shop now sees nothing waiting and the CN in its past pickups', (() => { const m = Pk.myLines(d, shop, { now }); return m.units === 0 && m.collected.length === 3 && m.collected.every((l) => l.cn === 'RPL/25-26/0042'); })());
check('the last pickup is shown to Avatar', Pk.waitingFor(d, KEY, { now }).lastPickup?.cn === 'RPL/25-26/0042');
const bad = Pk.collect(d, { key: KEY2, ids: [late.ids[0]], cn: 'RPL/9', lat: 0, lng: 0, now });
check('a 0,0 location is not saved', bad.collected === 1 && d.prepare('SELECT lat FROM repl_lines WHERE id=?').get(late.ids[0]).lat === null);
check('a shop line made before its key was set still finds its party', (() => {
  const sh = user('retailer', '9000000204', { shop: 'Late Key' });
  Pk.addHandLines(d, sh, { items: [{ productId: bulb, qty: 2 }] }, { now });
  d.prepare('UPDATE users SET shop_key=? WHERE id=?').run('Beta Pipes Electricals From 15-Sep|Late Key', sh.id);
  return Pk.waitingFor(d, 'Beta Pipes Electricals From 15-Sep|Late Key', { now }).units === 2;
})());

// ---------- routes and screens (source checks) ----------
check('a shop\'s staff may use the list', staffMay('GET', '/api/my/replacements') && staffMay('POST', '/api/my/replacements') && staffMay('GET', '/api/my/replacements/products') && staffMay('POST', '/api/my/replacements/12/remove'));
const srv = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
check('bridge routes are guarded by the Avatar secret', /\/api\/bridge\/replacements'/.test(srv) && /\/api\/bridge\/replacements\/collect'/.test(srv) && /timingSafeEqual\(a, b\)/.test(srv)
  && (srv.match(/fromBi\(req\)/g) || []).length >= 3);
check('the page is served', /'\/replacements'/.test(srv));
const js = readFileSync(new URL('../public/js/replacements.js', import.meta.url), 'utf8');
check('the page asks for the date written on the pieces', /Date written on the pieces/.test(js) && /\/api\/my\/replacements/.test(js));
check('home links to the list', /href="\/replacements"|tile\('\/replacements'/.test(readFileSync(new URL('../public/js/home.js', import.meta.url), 'utf8')));

close();
rmSync(dir, { recursive: true, force: true });
console.log(`pickup 25 Nov:${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
