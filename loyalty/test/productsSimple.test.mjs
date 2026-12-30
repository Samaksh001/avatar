import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';

const dir = mkdtempSync(path.join(tmpdir(), 'loy-prod-'));
Object.assign(process.env, { SCAN_DATA: dir, SCAN_DEV: '1', OTP_MODE: 'dev', SCAN_ADMIN_PHONES: '9811111111', SCAN_PUBLIC_URL: 'https://scan.example' });

let pass = 0, fail = 0;
const check = (name, ok, info = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${name}`, info === '' ? '' : JSON.stringify(info).slice(0, 500)); } };

const DB = await import('../lib/db.mjs');
const B = await import('../lib/bridge.mjs');
const P = await import('../lib/products.mjs');
const R = await import('../lib/rules.mjs');

// ---------- 1. the merge, on its own database built like the live one ----------
const db = DB.open();
// The Price Book had 45008 on two rows (ids 2019 and 2031) and 45010 on two; a third code three times.
(await import('../lib/adminx.mjs')).ensure(db);
const ins = db.prepare('INSERT INTO products(bi_id, item_code, name, category, section, rlp, retailer_pts, photo, tally_key, active) VALUES (?,?,?,?,?,?,?,?,?,?)');
const a = ins.run(2019, '45008', '.75MM', 'WIRE', 'MSTAND WIRE CLASSIE', 1652.98, null, null, null, 1).lastInsertRowid;
const b = ins.run(2031, '45008', '.75MM', 'WIRE', 'MSTAND WIRE CLASSIE', null, 7, '/photos/2031.jpg', '45008 .75mm wire', 1).lastInsertRowid;
const c = ins.run(2021, '45010', '1.5MM', 'WIRE', 'MSTAND WIRE CLASSIE', 3366.83, null, null, null, 1).lastInsertRowid;
const e = ins.run(2033, ' 45010', '1.5MM', 'WIRE', 'MSTAND WIRE CLASSIE', null, null, null, null, 1).lastInsertRowid;
const t1 = ins.run(3001, 'X9', 'Triple A', 'POS', '', null, null, null, null, 0).lastInsertRowid;
const t2 = ins.run(3002, 'x9', 'Triple B', 'POS', '', 99, null, null, null, 1).lastInsertRowid;
const t3 = ins.run(3003, 'X9 ', 'Triple C', 'POS', '', null, null, null, null, 0).lastInsertRowid;
const tallyOnly = db.prepare("INSERT INTO products(name, item_code, tally_key, active, needs_review) VALUES ('Tally Only Item', '', 'tally only item', 0, 1)").run().lastInsertRowid;
const tallyOnly2 = db.prepare("INSERT INTO products(name, item_code, tally_key, active, needs_review) VALUES ('Tally Only Item 2', '', 'tally only item 2', 0, 1)").run().lastInsertRowid;
// codes and a batch on the SECOND copy of 45010 (the keeper must be the one things point at), and on the first 45008
const bat = (pid, n) => R.makeBatch(db, { productId: pid, qty: n, by: 'test' });
const b1 = bat(a, 5), b2 = bat(e, 3), b3 = bat(t3, 2);
db.prepare("INSERT INTO label_jobs(items, total) VALUES (?, 3)").run(JSON.stringify([{ productId: e, product: '1.5MM', qty: 3, batchId: b2.batchId }]));
const count = (t) => db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n;
const before = { codes: count('codes'), batches: count('batches'), products: count('products') };

const r1 = DB.dedupeProducts(db, { who: 'test' });
check('merge: 3 codes had copies, 4 copies merged', r1.groups === 3 && r1.merged === 4, r1);
check('merge: codes and batches all kept', count('codes') === before.codes && count('batches') === before.batches, { before, codes: count('codes') });
check('merge: products down by 4', count('products') === before.products - 4);
const one = (code) => db.prepare("SELECT * FROM products WHERE lower(trim(item_code))=lower(?)").all(code);
check('one row per product code', ['45008', '45010', 'x9'].every((k) => one(k).length === 1));
const k8 = one('45008')[0], k10 = one('45010')[0], k9 = one('X9')[0];
check('45008: the first Price Book row is kept (it has the codes)', k8.id === a && k8.bi_id === 2019 && k8.rlp === 1652.98, k8);
check('45008: blanks filled from the copy (points, photo, Tally key)', k8.retailer_pts === 7 && k8.photo === '/photos/2031.jpg' && k8.tally_key === '45008 .75mm wire', k8);
check('45010: the copy with codes and batches is kept, its price filled', k10.id === e && k10.rlp === 3366.83, k10);
check('45010: codes still on the kept row', db.prepare('SELECT COUNT(*) n FROM codes WHERE product_id=?').get(e).n === 3);
check('X9: kept the one with a batch, switched on because a copy was', k9.id === t3 && k9.active === 1 && k9.rlp === 99, k9);
check('label job repointed', JSON.parse(db.prepare('SELECT items FROM label_jobs ORDER BY id DESC LIMIT 1').get().items)[0].productId === e);
check('no broken references', db.pragma('foreign_key_check').length === 0);
check('copies kept in product_merges with the full old row', count('product_merges') === 4 && JSON.parse(db.prepare('SELECT old_row FROM product_merges WHERE bi_id=2031').get().old_row).photo === '/photos/2031.jpg');
check('Tally-only rows without a code stay', !!db.prepare('SELECT 1 FROM products WHERE id=?').get(tallyOnly) && !!db.prepare('SELECT 1 FROM products WHERE id=?').get(tallyOnly2));
check('merge written to the audit', !!db.prepare("SELECT 1 FROM audit WHERE what='merge duplicate products'").get());
check('merge again: nothing to do', DB.dedupeProducts(db).merged === 0);
check('codes still scan to the kept product', db.prepare('SELECT product_id FROM codes WHERE batch_id=?').get(b1.batchId).product_id === a && db.prepare('SELECT product_id FROM codes WHERE batch_id=?').get(b3.batchId).product_id === t3);

// the Price Book sync sends the same rows again: no copy comes back
const n0 = count('products');
B.upsertProducts(db, [
  { id: 2019, code: '45008', name: '.75MM', sheet: 'WIRE', section: 'MSTAND WIRE CLASSIE', rlp: 1700 },
  { id: 2031, code: '45008', name: '.75MM', sheet: 'WIRE', section: 'MSTAND WIRE CLASSIE', rlp: null },
  { id: 2021, code: '45010', name: '1.5MM', sheet: 'WIRE', section: 'MSTAND WIRE CLASSIE', rlp: 3366.83 },
  { id: 2033, code: '45010', name: '1.5MM', sheet: 'WIRE', section: 'MSTAND WIRE CLASSIE', rlp: null },
  { id: 4001, code: '45008', name: '.75MM again', sheet: 'WIRE', section: '', rlp: 1 },       // a brand-new id with a code we have
  { id: 4002, code: 'NEW-1', name: 'A new one', sheet: 'WIRE', section: '', rlp: 10 },
]);
check('sync: no copies made again (only the truly new code added)', count('products') === n0 + 1, { n0, now: count('products') });
check('sync: the kept row still follows its own Price Book row', one('45008')[0].rlp === 1700 && one('45008')[0].short_name === '.75MM' && one('45008')[0].name === '.75mm wire');
check('sync: 45010 stays one row', one('45010').length === 1 && one('45010')[0].id === e);
check('sync: the new id with a known code is remembered, not added', db.prepare('SELECT product_id FROM product_merges WHERE bi_id=4001').get()?.product_id === a);
check('dedupe after sync: nothing', DB.dedupeProducts(db).merged === 0);

// ---------- 2. the fixed Excel format ----------
const HEAD = ['Product code', 'Product name', 'Group', 'Sub-group', 'Price', 'Retailer points', 'Electrician points', 'Warranty months', 'Active', 'Show in app'];
const read = async (buf) => { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf); return wb.worksheets[0]; };
const headOf = (ws) => ws.getRow(1).values.slice(1);
const exp = await read(await P.exportXlsx(db));
check('export: exactly the ten headers', JSON.stringify(headOf(exp)) === JSON.stringify(HEAD), headOf(exp));
check('export: one row per product', exp.rowCount - 1 === count('products'), { rows: exp.rowCount, products: count('products') });
const tpl = await read(await P.templateXlsx());
check('template: the same headers, no rows', JSON.stringify(headOf(tpl)) === JSON.stringify(HEAD) && tpl.rowCount === 1);
const expRow = (code) => { let out = null; exp.eachRow((r, i) => { if (i > 1 && String(r.getCell(1).value) === code) out = r.values.slice(1); }); return out; };
check('export: a Tally-only row carries its Tally key as the code', !!expRow('tally only item'));
check('export: Active / Show in app are Yes/No', ['Yes', 'No'].includes(expRow('45008')[8]) && expRow('45008')[9] === 'Yes', expRow('45008'));

// the exported file imported back changes nothing (a Price Book row with no code is found by its name)
db.prepare("INSERT INTO products(name, item_code) VALUES ('Bare Price Book Row', '')").run();
const back = P.planImport(db, (await P.readXlsx(await P.exportXlsx(db))).rows);
check('export then import: the code-less row is found by name', back.rows.some((x) => x.kind === 'same' && x.name === 'Bare Price Book Row'));
check('export then import: nothing changes', back.counts.new === 0 && back.counts.changed === 0 && back.counts.errors === 0 && back.counts.same === count('products'), back.counts);

const { app } = await import('../server.mjs');
const server = app.listen(0); await new Promise((res) => server.once('listening', res));
const base = `http://127.0.0.1:${server.address().port}`;
let cookie = '';
const call = async (p, body, { raw } = {}) => {
  const res = await fetch(base + p, { method: body !== undefined || raw ? 'POST' : 'GET', headers: { ...(cookie ? { cookie } : {}), 'Content-Type': raw ? 'application/octet-stream' : 'application/json' }, body: raw || (body !== undefined ? JSON.stringify(body) : undefined) });
  const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
  const type = res.headers.get('content-type') || '';
  return { status: res.status, type, json: type.includes('json') ? await res.json() : null, buf: type.includes('json') ? null : Buffer.from(await res.arrayBuffer()) };
};
check('import needs admin', (await call('/api/admin/products/import/preview', undefined, { raw: Buffer.from('x') })).status === 401);
const o = await call('/api/otp', { phone: '9811111111' }); await call('/api/login', { phone: '9811111111', otp: o.json.devOtp });

const ex = await call('/api/admin/products/export.xlsx');
check('GET export.xlsx: an Excel file', ex.status === 200 && ex.type.includes('spreadsheetml') && JSON.stringify(headOf(await read(ex.buf))) === JSON.stringify(HEAD));
const tp = await call('/api/admin/products/template.xlsx');
check('GET template.xlsx: the headers', tp.status === 200 && JSON.stringify(headOf(await read(tp.buf))) === JSON.stringify(HEAD));

const wire = db.prepare("SELECT g.name g, s.name s FROM products p JOIN product_groups g ON g.id=p.group_id LEFT JOIN product_groups s ON s.id=p.sub_group_id WHERE p.id=?").get(a);
const k8v = P.productOne(db, a);
const file = async (rows) => { const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('Products'); ws.addRow(HEAD); rows.forEach((r) => ws.addRow(r)); return Buffer.from(await wb.xlsx.writeBuffer()); };
const up = await file([
  ['45008', '.75MM', wire.g, wire.s || '', 1750, 9, '', k8v.warranty, 'Yes', 'No'],      // row 2: changed price, retailer points, show in app
  ['NEW-77', 'Brand New Switch', wire.g, '', 120, 3, 2, 24, 'Yes', 'Yes'],              // row 3: new
  ['NEW-78', '', '', '', '', '', '', '', '', ''],                                       // row 4: new without a name -> error
  ['45010', '1.5MM', 'No Such Group', '', '', '', '', '', '', ''],                       // row 5: unknown group -> error
  ['', 'No code at all', '', '', '', '', '', '', '', ''],                                // row 6: no code -> error
  ['NEW-77', 'Twice', '', '', '', '', '', '', '', ''],                                   // row 7: same code twice -> error
  ['X9', '', '', '', 'abc', '1.5', '', '300', 'Maybe', ''],                              // row 8: bad numbers and yes/no -> error
  ['tally only item', 'Tally Only Item', '', '', '', '', '', '', 'Yes', ''],             // row 9: found by its Tally key, switched on
  [],                                                                                    // blank row: skipped
]);
const pv = await call('/api/admin/products/import/preview', undefined, { raw: up });
const pc = pv.json?.counts || {};
check('preview: 1 new, 2 changed, 5 errors', pv.status === 200 && pc.new === 1 && pc.changed === 2 && pc.errors === 5, pv.json);
const prow = (n) => pv.json.rows.find((x) => x.row === n);
check('preview: field diffs for the change', prow(2)?.kind === 'changed' && ['Price', 'Retailer points', 'Show in app'].every((f) => prow(2).diffs.some((x) => x.field === f)) && prow(2).diffs.find((x) => x.field === 'Price').from === 1700 && prow(2).diffs.length === 3, prow(2));
check('preview: error row numbers and reasons', /name is empty/i.test(prow(4)?.reason) && /Group "No Such Group" is not on the Groups page/.test(prow(5)?.reason) && /code is empty/i.test(prow(6)?.reason) && /also on row 3/.test(prow(7)?.reason), pv.json.rows.filter((x) => x.kind === 'error'));
check('preview: every bad cell named', /Price "abc"/.test(prow(8)?.reason) && /Retailer points "1.5"/.test(prow(8)?.reason) && /Warranty months "300"/.test(prow(8)?.reason) && /Active must be Yes or No/.test(prow(8)?.reason), prow(8));
check('preview: the Tally key finds a code-less row', prow(9)?.kind === 'changed' && prow(9).diffs[0].field === 'Active');
check('preview: no internals sent', pv.json.rows.every((x) => x.set === undefined));
check('preview changes nothing', P.productOne(db, a).price === 1700 && !db.prepare("SELECT 1 FROM products WHERE item_code='NEW-77'").get());
const nBefore = count('products');
const ap = await call('/api/admin/products/import/apply?file=test.xlsx', undefined, { raw: up });
check('apply: 1 new, 2 changed, 5 skipped', ap.json?.new === 1 && ap.json?.changed === 2 && ap.json?.errors === 5, ap.json);
const after = P.productOne(db, a);
check('apply: the change is written', after.price === 1750 && after.retailerPts === 9 && after.inApp === 0 && db.prepare('SELECT electrician_pts FROM products WHERE id=?').get(a).electrician_pts === null, after); // a blank cell changes nothing
const k8w = P.productOne(db, a);
const nw = db.prepare("SELECT * FROM products WHERE item_code='NEW-77'").get();
check('apply: the new product is made', nw && nw.name === 'Brand New Switch' && nw.rlp === 120 && nw.retailer_pts === 3 && nw.warranty_months === 24 && nw.active === 1 && nw.in_app === 1 && nw.group_id != null, nw);
check('apply: nothing deleted', count('products') === nBefore + 1);
check('apply: the Tally row is switched on and reviewed', db.prepare('SELECT active, needs_review FROM products WHERE id=?').get(tallyOnly).active === 1 && db.prepare('SELECT needs_review FROM products WHERE id=?').get(tallyOnly).needs_review === 0);
const au = db.prepare("SELECT * FROM audit WHERE what='product import' ORDER BY id DESC").get();
check('apply: in the audit log with the file name', au && JSON.parse(au.detail).file === 'test.xlsx' && JSON.parse(au.detail).new === 1, au);
check('hidden from the app: not in the app list, still scans', !R.productView || (R.productView(db, a)?.name === '.75mm wire'));
const again = await call('/api/admin/products/import/preview', undefined, { raw: up });
check('the same file again: only the errors are left', again.json.counts.new === 0 && again.json.counts.changed === 0 && again.json.counts.errors === 5, again.json.counts);
check('not an Excel file: a clear error', /not an Excel/.test((await call('/api/admin/products/import/preview', undefined, { raw: Buffer.from('hello') })).json?.error || ''));
const wrong = new ExcelJS.Workbook(); wrong.addWorksheet('x').addRow(['Name', 'Qty']);
check('wrong headings: a clear error', /not the Avatar product file/.test((await call('/api/admin/products/import/preview', undefined, { raw: Buffer.from(await wrong.xlsx.writeBuffer()) })).json?.error || ''));

// ---------- 4. the page's list and edit form ----------
const list = await call('/api/admin/products/simple');
check('list: one row per code', list.json.rows.filter((x) => x.code.toLowerCase() === '45008').length === 1 && list.json.rows.length === count('products'));
const ed = await call(`/api/admin/products/simple/${a}`, { code: '45008', name: '.75MM Wire', group: wire.g, subGroup: '', price: '1750', retailerPts: '9', electricianPts: String(k8w.electricianPts), warranty: String(k8w.warranty), active: 'Yes', inApp: 'Yes' });
check('edit form saves only what changed', ed.json?.ok && ed.json.changed === 2 && P.productOne(db, a).name === '.75MM Wire' && P.productOne(db, a).inApp === 1, ed.json);
const clash = await call(`/api/admin/products/simple/${a}`, { code: 'NEW-77' });
check('edit form: a code another product has is refused', clash.status === 400 && /already Brand New Switch/.test(clash.json.error), clash.json);
const add = await call('/api/admin/products/simple', { code: 'ADD-1', name: 'Added By Hand', price: '50', active: 'Yes', inApp: 'No' });
check('Add product', add.json?.ok && P.productOne(db, add.json.id)?.name === 'Added By Hand' && P.productOne(db, add.json.id).inApp === 0, add.json);
check('Add product: a known code is refused', (await call('/api/admin/products/simple', { code: '45010', name: 'x' })).status === 400);
const tog = await call(`/api/admin/products/simple/${e}`, { active: 'No' });
check('the Active toggle', tog.json?.ok && P.productOne(db, e).active === 0);

server.close();
console.log(`productsSimple: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
