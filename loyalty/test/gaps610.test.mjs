import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';

const dir = mkdtempSync(path.join(tmpdir(), 'loy-gaps-'));
Object.assign(process.env, { SCAN_DATA: dir, SCAN_DEV: '1', OTP_MODE: 'dev', SCAN_ADMIN_PHONES: '9811111111', SCAN_BRIDGE_SECRET: 'test-secret-gaps', SCAN_PUBLIC_URL: 'https://scan.example' });

let pass = 0, fail = 0;
const check = (name, ok, info = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${name}`, info === '' ? '' : JSON.stringify(info).slice(0, 400)); } };

// ---------- 8. the role rebuild keeps every row (an old-style database) ----------
{
  const old = path.join(dir, 'old.db');
  const o = new Database(old);
  o.pragma('foreign_keys = ON');
  o.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, role TEXT NOT NULL CHECK (role IN ('customer','retailer','electrician','godown','admin')), phone TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'approved', note TEXT NOT NULL DEFAULT '', extra TEXT, UNIQUE (role, phone));
    CREATE TABLE points (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), amount INTEGER);
    INSERT INTO users(id, role, phone, name, extra) VALUES (1,'retailer','9000000001','Sample','x'),(2,'electrician','9000000002','Ravi',NULL),(7,'admin','9000000007','Boss','y');
    INSERT INTO points(user_id, amount) VALUES (1, 10), (2, 20), (2, 5);`);
  o.close();
  const { migrateGaps610 } = await import('../lib/db.mjs');
  const d2 = new Database(old); d2.pragma('foreign_keys = ON');
  migrateGaps610(d2);
  const rows = d2.prepare('SELECT id, role, phone, name, extra FROM users ORDER BY id').all();
  check('rebuild keeps every user row and column', rows.length === 3 && rows[0].extra === 'x' && rows[2].id === 7 && rows[1].name === 'Ravi', rows);
  check('rebuild keeps the links to users', d2.prepare('SELECT COUNT(*) n FROM points p JOIN users u ON u.id=p.user_id').get().n === 3 && d2.pragma('foreign_key_check').length === 0);
  check('foreign keys are back on', d2.pragma('foreign_keys', { simple: true }) === 1);
  d2.prepare("INSERT INTO users(role, phone) VALUES ('stockist','9000000003'), ('partner','9000000004'), ('staff','9000000005')").run();
  let bad = null; try { d2.prepare("INSERT INTO users(role, phone) VALUES ('boss','9000000006')").run(); } catch (e) { bad = e; }
  check('new roles fit, an unknown role is still refused', !!bad);
  check('unique (role, phone) kept', (() => { try { d2.prepare("INSERT INTO users(role, phone) VALUES ('retailer','9000000001')").run(); return false; } catch { return true; } })());
  migrateGaps610(d2); // a second run does nothing
  check('rebuild runs once', d2.prepare('SELECT COUNT(*) n FROM users').get().n === 6);
  d2.close();
}

const { app } = await import('../server.mjs');
const { open, close } = await import('../lib/db.mjs');
const R = await import('../lib/rules.mjs');
const server = app.listen(0); await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
const d = open();

