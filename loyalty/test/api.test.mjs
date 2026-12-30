// The whole server, end to end, on a throwaway database (no SMS is sent:
// SCAN_DEV=1 returns the OTP in the answer).
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'loy-api-'));
Object.assign(process.env, { SCAN_DATA: dir, SCAN_DEV: '1', OTP_MODE: 'dev', SCAN_ADMIN_PHONES: '9811111111', SCAN_BRIDGE_SECRET: 'test-secret', SCAN_PUBLIC_URL: 'https://scan.example' });
const { app } = await import('../server.mjs');
const { signSso } = await import('../lib/auth.mjs');
const { close } = await import('../lib/db.mjs');
const server = app.listen(0); await new Promise((r) => server.once('listening', r));
const oldRules = (db) => { for (const [k, v] of [['retailerPctOfRlp', 0.5], ['electricianPctOfRlp', 1.25], ['electricianNowPct', 70], ['retailerNowPct', 50], ['holdDays', 7], ['holdPoints', 1], ['defaultWarrantyMonths', 12]]) db.prepare('INSERT INTO settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, String(v)); };
oldRules((await import('../lib/db.mjs')).open());
const base = `http://127.0.0.1:${server.address().port}`;

let pass = 0, fail = 0;
const check = (name, ok, info = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${name}`, info); } };
function client() {
  let cookie = '';
  const call = async (p, body, { method, headers = {}, raw } = {}) => {
    const res = await fetch(base + p, { method: method || (body !== undefined || raw ? 'POST' : 'GET'), redirect: 'manual',
      headers: { ...(cookie ? { cookie } : {}), ...(raw ? { 'Content-Type': 'image/jpeg' } : body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: raw || (body !== undefined ? JSON.stringify(body) : undefined) });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    const type = res.headers.get('content-type') || '';
    return { status: res.status, headers: res.headers, json: type.includes('json') ? await res.json() : null, text: type.includes('json') ? '' : await res.text() };
  };
  const login = async (phone, role, join) => { const o = await call('/api/otp', { phone }); return call('/api/login', { phone, otp: o.json.devOtp, role, join }); };
  return { call, login, cookie: () => cookie };
}

// pages and headers
const guest = client();
const home = await guest.call('/');
check('home page', home.status === 200 && home.text.includes('home.js'));
check('strict security headers', /script-src 'self'/.test(home.headers.get('content-security-policy')) && home.headers.get('x-content-type-options') === 'nosniff');
check('a form post from another site is refused', (await guest.call('/api/otp', undefined, { raw: undefined, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, method: 'POST' })).status === 415);
check('admin API needs sign-in', (await guest.call('/api/admin/overview')).status === 401);

// admin by OTP (SCAN_ADMIN_PHONES)
const boss = client();
const bl = await boss.login('9811111111');
check('owner signs in as admin', bl.json?.user?.role === 'admin', bl.json);
check('look script defaults to Showroom', (await guest.call('/js/look.js')).text.includes('d="showroom"'));
check('a wrong look number is refused', (await boss.call('/api/admin/settings', { look: 7 })).status === 400);
await boss.call('/api/admin/settings', { look: 3 });
check('admin sets Passbook for everyone', (await guest.call('/js/look.js')).text.includes('d="passbook"'));
await boss.call('/api/admin/settings', { look: 1, kycForPayout: 0 }); // KYC gate: kyc.test.mjs
const prod = await boss.call('/api/admin/products', { name: 'Avatar 9W LED Bulb', category: 'LED', rlp: 400 });
check('admin adds a product', prod.json?.ok);
await boss.call(`/api/admin/products/${prod.json.id}`, { electricianPts: 6, howTo: 'Switch off the mains before fitting.' });
const batch = await boss.call('/api/admin/batches', { productId: prod.json.id, qty: 5, supplier: 'ABC Lighting', batchNo: 'B-1' });
check('admin makes 5 codes', batch.json?.qty === 5);
const csv = await boss.call(`/api/admin/batches/${batch.json.batchId}/codes.csv`);
const codes = csv.text.split('\n').slice(1).map((l) => l.split(',')[0]);
check('CSV for the printer has links', codes.length === 5 && csv.text.includes('https://scan.example/q/'));
const bid = batch.json.batchId;
check('label studio opens', (await boss.call(`/admin/labels/${bid}`)).status === 200);
check('labels are admin only', (await guest.call(`/admin/labels/${bid}`)).status === 302);
const lab = await boss.call(`/api/admin/batches/${bid}/labels`);
check('Avatar 4x10 sheet is the default', lab.json?.layout?.cols === 4 && lab.json.layout.rows === 10 && lab.json.layout.labelW === 51 && lab.json.layout.pitchY === 29.7);
check('preview has 5 labels', (lab.json?.svg.match(/clip-path=/g) || []).length === 5 && lab.json.pages === 1);
check('with a real web address the labels need no warning', lab.json?.onlyHere === false);
const started = await boss.call(`/api/admin/batches/${bid}/labels?startRow=10&startCol=3`);
check('start on a used sheet spills to page 2', started.json?.pages === 2);
const badL = await boss.call(`/api/admin/batches/${bid}/labels?qr=40`);
check('a QR too big for the label is refused', badL.status === 400 && /does not fit/.test(badL.json?.error));
const { PDFDocument } = await import('pdf-lib');
const pdfRes = await fetch(base + `/admin/labels/${bid}/file?fmt=pdf`, { headers: { cookie: boss.cookie() } });
const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
const pdfDoc = pdfRes.ok ? await PDFDocument.load(pdfBuf) : null;
const ps = pdfDoc?.getPage(0).getSize();
check('PDF is exact A4', ps && Math.abs(ps.width - 595.28) < 0.1 && Math.abs(ps.height - 841.89) < 0.1, ps);
for (const f of ['docx', 'svg']) {
  const r = await fetch(base + `/admin/labels/${bid}/file?fmt=${f}`, { headers: { cookie: boss.cookie() } });
  const b = Buffer.from(await r.arrayBuffer());
  check(`${f} file is a zip package`, r.ok && b.slice(0, 2).toString() === 'PK', r.status);
}
const pr = await boss.call(`/admin/labels/${bid}/file?fmt=print`);
check('print page sizes the paper', pr.status === 200 && pr.text.includes('@page{size:210mm 297mm'));

const tok = signSso({ kind: 'admin', name: 'Owner', bi: 'u1', iat: Date.now(), nonce: 'n-api-00001', exp: Date.now() + 60000 }, 'test-secret');
const sso = await client().call(`/sso?t=${encodeURIComponent(tok)}`);
check('signed link from Avatar signs in', sso.status === 302 && sso.headers.get('location') === '/admin');
check('a forged link is refused', (await client().call(`/sso?t=${encodeURIComponent(signSso({ name: 'x', bi: 'u2', exp: Date.now() + 60000 }, 'wrong'))}`)).status === 401);
check('an old link is refused', (await client().call(`/sso?t=${encodeURIComponent(signSso({ name: 'x', bi: 'u1', exp: Date.now() - 1 }, 'test-secret'))}`)).status === 401);

// dispatch to a shop
const { open } = await import('../lib/db.mjs');
open().prepare("INSERT INTO shops(key, ledger, firm, town) VALUES ('Beta Pipes|Sample Electricals','Sample Electricals','Beta Pipes','Indore')").run();
const disp = await boss.call('/api/admin/dispatch', { shopKey: 'Beta Pipes|Sample Electricals', billNo: 'SE/4471', codes: codes.slice(0, 3) });
check('dispatch saved', disp.json?.done?.length === 3);

// guest scan → genuine; the shop records the sale with the customer's mobile
const g = await guest.call('/api/scan', { code: codes[0].toLowerCase() });
check('guest scan: genuine with the product', g.json?.result === 'genuine' && g.json.product.name === 'Avatar 9W LED Bulb' && g.json.pretty.includes(' ') && g.json.sale === null);
const nope = await guest.call('/api/login', { phone: '9822222222', otp: '000000' });
check('wrong OTP refused', nope.status === 400);
check('no customer accounts: a new number must join as shop or electrician', (await guest.login('9822222222', 'customer', { consent: true, name: 'Anita' })).status === 404);
const shopC = client();
const joinOtp = (await shopC.call('/api/otp', { phone: '9844444444' })).json.devOtp;
const noConsent = await shopC.call('/api/login', { phone: '9844444444', otp: joinOtp, role: 'retailer', join: { name: 'Sample' } });
check('a new account needs consent', noConsent.status === 400 && /agree/.test(noConsent.json.error));
const joined = await shopC.call('/api/login', { phone: '9844444444', otp: joinOtp, role: 'retailer', join: { consent: true, name: 'Sample', shopName: 'Sample Electricals' } });
check('B21: the same code still works after a form mistake', joined.json?.ok === true, joined.json);
check('B21: then the code is used up', (await client().call('/api/login', { phone: '9844444444', otp: joinOtp, role: 'retailer' })).status === 400);
const shopRow = (await boss.call('/api/admin/people?status=pending&role=retailer')).json.rows.find((r) => r.phone === '9844444444');
await boss.call(`/api/admin/people/${shopRow.id}/approve`, { shopKey: 'Beta Pipes|Sample Electricals' });
check('approved shop scan: sale to record', (await shopC.call('/api/scan', { code: codes[0] })).json?.result === 'sale_ready');
const sold = await shopC.call('/api/sale', { codes: [codes[0]], phone: '9822222222', phone2: '9822222222', name: 'Anita' });
check('the shop records the sale: points and the SMS (not sent)', sold.json?.ok && sold.json.total > 0 && sold.json.sms?.status === 'dev', sold.json);
check('old customer routes are gone', (await guest.call('/api/warranty', { code: codes[0] })).status === 404);
open().prepare("INSERT INTO complaints(code, customer_id, problem) VALUES (?,?,?)").run(codes[0], shopRow.id, 'Flickers at night');
check('a shop cannot open admin', (await shopC.call('/api/admin/overview')).status === 403);

// electrician joins (pending), scans, gets approved, earns
const el = client();
const ej = await el.login('9833333333', 'electrician', { consent: true, name: 'Ramesh', years: '8', jobs: ['Homes'], brands: ['Havells', 'Avatar'] });
check('electrician joins as pending', ej.json?.user?.status === 'pending');
const s1 = await el.call('/api/scan', { code: codes[1], lat: 21.40, lng: 79.47 });
check('pending electrician: scan saved for approval', s1.json?.result === 'needs_approval');
const pend = await boss.call('/api/admin/people?status=pending');
const who = pend.json.rows.find((r) => r.phone === '9833333333');
check('owner sees him in approvals', !!who && who.profile.years === '8');
const apr = await boss.call(`/api/admin/people/${who.id}/approve`, {});
check('approval counts his earlier scan', apr.json?.counted === 1, apr.json);
const s2 = await el.call('/api/scan', { code: codes[0], lat: 21.40, lng: 79.47 });
check('electrician earns ₹6 on a sold unit', s2.json?.result === 'earned' && s2.json.total === 6, s2.json);
const wal = await el.call('/api/my/wallet');
check('wallet shows it pending', wal.json?.pending === 6 + 4 && wal.json.waiting === 2, wal.json);
check('cash-out refused below ₹100', (await el.call('/api/my/payout', {})).status === 400);
check('bad UPI refused', (await el.call('/api/profile', { upi: 'not a upi' })).status === 400);
check('good UPI saved', (await el.call('/api/profile', { upi: 'ramesh@okaxis' })).json?.user?.upi === 'ramesh@okaxis');
const site = await el.call('/api/my/sites', { name: 'Sharma house', kind: 'House', rooms: 4, pin: '440001' });
check('electrician adds a site', site.json?.ok);
const sites = await el.call('/api/my/sites');
const q = await el.call(`/api/my/sites/${sites.json.rows[0].id}/quote`);
check('site quote lists Avatar products', q.json?.lines?.length >= 1 && q.json.total > 0, q.json);

// reports and the rest of admin
const ov = await boss.call('/api/admin/overview');
check('overview funnel', ov.json?.made === 5 && ov.json.dispatched === 3 && ov.json.registered === 1 && ov.json.byElectrician === 2, ov.json);
for (const r of ['realSales', 'sellThrough', 'moved', 'electricians', 'failures', 'counterfeits', 'households', 'sites']) {
  const rep = await boss.call(`/api/admin/report/${r}`);
  check(`report ${r}`, rep.json?.ok, rep.json);
}
check('the customer-answers report is gone', (await boss.call('/api/admin/report/answers')).status === 404);
const fails = await boss.call('/api/admin/report/failures');
check('failures per 1,000 by batch', fails.json.data[0]?.complaints === 1 && fails.json.data[0].per1000 === 1000);
const st = await boss.call('/api/admin/report/sellThrough');
check('sell-through for the shop', st.json.data[0]?.shop === 'Sample Electricals' && st.json.data[0].installed === 2, st.json.data);
const set = await boss.call('/api/admin/settings', { holdDays: 5, nonsense: 1 });
check('rules saved, unknown ignored', set.json?.settings?.holdDays === 5);
check('bad rule refused', (await boss.call('/api/admin/settings', { holdDays: -1 })).status === 400);

// cash-out tracking: approve, then paid with the UTR and the transfer date
open().prepare("INSERT INTO points(user_id, code, role, part, amount, status) VALUES (?,?,?,?,?,?)").run(who.id, 'TEST-BONUS', 'electrician', 'bonus', 150, 'available');
const ask = await el.call('/api/my/payout', {});
check('electrician asks for a cash-out', ask.json?.amount === 150, ask.json);
const todayIn = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const payP = (b) => boss.call(`/api/admin/payouts/${ask.json.id}`, b);
check('paid before approval is refused', (await payP({ status: 'paid', utr: '412345678901', paidOn: todayIn })).status === 400);
await payP({ status: 'approved' });
check('paid without a UTR is refused', (await payP({ status: 'paid', paidOn: todayIn })).status === 400);
check('paid with a future date is refused', (await payP({ status: 'paid', utr: '412345678901', paidOn: '2099-01-01' })).status === 400);
check('a member cannot mark it paid', (await el.call(`/api/admin/payouts/${ask.json.id}`, { status: 'paid', utr: '412345678901' })).status === 403);
check('admin marks it paid with UTR and date', (await payP({ status: 'paid', utr: ' 4123 4567 8901 ', paidOn: todayIn })).json?.ok);
const apay = (await boss.call('/api/admin/payouts')).json.rows.find((r) => r.id === ask.json.id);
check('admin list shows the UTR and the date', apay?.utr === '412345678901' && apay.paid_on === todayIn, apay);
const mpay = (await el.call('/api/my/wallet')).json.payouts.find((r) => r.id === ask.json.id);
check('Wallet > Cash-outs shows paid, the date and the UTR', mpay?.status === 'paid' && mpay.paid_on === todayIn && mpay.utr === '412345678901', mpay);

// purchase claims (claimMode)
const pid = prod.json.id;
const bill = (n) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(900, n)]);
const send = (q, raw = bill(9)) => el.call(`/api/my/claims?${new URLSearchParams(q)}`, undefined, { raw });
check('scan mode by default: /api/me says so', (await el.call('/api/me')).json?.rules?.claimMode === 0);
check('scan mode: a claim is refused', (await send({ productId: pid, qty: 2, shop: 'Sample' })).status === 403);
await boss.call('/api/admin/settings', { claimMode: 1 });
check('claimMode stays off even if posted', (await el.call('/api/me')).json?.rules?.claimMode === 0);
check('still no claims after the post', (await send({ productId: pid, qty: 2, shop: 'Sample' })).status === 403);
check('back in scan mode the electrician earns by scanning again', (await el.call('/api/scan', { code: codes[2], lat: 21.40, lng: 79.47 })).json?.result === 'earned');

check('admin: a photo from another site is refused', (await boss.call('/api/admin/gifts', { name: 'Kettle', points: 300, stock: 1, photo: 'https://x.example/k.jpg' })).status === 400);
const gk = await boss.call('/api/admin/gifts', { name: 'Electric kettle', points: 300, stock: 1 });
check('admin adds a gift', gk.json?.ok && gk.json.id, gk.json);
check('a member cannot add gifts', (await el.call('/api/admin/gifts', { name: 'Free', points: 1, stock: 99 })).status === 403);
const notWebp = Buffer.alloc(64); notWebp.write('WEBP', 8);
check('a file that only says WEBP is refused', (await boss.call(`/api/admin/gifts/${gk.json.id}/photo`, undefined, { raw: notWebp })).status === 400);
await boss.call(`/api/admin/gifts/${gk.json.id}/photo`, undefined, { raw: bill(3) });
const gPhoto = (await boss.call('/api/admin/gifts')).json.gifts.find((g) => g.id === gk.json.id)?.photo || '';
check('admin uploads the gift photo; it is served from our own site', /^\/photos\/gift-\d+-[0-9a-f]{8}\.jpg$/.test(gPhoto) && (await guest.call(gPhoto)).status === 200, gPhoto);
open().prepare("INSERT INTO points(user_id, code, role, part, amount, status) VALUES (?,?,?,?,?,?)").run(who.id, 'TEST-GIFT', 'electrician', 'bonus', 700, 'available');
const mg = await el.call('/api/my/gifts');
check('member sees the catalogue and the points ready', mg.json?.gifts?.some((g) => g.id === gk.json.id && g.points === 300) && mg.json.available === 700, mg.json);
check('a guest has no gift page', (await guest.call('/api/my/gifts')).status === 401);
const shipTo = { name: 'Ramesh', phone: '9833333333', address: '12 Civil Lines, near the temple, Indore', pin: '440001' };
const ga = await el.call('/api/my/gifts', { giftId: gk.json.id, points: 1, ...shipTo });
check('gift asked: the server charges the catalogue points', /^GF-\d{5}$/.test(ga.json?.reference || '') && ga.json.points === 300 && ga.json.left === 400, ga.json);
check('points held: wallet shows 400 ready', (await el.call('/api/my/wallet')).json?.available === 400);
const g2 = await el.call('/api/my/gifts', { giftId: gk.json.id, ...shipTo });
check('no stock limit: the same gift can be asked again', g2.json?.ok && g2.json.left === 100, g2.json);
check('…and rejecting it gives the points back', (await boss.call(`/api/admin/gift-orders/${g2.json.id}`, { status: 'rejected', note: 'Asked twice' })).json?.refunded === 300 && (await el.call('/api/my/wallet')).json.available === 400);
check('overview counts gifts waiting', (await boss.call('/api/admin/overview')).json?.waiting?.gifts === 1);
const gOrd = (await boss.call('/api/admin/gifts')).json.orders.find((o) => o.id === ga.json.id);
check('admin sees the request with the address', gOrd?.status === 'requested' && gOrd.address.includes('Civil Lines') && gOrd.pin === '440001', gOrd);
check('a member cannot approve a gift', (await el.call(`/api/admin/gift-orders/${ga.json.id}`, { status: 'approved' })).status === 403);
await boss.call(`/api/admin/gift-orders/${ga.json.id}`, { status: 'approved' });
check('dispatch without tracking is refused', (await boss.call(`/api/admin/gift-orders/${ga.json.id}`, { status: 'dispatched', courier: 'DTDC' })).status === 400);
check('admin marks it dispatched', (await boss.call(`/api/admin/gift-orders/${ga.json.id}`, { status: 'dispatched', courier: 'DTDC', tracking: 'D12345678' })).json?.ok);
const mo = (await el.call('/api/my/gifts')).json.orders.find((o) => o.id === ga.json.id);
check('member sees courier and tracking', mo?.status === 'dispatched' && mo.courier === 'DTDC' && mo.tracking === 'D12345678', mo);
const gb = await el.call('/api/my/gifts', { giftId: gk.json.id, ...shipTo });
check('the member asks again', gb.json?.left === 100, gb.json);
check('admin rejects with a reason: points come back', (await boss.call(`/api/admin/gift-orders/${gb.json.id}`, { status: 'rejected', note: 'Out of this model' })).json?.refunded === 300 && (await el.call('/api/my/wallet')).json.available === 400);

// badges, leaderboard, calculator (all worked out on the server)
const bd = await el.call('/api/my/badges');
check('badges from real scans (claims are off, so 3)', bd.json?.badges?.find((b) => b.id === 'first')?.got === true && bd.json.badges.find((b) => b.id === 'scans10')?.have === 3, bd.json);
const lbd = await el.call('/api/my/leaderboard');
const meRow = lbd.json?.rows?.find((r) => r.you);
check('leaderboard: he is listed with a masked phone', meRow && meRow.phone === '98•••••333' && !JSON.stringify(lbd.json).includes('9833333333'), lbd.json);
check('leaderboard is for members only', (await guest.call('/api/my/leaderboard')).status === 401);
const cpl = await el.call('/api/my/calc');
check('calculator lists products with the electrician rate', cpl.json?.products?.find((p) => p.id === pid)?.rate === 6, cpl.json);
const calc = await el.call('/api/my/calc', { items: [{ productId: pid, qty: 10, rate: 500, points: 99999 }] });
check('calculator: 10 × 6 = 60 points, the phone\'s numbers ignored', calc.json?.total === 60 && calc.json.now === 40 && calc.json.later === 20, calc.json);
check('calculator refuses a bad quantity', (await el.call('/api/my/calc', { items: [{ productId: pid, qty: -3 }] })).status === 400);

// limits and delete-my-data
let limited = false;
for (let i = 0; i < 35; i++) { const r = await guest.call('/api/scan', { code: 'ABCDEFGH1' }); if (r.status === 429) { limited = true; break; } }
check('wrong codes are rate-limited', limited);
const del = await shopC.call('/api/my/delete', {});
check('delete my data', del.json?.ok && (await shopC.call('/api/me')).json.user === null);
const gone = open().prepare("SELECT name, phone FROM users WHERE phone LIKE 'deleted-%'").get();
check('name and phone wiped', gone && gone.name === '');

server.close(); close();
rmSync(dir, { recursive: true, force: true });
console.log(`api: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
