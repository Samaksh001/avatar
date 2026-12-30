// Member 360: points adjust, credit a code, reopen a scan, profile edit audit,
// notes, activity, counts, ledger, payout hold. Throwaway database, no SMS.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'loy-m360-'));
Object.assign(process.env, { SCAN_DATA: dir, SCAN_DEV: '1', OTP_MODE: 'dev', SCAN_ADMIN_PHONES: '9811111111', SCAN_PUBLIC_URL: 'https://scan.example' });
const { app } = await import('../server.mjs');
const { open, close } = await import('../lib/db.mjs');
const { newCode } = await import('../lib/codes.mjs');
const CODE = newCode();
const server = app.listen(0); await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;

let pass = 0, fail = 0;
const check = (name, ok, info = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${name}`, info ?? ''); } };
function client() {
  let cookie = '';
  const call = async (p, body, { method, raw, type = 'image/jpeg' } = {}) => {
    const res = await fetch(base + p, { method: method || (body !== undefined || raw ? 'POST' : 'GET'), redirect: 'manual',
      headers: { ...(cookie ? { cookie } : {}), ...(raw ? { 'Content-Type': type } : body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: raw || (body !== undefined ? JSON.stringify(body) : undefined) });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    const ct = res.headers.get('content-type') || '';
    return { status: res.status, json: ct.includes('json') ? await res.json() : null };
  };
  const login = async (phone, role, join) => { const o = await call('/api/otp', { phone }); return call('/api/login', { phone, otp: o.json.devOtp, role, join }); };
  return { call, login };
}

const boss = client(); await boss.login('9811111111');
const E = client(), R2 = client();
const join = { consent: true, name: 'Ramesh', years: '8', jobs: ['Homes'], brands: ['Avatar'] };
await E.login('9833333311', 'electrician', join);
await R2.login('9844444411', 'retailer', { consent: true, name: 'Sample', shopName: 'Sample Electricals', town: 'Indore', pin: '440001' });
const id = (await E.call('/api/me')).json.user.id, rid = (await R2.call('/api/me')).json.user.id;
const d = open();
const audits = (what) => d.prepare('SELECT * FROM audit WHERE what=? ORDER BY id').all(what).map((a) => ({ ...a, detail: JSON.parse(a.detail || '{}') }));
const avail = async () => (await boss.call(`/api/admin/member/${id}`)).json.kpi.available;

// counts and approve
const c0 = (await boss.call('/api/admin/members/counts')).json;
check('member counts by status', c0.status.pending === 2 && c0.status.all >= 3 && c0.kyc.none === 2, c0);
await boss.call(`/api/admin/people/${id}/approve`, {});
await boss.call(`/api/admin/settings`, { kycForPayout: 0 });

// Member 360 data
const m0 = await boss.call(`/api/admin/member/${id}`);
check('member 360 loads', m0.status === 200 && m0.json.member.name === 'Ramesh' && m0.json.kpi.available === 0 && m0.json.kyc.status === 'none' && Array.isArray(m0.json.reasons));
check('unknown member is 404', (await boss.call('/api/admin/member/99999')).status === 404);
check('member 360 is admin only', (await E.call(`/api/admin/member/${id}`)).status === 403);

// adjust points
check('adjust needs a reason of 5+ letters', (await boss.call(`/api/admin/member/${id}/adjust`, { amount: 100, reason: 'ok' })).status === 400);
check('adjust of 0 refused', (await boss.call(`/api/admin/member/${id}/adjust`, { amount: 0, reason: 'Diwali bonus' })).status === 400);
const a1 = await boss.call(`/api/admin/member/${id}/adjust`, { amount: 250, reason: 'Diwali scheme bonus' });
check('adjust +250 works', a1.status === 200, a1.json);
check('balance goes up by 250', (await avail()) === 250);
const au = audits('points.adjust')[0];
check('adjust is audited with before/after', au && au.detail.id === id && au.detail.amount === 250 && au.detail.before === 0 && au.detail.after === 250, au);
check('negative past zero needs "allow negative"', (await boss.call(`/api/admin/member/${id}/adjust`, { amount: -400, reason: 'Wrong scheme credit' })).status === 400);
const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(400, 32)]);
const pr = await boss.call(`/api/admin/member/${id}/proof`, undefined, { raw: pdf, type: 'application/pdf' });
check('proof PDF uploads', /^kyc-[0-9a-f]{32}\.pdf$/.test(pr.json?.name || ''), pr.json);
const a2 = await boss.call(`/api/admin/member/${id}/adjust`, { amount: -400, reason: 'Wrong scheme credit', allowNegative: true, proof: pr.json.name });
check('negative with allow works, proof kept', a2.status === 200 && (await avail()) === -150 && d.prepare('SELECT proof FROM points WHERE amount=-400').get()?.proof === pr.json.name, a2.json);
check('member sees the reason in history', (await E.call('/api/my/wallet')).json.history.some((h) => /Diwali scheme bonus/.test(h.reason)));
await boss.call(`/api/admin/member/${id}/adjust`, { amount: 150, reason: 'Back to zero for test' });

// ledger with running balance
const led = (await boss.call(`/api/admin/t/ledger?f.user_id=${id}..${id}&sort=n&dir=asc`)).json;
check('ledger has running balance', led.rows.length === 3 && led.rows.map((r) => r.balance).join(',') === '250,-150,0', led.rows?.map((r) => [r.n, r.credit, r.debit, r.balance]));

// credit a code + reopen
const pid = d.prepare("INSERT INTO products(name, category, rlp, electrician_pts, retailer_pts) VALUES ('LED Panel 12W','Lights',400,30,20)").run().lastInsertRowid;
const bid = d.prepare('INSERT INTO batches(product_id, qty) VALUES (?, 2)').run(pid).lastInsertRowid;
d.prepare('INSERT INTO codes(code, product_id, batch_id) VALUES (?,?,?)').run(CODE, pid, bid);
check('credit needs a real code', (await boss.call(`/api/admin/member/${id}/credit`, { code: 'NOPE0000', reason: 'Label torn' })).status >= 400);
const cr = await boss.call(`/api/admin/member/${id}/credit`, { code: CODE, reason: 'Label torn' });
check('credit a code works', cr.status === 200 && d.prepare("SELECT SUM(amount) n FROM points WHERE code=? AND user_id=? AND status!='void'").get(CODE, id).n > 0, cr.json);
check('credit is audited and logged as a scan', audits('points.credit_code').length === 1 && !!d.prepare("SELECT 1 FROM scans WHERE code=? AND ua LIKE 'credited by admin%'").get(CODE));
check('crediting the same code twice refused', (await boss.call(`/api/admin/member/${id}/credit`, { code: CODE, reason: 'Again' })).status === 409);
const ern = (await boss.call(`/api/admin/codes/${CODE}/earners`)).json;
check('code earners listed', ern.rows.length === 1 && ern.rows[0].user_id === id);
check('reopen needs a reason', (await boss.call('/api/admin/codes/reopen', { code: CODE, role: 'electrician' })).status === 400);
const ro = await boss.call('/api/admin/codes/reopen', { code: CODE, role: 'electrician', reason: 'Scanned by the wrong electrician' });
check('reopen works', ro.status === 200, ro.json);
check('reopened rows are void and marked', d.prepare("SELECT COUNT(*) n FROM points WHERE code=? AND (status!='void' OR reopened_at IS NULL)").get(CODE).n === 0 && audits('points.reopen')[0]?.detail.id === id);
check('after reopen nobody holds the code', (await boss.call(`/api/admin/codes/${CODE}/earners`)).json.rows.length === 0);
const cr2 = await boss.call(`/api/admin/member/${id}/credit`, { code: CODE, reason: 'Credit again after reopen' });
check('the code can be earned again after reopen', cr2.status === 200, cr2.json);

// profile edit: only the diff, one audit row per field
const ed = await boss.call(`/api/admin/member/${id}/edit`, { changes: { name: 'Ramesh Kumar', town: 'Indore', district: 'Indore', dob: '1990-04-02', pin: '' } });
check('profile edit saves', ed.status === 200 && ed.json.changed === 4, ed.json);
const me = audits('member.edit');
check('one audit row per changed field with from/to', me.length === 4 && me.find((a) => a.detail.field === 'name')?.detail.from === 'Ramesh' && me.find((a) => a.detail.field === 'name').detail.to === 'Ramesh Kumar' && me.every((a) => a.detail.id === id), me.map((a) => a.detail));
check('unchanged edit writes nothing', (await boss.call(`/api/admin/member/${id}/edit`, { changes: { name: 'Ramesh Kumar' } })).json.changed === 0 && audits('member.edit').length === 4);
check('status change needs a reason', (await boss.call(`/api/admin/member/${id}/edit`, { changes: { status: 'blocked' } })).status === 400);
check('bad date refused', (await boss.call(`/api/admin/member/${id}/edit`, { changes: { dob: '02/04/1990' } })).status === 400);
check('phone taken by another electrician refused', (await (async () => { const X = client(); await X.login('9833333312', 'electrician', join); return boss.call(`/api/admin/member/${id}/edit`, { changes: { phone: '9833333312' } }); })()).status === 409);
const m1 = (await boss.call(`/api/admin/member/${id}`)).json.member;
check('profile fields come back', m1.name === 'Ramesh Kumar' && m1.district === 'Indore' && m1.dob === '1990-04-02');
check('members table shows date of birth', (await boss.call(`/api/admin/t/members?f.id=${id}..${id}&cols=dob`)).json?.rows?.[0]?.dob?.startsWith('1990-04-02') ?? false);
d.prepare("INSERT INTO shops(key, ledger, firm, town) VALUES ('Beta Pipes|Sample Electricals','Sample Electricals','Beta Pipes','Indore')").run();
check('shop search', (await boss.call('/api/admin/shops/search?q=Sample')).json.rows.length === 1);
const sh = await boss.call(`/api/admin/member/${rid}/edit`, { changes: { shop_key: 'Beta Pipes|Sample Electricals' }, reason: 'Matched to Tally ledger' });
check('change shop with reason', sh.status === 200 && d.prepare('SELECT shop_key FROM users WHERE id=?').get(rid).shop_key === 'Beta Pipes|Sample Electricals', sh.json);
check('change shop to a made-up key refused', (await boss.call(`/api/admin/member/${rid}/edit`, { changes: { shop_key: 'nope' }, reason: 'test test' })).status === 400);
const rl = await boss.call(`/api/admin/member/${rid}/edit`, { changes: { role: 'electrician' }, reason: 'Is an electrician really' });
check('change role with reason', rl.status === 200 && d.prepare('SELECT role FROM users WHERE id=?').get(rid).role === 'electrician', rl.json);

// notes and activity
check('empty note refused', (await boss.call(`/api/admin/member/${id}/notes`, { body: '' })).status === 400);
await boss.call(`/api/admin/member/${id}/notes`, { body: 'Called, will send PAN by Monday' });
check('notes listed', (await boss.call(`/api/admin/member/${id}/notes`)).json.rows[0]?.body === 'Called, will send PAN by Monday');
const act = (await boss.call(`/api/admin/member/${id}/activity`)).json.rows;
check('activity merges edits, points, scans and notes', ['member.edit', 'points.adjust', 'points.reopen'].every((w) => act.some((x) => x.what === w)) && act.some((x) => x.kind === 'note') && act.some((x) => x.kind === 'scan'), [...new Set(act.map((x) => x.what || x.kind))]);
check('activity is newest first', act.every((x, i) => !i || String(act[i - 1].at) >= String(x.at)));

await boss.call(`/api/admin/member/${id}/adjust`, { amount: 300, reason: 'Opening balance from the old system' });
await E.call('/api/profile', { upi: 'ramesh@okaxis' });
const rq = await E.call('/api/my/payout', {});
check('payout asked', rq.status === 200, rq.json);
const pz = d.prepare('SELECT id FROM payouts WHERE user_id=? ORDER BY id DESC').get(id).id;
check('hold needs a reason', (await boss.call(`/api/admin/payouts/${pz}`, { status: 'on_hold' })).status === 400);
check('hold with a reason', (await boss.call(`/api/admin/payouts/${pz}`, { status: 'on_hold', ref: 'Checking UPI name' })).status === 200 && d.prepare('SELECT status FROM payouts WHERE id=?').get(pz).status === 'on_hold');
check('held payout counted as waiting', (await boss.call('/api/admin/overview')).json.waiting.payouts === 1);
check('admin payouts list shows KYC status', (await boss.call('/api/admin/payouts')).json.rows.find((p) => p.id === pz)?.kyc_status === 'none');
check('member sees it on hold', (await E.call('/api/my/wallet')).json.payouts[0].status === 'on_hold');
check('approve from hold', (await boss.call(`/api/admin/payouts/${pz}`, { status: 'approved' })).status === 200 && d.prepare('SELECT status FROM payouts WHERE id=?').get(pz).status === 'approved');
check('redemptions label approved as Under process', (await boss.call('/api/admin/t/redemptions')).json.columns.find((c) => c.key === 'status')?.labels?.approved === 'Under process');

// delete-my-data clears notes
await E.call('/api/my/delete', {});
check('delete-my-data removes notes', !d.prepare('SELECT 1 FROM member_notes WHERE user_id=?').get(id));

server.close(); close();
rmSync(dir, { recursive: true, force: true });
console.log(`member360: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