function client() {
  let cookie = '';
  const call = async (p, body, { raw } = {}) => {
    const res = await fetch(base + p, { method: body !== undefined || raw ? 'POST' : 'GET', redirect: 'manual',
      headers: { ...(cookie ? { cookie } : {}), ...(raw ? { 'Content-Type': 'image/png' } : body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: raw || (body !== undefined ? JSON.stringify(body) : undefined) });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    const type = res.headers.get('content-type') || '';
    return { status: res.status, json: type.includes('json') ? await res.json() : null, len: Number(res.headers.get('content-length') || 0) };
  };
  const login = async (phone, role, join) => { const o = await call('/api/otp', { phone }); return call('/api/login', { phone, otp: o.json.devOtp, role, join }); };
  return { call, login };
}

// ---------- setup ----------
const boss = client();
await boss.login('9811111111');
await boss.call('/api/admin/settings', { kycForPayout: 0 });
const prod = (await boss.call('/api/admin/products', { name: 'Avatar 12W Panel', category: 'LED', rlp: 1000 })).json.id;
await boss.call(`/api/admin/products/${prod}`, { retailerPts: 10 });
const batch = (await boss.call('/api/admin/batches', { productId: prod, qty: 12 })).json.batchId;
const codes = d.prepare('SELECT code FROM codes WHERE batch_id=? ORDER BY code').all(batch).map((r) => r.code);

// ---------- 7. distributors (admin list) ----------
const d1 = await boss.call('/api/admin/distributors', { name: 'AVS Corporation', code: 'D-101', town: 'Sampur', district: 'Sampur', state: 'Haryana' });
const d2 = await boss.call('/api/admin/distributors', { name: 'Jain Traders', code: 'D-202', town: 'Sirsa' });
check('admin adds distributors', d1.json?.ok && d2.json?.ok);
check('a duplicate distributor is refused', (await boss.call('/api/admin/distributors', { name: 'avs corporation', code: 'D-101' })).status === 409);
await boss.call('/api/admin/distributors', { id: d2.json.id, name: 'Jain Traders', code: 'D-202', town: 'Sirsa', district: 'Sirsa' });
check('the public list has them (for the join form)', (await client().call('/api/distributors')).json.rows.length === 2);

// ---------- 10 + 7. retailer joins with distributors, lands pending ----------
const shop = client();
const join = await shop.login('9822200001', 'retailer', { name: 'Ramesh', shopName: 'Sample Electricals', town: 'Sampur', pin: '125001', consent: true, distributors: [d1.json.id, d2.json.id] });
const shopId = join.json?.user?.id;
check('retailer joins as pending', join.json?.user?.status === 'pending');
check('his distributors are saved at signup', (await shop.call('/api/my/distributors')).json.rows.map((r) => r.name).join() === 'AVS Corporation,Jain Traders');
await boss.call(`/api/admin/people/${shopId}/reject`, { note: 'Shop photo is missing; add your GSTIN' });
let me = (await shop.call('/api/me')).json.user;
check('rejected: he sees the reason', me.status === 'rejected' && /GSTIN/.test(me.rejectReason), me);
let bell = (await shop.call('/api/my/notices')).json;
check('rejection is in his bell', bell.rows.some((r) => r.kind === 'rejected') && bell.unread >= 1, bell);
const re = await shop.call('/api/my/resubmit', { name: 'Ramesh Sample', shopName: 'Sample Electricals', town: 'Sampur', pin: '125001', gstin: '06abcde1234f1z5', distributors: [d1.json.id] });
check('fix and resend: back to pending, reason cleared', re.json?.user?.status === 'pending' && !re.json.user.rejectReason && re.json.user.profile.gstin === '06ABCDE1234F1Z5', re.json);
check('resend changed the distributors', (await shop.call('/api/my/distributors')).json.rows.length === 1);
check('a bad pin is refused', (await shop.call('/api/my/resubmit', { name: 'R', pin: '12' })).status === 400);
await boss.call(`/api/admin/people/${shopId}/approve`, {});
me = (await shop.call('/api/me')).json.user;
check('approved (the pending screen sees it on refresh)', me.status === 'approved');
check('approved notice in the bell', (await shop.call('/api/my/notices')).json.rows.some((r) => r.kind === 'approved'));
check('an approved member cannot resubmit', (await shop.call('/api/my/resubmit', { name: 'X' })).status === 400);
const setPh = await boss.call('/api/admin/settings', { officePhone: '98765 43210', approvalTime: '1 working day' });
check('admin sets the office phone', setPh.json?.settings?.officePhone === '9876543210', setPh.json?.settings ?? setPh.json);
const rules = (await shop.call('/api/me')).json.rules;
check('office phone and wait text reach the app', rules?.officePhone === '9876543210' && rules.approvalTime === '1 working day', rules);
check('a bad office phone is refused', (await boss.call('/api/admin/settings', { officePhone: '12345' })).status === 400);

// ---------- 6. staff ----------
const askOtp = await shop.call('/api/my/staff/otp', { name: 'Sonu', phone: '9833300001' });
check('owner asks an OTP for the staff phone', askOtp.json?.ok && /^\d{6}$/.test(askOtp.json.devOtp || ''), askOtp.json);
check('a wrong OTP does not add staff', (await shop.call('/api/my/staff', { name: 'Sonu', phone: '9833300001', otp: '000000' })).status === 400);
check('asking again at once waits (cool-down)', (await shop.call('/api/my/staff/otp', { name: 'Sonu', phone: '9833300001' })).status === 429);
const otp2 = askOtp.json.devOtp;
const added = await shop.call('/api/my/staff', { name: 'Sonu', phone: '9833300001', otp: otp2 });
check('owner adds staff with the OTP', added.json?.ok && added.json.staff.length === 1 && added.json.staff[0].name === 'Sonu', added.json);
const staffId = added.json.id;
check('the same number twice is refused', (await shop.call('/api/my/staff/otp', { name: 'Sonu', phone: '9833300001' })).status === 409);
check('his own number is refused', (await shop.call('/api/my/staff/otp', { name: 'Me', phone: '9822200001' })).status === 400);

const sonu = client();
const sl = await sonu.login('9833300001');
check('staff signs in with his own number and acts for the shop', sl.json?.user?.id === shopId && sl.json.user.staff?.id === staffId && sl.json.user.role === 'retailer', sl.json);
const ck = await sonu.call('/api/sale/check', { code: codes[0] });
check('staff checks a unit for sale', ck.json?.ok && ck.json.points === 10, ck.json);
const sale = await sonu.call('/api/sale', { codes: [codes[0]], phone: '9844400001' });
check('staff records a sale; points go to the shop', sale.json?.ok && sale.json.total === 10, sale.json);
const w = d.prepare('SELECT retailer_id, staff_id FROM warranties WHERE code=?').get(codes[0]);
check('the sale records which staff member', w.retailer_id === shopId && w.staff_id === staffId, w);
check('shop wallet has the points', d.prepare('SELECT SUM(amount) n FROM points WHERE user_id=?').get(shopId).n === 10);
check('no points on the staff row', d.prepare('SELECT COUNT(*) n FROM points WHERE user_id=?').get(staffId).n === 0);
check('staff cannot sell to his own number', (await sonu.call('/api/sale', { codes: [codes[1]], phone: '9833300001' })).status === 400);
check('staff does the warranty check', (await sonu.call(`/api/warranty-check?code=${codes[0]}`)).json?.ok);
const hist = await sonu.call('/api/my/warranties');
check('the shop history shows who sold it', hist.json?.rows?.[0]?.staffName === 'Sonu', hist.json?.rows?.[0]);
check('staff sees the shop month', (await sonu.call('/api/my/dashboard')).json?.units === 1);
check('staff cannot cash out', (await sonu.call('/api/my/payout', {})).status === 403);
check('staff cannot see the wallet', (await sonu.call('/api/my/wallet')).status === 403);
check('staff cannot see KYC', (await sonu.call('/api/my/kyc')).status === 403);
check('staff cannot send KYC', (await sonu.call('/api/my/kyc', { aadhaar: '1' })).status === 403);
check('staff cannot add staff', (await sonu.call('/api/my/staff/otp', { name: 'X', phone: '9833300009' })).status === 403);
check('staff cannot list staff', (await sonu.call('/api/my/staff')).status === 403);
check('staff cannot change the profile or UPI', (await sonu.call('/api/profile', { upi: 'me@upi' })).status === 403);
check('staff cannot delete the shop data', (await sonu.call('/api/my/delete', {})).status === 403);
check('staff cannot order gifts', (await sonu.call('/api/my/gifts', { giftId: 1 })).status === 403);
check('staff cannot change distributors', (await sonu.call('/api/my/distributors', { ids: [] })).status === 403);
check('owner renames staff', (await shop.call(`/api/my/staff/${staffId}`, { name: 'Sonu Kumar' })).json?.staff?.[0]?.name === 'Sonu Kumar');
const other = client();
const oj = await other.login('9822200002', 'retailer', { name: 'Other', shopName: 'Other Shop', consent: true });
await boss.call(`/api/admin/people/${oj.json.user.id}/approve`, {});
check('another shop cannot add my staff', (await other.call('/api/my/staff/otp', { name: 'Sonu', phone: '9833300001' })).status === 409);
check('another shop cannot remove my staff', (await other.call(`/api/my/staff/${staffId}/remove`, {})).status === 404);
const m360 = await boss.call(`/api/admin/member/${shopId}`);
check('admin sees the staff list on Member 360', m360.json?.links?.staff?.[0]?.name === 'Sonu Kumar' && m360.json.links.staff[0].sales === 1, m360.json?.links);
check('admin sees the distributors on Member 360', m360.json?.links?.distributors?.[0]?.name === 'AVS Corporation');
check('Member 360 of the staff row shows the shop', (await boss.call(`/api/admin/member/${staffId}`)).json?.links?.parent?.id === shopId);
check('admin changes a retailer\'s distributors', (await boss.call(`/api/admin/member/${shopId}/distributors`, { ids: [d1.json.id, d2.json.id] })).json?.distributors?.length === 2);
const rm = await shop.call(`/api/my/staff/${staffId}/remove`, {});
check('owner removes staff', rm.json?.ok && rm.json.staff.length === 0);
check('removed staff is signed out', (await sonu.call('/api/me')).json.user === null);
check('removed staff cannot sell', (await sonu.call('/api/sale', { codes: [codes[1]], phone: '9844400001' })).status === 401);
check('the old sale keeps the staff name', (await shop.call('/api/my/warranties')).json.rows[0].staffName === 'Sonu Kumar');
const otp3 = (await other.call('/api/my/staff/otp', { name: 'Sonu', phone: '9833300001' })).json.devOtp;
check('removed staff can join another shop', (await other.call('/api/my/staff', { name: 'Sonu', phone: '9833300001', otp: otp3 })).json?.ok);
const { signSso } = await import('../lib/auth.mjs');
const t = signSso({ v: 1, ledger: 'SSO Shop', firm: 'Beta Pipes', name: 'SSO Shop', mobile: '9822200009', town: 'Sampur', iat: Date.now(), exp: Date.now() + 60e3, nonce: 'nonce-gaps-1' }, 'test-secret-gaps');
const sso = client();
const sr = await fetch(`${base}/sso?t=${encodeURIComponent(t)}&next=/me`, { redirect: 'manual' });
const ssoCookie = (sr.headers.get('set-cookie') || '').split(';')[0];
const ssoStaff = await fetch(`${base}/api/my/staff`, { headers: { cookie: ssoCookie } }).then((r) => r.json());
check('a shop from the Retailer app (SSO) is an owner', ssoStaff.ok && Array.isArray(ssoStaff.staff), ssoStaff);

// ---------- 7. report: sales by distributor ----------
const rep = await boss.call(`/api/admin/t/warranties?f.distributor=${encodeURIComponent('Jain Traders')}`);
check('Sales table filters by distributor', rep.json?.total === 1 && rep.json.rows[0].distributor.includes('Jain Traders'), rep.json?.total);
check('the filter picks from the admin list', rep.json.columns.find((c) => c.key === 'distributor')?.options?.includes('AVS Corporation'));
check('no sales for an unlinked distributor name', (await boss.call('/api/admin/t/warranties?f.distributor=Nobody')).json.total === 0);
const dm = await boss.call(`/api/admin/distributors/${d1.json.id}/members`);
check('Distributors page lists the linked retailers', dm.json.rows.some((r) => r.id === shopId));
check('distributor counts linked members', (await boss.call('/api/admin/distributors')).json.rows.find((x) => x.id === d1.json.id).members >= 1);

// ---------- 8. stockist and channel partner ----------
const stk = client();
const sj = await stk.login('9855500001', 'stockist', { name: 'Big Stockist', shopName: 'Big Stock House', consent: true, distributors: [d1.json.id] });
const par = client();
const pj = await par.login('9855500002', 'partner', { name: 'Channel P', shopName: 'CP Lights', consent: true });
check('stockist and partner join as pending', sj.json?.user?.role === 'stockist' && pj.json?.user?.role === 'partner' && sj.json.user.status === 'pending');
const ap = (await boss.call('/api/admin/approvals')).json;
check('approvals have stockist and partner tabs', ap.counts.stockist === 1 && ap.counts.partner === 1, ap.counts);
check('stockist cannot receive before approval', (await stk.call('/api/stock', { codes: [codes[2]] })).status === 403);
await boss.call(`/api/admin/people/${sj.json.user.id}/approve`, {});
await boss.call(`/api/admin/people/${pj.json.user.id}/approve`, {});
const rec = await stk.call('/api/stock', { codes: [codes[2], codes[3]] });
check('stockist receives stock: no warranty, no points by default', rec.json?.received === 2 && rec.json.total === 0 && !d.prepare('SELECT 1 FROM warranties WHERE code=?').get(codes[2]), rec.json);
check('a second receipt of the same unit is not new', (await stk.call('/api/stock', { codes: [codes[2]] })).json.received === 0);
check('stockist cannot record a customer sale', (await stk.call('/api/sale', { codes: [codes[4]], phone: '9844400002' })).status === 403);
await boss.call('/api/admin/settings', { stockistPointsPct: 20 });
const rec2 = await stk.call('/api/stock', { codes: [codes[4]] });
check('with a stockist % in Rules, a receipt earns that share', rec2.json?.total === 2, rec2.json);
check('stockist month count', (await stk.call('/api/my/stock')).json.thisMonth === 3);
check('stockist has a wallet', (await stk.call('/api/my/wallet')).status === 200);
await boss.call('/api/admin/settings', { partnerPointsPct: 50 });
check('partner checks a unit at his %', (await par.call('/api/sale/check', { code: codes[5] })).json?.points === 5);
const ps = await par.call('/api/sale', { codes: [codes[5]], phone: '9844400003' });
check('partner sells like a shop at his % and the warranty starts', ps.json?.total === 5 && !!d.prepare('SELECT 1 FROM warranties WHERE code=? AND retailer_id=?').get(codes[5], pj.json.user.id), ps.json);
check('partner warranty check', (await par.call(`/api/warranty-check?code=${codes[5]}`)).json?.ok);
const sc = await par.call('/api/scan', { code: codes[6] });
check('partner scan is sale-ready like a retailer', sc.json?.result === 'sale_ready' && sc.json.points === 5, sc.json?.result);
check('a stocked unit can still be sold by a retailer', (await shop.call('/api/sale', { codes: [codes[2]], phone: '9844400004' })).json?.total === 10);
check('the partner role can be set in Member 360', (await boss.call(`/api/admin/member/${oj.json.user.id}/edit`, { changes: { role: 'partner' }, reason: 'is a channel partner' })).json?.changed === 1);
check('members table filters by the new roles', (await boss.call('/api/admin/t/members?f.role=stockist')).json?.total === 1);

// ---------- 9. banners and the bell ----------
const b1 = await boss.call('/api/admin/banners', { title: 'Diwali offer', link: '/me#gifts', roles: ['retailer'], sort: 1 });
check('admin adds a banner', b1.json?.ok);
check('a banner link to another site needs https', (await boss.call('/api/admin/banners', { title: 'x', link: 'javascript:alert(1)' })).status === 400);
check('a banner without an image is not shown', (await shop.call('/api/my/banners')).json.rows.length === 0);
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(800, 1)]);
check('admin uploads the banner image', (await boss.call(`/api/admin/banners/${b1.json.id}/photo`, undefined, { raw: png })).json?.ok);
let bn = (await shop.call('/api/my/banners')).json.rows;
check('retailer sees the banner strip', bn.length === 1 && bn[0].title === 'Diwali offer' && bn[0].link === '/me#gifts');
check('the image loads', (await shop.call(bn[0].image)).status === 200);
check('an electrician does not see a retailer banner', (await par.call('/api/my/banners')).json.rows.length === 0);
await boss.call('/api/admin/banners', { id: b1.json.id, title: 'Diwali offer', roles: ['retailer'], endsOn: '2020-01-01', startsOn: '2019-12-01' });
check('an ended banner is hidden', (await shop.call('/api/my/banners')).json.rows.length === 0);
check('the image needs sign-in', (await client().call(bn[0].image)).status === 401);

