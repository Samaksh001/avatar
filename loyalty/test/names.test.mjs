import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'loy-names-'));
Object.assign(process.env, { SCAN_DATA: dir, SCAN_DEV: '1', OTP_MODE: 'dev', SCAN_ADMIN_PHONES: '9811111111', SCAN_PUBLIC_URL: 'https://scan.example' });

let pass = 0, fail = 0;
const check = (name, ok, info = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${name}`, info === '' ? '' : JSON.stringify(info).slice(0, 500)); } };

const N = await import('../lib/names.mjs');
const L = await import('../lib/looks.mjs');

// ---------- 1. the name rules ----------
check('code at the start of a Tally name', N.leadCode('75540 Downlight Shine 9w 6k Avatar') === '75540' && N.leadCode('SIG- 1080 Switch 6A') === 'SIG-1080');
check('no code, no guess', N.leadCode('Panel 12W') === '' && N.leadCode('123 abc') === '');
check('colours of one code share one name', N.commonName(['75540 Downlight Shine 9w 6k Avatar White', '75540 Downlight Shine 9w 6k Avatar Black']) === '75540 Downlight Shine 9w 6k Avatar');
check('colour in the middle goes too', N.commonName(['75102 Led Bulb 0.5w Blue Avatar', '75102 Led Bulb 0.5w Green Avatar', '75102 Led Bulb 0.5w Mixx Pck (6 in 1) Avatar']).replace(/ Avatar$/, '') === '75102 Led Bulb 0.5w');
check('"Black Body" and "R.G." variants share one name', !/black|white/i.test(N.cleanName({ tally_name: N.commonName(['75319 6w Nebula Cob Black Body Avatar', '75319 6w Nebula Cob White Body Avatar']) })), N.commonName(['75319 6w Nebula Cob Black Body Avatar', '75319 6w Nebula Cob White Body Avatar']));
check('one Tally name keeps its colour', N.commonName(['75070 Led Strip Light Blue Avatar 240 Led']) === '75070 Led Strip Light Blue Avatar 240 Led');
check('the item keeps the company\'s own words, only the code goes', N.cleanName({ tally_name: '45006 1.0mm Sq  Wire Avatar Black (500mtr)' }) === '1.0mm Sq Wire Avatar Black (500mtr)');
check('Tally name made clean: no code', N.cleanName({ tally_name: '75540 Downlight Shine 9w 6k Avatar' }) === 'Downlight Shine 9w 6k Avatar');
check('a short name with no real word gets its section', N.cleanName({ short_name: '8W SQ', section: 'LED Panel', category: 'LED' }) === 'LED Panel 8W SQ' && N.cleanName({ short_name: 'Desk Fan', section: 'Fans' }) === 'Desk Fan');
const dn = N.distinct([
  { id: 1, name: 'Panel 8W', short_name: '8W SQ', item_code: '1', active: 1 }, { id: 2, name: 'Panel 8W', short_name: '8W RD', item_code: '2', active: 1 },
  { id: 3, name: 'Safemax 4 Way', short_name: '4 Way', item_code: '636', active: 1 }, { id: 4, name: 'Safemax 4 Way', short_name: '4 Way', item_code: '637', active: 1 },
]);
check('same name twice: the words that differ are added', dn.get(1) === 'Panel 8W SQ' && dn.get(2) === 'Panel 8W RD', [...dn]);
const chain = N.distinct([
  { id: 1, name: '2 Pin Top', short_name: '2PIN TOP UREA', item_code: '85100', active: 1 }, { id: 2, name: '2 Pin Top', short_name: '2PIN TOP', item_code: '85099', active: 1 },
  { id: 3, name: '2 Pin Top Urea', short_name: '2PIN TOP UREA', item_code: '85103', active: 1 }, { id: 4, name: 'My Own Top', short_name: '', item_code: 'X1', active: 1, fixed: true },
  { id: 5, name: 'My Own Top', short_name: '', item_code: 'X2', active: 1 },
]);
check('a name made unique meets another one: both get the code', new Set([...chain.values()].map((v) => v.toLowerCase())).size === 5 && chain.get(1) === '2 Pin Top UREA · 85100' && chain.get(3) === '2 Pin Top Urea · 85103', [...chain]);
check('a typed name never gets the code; the built one does', chain.get(4) === 'My Own Top' && chain.get(5) === 'My Own Top · X2', [...chain]);
check('same words too: the item code is added', dn.get(3) === 'Safemax 4 Way · 636' && dn.get(4) === 'Safemax 4 Way · 637', [...dn]);

// ---------- 2. the start-up tidy on a database like the live one ----------
const DB = await import('../lib/db.mjs');
const B = await import('../lib/bridge.mjs');
const db = DB.open();
(await import('../lib/adminx.mjs')).ensure(db);
const ins = db.prepare('INSERT INTO products(bi_id, item_code, name, category, section, rlp, retailer_pts, tally_key, needs_review, active) VALUES (?,?,?,?,?,?,?,?,?,?)');
const pb = ins.run(9001, '75540', 'SHINE 9W 6K', 'LED', 'DOWNLIGHT', 480, 6, null, 0, 1).lastInsertRowid;
const w = ins.run(null, '', '75540 Downlight Shine 9w 6k Avatar White', 'Downlights', '', 470, null, 'Alpha Electricals|75540 Downlight Shine 9w 6k Avatar White', 1, 0).lastInsertRowid;
const k = ins.run(null, '', '75540 Downlight Shine 9w 6k Avatar Black', 'Downlights', '', 470, null, 'Alpha Electricals|75540 Downlight Shine 9w 6k Avatar Black', 1, 0).lastInsertRowid;
const hand = ins.run(null, '', 'Display Stand Big', 'POS', '', null, null, null, 0, 1).lastInsertRowid;
// labels were printed on a Tally copy of another product: that copy is kept and takes over the Price Book row
const pb2 = ins.run(9002, '75550', 'COB 7W', 'LED', 'COB', 300, null, null, 0, 1).lastInsertRowid;
const lab = ins.run(null, '', '75550 Cob Spot 7w 3k Avatar', 'Cob', '', null, null, 'Alpha Electricals|75550 Cob Spot 7w 3k Avatar', 1, 0).lastInsertRowid;
const bt = db.prepare('INSERT INTO batches(product_id, qty) VALUES (?, 1)').run(lab).lastInsertRowid;
db.prepare("INSERT INTO codes(code, product_id, batch_id) VALUES ('NAMESTEST1', ?, ?)").run(lab, bt);
// the live database had no name columns yet: drop them so the first-start rules run as they will there
for (const c of ['name_set', 'tally_name', 'short_name']) db.exec(`ALTER TABLE products DROP COLUMN ${c}`);
const t = N.tidyProducts(db, DB.dedupeProducts);
const row = (id) => db.prepare('SELECT * FROM products WHERE id=?').get(id);
const one = (code) => db.prepare('SELECT COUNT(*) n FROM products WHERE item_code=?').get(code).n;
check('tidy: the Tally copies got the code from their name', t.coded === 3, t);
check('tidy: both colours folded into the Price Book product', t.merged === 3 && !row(w) && !row(k) && row(pb) && one('75540') === 1 && one('75550') === 1, t);
check('tidy: the copies are remembered, nothing lost', db.prepare('SELECT COUNT(*) n FROM product_merges WHERE product_id=?').get(pb).n === 2);
const kl = row(lab);
check('tidy: a copy with labels is kept, the labels stay on it', !row(pb2) && kl && db.prepare("SELECT product_id FROM codes WHERE code='NAMESTEST1'").get()?.product_id === lab, kl);
check('tidy: the kept copy takes over the Price Book row, switched on, out of review', kl.bi_id === 9002 && kl.active === 1 && kl.needs_review === 0 && kl.rlp === 300 && kl.short_name === 'COB 7W', kl);
check('tidy: and gets the clear name', kl.name === 'Cob Spot 7w 3k Avatar', kl);
const kept = row(pb);
check('tidy: the Price Book name is kept as the short name', kept.short_name === 'SHINE 9W 6K', kept);
check('tidy: Tally\'s name (colours folded) is kept', kept.tally_name === '75540 Downlight Shine 9w 6k Avatar', kept);
check('tidy: the shown name is the clear one', kept.name === 'Downlight Shine 9w 6k Avatar', kept);
check('tidy: a hand-made product keeps its own name', row(hand).name_set === 1 && row(hand).name === 'Display Stand Big', row(hand));
check('tidy again: nothing more to do', (() => { const t2 = N.tidyProducts(db, DB.dedupeProducts); return t2.coded === 0 && t2.merged === 0 && t2.renamed === 0; })());

// ---------- 3. the Tally sync with the code only in the name ----------
const before = db.prepare('SELECT COUNT(*) n FROM products').get().n;
const u = B.upsertTallyItems(db, [
  { key: 'Alpha Electricals|75540 Downlight Shine 9w 6k Avatar White', name: '75540 Downlight Shine 9w 6k Avatar White', code: '', group: 'Downlights', rlp: 470 },
  { key: 'Alpha Electricals|75540 Downlight Shine 9w 6k Avatar Black', name: '75540 Downlight Shine 9w 6k Avatar Black', code: '', group: 'Downlights', rlp: 470 },
  { key: 'Alpha Electricals|99541 Downlight Shine 12w 6k Avatar', name: '99541 Downlight Shine 12w 6k Avatar', code: '', group: 'Downlights', rlp: 560 },
]);
check('Tally: both colours found by the code in the name, one new item', u.matched === 2 && u.added === 1 && db.prepare('SELECT COUNT(*) n FROM products').get().n === before + 1, u);
check('Tally: still one row for 75540', db.prepare("SELECT COUNT(*) n FROM products WHERE item_code='75540'").get().n === 1);
check('Tally: the kept product linked to Tally', !!row(pb).tally_key && row(pb).tally_name === '75540 Downlight Shine 9w 6k Avatar', row(pb));
const nw = db.prepare("SELECT * FROM products WHERE item_code='99541'").get();
check('Tally: the new item has its code and a clear name, switched off', nw && nw.name === 'Downlight Shine 12w 6k Avatar' && nw.active === 0 && nw.needs_review === 1, nw);

// ---------- 4. the Price Book sync keeps the clear name ----------
B.upsertProducts(db, [{ id: 9001, code: '75540', name: 'SHINE 9W 6K NEW', sheet: 'LED', section: 'DOWNLIGHT', unit: 'Nos', rlp: 500 }]);
check('Price Book: its own name lands in short_name', row(pb).short_name === 'SHINE 9W 6K NEW', row(pb));
check('Price Book: the shown name stays the clear one', row(pb).name === 'Downlight Shine 9w 6k Avatar', row(pb));

// ---------- 5. pictures: one for every coded product ----------
const map = JSON.parse(L.fullMap(db, 0));
check('map: every product with a code has a picture', !!map.codes['99541'] && !!map.codes['75540'] && Object.values(map.codes).every(Boolean), map.codes);
check('own photo first, else a drawn box with its name', L.picFor({ photo: '/photos/1.jpg', name: 'Fan' }) === '/photos/1.jpg' && L.picFor({ name: 'Ceiling Fan' }) === '/looks/box.svg?n=Ceiling%20Fan');

// ---------- 6. "Earn more": one card per kind of product ----------
const C = await import('../lib/catalogue.mjs');
const kind = db.prepare("INSERT INTO product_groups(name, parent_id) VALUES (?, ?)"), top = db.prepare("INSERT INTO product_groups(name) VALUES ('Accessories, test')").run().lastInsertRowid;
const kinds = {}, kindOf = (n) => { const k = n.split(' ')[0]; return (kinds[k] ||= kind.run(k, top).lastInsertRowid); };
const add = db.prepare("INSERT INTO products(item_code, name, category, rlp, retailer_pts, group_id, sub_group_id, active, in_app, name_set) VALUES (?,?,?,?,?,?,?,1,1,1)");
[['E1', 'Socket 6A', 12], ['E2', 'Socket 16A', 14], ['E3', 'Socket 25A', 15], ['E4', 'Ceiling Fan Vayu', 90], ['E5', 'House Wire 1.5 mm', 60], ['E6', 'Solar Street Light 30W', 120], ['E7', 'Exhaust Fan 8 inch', 40]]
  .forEach(([c, n, pts]) => add.run(c, n, 'Accessories', 100, pts, top, kindOf(n)));
const cat = C.browse(db, 'retailer', {});
const fams = cat.earn.map((p) => p.name.split(' ')[0]);
check('earn: best paying first', cat.earn[0]?.name === 'Solar Street Light 30W', cat.earn.map((p) => p.name));
check('earn: never two of one kind', new Set(fams).size === fams.length, cat.earn.map((p) => p.name));
check('earn: one socket only, the best paying', cat.earn.filter((p) => /^Socket/.test(p.name)).map((p) => p.name).join() === 'Socket 25A', cat.earn.map((p) => p.name));
check('earn: every card has a picture', cat.earn.length >= 5 && cat.earn.every((p) => p.pic), cat.earn);
check('catalogue rows carry a picture', cat.products.every((p) => 'pic' in p) && cat.products.filter((p) => p.pic).length >= 6);
const X = await import('../lib/adminx.mjs');
const found = X.productSearch(db, 'SHINE 9W 6K NEW');
check('admin search finds a product by its Price Book name, with group and picture', found.some((p) => p.id === pb && 'pic' in p && 'category' in p), found);

// ---------- 7. the admin can type a name, and clear it again ----------
const { app } = await import('../server.mjs');
const server = app.listen(0); await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
let cookie = '';
const api = async (p, body) => {
  const res = await fetch(base + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', cookie }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return { status: res.status, type: res.headers.get('content-type') || '', text: await res.text() };
};
const o = JSON.parse((await api('/api/otp', { phone: '9811111111' })).text);
await api('/api/login', { phone: '9811111111', otp: o.devOtp });
check('admin: typed name saved', JSON.parse((await api(`/api/admin/products/${pb}`, { name: 'Shine Downlight 9W Cool White' })).text).ok && row(pb).name === 'Shine Downlight 9W Cool White' && row(pb).name_set === 1, row(pb));
B.upsertProducts(db, [{ id: 9001, code: '75540', name: 'SHINE 9W 6K', sheet: 'LED', section: 'DOWNLIGHT', unit: 'Nos', rlp: 500 }]);
check('admin: a typed name survives the next sync', row(pb).name === 'Shine Downlight 9W Cool White', row(pb));
check('admin: a too-short name is refused', (await api(`/api/admin/products/${pb}`, { name: 'ab' })).status === 400);
await api(`/api/admin/products/${pb}`, { name: '' });
check('admin: an empty box goes back to the clear name', row(pb).name_set === 0 && row(pb).name === 'Downlight Shine 9w 6k Avatar', row(pb));
const pp = JSON.parse((await api(`/api/admin/product/${pb}`)).text);
check('admin product page carries the Price Book and Tally names', pp.product?.short_name === 'SHINE 9W 6K' && !!pp.product.tally_name, pp.product);
const mj = await api('/looks/map.json');
check('GET /looks/map.json: every code with its picture', mj.status === 200 && mj.type.includes('json') && !!JSON.parse(mj.text).codes['99541']);
const box = await api('/looks/box.svg?n=%3Cscript%3EFan'); check('the drawn box is a safe picture', box.status === 200 && box.type.includes('svg') && !/<script/i.test(box.text));

// ---------- 8. the embedded shop app: Back to shop and a Shop tab ----------
const js = readFileSync(new URL('../public/js/app.js', import.meta.url), 'utf8');
check('Back to shop leaves Scan, not one step back', /export function goShop/.test(js) && /history\.go\(-\(cur\.index - list\[0\]\.index \+ 1\)\)/.test(js) && /location\.assign\(SHOP_APP\)/.test(js));
check('Back to shop does not wait for a first index above 0', !/list\[0\]\.index > 0/.test(js));
check('the menu starts with the way back to the shop app', /EMBED_MENU = \[\s*\['shop', 'Back to the shop app'/.test(js));
check('a Shop tab in the bottom bar', /function embedTabs/.test(js) && /data-shop/.test(js) && /has-etabs/.test(js));
const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
check('the embedded bottom bar is not hidden', /body\.embedded \.tabbar:not\(\.etabs\)/.test(css));

server.close();
console.log(`names: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
