import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const dir = mkdtempSync(path.join(tmpdir(), 'loy-prod-'));
process.env.SCAN_DATA = dir;

const put = (f, body) => { mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); writeFileSync(path.join(dir, f), body); };
put('media/75018/1-front.webp', 'x'); put('media/75018/2-back.webp', 'x'); put('media/75018/Deep COB.glb', 'glb'); put('media/75018/notes.txt', 'x');
put('brand.json', JSON.stringify({ app: 'Avatar', firm: 'Avatar', website: 'https://shop.example' }));

const { open, setSetting, coverDefaults } = await import('../lib/db.mjs');
const M = await import('../lib/productMedia.mjs');
const PP = await import('../lib/productPage.mjs');
const Cat = await import('../lib/catalogue.mjs');
const { staffMay } = await import('../lib/gaps.mjs');

let pass = 0, fail = 0;
const check = (name, ok, info = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${name}`, info); } };
const throws = (fn, re) => { try { fn(); return false; } catch (e) { return re.test(e.message) ? true : (console.log('    got:', e.message), false); } };
const d = open(path.join(dir, 't.db'));
setSetting('kycForPayout', 0, d);

const grp = d.prepare('INSERT INTO product_groups(name, retailer_pts, electrician_pts) VALUES (?,5,8)').run('LED').lastInsertRowid;
const prod = (name, code, more = {}) => d.prepare('INSERT INTO products(name, item_code, category, group_id, in_app, rlp, guarantee_months, warranty_months) VALUES (?,?,?,?,?,?,?,?)')
  .run(name, code, 'LED', grp, more.inApp ?? 1, more.rlp ?? null, more.g ?? null, more.w ?? null).lastInsertRowid;
const deep = prod('3W COB Deep Downlight', '75018', { rlp: 147.5, g: 24, w: 0 });
const deep3 = prod('3W COB Deep Tri Colour', '75622', { rlp: 160 });
const sub = d.prepare("INSERT INTO product_groups(name, parent_id) VALUES ('3W Deep', ?)").run(grp).lastInsertRowid;
d.prepare('UPDATE products SET sub_group_id=? WHERE id IN (?,?)').run(sub, deep, deep3); // one sub-group = other sizes and colours
const plug = prod('6A Plug Top', '80001', { rlp: 20 });
const lone = prod('Old Lamp', '99999', { inApp: 0 });
d.prepare("DELETE FROM settings WHERE key='_cover1124'").run();
coverDefaults(d);
const bid = d.prepare('INSERT INTO batches(product_id, qty) VALUES (?, 1)').run(deep).lastInsertRowid;
d.prepare('INSERT INTO codes(code, product_id, batch_id) VALUES (?,?,?)').run('LOYTEST00001', deep, bid);
const user = (role, phone) => d.prepare('SELECT * FROM users WHERE id=?').get(
  d.prepare('INSERT INTO users(role, phone, name, status) VALUES (?,?,?,?)').run(role, phone, `${role} ${phone.slice(-3)}`, 'approved').lastInsertRowid);
const shop = user('retailer', '9000000401'), ele = user('electrician', '9000000402'), boss = user('admin', '9000000403'), stockist = user('stockist', '9000000404');

const m = M.mediaFor({ item_code: '75018' });
check('photos: every one in the folder, by file name', m.photos.length === 2 && m.photos[0].src === '/media/75018/1-front.webp' && m.photos[1].src === '/media/75018/2-back.webp', m.photos);
check('photos: a big copy for zoom', m.photos[1].big === '/media/75018/2-back.webp');
check('3D model served from this app', m.models.length === 1 && m.models[0].src === '/media/75018/Deep%20COB.glb' && m.models[0].name === 'Deep COB', m.models);
const none = M.mediaFor({ item_code: '99999' });
check('a code with no folder: nothing made up', none.photos.length === 0 && none.models.length === 0);

// ---- only plain names ----
check('a picture file', !!M.mediaFile('75018', '1-front.webp'));
check('a 3D file', !!M.mediaFile('75018', 'Deep COB.glb'));
check('no climbing out of the folder', [['75018', '../../brand.json'], ['..', 'brand.json'], ['75018', '..%2Fx.webp'], ['75018', '.hidden.webp'], ['../media/75018', '1-front.webp']].every(([a, b]) => M.mediaFile(a, b) === null) && M.mediaFor({ item_code: '..' }).photos.length === 0);
check('only pictures and .glb', M.mediaFile('75018', 'notes.txt') === null);
check('a missing file is a 404', M.mediaFile('75018', 'nope.webp') === null);

// ---- one product's page, per viewer ----
const asShop = PP.productPage(d, { id: deep }, shop).product;
check('shop: RLP', asShop.rlp === 147.5, asShop.rlp);
check('shop: its own points and the electrician\'s', asShop.points.who === 'retailer' && asShop.points.mine === 5 && asShop.points.retailer === 5 && asShop.points.electrician === 8, asShop.points);
check('shop: code and family', asShop.code === '75018' && asShop.family === '3W Deep');
check('shop: every photo and the 3D model', asShop.photos.length === 2 && asShop.models.length === 1);
check('shop: website link', asShop.site === 'https://shop.example');
check('shop: 2-year guarantee', asShop.cover.kind === 'guarantee' && asShop.cover.guarantee === 24, asShop.cover);
check('shop: other sizes it can open', asShop.siblings.length === 1 && asShop.siblings[0].id === deep3, asShop.siblings);
check('shop: sold in the app', asShop.sold === true);

const asEle = PP.productPage(d, { code: '75018' }, ele).product;
check('electrician: never the shop price', asEle.rlp === null);
check('electrician: own points only', asEle.points.who === 'electrician' && asEle.points.mine === 8 && asEle.points.retailer === null && asEle.points.electrician === 8, asEle.points);

const asNobody = PP.productPage(d, { unit: 'loytest00001' }, null).product;
check('signed out, by the code on a piece: the product', asNobody.id === deep);
check('signed out: no RLP, no points', asNobody.rlp === null && asNobody.points.mine === null && asNobody.points.retailer === null && asNobody.points.electrician === null, asNobody.points);
check('signed out: pictures, cover and the website still', asNobody.photos.length === 2 && asNobody.site && asNobody.cover.kind === 'guarantee' && asNobody.docs.length === 0);

const asBoss = PP.productPage(d, { id: deep }, boss).product;
check('office: RLP and both points, none of its own', asBoss.rlp === 147.5 && asBoss.points.mine === null && asBoss.points.retailer === 5 && asBoss.points.electrician === 8, asBoss.points);
const asStock = PP.productPage(d, { id: plug }, stockist).product;
check('stockist: RLP, no scan points of its own', asStock.rlp === 20 && asStock.points.mine === null && asStock.photos[0]?.src.startsWith('/looks/box.svg'), asStock);

const old = PP.productPage(d, { id: lone }, shop).product;
check('a product out of the app list says so', old.sold === false);
check('an unknown product is a plain 404', throws(() => PP.productPage(d, { id: 999999 }, shop), /not in the Avatar list/));
check('nothing asked for is a 404 too', throws(() => PP.productPage(d, {}, shop), /not in the Avatar list/));

// ---- the Products page rows: RLP for shops only, the cover on every row ----
const rowsShop = Cat.browse(d, 'retailer', { q: '75018' });
const rowsEle = Cat.browse(d, 'electrician', { q: '75018' });
check('Products rows: shop sees RLP', rowsShop.products[0]?.rlp === 147.5, rowsShop.products[0]);
check('Products rows: electrician does not', rowsEle.products[0]?.rlp === null, rowsEle.products[0]);
check('Products rows: cover on each row', rowsShop.products[0]?.cover?.kind === 'guarantee');

// ---- a shop's staff may open a product too ----
check('staff may open a product page', staffMay('GET', '/api/product') && staffMay('GET', '/api/product/12'));
check('staff still cannot reach other member pages', !staffMay('GET', '/api/product/12/x'));

// ---- the pages and routes are there ----
const server = readFileSync(path.join(root, 'server.mjs'), 'utf8');
check('route: /api/product', /app\.get\(\['\/api\/product', '\/api\/product\/:id'\]/.test(server));
check('route: /products page', /'\/replacements', '\/products'\]/.test(server));
check('route: product pictures', server.includes("'/media/:code/:file'"));
check('3D page has its own CSP that allows the decoder', /app\.get\('\/view3d'[\s\S]{0,200}'wasm-unsafe-eval'/.test(server));
for (const f of ['public/products.html', 'public/view3d.html', 'public/js/product.js', 'public/js/products.js', 'public/js/view3d.js', 'public/js/vendor/three3d.js', 'public/js/vendor/draco/draco_decoder.wasm', 'public/js/vendor/draco/draco_wasm_wrapper.js']) {
  check(`file ${f}`, existsSync(path.join(root, f)));
}
// every list of products opens the product page
const js = (f) => readFileSync(path.join(root, 'public/js', f), 'utf8');
check('tap-to-open is wired in app.js', /const PRODUCT_SEL = '\[data-product\],\[data-item\],\[data-unit\]'/.test(js('app.js')));
for (const [f, re] of [['more.js', /tapProduct\(p, true\)[\s\S]*tapProduct\(p, true\)/], ['products.js', /tapProduct\(p\)/], ['replacements.js', /pl-t" \$\{tapProduct\(p\)\}/], ['sales.js', /tapProduct\(\{ itemCode/],
  ['home.js', /f-prod" href="\/me#catalogue" \$\{tapProduct\(p, true\)\}/], ['me.js', /data-unit="\$\{esc\(x\.code\)\}"/], ['scan.js', /data-unit="\$\{esc\(u\.code\)\}"/], ['sale.js', /data-unit="\$\{esc\(u\.code\)\}"/],
  ['check.js', /pd-open-btn" data-unit/], ['q.js', /pd-open-btn" data-product/]]) {
  check(`products open from ${f}`, re.test(js(f)));
}
// the bottom bar inside the Retailer app: Home, Products, Sell, Check, Wallet
check('Products tab in the shop app bar', /user && \['\/products', 'Products', 'book', p === '\/products'\]/.test(js('app.js')));

d.close?.();
try { rmSync(dir, { recursive: true, force: true }); } catch { }
console.log(`product1126: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
