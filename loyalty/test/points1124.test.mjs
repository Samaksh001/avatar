import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'loy-pts-'));
process.env.SCAN_DATA = dir;
const { open, close, settings, DEFAULT_SETTINGS, setSetting } = await import('../lib/db.mjs');
const R = await import('../lib/rules.mjs');
const C = await import('../lib/catalogue.mjs');
const G = await import('../lib/rewards.mjs');
const X = await import('../lib/adminx.mjs');

let pass = 0, fail = 0;
const check = (name, ok, info = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${name}`, info); } };
const d = open(path.join(dir, 't.db'));
setSetting('kycForPayout', 0, d);

// ---------- the defaults ----------
check('the % of RLP rule is off by default', DEFAULT_SETTINGS.retailerPctOfRlp === 0 && DEFAULT_SETTINGS.electricianPctOfRlp === 0);
check('the electrician gets 100% at his scan by default', DEFAULT_SETTINGS.electricianNowPct === 100);
const s = settings(d);
check('a product with only an RLP pays nothing', R.pointsFor({ rlp: 43800 }, s).retailer === 0 && R.pointsFor({ rlp: 43800 }, s).electrician === 0);
check('points typed on a product still pay', R.pointsFor({ rlp: 400, retailer_pts: 5, electrician_pts: 9 }, s).electrician === 9);
check('a 0 typed on a product pays 0, not the rule', R.pointsFor({ rlp: 400, electrician_pts: 0 }, { ...s, electricianPctOfRlp: 2 }).electrician === 0);
check('the rule, if the admin turns it on, still works', R.pointsFor({ rlp: 400 }, { ...s, electricianPctOfRlp: 1.25 }).electrician === 5);

// ---------- products: one with an RLP only, one with group points, one with its own ----------
const grp = d.prepare("INSERT INTO product_groups(name, retailer_pts, electrician_pts) VALUES ('Fans', 7, 12)").run().lastInsertRowid;
const cable = d.prepare("INSERT INTO products(name, item_code, category, rlp, in_app) VALUES ('4 sq mm Cable 90 m', 'CB-4', 'Wires', 43800, 1)").run().lastInsertRowid;
const fan = d.prepare("INSERT INTO products(name, item_code, category, rlp, group_id, in_app) VALUES ('Ceiling Fan 1200', 'CF-12', 'Fans', 2600, ?, 1)").run(grp).lastInsertRowid;
const bulb = d.prepare("INSERT INTO products(name, item_code, category, rlp, retailer_pts, electrician_pts, in_app) VALUES ('9W LED Bulb', 'LB-9', 'LED', 400, 2, 4, 1)").run().lastInsertRowid;

const eb = C.browse(d, 'electrician', {});
const ptsOf = (id) => eb.products.find((p) => p.id === id)?.points;
check('catalogue: the cable with no points shows 0', ptsOf(cable) === 0, ptsOf(cable));
check('catalogue: the fan shows its group points', ptsOf(fan) === 12, ptsOf(fan));
check('catalogue: the bulb shows its own points', ptsOf(bulb) === 4);
check('Earn more never shows a product with no points', !eb.earn.some((e) => e.id === cable || e.points <= 0), eb.earn);
check('retailer catalogue: group points for the shop', C.browse(d, 'retailer', {}).products.find((p) => p.id === fan)?.points === 7);

const list = G.calcProducts(d, 'electrician');
check('Points list: a product with no points is left out', !list.some((p) => p.id === cable));
const lf = list.find((p) => p.id === fan);
check('Points list: group points count', lf?.rate === 12, lf);
check('Points list: each row has a photo field, its family and its item code', lf && 'pic' in lf && lf.family === 'Fans' && lf.itemCode === 'CF-12', lf);
check('the calculator works out group points', G.calculate(d, 'electrician', [{ productId: fan, qty: 3 }]).total === 36);
check('claims: a product with no points cannot be claimed', !R.claimProducts(d, 'electrician').some((p) => p.id === cable));
check('claims: group points are claimable', R.claimProducts(d, 'electrician').find((p) => p.id === fan)?.rate === 12);

// ---------- admin: the label job picker shows what each code pays ----------
const found = X.productSearch(d, 'Fan');
check('label picker: shop and electrician points per product', found[0]?.points?.retailer === 7 && found[0]?.points?.electrician === 12, found[0]);
check('label picker: a product with none shows 0 / 0', X.productSearch(d, 'Cable')[0]?.points?.electrician === 0);

// ---------- scans ----------
const user = (role, phone) => d.prepare('SELECT * FROM users WHERE id=?').get(
  d.prepare("INSERT INTO users(role, phone, name, status) VALUES (?,?,?, 'approved')").run(role, phone, role).lastInsertRowid);
const ele = user('electrician', '9000000101');
R.makeBatch(d, { productId: fan, qty: 1, by: 'test' });
R.makeBatch(d, { productId: cable, qty: 1, by: 'test' });
const codeOf = (pid) => d.prepare('SELECT code FROM codes WHERE product_id=?').get(pid).code;
const site = { lat: 28.5, lng: 79.9, acc: 20 };
const now = Date.now();
const fs1 = R.scan(d, { raw: codeOf(fan), user: ele, geo: site, now });
check('electrician: all 12 paid at his own scan', fs1.result === 'earned' && fs1.total === 12, fs1);
const rows = d.prepare("SELECT part, amount, status FROM points WHERE code=? AND role='electrician'").all(codeOf(fan));
check('electrician: nothing waits for the shop to record the sale', rows.length === 1 && rows[0].part === 'now' && rows[0].amount === 12 && rows[0].status === 'available', rows);
const cs = R.scan(d, { raw: codeOf(cable), user: ele, geo: site, now });
check('electrician: a product with no points pays nothing', cs.total === 0 && !d.prepare('SELECT 1 FROM points WHERE code=?').get(codeOf(cable)), cs);

// ---------- the scan screens (source checks: they run in the phone) ----------
const read = (f) => readFileSync(new URL(`../public/js/${f}`, import.meta.url), 'utf8');
const cam = read('qrCam.js'), fam = read('scanFam.js'), shop = read('scan.js'), q = read('q.js');
check('the reader returns every code in view, nearest the middle first', /\.sort\(\(a, b\) => far\(a\) - far\(b\)\)\.map\(\(b\) => b\.rawValue\)/.test(cam));
check('the jsQR reader also reads the middle of the frame', /const mid = part\(/.test(cam));
check('both screens use the shared reader', /from '\.\/qrCam\.js'/.test(fam) && /from '\.\/qrCam\.js'/.test(shop) && !/async function reader\(\)/.test(fam + shop));
check('electrician screen: a label already in the list is passed over, the next one is read', /codes\.find\(\(c\) => !rowOf\(c\)/.test(fam));
check('electrician screen: the box and product labels of one unit are one row', /const same = r\.code && rowOf\(r\.code\)/.test(fam) && /keys: \[code\]/.test(fam));
check('shop screen: the second label of a unit is not a second unit', /const same = unitOf\(r\.code\)/.test(shop) && /keys: \[c\]/.test(shop));
check('shop screen: asks the camera for 1280 × 720', /video: CAMERA/.test(shop) && /width: \{ ideal: 1280 \}/.test(cam));
check('no "+₹0 added" for a product with no points', /r\.result === 'earned' && !r\.total/.test(q) && /noPts/.test(fam));
const me = read('me.js');
check('Passbook: the hold line has its own text key in both languages', (me.match(/holdWhy: \(n\) =>/g) || []).length === 2 && /t\.holdWhy\(/.test(me) && !/t\.why\(/.test(me));

close();
rmSync(dir, { recursive: true, force: true });
console.log(`points 24 Nov: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
