// Fills <demo data>/loyalty with made-up codes, shops, electricians, sales, points and cash-outs.
// The products and shop names come from the made-up demo books. Run again with --again to rebuild.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(process.env.AVATAR_DATA_ROOT || path.join(here, '..', 'data', 'demo'));
const DATA = path.join(ROOT, 'loyalty'), BOOKS = path.join(ROOT, 'companies');
if (fs.existsSync(path.join(DATA, 'scan.db')) && !process.argv.includes('--again')) process.exit(0);
fs.rmSync(DATA, { recursive: true, force: true });
fs.mkdirSync(DATA, { recursive: true });
process.env.SCAN_DATA = DATA;

const { open, setSetting, sqlNow } = await import('../loyalty/lib/db.mjs');
const { upsertTallyItems, upsertShops } = await import('../loyalty/lib/bridge.mjs');
const R = await import('../loyalty/lib/rules.mjs');
const S = await import('../loyalty/lib/sales.mjs');
const G = await import('../loyalty/lib/rewards.mjs');

let seed = 7;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = (l) => l[int(0, l.length - 1)];
const DAY = 86400e3, NOW = Date.now(), ago = (days) => NOW - days * DAY;
const norm = (s) => String(s).trim().toLowerCase().replace(/\s+/g, ' ');
const BRAND = norm(process.env.AVATAR_DEMO_BRAND || 'Avatar');

// ---- products and shops of the demo books ----
const items = [], shops = [];
for (const firm of fs.readdirSync(BOOKS)) {
  const file = path.join(BOOKS, firm, 'avatar-sync.db'); if (!fs.existsSync(file)) continue;
  const b = new Database(file, { readonly: true });
  for (const r of b.prepare("SELECT item_name, parent_group, base_unit, standard_rate FROM stock_items").all()) if (norm(r.parent_group).startsWith(BRAND)) items.push({ key: norm(r.item_name), name: r.item_name, group: r.parent_group, unit: r.base_unit, rlp: Number(r.standard_rate) });
  for (const r of b.prepare("SELECT l.ledger_name, l.address, l.mobile FROM ledgers l JOIN ledger_groups g ON g.group_name=l.parent_group WHERE g.hierarchy_path LIKE '%Sundry Debtors%' LIMIT 40").all()) shops.push({ ledger: r.ledger_name, firm, town: '', address: r.address || '', mobile: r.mobile || '' });
  b.close();
}
const d = open();
upsertTallyItems(d, items); upsertShops(d, shops);
for (const p of d.prepare('SELECT id, rlp FROM products').all()) {
  const e = Math.max(2, Math.round((p.rlp || 100) * 0.03));
  d.prepare('UPDATE products SET active=1, in_app=1, needs_review=0, electrician_pts=?, retailer_pts=? WHERE id=?').run(e, Math.max(1, Math.round(e / 2)), p.id);
}
// Small goods are replaced piece to piece, big ones are repaired.
for (const g of d.prepare('SELECT g.id, MAX(p.rlp) top FROM product_groups g JOIN products p ON p.group_id=g.id GROUP BY g.id').all()) d.prepare('UPDATE product_groups SET guarantee_months=?, warranty_months=? WHERE id=?').run(g.top < 1200 ? 24 : 0, g.top < 1200 ? 0 : 24, g.id);
setSetting('minPayout', 50, d);

