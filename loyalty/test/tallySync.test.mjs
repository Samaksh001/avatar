import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import http from 'node:http';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'loy-tally-'));
Object.assign(process.env, { SCAN_DATA: dir, SCAN_DEV: '1', OTP_MODE: 'dev', SCAN_ADMIN_PHONES: '9811111111', SCAN_BRIDGE_SECRET: 'fake-bridge-key', SCAN_PUBLIC_URL: 'https://scan.example' });

let pass = 0, fail = 0;
const check = (name, ok, info = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${name}`, info === '' ? '' : JSON.stringify(info).slice(0, 400)); } };

// ---------- the fake bridge ----------
const hits = [];
const state = { stock: 'ok', rows: [] };
const priceBook = [
  { id: 501, code: 'AV-FL-50', name: 'Avatar Flood Light 50W', sheet: 'Flood Lights', section: 'LED', unit: 'Nos', rlp: 899, photo: '/pbp/fl50.png' },
  { id: 502, code: '', name: 'Avatar Panel 12W Round', sheet: 'Panels', section: 'LED', unit: 'Nos', rlp: 240 },
  { id: 503, code: 'AV-BL-9', name: 'Avatar Bulb 9W', sheet: 'Bulbs', section: 'LED', unit: 'Nos', rlp: 70, photo: '/pbp/bl9.png' },
];
const bridge = http.createServer((req, res) => {
  hits.push({ url: req.url, key: req.headers['x-scan-secret'] });
  const send = (code, j) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
  if (req.headers['x-scan-secret'] !== 'fake-bridge-key') return send(401, { ok: false });
  if (req.url === '/api/scan-bridge/products') return send(200, { ok: true, rows: priceBook });
  if (req.url === '/api/scan-bridge/shops') return send(200, { ok: true, rows: [] });
  if (req.url === '/api/scan-bridge/stock-items') {
    if (state.stock === 'loading') return send(503, { ok: false, error: 'books loading' });
    return send(200, { ok: true, count: state.rows.length, rows: state.rows, companies: ['Alpha Electricals', 'Beta Pipes'] });
  }
  if (req.url.startsWith('/pbp/')) { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(Buffer.from([0x89, 0x50, 0x4e, 0x47])); }
  send(404, { ok: false });
});
await new Promise((r) => bridge.listen(0, '127.0.0.1', r));
process.env.AVATAR_URL = `http://127.0.0.1:${bridge.address().port}`;

const { open } = await import('../lib/db.mjs');
const B = await import('../lib/bridge.mjs');
const db = open();
const cols = db.prepare('PRAGMA table_info(products)').all().map((c) => c.name);
check('products.tally_key added', cols.includes('tally_key'));
check('products.needs_review added', cols.includes('needs_review'));

// A product the admin made by hand, with no code (matches Tally by name), and one Tally never has.
db.prepare("INSERT INTO products(name, item_code, category, rlp) VALUES ('Avatar Fan 1200mm','', 'Fans', 2100), ('Old Display Board', '', 'POS', NULL)").run();

state.rows = [
  { key: 'Alpha Electricals|Avatar Flood Light 50W (Tally)', name: 'Avatar Flood Light 50W (Tally)', group: 'Flood Lights', root: 'LED', unit: 'Nos', code: 'av-fl-50', rlp: 950, hsn: '9405', gst: 18 }, // by code (any case), not by name
  { key: 'Alpha Electricals|Avatar Panel 12W Round', name: 'avatar  panel 12w round', group: 'Panels', root: 'LED', unit: 'Pcs', code: 'AV-PN-12R', rlp: 250, hsn: '9405', gst: 18 },   // by name, fills the blank code
  { key: 'Alpha Electricals|Avatar Fan 1200mm', name: 'Avatar Fan 1200mm', group: 'Fans', root: 'Fans', unit: 'Nos', code: '', rlp: 2300, hsn: '8414', gst: 18 },                     // hand-made product, by name
  { key: 'Alpha Electricals|Avatar Strip 5m', name: 'Avatar Strip 5m', group: 'Strips', root: 'LED', unit: 'Roll', code: 'AV-ST-5', rlp: 410, hsn: '9405', gst: 18 },               // Tally only: added, off
  { key: 'Beta Pipes|Avatar Driver 24V', name: 'Avatar Driver 24V', group: '', root: 'Drivers', unit: 'Nos', code: '', rlp: 0, hsn: '', gst: 0 },                         // Tally only, group from root, no RLP
  { key: '', name: 'No key', group: 'X' },                                                                                                                         // skipped
];

const s1 = await B.syncFromBi(db);
check('sync ok', s1.ok, s1);
check('every call carried the bridge key', hits.length >= 3 && hits.every((h) => h.key === 'fake-bridge-key'), hits);
check('stock-items was called', hits.some((h) => h.url === '/api/scan-bridge/stock-items'));
check('tally result in the sync answer', s1.tally?.ok && s1.tally.added === 2 && s1.tally.matched === 3 && s1.tally.skipped === 1, s1.tally);

const P = (w, ...a) => db.prepare(`SELECT * FROM products WHERE ${w}`).get(...a);
const fl = P('bi_id=501');
check('by item code: linked to the Tally key', fl.tally_key === 'Alpha Electricals|Avatar Flood Light 50W (Tally)', fl);
check('by item code: Price Book name kept as the short name, shown name clean, RLP kept', fl.short_name === 'Avatar Flood Light 50W' && fl.name === 'Avatar Flood Light 50W (Tally)' && fl.rlp === 899 && fl.active === 1 && fl.needs_review === 0, fl);
const pn = P('bi_id=502');
check('by name: linked', pn.tally_key === 'Alpha Electricals|Avatar Panel 12W Round', pn);
check('by name: Tally fills the blank item code only', pn.item_code === 'AV-PN-12R' && pn.unit === 'Nos' && pn.rlp === 240, pn);
const fan = P("short_name='Avatar Fan 1200mm'");
check('hand-made name kept as its short name, shown as the company wrote it', fan?.name === 'Avatar Fan 1200mm', fan);
check('hand-made product linked by name, stays on', fan.tally_key === 'Alpha Electricals|Avatar Fan 1200mm' && fan.active === 1 && fan.needs_review === 0 && fan.rlp === 2100, fan);
const st = P("tally_key='Alpha Electricals|Avatar Strip 5m'");
check('Tally-only item added switched off for review', st && st.active === 0 && st.needs_review === 1 && st.item_code === 'AV-ST-5' && st.rlp === 410 && st.unit === 'Roll' && st.category === 'Strips', st);
const dr = P("tally_key='Beta Pipes|Avatar Driver 24V'");
check('Tally-only item: group falls back to root, zero RLP stays blank', dr && dr.category === 'Drivers' && dr.rlp === null && dr.active === 0, dr);
check('the bulb Tally does not list is still there, untouched', P('bi_id=503')?.active === 1 && P('bi_id=503').tally_key === null);
check('the product Tally does not have is never deleted', !!P("name='Old Display Board'"));
const n1 = db.prepare('SELECT COUNT(*) n FROM products').get().n;

state.rows[3] = { ...state.rows[3], name: 'Avatar LED Strip 5m', rlp: 420 };
state.rows[0] = { ...state.rows[0], code: 'AV-FL-50-NEW' }; // code changed in Tally: still found by its key
const s2 = await B.syncTallyItems(db);
check('second run ok, nothing added', s2.ok && s2.added === 0 && s2.matched === 5, s2);
check('no duplicates', db.prepare('SELECT COUNT(*) n FROM products').get().n === n1);
const st2 = P("tally_key='Alpha Electricals|Avatar Strip 5m'");
check('an unreviewed Tally item follows Tally (name, RLP)', st2.id === st.id && st2.tally_name === 'Avatar LED Strip 5m' && st2.name === 'Avatar LED Strip 5m' && st2.rlp === 420, st2);
check('a Price Book product keeps its item code when Tally changes it', P('bi_id=501').item_code === 'AV-FL-50');

const { app } = await import('../server.mjs');
const server = app.listen(0); await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
let cookie = '';
const api = async (p, body) => {
  const res = await fetch(base + p, { method: body !== undefined ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', cookie }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return res.json();
};
const o = await api('/api/otp', { phone: '9811111111' });
const l = await api('/api/login', { phone: '9811111111', otp: o.devOtp });
check('admin signed in', l.ok, l);
const list = await api('/api/admin/products');
const row = list.rows.find((p) => p.id === st.id);
check('admin products list carries tally_key and needs_review', row?.tally_key === 'Alpha Electricals|Avatar Strip 5m' && row.needs_review === 1, row);
const on = await api(`/api/admin/products/${st.id}`, { active: true });
check('switch on', on.ok, on);
const st3 = P('id=?', st.id);
check('switched on: reviewed', st3.active === 1 && st3.needs_review === 0, st3);
await B.syncTallyItems(db);
check('after review the admin\'s product keeps its name', P('id=?', st.id).name === 'Avatar LED Strip 5m' && P('id=?', st.id).active === 1);
const tbl = await api('/api/admin/t/products?f.tally=Yes');
check('product list table filters by the Tally column', tbl.ok && tbl.rows.length === 4 && tbl.rows.every((r) => r.tally === 'Yes'), { n: tbl.rows?.length, e: tbl.error });
const tn = await api('/api/admin/t/products?f.tally=New');
check('Tally column shows items still waiting', tn.ok && tn.rows.length === 1 && tn.rows[0].name === 'Avatar Driver 24V', tn.rows);

state.stock = 'loading';
const before = hits.length;
const s3 = await B.syncTallyItems(db, { retryMs: 150 });
check('503 reported as retry', s3.ok === false && s3.retry === true, s3);
check('503 changed nothing', db.prepare('SELECT COUNT(*) n FROM products').get().n === n1);
state.stock = 'ok';
state.rows.push({ key: 'Alpha Electricals|Avatar Bulb 12W', name: 'Avatar Bulb 12W', group: 'Bulbs', root: 'LED', unit: 'Nos', code: 'AV-BL-12', rlp: 90 });
await new Promise((r) => setTimeout(r, 600));
check('the retry ran by itself', hits.slice(before).filter((h) => h.url === '/api/scan-bridge/stock-items').length >= 2, hits.slice(before));
check('the retry added the new item', !!P("tally_key='Alpha Electricals|Avatar Bulb 12W'"));
check('bridge status shows the Tally run', B.bridgeStatus().tally?.ok === true, B.bridgeStatus());

const photoOf = (id) => db.prepare('SELECT photo FROM products WHERE bi_id=?').get(id)?.photo;
check('Avatar photo copied', /^\/photos\/501-[0-9a-f]{8}\.png$/.test(photoOf(501) || ''), photoOf(501));
delete priceBook[0].photo;

// A whole-sync where stock-items fails still syncs products and shops.
state.stock = 'loading';
const s4 = await B.syncFromBi(db);
check('products and shops still sync while Tally items wait', s4.ok && s4.products === 3 && s4.tally?.retry === true, s4);
check('a photo Avatar took away is gone here too', photoOf(501) == null && s4.cleared === 1, { p: photoOf(501), c: s4.cleared });
check('the other Avatar photo stays', /^\/photos\/503-/.test(photoOf(503) || ''), photoOf(503));
delete priceBook[2].photo;
const s5 = await B.syncFromBi(db);
check('Avatar sending no photo at all blanks nothing', s5.ok && s5.cleared === 0 && /^\/photos\/503-/.test(photoOf(503) || ''), { c: s5.cleared, p: photoOf(503) });
state.stock = 'ok';

server.close(); bridge.close(); db.close?.();
try { rmSync(dir, { recursive: true, force: true }); } catch { }
console.log(`tallySync: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
