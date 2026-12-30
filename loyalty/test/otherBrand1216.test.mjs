import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const dir = mkdtempSync(path.join(tmpdir(), 'loy-other-')); process.env.SCAN_DATA = dir;
const { open, close, setSetting, coverDefaults, migratePickup1125 } = await import('../lib/db.mjs');
const R = await import('../lib/rules.mjs'); const S = await import('../lib/sales.mjs'); const Pk = await import('../lib/pickup.mjs');
const C = await import('../lib/codes.mjs'); const { staffMay } = await import('../lib/gaps.mjs');
let pass = 0, fail = 0;
const check = (n, ok, info = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${n}`, JSON.stringify(info)); } };
const throws = (fn, re) => { try { fn(); return false; } catch (e) { return re.test(e.message) || (console.log('    got:', e.message), false); } };
const d = open(path.join(dir, 't.db')); const now = Date.now(); const today = R.ymd(now);
const grp = (n) => d.prepare('INSERT INTO product_groups(name, retailer_pts, electrician_pts) VALUES (?,5,8)').run(n).lastInsertRowid;
const led = grp('LED'), app = grp('Appliances');
const prod = (n, g) => d.prepare('INSERT INTO products(name, item_code, category, group_id, in_app) VALUES (?,?,?,?,1)').run(n, n.replace(/\W+/g, '-').slice(0, 20), 'x', g).lastInsertRowid;
const flood = prod('LED Floodlight 50W', led), geyser = prod('Water Heater 15ltr', app);
coverDefaults(d); d.prepare("UPDATE product_groups SET guarantee_months=24, warranty_months=0 WHERE name='LED'").run(); d.prepare("UPDATE product_groups SET guarantee_months=0, warranty_months=24 WHERE name='Appliances'").run(); // set by the admin
const KEY = 'Firm A|Demo Lights';
const user = (phone, key) => { const id = d.prepare("INSERT INTO users(role, phone, name, shop_name, town, status, shop_key) VALUES ('retailer',?,?,?,?,'approved',?)").run(phone, 'x', 'Shop ' + phone.slice(-2), 'T', key).lastInsertRowid; return d.prepare('SELECT * FROM users WHERE id=?').get(id); };
const shop = user('9000000201', KEY), shop2 = user('9000000202', 'Firm A|Other');
const made = (pid) => { const b = d.prepare('INSERT INTO batches(product_id, qty) VALUES (?,1)').run(pid).lastInsertRowid; const c = C.newCode(); d.prepare('INSERT INTO codes(code, product_id, batch_id) VALUES (?,?,?)').run(c, pid, b); return c; };
const pts = () => d.prepare('SELECT COALESCE(SUM(amount),0) n FROM points WHERE user_id=?').get(shop.id).n;
const sell = (pid, back = 0) => { const c = made(pid); S.recordSale(d, shop, { codes: [c], phone: '9811111111', saleDate: R.ymd(now - back * 86400000) }, { now }); return c; };

const o1 = sell(flood, 5), n1 = made(flood); const before = pts(); const oldEnd = S.saleView(d, o1).endsOn;
const r1 = S.replace(d, shop, { old: o1, neu: n1 }, { now });
check('the new piece ends on the old one\'s day', r1.new.endsOn === oldEnd && r1.new.guarantee.endsOn === oldEnd, r1.new);
check('no points for it', pts() === before);

// --- another brand given ---
const o2 = sell(flood, 3); const b2 = pts(); const sms = d.prepare('SELECT COUNT(*) n FROM sms_out').get().n;
check('no brand: refused', throws(() => S.replaceOther(d, shop, { old: o2, brand: '  ' }), /which brand/));
check('Avatar typed as the brand: scan it instead', throws(() => S.replaceOther(d, shop, { old: o2, brand: 'avatar 50w' }), /scan the new piece/));
check('another shop\'s sale: refused', throws(() => S.replaceOther(d, shop2, { old: o2, brand: 'Philips' }), /Only the shop that sold/));
check('refusals change nothing', S.saleView(d, o2).status === 'active' && Pk.myLines(d, shop).waiting.length === 1);
const r2 = S.replaceOther(d, shop, { old: o2, brand: ' Philips   50W ', remarks: 'dead' }, { now });
check('the old unit is closed with the brand', r2.ok && r2.old.status === 'claimed' && !r2.old.inWarranty && r2.old.otherBrand === 'Philips 50W' && !r2.old.replacedBy, r2.old);
check('no points and no SMS', pts() === b2 && d.prepare('SELECT COUNT(*) n FROM sms_out').get().n === sms);
const w = Pk.waitingFor(d, KEY); const line = w.lines.find((l) => l.otherBrand);
check('the faulty piece waits for the pickup, with what was given', line?.otherBrand === 'Philips 50W' && line.oldCode === o2 && line.newCode === null && line.inCover === true && w.units === 2, w.lines);
check('twice: refused', throws(() => S.replaceOther(d, shop, { old: o2, brand: 'Philips' }), /cannot be sold again|already|replaced/));
check('nor with our own piece after that', throws(() => S.replace(d, shop, { old: o2, neu: made(flood) }, { now }), /replaced/));
check('the closed unit cannot be sold again', throws(() => S.checkUnit(d, shop, o2), /replaced/));
check('collected with the CN like any other', Pk.collect(d, { key: KEY, ids: [line.id], cn: 'CN-9' }).collected === 1 && Pk.myLines(d, shop).collected[0].otherBrand === 'Philips 50W');
check('the shop\'s month counts both', S.dashboard(d, shop, today.slice(0, 7), now).claims === 2, S.dashboard(d, shop, today.slice(0, 7), now));

// --- a product that is repaired ---
const g = sell(geyser, 2); const gv = S.saleView(d, g);
check('a service product has a warranty, no guarantee', gv.kind === 'warranty' && gv.warranty.on && !gv.guarantee, gv);
check('another brand for it: sent to service instead', throws(() => S.replaceOther(d, shop, { old: g, brand: 'Bajaj' }), /repaired, not replaced/));
check('its warranty is untouched', S.saleView(d, g).endsOn === gv.endsOn && S.saleView(d, g).status === 'active');

// --- out of guarantee ---
const late = sell(flood); d.prepare("UPDATE warranties SET started_on='2023-01-01', ends_on='2025-01-01', guarantee_ends='2025-01-01' WHERE code=?").run(late);
check('out of guarantee: refused', throws(() => S.replaceOther(d, shop, { old: late, brand: 'Philips' }), /ended on/));

// --- a faulty piece with no QR ---
const h = Pk.addHandLines(d, shop, { items: [{ productId: flood, qty: 2 }], writtenOn: today, otherBrand: 'Havells' });
check('a hand line keeps the brand too', h.ok && Pk.myLines(d, shop).waiting.find((l) => l.id === h.ids[0])?.otherBrand === 'Havells');
check('ticked but no brand: refused', throws(() => Pk.addHandLines(d, shop, { items: [{ productId: flood, qty: 1 }], otherBrand: '' }), /which brand/));
check('a service product with another brand: refused', throws(() => Pk.addHandLines(d, shop, { items: [{ productId: geyser, qty: 1 }], otherBrand: 'Bajaj' }), /repaired, not replaced/));
check('not ticked: as before', Pk.addHandLines(d, shop, { items: [{ productId: flood, qty: 1 }] }).ok);

// --- the database and the pages ---
migratePickup1125(d); migratePickup1125(d);
check('starting again is harmless', d.prepare('PRAGMA table_info(repl_lines)').all().filter((c) => c.name === 'other_brand').length === 1);
check('shop staff may use it', staffMay('POST', '/api/replace/other'));
const page = readFileSync(new URL('../public/js/check.js', import.meta.url), 'utf8');
check('the check page offers both', /Gave another brand/.test(page) && /Send it for service/.test(page));
check('no customer number goes to the service form', !/serviceLink[^;]*phone/i.test(page));
close?.(); try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows keeps it open */ }
console.log(`otherBrand1216: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
