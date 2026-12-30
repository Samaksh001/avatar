// Admin v3: multi-product label job (one batch per product, one PDF), the code
// page, overview, approvals and the help desk inbox. Throwaway database, no SMS.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';

const dir = mkdtempSync(path.join(tmpdir(), 'loy-v3-'));
Object.assign(process.env, { SCAN_DATA: dir, SCAN_DEV: '1', OTP_MODE: 'dev', SCAN_ADMIN_PHONES: '9811111111', SCAN_PUBLIC_URL: 'https://scan.example' });
const { app } = await import('../server.mjs');
const { open, close } = await import('../lib/db.mjs');
const server = app.listen(0); await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;

let pass = 0, fail = 0;
const check = (name, ok, info = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${name}`, info ?? ''); } };
function client() {
  let cookie = '';
  const call = async (p, body) => {
    const res = await fetch(base + p, { method: body !== undefined ? 'POST' : 'GET', redirect: 'manual',
      headers: { ...(cookie ? { cookie } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    const ct = res.headers.get('content-type') || '';
    return { status: res.status, type: ct, json: ct.includes('json') ? await res.json() : null, buf: ct.includes('json') ? null : Buffer.from(await res.arrayBuffer()) };
  };
  const login = async (phone, role, join) => { const o = await call('/api/otp', { phone }); return call('/api/login', { phone, otp: o.json.devOtp, role, join }); };
  return { call, login, cookie: () => cookie };
}

const d = open();
const add = d.prepare("INSERT INTO products(item_code, name, category, rlp) VALUES (?,?,?,?)");
const P = [add.run('F1', 'FAN BOX 3INCH', 'FAN BOX', 40).lastInsertRowid, add.run('L9', 'LED BULB 9W', 'LED', 90).lastInsertRowid, add.run('S6', 'SWITCH 6A', 'SWITCH', 30).lastInsertRowid].map(Number);

const boss = client(); await boss.login('9811111111');
const E = client();
await E.login('9833333322', 'electrician', { consent: true, name: 'Suresh', years: '5', jobs: ['Homes'], brands: ['Avatar'] });

// product type-ahead
const s1 = await boss.call('/api/admin/products/search?q=led');
check('type-ahead finds LED', s1.status === 200 && s1.json.rows[0]?.id === P[1], s1.json);
check('type-ahead by item code', (await boss.call('/api/admin/products/search?q=S6')).json.rows[0]?.id === P[2]);

// label job: 3 products, 45 + 30 + 10 = 85 labels
check('job needs a product', (await boss.call('/api/admin/label-jobs', { items: [] })).status === 400);
check('job refuses bad qty', (await boss.call('/api/admin/label-jobs', { items: [{ productId: P[0], qty: 0 }] })).status === 400);
check('job refuses unknown product', (await boss.call('/api/admin/label-jobs', { items: [{ productId: 99999, qty: 5 }] })).status === 400);
check('job is admin only', (await E.call('/api/admin/label-jobs', { items: [{ productId: P[0], qty: 5 }] })).status === 403);
const job = await boss.call('/api/admin/label-jobs', { items: [{ productId: P[0], qty: 45 }, { productId: P[1], qty: 30 }, { productId: P[2], qty: 10 }], supplier: 'Test print', batchNo: 'T-1' });
check('job made', job.status === 200 && job.json.total === 85 && job.json.items.length === 3, job.json);
const bids = job.json.items.map((i) => i.batchId);
check('one batch per product', new Set(bids).size === 3 && bids.every((b) => b > 0));
const per = bids.map((b) => d.prepare('SELECT COUNT(*) n FROM codes WHERE batch_id=?').get(b).n);
check('codes per batch 45/30/10', per.join() === '45,30,10', per);
const prods = bids.map((b) => d.prepare('SELECT product_id p FROM batches WHERE id=?').get(b).p);
check('each batch has its product', prods.join() === P.join(), prods);
const list = await boss.call('/api/admin/label-jobs');
check('job list shows the job', list.json.rows[0]?.id === job.json.id && list.json.rows[0].total === 85);

const lj = await boss.call(`/api/admin/batches/j${job.json.id}/labels`);
check('job preview: 3 pages of 40', lj.status === 200 && lj.json.pages === 3 && lj.json.perPage === 40 && lj.json.job?.id === job.json.id, lj.json && { pages: lj.json.pages, perPage: lj.json.perPage });
const last = await boss.call(`/api/admin/batches/j${job.json.id}/labels?page=3`);
check('last page has 5 labels', (last.json.svg.match(/<path /g) || []).length >= 5 && last.json.page === 3);
const pdf = await boss.call(`/admin/labels/j${job.json.id}/file?fmt=pdf`);
check('job PDF downloads', pdf.status === 200 && pdf.type.includes('pdf'), pdf.status);
const doc = await PDFDocument.load(pdf.buf);
check('job PDF has 3 pages', doc.getPageCount() === 3, doc.getPageCount());
const [w, h] = [doc.getPage(0).getWidth(), doc.getPage(0).getHeight()];
check('job PDF is A4', Math.abs(w - 595.28) < 1 && Math.abs(h - 841.89) < 1, [w, h]);
check('unknown job is 404', (await boss.call('/admin/labels/j9999/file?fmt=pdf')).status === 404);

// the code page
const code = d.prepare('SELECT code FROM codes WHERE batch_id=? ORDER BY rowid LIMIT 1').get(bids[1]).code;
const cp = await boss.call(`/api/admin/code/${code}`);
check('code page loads', cp.status === 200 && cp.json.known && cp.json.product.id === P[1] && cp.json.batch.id === bids[1] && cp.json.batch.job === job.json.id, cp.json);
check('code page: no scans yet', Array.isArray(cp.json.scans) && cp.json.scans.length === 0 && cp.json.dispatch === null);
check('code page: lower case works', (await boss.call(`/api/admin/code/${code.toLowerCase()}`)).json.code === code);
check('unknown code is 404', (await boss.call('/api/admin/code/ZZZZZZZZZ')).status === 404);
check('code page is admin only', (await E.call(`/api/admin/code/${code}`)).status === 403);
const pp = await boss.call(`/api/admin/product/${P[0]}`);
check('product page counts printed codes', pp.status === 200 && pp.json.counts?.codes === 45, pp.json?.counts);
const bp = await boss.call(`/api/admin/batch/${bids[2]}`);
check('batch page knows its job', bp.status === 200 && bp.json.batch.job === job.json.id && bp.json.batch.qty === 10, bp.json?.batch);

// overview, approvals, inbox
const home = await boss.call('/api/admin/home');
check('overview loads', home.status === 200 && Array.isArray(home.json.needs) && Array.isArray(home.json.latest) && Array.isArray(home.json.top) && Array.isArray(home.json.weeks), home.json && Object.keys(home.json));
check('overview: an approval is waiting', home.json.needs.some((n) => /approv/i.test(JSON.stringify(n))), home.json.needs);
const ap = await boss.call('/api/admin/approvals');
check('approvals: electrician tab counts 1', ap.status === 200 && ap.json.counts.electrician === 1 && ap.json.rows.some((r) => r.name === 'Suresh'), ap.json.counts);
check('approvals is admin only', (await E.call('/api/admin/approvals')).status === 403);
await E.call('/api/my/help', { topic: 'points', text: 'My points are not showing after the scan.' });
const ib = await boss.call('/api/admin/inbox');
check('inbox shows the question', ib.status === 200 && ib.json.rows.length === 1 && Array.isArray(ib.json.topics), ib.json);
check('inbox search misses', (await boss.call('/api/admin/inbox?q=kettle')).json.rows.length === 0);

{
  const put = async (who, body) => {
    const res = await fetch(base + '/api/admin/labels/calibration', { method: 'PUT', headers: { 'Content-Type': 'application/json', ...(who ? { cookie: who } : {}) }, body: JSON.stringify(body) });
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  const g0 = await boss.call('/api/admin/labels/calibration');
  check('calibration: none saved at first', g0.status === 200 && g0.json.calibration === null && g0.json.presets.includes('a4-3x8') && g0.json.defaultPreset === 'a4-4x10', g0.json);
  check('calibration: members cannot read it', (await E.call('/api/admin/labels/calibration')).status === 403);
  check('calibration: needs sign-in to save', [401, 403].includes((await put('', { preset: 'a4-3x8' })).status));
  check('calibration: members cannot save it', (await put(E.cookie(), { preset: 'a4-3x8' })).status === 403);
  check('calibration: an unknown sheet is refused', (await put(boss.cookie(), { preset: 'nope' })).status === 400);
  check('calibration: a silly size is refused', (await put(boss.cookie(), { preset: 'a4-3x8', fine: { 'a4-3x8': { labelW: -4 } } })).status === 400);
  const sv = await put(boss.cookie(), { preset: 'a4-3x8', dx: 1.5, dy: 99 });
  check('calibration: saves the sheet and the nudge (clamped)', sv.status === 200 && sv.json.calibration.preset === 'a4-3x8' && sv.json.calibration.dx === 1.5 && sv.json.calibration.dy === 10, sv.json);
  check('calibration: read back', (await boss.call('/api/admin/labels/calibration')).json.calibration?.preset === 'a4-3x8');
  // 85 labels: 3 x 8 = 24 a page gives 4 pages; the link that names its sheet keeps 3.
  const plain = await PDFDocument.load((await boss.call(`/admin/labels/j${job.json.id}/file?fmt=pdf`)).buf);
  check('calibration: a plain PDF link prints on the saved sheet', plain.getPageCount() === 4, plain.getPageCount());
  const named = await PDFDocument.load((await boss.call(`/admin/labels/j${job.json.id}/file?fmt=pdf&preset=a4-4x10`)).buf);
  check('calibration: a link that names its sheet keeps it', named.getPageCount() === 3, named.getPageCount());
  check('calibration: the preview follows it too', (await boss.call(`/api/admin/batches/j${job.json.id}/labels`)).json.perPage === 24);
}
{
  const er = await boss.call(`/api/admin/codes/${code}/earners`);
  check('earners: says there is no sale yet', er.status === 200 && Array.isArray(er.json.rows) && er.json.sale === null, er.json);
}

{
  const sms = await boss.call('/api/admin/sms');
  check('sms page data: phones, two budgets', sms.status === 200 && Array.isArray(sms.json.phones) && typeof sms.json.codes?.lastHour === 'number' && typeof sms.json.notices?.dayMax === 'number', sms.json && Object.keys(sms.json));
  const add = await boss.call('/api/admin/people', { phone: '9811100077', name: 'Office Ravi', role: 'admin' });
  check('owner adds an office admin', add.status === 200, add.json);
  const ravi = client(); await ravi.login('9811100077');
  const me = await ravi.call('/api/me');
  check('a new office admin starts as staff', me.json.user?.role === 'admin' && me.json.user.adminLevel === 'staff', me.json.user);
  check('staff admin cannot make an SMS pairing code', (await ravi.call('/api/admin/sms/pair-code', {})).status === 403);
  check('staff admin cannot remove an SMS phone', (await ravi.call('/api/admin/sms/1/remove', {})).status === 403);
  check('staff admin still sees the SMS page', (await ravi.call('/api/admin/sms')).status === 200);
  check('staff admin cannot switch levels', (await ravi.call(`/api/admin/people/${me.json.user.id}/level`, { level: 'owner' })).status === 403);
  const pc = await boss.call('/api/admin/sms/pair-code', {});
  check('owner makes a pairing code', pc.status === 200 && pc.json.code, pc.json);
  check('owner: removing a phone that is not there says 0', (await boss.call('/api/admin/sms/99999/remove', {})).json?.removed === 0);
  const up = await boss.call(`/api/admin/people/${me.json.user.id}/level`, { level: 'owner' });
  check('owner makes him an owner', up.status === 200 && up.json.adminLevel === 'owner', up.json);
  check('now he may make a pairing code', (await ravi.call('/api/admin/sms/pair-code', {})).status === 200);
}

{
  const eid = d.prepare("SELECT id FROM users WHERE phone='9833333322' AND role='electrician'").get().id;
  const ke = await boss.call(`/api/admin/kyc/${eid}`, { pan: 'ABCDE1234F', panName: 'SURESH KUMAR' });
  check('pan: admin KYC edit saves it', ke.status === 200 && d.prepare('SELECT pan FROM kyc WHERE user_id=?').get(eid)?.pan === 'ABCDE1234F', ke.json);
  check('pan: the KYC edit answer is masked', ke.json?.kyc?.pan === '••••••234F' && !JSON.stringify(ke.json).includes('ABCDE1234F'), ke.json?.kyc);
  const m360 = await boss.call(`/api/admin/member/${eid}`);
  check('pan: Member 360 shows only the last 4', m360.status === 200 && m360.json.member.pan === '••••••234F' && m360.json.member.hasPan === true && m360.json.kyc.pan === '••••••234F', [m360.json.member?.pan, m360.json.kyc?.pan]);
  check('pan: the full PAN is nowhere in Member 360', !JSON.stringify(m360.json).includes('ABCDE1234F'));
  check('pan: the KYC read is masked too', (await boss.call(`/api/admin/kyc/${eid}`)).json.kyc.pan === '••••••234F');
  const before = d.prepare("SELECT COUNT(*) n FROM audit WHERE what='kyc.reveal'").get().n;
  const rv = await boss.call(`/api/admin/kyc/${eid}/reveal`, { field: 'pan' });
  check('pan: Reveal gives the full PAN', rv.status === 200 && rv.json.pan === 'ABCDE1234F', rv.json);
  check('pan: Reveal is in the audit log', d.prepare("SELECT COUNT(*) n FROM audit WHERE what='kyc.reveal'").get().n === before + 1);
  check('pan: a member cannot Reveal', (await E.call(`/api/admin/kyc/${eid}/reveal`, { field: 'pan' })).status === 403);
  const ed = await boss.call(`/api/admin/member/${eid}/edit`, { changes: { pan: 'ABCDE1234G' }, reason: 'Typo' });
  check('pan: the profile edit still saves a new PAN', ed.status === 200 && ed.json.changed === 1 && d.prepare('SELECT pan FROM users WHERE id=?').get(eid).pan === 'ABCDE1234G', ed.json);
  check('pan: the edit answer is masked', ed.json?.member?.pan === '••••••234G');
  check('pan: a masked value is never saved', (await boss.call(`/api/admin/member/${eid}/edit`, { changes: { pan: '••••••234G' }, reason: 'x' })).status === 400);
}
{
  const st = await boss.call('/api/admin/settings');
  const r = st.json.ranges || {}, df = st.json.defaults || {};
  check('settings: ranges for the new rules', JSON.stringify(r.gpsAccuracyM) === '[10,5000]' && JSON.stringify(r.customerDailySales) === '[1,500]' && JSON.stringify(r.adjustApproveAbove) === '[0,100000]', r);
  check('settings: defaults for the new rules', df.gpsAccuracyM === 150 && df.customerDailySales === 10 && df.adjustApproveAbove === 5000, df);
}
{
  const eid = d.prepare("SELECT id FROM users WHERE phone='9833333322' AND role='electrician'").get().id;
  d.prepare("UPDATE users SET status='approved' WHERE id=?").run(eid);
  const big = await boss.call(`/api/admin/member/${eid}/adjust`, { amount: 6000, reason: 'Old balance' });
  check('adjust: above the limit it waits', big.status === 200 && big.json.pending === true, big.json);
  const ls = await boss.call('/api/admin/adjustments');
  const row = (ls.json.rows || []).find((x) => x.user_id === eid);
  check('adjust: listed with member, amount, reason and who asked', row && row.amount === 6000 && row.reason === 'Old balance' && row.name === 'Suresh' && 'made_by_name' in row && 'proof' in row, row);
  const ravi = client(); await ravi.login('9811100077');
  check('adjust: the maker cannot approve his own while there is a second owner', (await boss.call(`/api/admin/adjustments/${row.id}`, { status: 'approved' })).status === 403);
  d.prepare("UPDATE users SET admin_level='staff' WHERE phone='9811100077' AND role='admin'").run();
  check('adjust: a staff admin cannot approve', (await ravi.call(`/api/admin/adjustments/${row.id}`, { status: 'approved' })).status === 403);
  d.prepare("UPDATE users SET admin_level='owner' WHERE phone='9811100077' AND role='admin'").run();
  const ok = await ravi.call(`/api/admin/adjustments/${row.id}`, { status: 'approved' });
  check('adjust: the second owner approves it', ok.status === 200 && ok.json.status === 'available', ok.json);
  check('adjust: it leaves the waiting list', !((await boss.call('/api/admin/adjustments')).json.rows || []).some((x) => x.id === row.id));
}
{
  const pg = await boss.call('/api/admin/payouts?limit=100&page=1');
  check('payouts: page answer has total, page and pages', pg.status === 200 && pg.json.page === 1 && typeof pg.json.pages === 'number' && typeof pg.json.total === 'number' && pg.json.limit === 100, pg.json && { ...pg.json, rows: undefined });
  const { TABLES } = await import('../lib/tables.mjs');
  const kind = TABLES.flags.columns.find((c) => c.key === 'kind');
  const want = ['not_dispatched', 'other_firm', 'via_distributor', 'shop_unmatched', 'customer_limit', 'no_location', 'same_person', 'same_pan', 'sold_twice'];
  check('flags: every new kind can be filtered and has a name', want.every((k) => kind.options.includes(k) && kind.labels[k]), want.filter((k) => !kind.options.includes(k) || !kind.labels[k]));
}
server.close(); close();
console.log(`adminv3: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