// ---- people ----
const TOWNS = [['Jaipur', 26.91, 75.79], ['Ajmer', 26.45, 74.64], ['Kota', 25.21, 75.86]];
const user = (role, phone, name, more = {}) => {
  const id = d.prepare('INSERT INTO users(role, phone, name, shop_name, shop_key, town, status, lat, lng, upi, referral_code, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(role, phone, name, more.shop || '', more.key || '', more.town?.[0] || 'Jaipur', more.status || 'approved', more.lat ?? null, more.lng ?? null, more.upi || '', role === 'electrician' ? R.newReferralCode(d) : null, sqlNow(ago(more.days ?? 90))).lastInsertRowid;
  return id;
};
const get = (id) => d.prepare('SELECT * FROM users WHERE id=?').get(id);
const sellers = shops.slice(0, 4).map((s, i) => { const t = TOWNS[i % 3]; return user('retailer', `900000020${i + 1}`, ['Kiran', 'Imran', 'Leela', 'Joseph'][i], { shop: s.ledger, key: `${s.firm}|${s.ledger}`, town: t, lat: t[1] + i * 0.01, lng: t[2] }); });
user('retailer', '9000000209', 'Suman', { shop: 'New Corner Lights', status: 'pending', town: TOWNS[0], days: 1 });
const fitters = ['Ravi Demo', 'Asha Demo', 'Karan Demo', 'Nadeem Demo', 'Priya Demo', 'Tenzin Demo'].map((n, i) => user('electrician', `900000010${i + 1}`, n, { town: TOWNS[i % 3], upi: `demo${i + 1}@demobank`, status: i === 5 ? 'pending' : 'approved', days: i === 5 ? 1 : 80 - i * 8 }));
for (const id of fitters.slice(0, 4)) d.prepare("INSERT INTO kyc(user_id, status, aadhaar_last4, submitted_at, decided_by, decided_at) VALUES (?,'approved','0000',?,'Demo',?)").run(id, sqlNow(ago(60)), sqlNow(ago(59)));

// ---- codes, dispatch, sales and fittings over the last 60 days ----
const goods = d.prepare('SELECT * FROM products ORDER BY id').all();
const days = [];
let bill = 100, buyer = 0;
for (const [n, p] of goods.entries()) {
  const { batchId } = R.makeBatch(d, { productId: p.id, qty: 24, supplier: 'Demo Works', batchNo: `B${n + 1}`, madeOn: R.ymd(ago(75)), by: 'Demo' });
  const codes = d.prepare('SELECT code FROM codes WHERE batch_id=?').all(batchId).map((r) => r.code);
  for (let s = 0; s < 3; s++) {
    const shop = get(sellers[(n + s) % sellers.length]), lot = codes.slice(s * 6, s * 6 + 6), sent = int(40, 62);
    R.dispatch(d, { codes: lot, shopKey: shop.shop_key, billNo: `S/${++bill}`, by: 'Demo godown', now: ago(sent) });
    for (const code of lot.slice(0, int(1, 4))) {
      const day = int(1, sent - 2), fitter = get(fitters[int(0, 4)]);
      const customer = { codes: [code], phone: `98000${String(10000 + ++buyer)}`, name: pick(['Meera', 'Dev', 'Sana', 'Vikram', 'Anita']) };
      days.push([ago(day), (now) => S.recordSale(d, shop, customer, { now })]);
      if (rnd() < 0.7) days.push([ago(day - 0.5), (now) => R.scan(d, { raw: code, user: fitter, geo: { lat: fitter.lat ?? 26.8 + rnd(), lng: 75.2 + rnd(), acc: 12 }, now })]);
    }
  }
}
// Cash-outs between the scans: one paid, one approved, two waiting.
const cash = {};
for (const [i, day] of [16, 5, 3, 2].entries()) days.push([ago(day), (now) => { cash[i] = R.requestPayout(d, get(fitters[i]), now).id; d.prepare('UPDATE payouts SET created_at=? WHERE id=?').run(sqlNow(now), cash[i]); }]);
for (const [i, day, next] of [[0, 15, { status: 'approved' }], [0, 14, { status: 'paid', utr: 'DEMO00000001' }], [1, 4, { status: 'approved' }]]) days.push([ago(day), (now) => R.decidePayout(d, cash[i], { ...next, by: 'Demo', now })]);
for (const [now, act] of days.sort((x, y) => x[0] - y[0])) try { act(now); } catch (e) { if (!e.status) throw e; }
R.releaseDue(d, NOW);
// Each points line carries the day of its scan.
d.exec("UPDATE points SET created_at=COALESCE((SELECT MIN(s.at) FROM scans s WHERE s.code=points.code AND s.user_id=points.user_id), created_at)");

// ---- a few gifts ----
for (const [name, points] of [['Tool bag', 300], ['Digital multimeter', 650], ['Cordless drill', 2400]]) G.saveGift(d, { name, points, active: true, note: '' }, 'Demo');
const n = (sql) => d.prepare(sql).get().n;
console.log(`Loyalty demo ready: ${goods.length} products, ${n('SELECT COUNT(*) n FROM codes')} codes, ${n('SELECT COUNT(*) n FROM warranties')} sales, ${n('SELECT COUNT(*) n FROM points')} point entries, ${n('SELECT COUNT(*) n FROM payouts')} cash-outs.`);
d.close();