const n1 = await boss.call('/api/admin/notices', { title: 'New price list', body: 'Prices change on 1 Dec.', roles: ['retailer', 'partner'] });
const n2 = await boss.call('/api/admin/notices', { title: 'Haryana meet', body: 'Sampur meet on Sunday.', state: 'Rajasthan' });
check('admin posts announcements', n1.json?.ok && n1.json.audience >= 2 && n2.json?.ok, n1.json);
bell = (await shop.call('/api/my/notices')).json;
check('the bell shows his role\'s announcement, not another state\'s', bell.rows.some((r) => r.id === n1.json.id) && !bell.rows.some((r) => r.id === n2.json.id));
const unread = bell.unread;
const mr = await shop.call('/api/my/notices/read', { ids: [n1.json.id] });
check('opening marks it read', mr.json.unread === unread - 1);
check('cannot mark someone else\'s notice', (await shop.call('/api/my/notices/read', { ids: [n2.json.id] })).json.marked === 0);
check('stockist does not get the retailer/partner notice', !(await stk.call('/api/my/notices')).json.rows.some((r) => r.id === n1.json.id));
const an = (await boss.call('/api/admin/notices')).json.rows.find((r) => r.id === n1.json.id);
check('admin sees read counts', an.reads === 1 && an.audience >= 2, an);
await boss.call(`/api/admin/notices/${n1.json.id}/withdraw`, {});
check('a withdrawn notice leaves the bell', !(await par.call('/api/my/notices')).json.rows.some((r) => r.id === n1.json.id));
check('a member cannot post announcements', (await shop.call('/api/admin/notices', { title: 'x' })).status === 403);
const sonu2 = client(); await sonu2.login('9833300001');
check('staff sees the bell of his shop', (await sonu2.call('/api/my/notices')).status === 200);
check('pages open', (await client().call('/pending')).status === 200 && (await client().call('/notices')).status === 200 && (await client().call('/staff')).status === 200);

