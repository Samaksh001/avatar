import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'loy-sales-'));
Object.assign(process.env, { SCAN_DATA: dir, SCAN_DEV: '1', OTP_MODE: 'dev', SCAN_ADMIN_PHONES: '9811111111', SCAN_BRIDGE_SECRET: 'test-secret-sales', SCAN_PUBLIC_URL: 'https://scan.example' });
const { app } = await import('../server.mjs');
const { signSso } = await import('../lib/auth.mjs');
const { open, close } = await import('../lib/db.mjs');
const Sms = await import('../lib/smsPhone.mjs');
const R = await import('../lib/rules.mjs');
const S = await import('../lib/sales.mjs');
const server = app.listen(0); await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
const d = open();
const oldRules = (db) => { for (const [k, v] of [['retailerPctOfRlp', 0.5], ['electricianPctOfRlp', 1.25], ['electricianNowPct', 70], ['retailerNowPct', 50], ['holdDays', 7], ['holdPoints', 1], ['defaultWarrantyMonths', 12]]) db.prepare('INSERT INTO settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, String(v)); };
oldRules(d);


let pass = 0, fail = 0;
const check = (name, ok, info = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${name}`, info === '' ? '' : JSON.stringify(info).slice(0, 400)); } };
function client(ua) {
  let cookie = '';
  const call = async (p, body) => {
    const res = await fetch(base + p, { method: body !== undefined ? 'POST' : 'GET', redirect: 'manual',
      headers: { ...(cookie ? { cookie } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(ua ? { 'User-Agent': ua } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    const type = res.headers.get('content-type') || '';
    return { status: res.status, headers: res.headers, json: type.includes('json') ? await res.json() : null, text: type.includes('json') ? '' : await res.text() };
  };
  const login = async (phone, role, join) => { const o = await call('/api/otp', { phone }); return call('/api/login', { phone, otp: o.json.devOtp, role, join }); };
  return { call, login };
}
const today = R.ymd(Date.now());
const daysAgo = (n) => R.ymd(Date.now() - n * 86400e3);
const dmy = (x) => x.split('-').reverse().join('-');

// ---------- setup: admin, products, groups, codes ----------
const boss = client();
await boss.login('9811111111');
await boss.call('/api/admin/settings', { kycForPayout: 0 });
const fan = (await boss.call('/api/admin/products', { name: 'Avatar Ceiling Fan 1200mm', category: 'APPLIANCES', rlp: 2400 })).json.id;
const wire = (await boss.call('/api/admin/products', { name: 'Avatar FR Wire 1.5mm', category: 'WIRE', rlp: 1500 })).json.id;
const prods = await boss.call('/api/admin/products');
const pf = prods.json.rows.find((p) => p.id === fan);
const gAppl = prods.json.groups.find((g) => g.src === 'APPLIANCES');
check('a new product goes into the group of its category', pf.group_id === gAppl?.id && gAppl.name === 'Appliances' && !gAppl.parent_id, { pf, gAppl });
// Group default, then sub-group, then the product's own value.
const sub = await boss.call('/api/admin/groups', { name: 'Ceiling fans', parentId: gAppl.id });
check('admin adds a sub-group', sub.json?.ok && sub.json.id);
check('a sub-group cannot go under a sub-group', (await boss.call('/api/admin/groups', { name: 'x', parentId: sub.json.id })).status === 400);
await boss.call(`/api/admin/groups/${gAppl.id}`, { warrantyMonths: 24 });
let eff = (await boss.call('/api/admin/products')).json.rows.find((p) => p.id === fan);
check('group warranty is used when the product has none', eff.warranty === 24 && eff.warrantyOwn === null, eff);
await boss.call(`/api/admin/products/${fan}`, { subGroupId: sub.json.id });
await boss.call(`/api/admin/groups/${sub.json.id}`, { warrantyMonths: 18 });
eff = (await boss.call('/api/admin/products')).json.rows.find((p) => p.id === fan);
check('sub-group wins over group', eff.warranty === 18 && eff.sub_group_id === sub.json.id && eff.group_id === gAppl.id, eff);
await boss.call(`/api/admin/products/${fan}`, { warrantyMonths: 12 });
eff = (await boss.call('/api/admin/products')).json.rows.find((p) => p.id === fan);
check('the product\'s own warranty wins', eff.warranty === 12);
const bulk = await boss.call(`/api/admin/groups/${gAppl.id}/warranty`, { months: 24 });
eff = (await boss.call('/api/admin/products')).json.rows.find((p) => p.id === fan);
check('bulk: set warranty for every product in the group', bulk.json?.products >= 1 && eff.warranty === 24 && eff.warrantyOwn === 24, bulk.json);
const groups = await boss.call('/api/admin/groups');
check('groups list with product counts', groups.json?.rows?.find((g) => g.id === gAppl.id)?.products >= 1);
check('a member cannot edit groups', (await client().call(`/api/admin/groups/${gAppl.id}`, { warrantyMonths: 1 })).status === 401);
await boss.call(`/api/admin/products/${wire}`, { warrantyMonths: 0 });
const gWire = groups.json.rows.find((g) => g.src === 'WIRE');
check('table: products show group, sub-group and warranty', (await boss.call(`/api/admin/t/products?f.name=${encodeURIComponent('Ceiling Fan')}`)).json?.rows?.[0]?.group === 'Appliances');

const mk = async (productId, qty) => {
  const b = await boss.call('/api/admin/batches', { productId, qty, supplier: 'S', batchNo: `B-${productId}-${qty}` });
  return (await boss.call(`/api/admin/batches/${b.json.batchId}/codes.csv`)).text.split('\n').slice(1).map((l) => l.split(',')[0]).filter(Boolean);
};
const fans = await mk(fan, 10);
const wires = await mk(wire, 2);

// ---------- retailers ----------
const shop = client();
await shop.login('9844444444', 'retailer', { consent: true, name: 'Sample', shopName: 'Sample Electricals' });
const shopId = (await boss.call('/api/admin/people?status=pending&role=retailer')).json.rows.find((u) => u.phone === '9844444444').id;
d.prepare("INSERT INTO shops(key, ledger, firm, town) VALUES ('Beta Pipes|Sample Electricals','Sample Electricals','Beta Pipes','Indore')").run();
await boss.call(`/api/admin/people/${shopId}/approve`, { shopKey: 'Beta Pipes|Sample Electricals' });
const other = client();
await other.login('9855555555', 'retailer', { consent: true, name: 'Sharma', shopName: 'Sharma Traders' });
const otherId = (await boss.call('/api/admin/people?status=pending&role=retailer')).json.rows.find((u) => u.phone === '9855555555').id;
await boss.call(`/api/admin/people/${otherId}/approve`, {});

// ---------- the sale ----------
const sc = await shop.call('/api/scan', { code: fans[0] });
check('retailer scan of an unsold unit asks for the customer', sc.json?.result === 'sale_ready' && sc.json.points > 0 && sc.json.saleDate === today && sc.json.backdateDays === 30, sc.json);
check('no points just for scanning', !d.prepare("SELECT 1 FROM points WHERE code=? AND role='retailer'").get(fans[0]));
const noPhone = await shop.call('/api/sale', { codes: [fans[0]], phone: '' });
check('without the mobile: "Type the customer\'s number to get your points"', noPhone.status === 400 && /Type the customer's number/.test(noPhone.json.error));
check('a wrong mobile is refused', (await shop.call('/api/sale', { codes: [fans[0]], phone: '12345', phone2: '12345' })).status === 400);
check('the two numbers must match', /not the same/.test((await shop.call('/api/sale', { codes: [fans[0]], phone: '9876543210', phone2: '9876543211' })).json.error));
check('the shop\'s own number is refused', /not your own/.test((await shop.call('/api/sale', { codes: [fans[0]], phone: '9844444444', phone2: '9844444444' })).json.error));
check('a future date is refused', (await shop.call('/api/sale', { codes: [fans[0]], phone: '9876543210', phone2: '9876543210', saleDate: R.ymd(Date.now() + 2 * 86400e3) })).status === 400);
const tooOld = await shop.call('/api/sale', { codes: [fans[0]], phone: '9876543210', phone2: '9876543210', saleDate: daysAgo(31) });
check('the date of sale goes back at most 30 days', tooOld.status === 400 && /30 days/.test(tooOld.json.error), tooOld.json);
const sale = await shop.call('/api/sale', { codes: [fans[0]], phone: '98765 43210', phone2: '9876543210', name: 'Anita', saleDate: daysAgo(10), remarks: 'Bill 77' });
const w0 = d.prepare('SELECT * FROM warranties WHERE code=?').get(fans[0]);
check('sale recorded: points added', sale.json?.ok && sale.json.total > 0 && sale.json.units[0].points > 0, sale.json);
check('warranty starts on the date of sale for the group months', w0.started_on === daysAgo(10) && w0.base_months === 24 && w0.ends_on === R.addMonths(daysAgo(10), 24) && w0.customer_phone === '9876543210' && w0.customer_name === 'Anita' && w0.retailer_id === shopId && w0.shop_key === 'Beta Pipes|Sample Electricals' && w0.remarks === 'Bill 77', w0);
check('the customer is not an account', !d.prepare("SELECT 1 FROM users WHERE phone='9876543210'").get() && w0.customer_id === null);
check('answer says "SMS to 98•••••210"', sale.json.sms?.to === '98•••••210' && sale.json.phone === '98•••••210', sale.json.sms);
const sms = d.prepare("SELECT * FROM sms_out WHERE kind='warranty' ORDER BY id DESC").get();
check('the SMS is made, English + Hindi, under 160 chars', sms && sms.to_phone === '9876543210' && sms.body.includes(`started ${dmy(daysAgo(10))}`) && sms.body.includes(`valid till ${dmy(w0.ends_on)}`) && sms.body.includes('Shop: Sample Electricals') && /वारंटी/.test(sms.body) && sms.body.length <= 160, sms);
check('in dev nothing is sent: status dev', sms.status === 'dev');
const ph = Sms.pair(d, { code: Sms.newPairCode(d).code, name: 'Test phone' });
const fakePhone = Sms.phoneForToken(d, ph.token);
check('the SMS phone gets nothing to send', fakePhone && Sms.take(d, fakePhone).length === 0);
check('audit has the sale', !!d.prepare("SELECT 1 FROM audit WHERE what='sale'").get());
check('scan log says held (not billed to any shop yet)', d.prepare("SELECT result FROM scans WHERE code=? AND role='retailer' ORDER BY id DESC").get(fans[0])?.result === 'held');

// same unit again
const again = await shop.call('/api/scan', { code: fans[0] });
check('scanning a sold unit shows the sale', again.json?.result === 'sold' && again.json.mine && again.json.sale.soldOn === daysAgo(10) && again.json.sale.phoneMasked === '98•••••210', again.json);
const twice = await other.call('/api/sale', { codes: [fans[0]], phone: '9123456789', phone2: '9123456789' });
check('sold twice: refused with who and when', twice.status === 409 && twice.json.error.includes('Sample Electricals') && twice.json.error.includes(dmy(daysAgo(10))), twice.json);
check('sold twice raises a flag', !!d.prepare("SELECT 1 FROM flags WHERE kind='sold_twice' AND code=?").get(fans[0]));

// multi-scan: several units, one customer, one submit
const c1 = await shop.call('/api/sale/check', { code: fans[1] });
check('multi-scan: a unit is checked before it goes on the list', c1.json?.ok && c1.json.months === 24 && c1.json.points > 0);
check('multi-scan: a sold unit is refused on the list', (await shop.call('/api/sale/check', { code: fans[0] })).status === 409);
const multi = await shop.call('/api/sale', { codes: [fans[1], fans[1], fans[2], wires[0]], phone: '9123456789', phone2: '9123456789', name: 'Ravi' });
check('multi-scan: the same unit twice counts once', multi.json?.ok && multi.json.units.filter((u) => u.code === fans[1]).length === 1, multi.json);
check('multi-scan: three units in one sale', multi.json?.ok && multi.json.units.length === 3 && multi.json.total > 0, multi.json);
const wireRow = d.prepare('SELECT * FROM warranties WHERE code=?').get(wires[0]);
check('a 0-month product: sale recorded, no warranty', wireRow.base_months === 0 && multi.json.units.find((u) => u.code === wires[0]).months === 0);
check('one SMS for the whole sale', d.prepare("SELECT COUNT(*) n FROM sms_out WHERE kind='warranty' AND to_phone='9123456789'").get().n === 1);
const zero = await shop.call('/api/sale', { codes: [wires[1]], phone: '9000012345', phone2: '9000012345' });
check('a 0-month product alone: points, no SMS', zero.json?.ok && zero.json.total > 0 && zero.json.sms === null && !d.prepare("SELECT 1 FROM sms_out WHERE to_phone='9000012345'").get(), zero.json);
check('an electrician cannot record a sale', (await (async () => { const e = client(); await e.login('9866666666', 'electrician', { consent: true, name: 'Ramesh' }); return e.call('/api/sale', { codes: [fans[3]], phone: '9123456789' }); })()).status === 403);

// ---------- the warranty check (a return) ----------
const wc = await shop.call(`/api/warranty-check?code=${fans[0]}`);
check('warranty check by code: in warranty, days left, shop shown', wc.json?.sold && wc.json.sale.inWarranty && wc.json.sale.status === 'active' && wc.json.sale.daysLeft > 600 && wc.json.sale.shop === 'Sample Electricals' && wc.json.sale.phone === '98•••••210', wc.json);
const byPhone = await shop.call('/api/warranty-check?phone=9123456789');
check('warranty check by mobile lists the customer\'s products', byPhone.json?.items?.length === 3 && byPhone.json.items.every((x) => x.phone === '9123456789'), byPhone.json);
const unsold = await shop.call(`/api/warranty-check?code=${fans[5]}`);
check('an unsold unit says not sold', unsold.json?.ok && unsold.json.sold === false && unsold.json.product.name.includes('Ceiling Fan'));
const adminCheck = await boss.call(`/api/warranty-check?code=${fans[1]}`);
check('admin sees the full number and the other products', adminCheck.json?.sale?.phone === '9123456789' && adminCheck.json.others.length === 2, adminCheck.json);
check('a guest cannot use the warranty check', (await client().call(`/api/warranty-check?code=${fans[0]}`)).status === 401);
// an expired one
d.prepare("UPDATE warranties SET started_on=?, ends_on=? WHERE code=?").run(R.addMonths(today, -30), R.addMonths(today, -6), fans[2]);
const exp = await shop.call(`/api/warranty-check?code=${fans[2]}`);
check('an expired warranty says Expired', exp.json?.sale?.status === 'expired' && !exp.json.sale.inWarranty, exp.json);

// ---------- replacement under warranty ----------
check('replacement: an expired old unit is refused', /ended/.test((await shop.call('/api/replace', { old: fans[2], new: fans[6] })).json.error));
check('replacement: the new unit must be unsold', (await shop.call('/api/replace', { old: fans[0], new: fans[1] })).status === 409);
const ptsBefore = d.prepare('SELECT COUNT(*) n FROM points').get().n;
const rp = await shop.call('/api/replace', { old: fans[0], new: fans[6], remarks: 'Motor noise' });
check('replacement: the new unit keeps only the old end date', rp.json?.ok && rp.json.new.endsOn === w0.ends_on && rp.json.new.soldOn === w0.started_on && rp.json.new.replaces === fans[0], rp.json);
check('replacement: the old unit is Claimed', rp.json.old.status === 'claimed' && rp.json.old.replacedBy === fans[6]);
check('replacement: no points for the new unit', d.prepare('SELECT COUNT(*) n FROM points').get().n === ptsBefore);
const rsms = d.prepare("SELECT * FROM sms_out WHERE kind='warranty' ORDER BY id DESC").get();
check('replacement SMS: warranty till the same date, not sent', /replacement/.test(rsms.body) && rsms.body.includes(dmy(w0.ends_on)) && rsms.status === 'dev' && rsms.body.length <= 160, rsms);
check('replacement is in the audit', !!d.prepare("SELECT 1 FROM audit WHERE what='warranty.replace'").get());
check('a claimed unit cannot be sold again', /replaced under warranty/.test((await other.call('/api/sale', { codes: [fans[0]], phone: '9123456789', phone2: '9123456789' })).json.error));
check('a claimed unit cannot be replaced twice', (await shop.call('/api/replace', { old: fans[0], new: fans[7] })).status === 409);
check('the check shows the old one Claimed', (await shop.call(`/api/warranty-check?code=${fans[0]}`)).json.sale.status === 'claimed');

// ---------- the public page (a plain phone camera) ----------
const pub = await client().call('/api/scan', { code: fans[1] });
check('public: genuine, sale date and warranty till, phone masked', pub.json?.result === 'genuine' && pub.json.sale?.soldOn === today && pub.json.sale.phone === '91•••••789' && !JSON.stringify(pub.json).includes('9123456789'), pub.json);
const pub2 = await client().call('/api/scan', { code: fans[8] });
check('public: an unsold unit has no sale', pub2.json?.result === 'genuine' && pub2.json.sale === null && pub2.json.product.warrantyMonths === 24, pub2.json);
check('no customer sign-up any more', (await client().login('9877777777')).status === 404);
check('"customer" is not a role to join', (await client().login('9877777778', 'customer', { consent: true, name: 'X' })).status === 404);
check('old customer routes are gone', (await client().call('/api/my/home')).status === 404 || (await client().call('/api/my/home')).status === 401);

// ---------- My warranties and the month ----------
const hist = await shop.call('/api/my/warranties');
check('history: every unit the shop sold', hist.json?.rows?.length === 6 && hist.json.counts.claimed === 1 && hist.json.counts.expired === 1, hist.json?.counts);
check('history: status Claimed filter', (await shop.call('/api/my/warranties?status=claimed')).json.rows.map((r) => r.code).join() === fans[0]);
check('history: Expired filter', (await shop.call('/api/my/warranties?status=expired')).json.rows.length === 1);
check('history: Active filter leaves out claimed/expired/no-warranty', (await shop.call('/api/my/warranties?status=active')).json.rows.length === 2);
d.prepare('UPDATE warranties SET ends_on=? WHERE code=?').run(R.ymd(Date.now() + 10 * 86400e3), fans[1]);
check('history: Expiring in 30 days', (await shop.call('/api/my/warranties?status=expiring')).json.rows.map((r) => r.code).join() === fans[1]);
check('history: product search', (await shop.call('/api/my/warranties?q=wire')).json.rows.length === 2);
check('history: date range (the replacement keeps the old sale date)', (await shop.call(`/api/my/warranties?from=${daysAgo(12)}&to=${daysAgo(8)}`)).json.rows.map((r) => r.code).sort().join() === [fans[0], fans[6]].sort().join());
const summ = await shop.call('/api/my/warranties?view=summary');
check('history: summary counts by product', summ.json?.view === 'summary' && summ.json.rows.find((r) => r.name.includes('Fan'))?.units === 4 && summ.json.rows.find((r) => r.name.includes('Wire'))?.units === 2, summ.json?.rows);
check('another shop sees none of these', (await other.call('/api/my/warranties')).json.rows.length === 0);
const dash = await shop.call('/api/my/dashboard');
check('month: units, points, claims, expiring', dash.json?.units === 5 && dash.json.claims === 1 && dash.json.points > 0 && dash.json.expiring === 1 && dash.json.month === today.slice(0, 7), dash.json);
const prev = R.addMonths(today.slice(0, 7) + '-01', -1).slice(0, 7);
check('month: last month is empty', (await shop.call(`/api/my/dashboard?month=${prev}`)).json.units === 0);

// ---------- admin: Sales & warranty table ----------
const tab = await boss.call('/api/admin/t/warranties');
check('admin Sales & warranty table', tab.json?.rows?.length === 6 && tab.json.rows.some((r) => r.status === 'Claimed') && tab.json.rows.some((r) => r.shop === 'Sample Electricals' && r.customer_phone === '9876543210'), tab.json?.rows?.[0]);
check('approvals have no customer tab', !('customer' in ((await boss.call('/api/admin/approvals')).json?.counts || {})));

const SECRET = process.env.SCAN_BRIDGE_SECRET;
const tok = (over = {}) => signSso({ v: 1, ledger: 'Verma Lights', firm: 'Beta Pipes', name: 'Verma', mobile: '9811122233', town: 'Tonk', iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 120, nonce: `n-${Math.random().toString(36).slice(2)}`, ...over }, SECRET);
const app1 = client('Mozilla/5.0 AvatarShopApp/1.0');
const t1 = tok();
const go = await app1.call(`/sso?t=${encodeURIComponent(t1)}&next=${encodeURIComponent('/sales')}`);
check('good token: signed in, sent to next', go.status === 302 && go.headers.get('location') === '/sales', go.status);
const me = await app1.call('/api/me');
check('the shop is an approved retailer with the Tally key', me.json?.user?.role === 'retailer' && me.json.user.status === 'approved' && d.prepare('SELECT shop_key FROM users WHERE id=?').get(me.json.user.id).shop_key === 'Beta Pipes|Verma Lights', me.json);
check('sso.login is in the audit', !!d.prepare("SELECT 1 FROM audit WHERE what='sso.login'").get());
check('replay: the same link twice is refused', (await client().call(`/sso?t=${encodeURIComponent(t1)}`)).status === 401);
const bad = t1.slice(0, -3) + (t1.endsWith('AAA') ? 'BBB' : 'AAA');
check('bad signature is refused', (await client().call(`/sso?t=${encodeURIComponent(bad)}`)).status === 401);
check('a link signed with another key is refused', (await client().call(`/sso?t=${encodeURIComponent(signSso({ v: 1, ledger: 'X', firm: 'Y', exp: Math.floor(Date.now() / 1000) + 60, nonce: 'abcdefgh1' }, 'wrong-key'))}`)).status === 401);
check('expired is refused', (await client().call(`/sso?t=${encodeURIComponent(tok({ exp: Math.floor(Date.now() / 1000) - 5 }))}`)).status === 401);
check('a link valid for hours is refused', (await client().call(`/sso?t=${encodeURIComponent(tok({ exp: Math.floor(Date.now() / 1000) + 7200 }))}`)).status === 401);
const evil = await client().call(`/sso?t=${encodeURIComponent(tok())}&next=${encodeURIComponent('//evil.com')}`);
check('next=//evil.com is refused (goes to /me)', evil.status === 302 && evil.headers.get('location') === '/me', evil.headers.get('location'));
const evil2 = await client().call(`/sso?t=${encodeURIComponent(tok())}&next=${encodeURIComponent('https://evil.com/x')}`);
check('next=https://evil.com is refused', evil2.headers.get('location') === '/me');
const again2 = client(); await again2.call(`/sso?t=${encodeURIComponent(tok())}`);
check('the same shop again: the same account', (await again2.call('/api/me')).json.user.id === me.json.user.id);
// A retailer who joined with that phone is linked, not duplicated.
const linked = client(); await linked.call(`/sso?t=${encodeURIComponent(tok({ ledger: 'Sharma Traders', mobile: '9855555555' }))}`);
check('linked by phone to the existing retailer', (await linked.call('/api/me')).json.user.id === otherId);
d.prepare("UPDATE users SET status='blocked' WHERE id=?").run(otherId);
check('a blocked shop cannot sign in', (await client().call(`/sso?t=${encodeURIComponent(tok({ ledger: 'Sharma Traders', mobile: '9855555555' }))}`)).status === 403);
check('a v1 link with no shop never becomes an admin', (await client().call(`/sso?t=${encodeURIComponent(tok({ ledger: '' }))}`)).status === 400);
const adminSso = await client().call(`/sso?t=${encodeURIComponent(signSso({ kind: 'admin', name: 'Owner', bi: 'u1', iat: Date.now(), nonce: 'n-sales-0001', exp: Date.now() + 60e3 }, SECRET))}`);
check('the admin link works', adminSso.status === 302 && adminSso.headers.get('location') === '/admin');
const page = await app1.call('/check');
check('warranty check page is served', page.status === 200 && page.text.includes('check.js'));

// unit-level: remaining text
check('remaining: "1 month 5 days"', S.remainingText('2026-01-10', '2026-02-15') === '1 month 5 days', S.remainingText('2026-01-10', '2026-02-15'));
check('phone mask', S.maskPhone('9876543210') === '98•••••210');

server.close(); close(); rmSync(dir, { recursive: true, force: true });
console.log(`sales: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
