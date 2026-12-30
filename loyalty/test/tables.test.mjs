// The admin table engine: spec queries, safe sort and filters, totals, and the
// Excel / CSV exports, end to end on a throwaway database (OTP_MODE dev: no SMS).
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';

const dir = mkdtempSync(path.join(tmpdir(), 'loy-tables-'));
Object.assign(process.env, { SCAN_DATA: dir, SCAN_DEV: '1', OTP_MODE: 'dev', SCAN_ADMIN_PHONES: '9811111111', SCAN_PUBLIC_URL: 'https://scan.example' });
const { app } = await import('../server.mjs');
const { open, close } = await import('../lib/db.mjs');
const T = await import('../lib/tables.mjs');
const server = app.listen(0); await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;

let pass = 0, fail = 0;
const check = (name, ok, info = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${name}`, info); } };
let cookie = '';
const call = async (p, body) => {
  const res = await fetch(base + p, { method: body !== undefined ? 'POST' : 'GET', headers: { ...(cookie ? { cookie } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
  return res;
};
const json = async (p, body) => (await call(p, body)).json();

check('tables need sign-in', (await call('/api/admin/t/members')).status === 401);
check('export needs sign-in', (await call('/api/admin/t/members/export.xlsx')).status === 401);
const o = await json('/api/otp', { phone: '9811111111' });
const li = await json('/api/login', { phone: '9811111111', otp: o.devOtp });
check('admin signs in (dev OTP, nothing sent)', li.user?.role === 'admin', li);

// Seed: a product, codes, members, ledger rows of every kind.
const d = open();
const prod = await json('/api/admin/products', { name: 'Avatar 9W LED Bulb', category: 'LED', rlp: 400 });
const batch = await json('/api/admin/batches', { productId: prod.id, qty: 3, supplier: 'ABC' });
const codes = d.prepare('SELECT code FROM codes WHERE batch_id=?').all(batch.batchId).map((r) => r.code);
const addUser = d.prepare("INSERT INTO users(role, phone, name, status, town, shop_name, profile, created_at) VALUES (?,?,?,?,?,?,?,?)");
const ravi = addUser.run('electrician', '9000000001', 'Ravi Kumar', 'approved', 'Indore', '', JSON.stringify({ district: 'Indore', kyc: 'Verified' }), '2026-10-01 05:00:00').lastInsertRowid;
const shop = addUser.run('retailer', '9000000002', 'Mohan', 'approved', 'Tilhar', 'Mohan Electricals', JSON.stringify({ district: 'Shahjahanpur', kyc: 'Pending' }), '2026-10-05 05:00:00').lastInsertRowid;
addUser.run('retailer', '9000000003', "Evil'); DROP TABLE users;--", 'pending', 'X', '', '{}', '2026-10-06 05:00:00');
const pt = d.prepare('INSERT INTO points(user_id, code, role, part, amount, status, reason, created_at) VALUES (?,?,?,?,?,?,?,?)');
pt.run(ravi, codes[0], 'electrician', 'now', 30, 'available', '', '2026-11-01 04:00:00');
pt.run(ravi, codes[0], 'electrician', 'later', 20, 'pending', '', '2026-11-02 04:00:00');
pt.run(ravi, codes[1], 'electrician', 'now', 99, 'void', 'stopped by check', '2026-11-03 04:00:00');
pt.run(ravi, 'GIFT-1', 'electrician', 'change', 7, 'available', 'left over', '2026-11-04 04:00:00');
pt.run(shop, codes[2], 'retailer', 'now', 15, 'paid', '', '2026-11-05 04:00:00');
pt.run(shop, `OPENING-${shop}`, 'retailer', 'handshake', -40, 'available', 'Already redeemed on the old system', '2026-11-06 04:00:00');
pt.run(ravi, `OPENING-${ravi}`, 'electrician', 'handshake', 500, 'available', 'Opening balance from the old system', '2026-11-06 04:00:00');
d.prepare("INSERT INTO payouts(user_id, kind, amount, tds, upi, status, utr, paid_on, created_at) VALUES (?,?,?,?,?,?,?,?,?)").run(shop, 'bill_credit', 15, 0, '', 'paid', 'SE/1', '2026-11-07', '2026-11-06 06:00:00');
d.prepare("INSERT INTO payouts(user_id, kind, amount, tds, upi, status, created_at) VALUES (?,?,?,?,?,?,?)").run(ravi, 'upi', 1200, 120, 'ravi@upi', 'requested', '2026-11-08 06:00:00');
d.prepare("INSERT INTO scans(code, known, user_id, role, result, at, pin) VALUES (?,?,?,?,?,?,?)").run(codes[0], 1, ravi, 'electrician', 'earned', '2026-11-01 04:00:00', '440001');
d.prepare("INSERT INTO scans(code, known, user_id, role, result, at, pin) VALUES (?,?,?,?,?,?,?)").run('BADCODE99', 0, null, 'guest', 'counterfeit', '2026-11-02 04:00:00', '');

// every table answers
for (const n of Object.keys(T.TABLES)) {
  const r = await json(`/api/admin/t/${n}`);
  check(`table ${n} answers`, r.ok && Array.isArray(r.rows) && Array.isArray(r.columns) && typeof r.total === 'number', r);
}
check('unknown table is 404', (await call('/api/admin/t/sqlite_master')).status === 404);
check('prototype names are not tables', (await call('/api/admin/t/constructor')).status === 404);

// members
const m = await json('/api/admin/t/members?size=25');
const rv = m.rows.find((r) => r.name === 'Ravi Kumar');
check('members: district and KYC from the profile', rv?.district === 'Indore' && rv.kyc === 'Verified', rv);
check('members: earned leaves out void and gift change', rv?.earned === 550, rv);
check('members: available balance', rv?.available === 537, rv);
check('members: scans and last scan (India time)', rv?.scans === 1 && rv.last_scan === '2026-11-01 09:30:00', rv);
check('members: redeemed counts paid payouts', m.rows.find((r) => r.name === 'Mohan')?.redeemed === 15);
check('members: totals row', m.totals.earned === 550 + 15 - 0 && m.totals.scans === 1, m.totals);
check('members: page meta', m.page === 1 && m.size === 25 && m.pages === 1);
check('members: column meta has no SQL', m.columns.every((c) => !('sql' in c)) && m.columns.find((c) => c.key === 'role').filter === 'select');
const kyc = await json('/api/admin/t/members?f.kyc=Pending');
check('members: KYC filter', kyc.total === 1 && kyc.rows[0].name === 'Mohan', kyc.total);
const none = await json('/api/admin/t/members?f.kyc=(none)');
check('members: "(none)" picks rows with no KYC', none.rows.every((r) => r.kyc === '') && none.total >= 2, none.total);

// transactions
const t = await json('/api/admin/t/transactions?size=100');
check('transactions: all ledger rows', t.total === 7, t.total);
check('transactions: credit total skips void', t.totals.credit === 30 + 20 + 7 + 15 + 500, t.totals);
check('transactions: debit = negative amounts', t.totals.debit === 40, t.totals);
const op = t.rows.find((r) => r.reason.startsWith('Opening balance'));
check('transactions: Old opening row is labelled', op?.type === 'Opening balance' && op.product === '' && op.code === '', op);
check('transactions: default sort newest first', t.rows[0].date >= t.rows[t.rows.length - 1].date && t.sort === 'date' && t.dir === 'desc');
const asc = await json('/api/admin/t/transactions?sort=credit&dir=asc');
check('transactions: sort by credit ascending', asc.sort === 'credit' && asc.dir === 'asc' && asc.rows[0].credit <= asc.rows[asc.rows.length - 1].credit);
const bad = await json(`/api/admin/t/transactions?sort=${encodeURIComponent('credit; DROP TABLE users')}&dir=${encodeURIComponent('asc; --')}`);
check('bad sort key is ignored (default sort)', bad.ok && bad.sort === 'date' && bad.dir === 'desc', bad);
const badDir = await json('/api/admin/t/transactions?sort=credit&dir=sideways');
check('bad sort direction falls back to desc', badDir.sort === 'credit' && badDir.dir === 'desc');
const role = await json('/api/admin/t/transactions?f.role=retailer');
check('filter: role', role.total === 2 && role.rows.every((r) => r.role === 'retailer'), role.total);
const range = await json('/api/admin/t/transactions?f.date=2026-11-02..2026-11-04');
check('filter: date range (India days)', range.total === 3, range.total);
const multi = await json('/api/admin/t/transactions?f.status=available,pending');
check('filter: status, more than one', multi.total === 5, multi.total);
const typ = await json(`/api/admin/t/transactions?f.type=${encodeURIComponent('Gift: points left over')}`);
check('filter: type', typ.total === 1 && typ.rows[0].credit === 7);
const dist = await json('/api/admin/t/transactions?f.district=Shahjahanpur');
check('filter: district (from profile)', dist.total === 2, dist.total);
const prodF = await json('/api/admin/t/transactions?f.product=LED');
check('filter: product', prodF.total === 4, prodF.total);
const num = await json('/api/admin/t/transactions?f.credit=20..100');
check('filter: number range', num.total === 2, num.total);
check('filters echo back for chips', range.filters[0]?.label === 'Date');
const inj = await json(`/api/admin/t/transactions?f.member=${encodeURIComponent("' OR '1'='1")}&f.nope=1&${encodeURIComponent('f.role) OR 1=1 --')}=x`);
check('injection in a filter value is just text', inj.ok && inj.total === 0, inj.total);
const injq = await json(`/api/admin/t/members?q=${encodeURIComponent("%' OR 1=1 --")}`);
check('injection in search is just text', injq.ok && injq.total === 0);
check('users table still there', d.prepare('SELECT COUNT(*) n FROM users').get().n >= 4);
const evil = await json(`/api/admin/t/members?q=${encodeURIComponent('DROP TABLE')}`);
check('search finds odd names safely', evil.total === 1);
const qs = await json('/api/admin/t/transactions?q=Ravi');
check('global search across text columns', qs.total === 5, qs.total);
const p2 = await json('/api/admin/t/transactions?size=25&page=99');
check('page past the end is clamped', p2.page === 1);
const sz = await json('/api/admin/t/transactions?size=3');
check('odd page size falls back to 50', sz.size === 50);

// redemptions: payouts + gift orders
const rd = await json('/api/admin/t/redemptions');
check('redemptions: payouts listed', rd.total === 2 && rd.totals.amount === 1215 && rd.totals.tds === 120 && rd.totals.net === 1095, rd.totals);
check('scans: guest scan shows as Guest', (await json('/api/admin/t/scans?f.result=counterfeit')).rows[0]?.member === 'Guest');
check('codes: list with product', (await json('/api/admin/t/codes')).total === 3);

// Excel export
const xr = await call('/api/admin/t/transactions/export.xlsx?f.role=electrician');
check('xlsx content type', xr.status === 200 && (xr.headers.get('content-type') || '').includes('spreadsheetml'));
check('xlsx file name', /loyalty-transactions-\d{4}-\d{2}-\d{2}\.xlsx/.test(xr.headers.get('content-disposition') || ''), xr.headers.get('content-disposition'));
const wb = new ExcelJS.Workbook(); await wb.xlsx.load(Buffer.from(await xr.arrayBuffer()));
const ws = wb.worksheets[0];
check('xlsx title row', String(ws.getCell('A1').value).includes('Transactions'));
check('xlsx filter line', String(ws.getCell('A2').value).includes('Role: electrician') && String(ws.getCell('A2').value).includes('IST'));
const headers = ws.getRow(3).values.slice(1);
check('xlsx header row', headers[0] === 'Date' && headers.includes('Credit'), headers);
check('xlsx header bold with fill', ws.getRow(3).getCell(1).font?.bold === true && ws.getRow(3).getCell(1).fill?.fgColor?.argb === 'FFF4EEFA');
check('xlsx frozen under header', ws.views[0]?.state === 'frozen' && ws.views[0].ySplit === 3);
check('xlsx autofilter set', !!ws.autoFilter, ws.autoFilter);
const ci = headers.indexOf('Credit') + 1, di = 1;
check('xlsx credit is a number with format', typeof ws.getRow(4).getCell(ci).value === 'number' && ws.getRow(4).getCell(ci).numFmt === '#,##0');
const xp = await call('/api/admin/t/members/export.xlsx?cols=name,phone');
const wbp = new ExcelJS.Workbook(); await wbp.xlsx.load(Buffer.from(await xp.arrayBuffer()));
const pc = wbp.worksheets[0].getRow(4).getCell(2);
check('xlsx phone kept as text', typeof pc.value === 'string' && /^[0-9]{10}$/.test(pc.value) && pc.numFmt === '@', [typeof pc.value, pc.value, pc.numFmt]);
check('xlsx date is a real date', ws.getRow(4).getCell(di).value instanceof Date && ws.getRow(4).getCell(di).numFmt === 'dd-mmm-yyyy hh:mm');
const lastRow = 4 + 5; // 5 electrician rows, then totals
const tc = ws.getRow(lastRow).getCell(ci);
check('xlsx totals row uses SUBTOTAL(109)', /^SUBTOTAL\(109,[A-Z]+4:[A-Z]+8\)$/.test(tc.value?.formula || '') && tc.value.result === 557 && tc.font?.bold, tc.value);
check('xlsx totals label', ws.getRow(lastRow).getCell(1).value === 'Total');
const xm = await call('/api/admin/t/redemptions/export.xlsx');
const wb2 = new ExcelJS.Workbook(); await wb2.xlsx.load(Buffer.from(await xm.arrayBuffer()));
const h2 = wb2.worksheets[0].getRow(3).values.slice(1);
check('xlsx money column in rupees', wb2.worksheets[0].getRow(4).getCell(h2.indexOf('Amount') + 1).numFmt === '"₹"#,##,##0.00');
const xc = await call('/api/admin/t/members/export.xlsx?cols=name,phone,earned');
const wb3 = new ExcelJS.Workbook(); await wb3.xlsx.load(Buffer.from(await xc.arrayBuffer()));
check('xlsx keeps the picked columns', JSON.stringify(wb3.worksheets[0].getRow(3).values.slice(1)) === JSON.stringify(['Name', 'Mobile', 'Earned']));
const xe = await call('/api/admin/t/flags/export.xlsx');
check('xlsx of an empty table still opens', xe.status === 200 && (await new ExcelJS.Workbook().xlsx.load(Buffer.from(await xe.arrayBuffer()))).worksheets.length === 1);
check('export of an unknown table is 404', (await call('/api/admin/t/nope/export.xlsx')).status === 404);

// CSV export
const cr = await call('/api/admin/t/transactions/export.csv?f.role=retailer');
const buf = Buffer.from(await cr.arrayBuffer());
check('csv starts with UTF-8 BOM', buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf);
const text = buf.toString('utf8').slice(1);
check('csv header and rows', text.startsWith('Date,Member,Role,Code') && text.trim().split('\r\n').length === 3, text);
check('csv file name', /loyalty-transactions-\d{4}-\d{2}-\d{2}\.csv/.test(cr.headers.get('content-disposition') || ''));
check('csv negative-looking numbers stay numbers', !text.includes("'-"));
const cm = Buffer.from(await (await call(`/api/admin/t/members/export.csv?q=${encodeURIComponent('DROP')}`)).arrayBuffer()).toString('utf8');
check('csv quotes odd text', cm.includes('"Evil\'); DROP TABLE users;--"') || cm.includes("Evil'); DROP TABLE users;--"));
const rup = Buffer.from(await (await call('/api/admin/t/products/export.csv')).arrayBuffer()).toString('utf8');
check('csv has the product', rup.includes('Avatar 9W LED Bulb'));

server.close(); close();
rmSync(dir, { recursive: true, force: true });
console.log(`tables: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