{
  const before = (await boss.call('/api/admin/notices')).json.rows.length;
  const shopRow = d.prepare('SELECT profile FROM users WHERE id=?').get(shopId);
  let prof = {}; try { prof = JSON.parse(shopRow.profile || '{}') || {}; } catch { prof = {}; }
  d.prepare('UPDATE users SET profile=? WHERE id=?').run(JSON.stringify({ ...prof, state: 'Haryana', district: 'Sampur' }), shopId);
  const r1 = await boss.call('/api/admin/notices/reach?roles=retailer,partner');
  check('reach: counts like a real send', r1.status === 200 && r1.json.ok && r1.json.audience === n1.json.audience, r1.json && { reach: r1.json.audience, sent: n1.json.audience });
  check('reach: lists the states members have', Array.isArray(r1.json.states) && r1.json.states.some((x) => x.v === 'Haryana' && x.n >= 1), r1.json.states);
  const r2 = await boss.call('/api/admin/notices/reach?roles=retailer,partner&state=haryana');
  check('reach: districts follow the state (any case)', r2.json.districts.some((x) => x.v === 'Sampur') && r2.json.audience >= 1, r2.json);
  const r3 = await boss.call('/api/admin/notices/reach?state=Rajasthan');
  check('reach: a state nobody is in reaches 0', r3.json.audience === 0 && r3.json.districts.length === 0, r3.json);
  check('reach: admin only', (await shop.call('/api/admin/notices/reach')).status === 403 && [401, 403].includes((await client().call('/api/admin/notices/reach')).status));
  check('reach: sends nothing', (await boss.call('/api/admin/notices')).json.rows.length === before);
  d.prepare('UPDATE users SET profile=? WHERE id=?').run(shopRow.profile, shopId);
}

server.close(); close();
try { rmSync(dir, { recursive: true, force: true }); } catch { }
console.log(`gaps610: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
