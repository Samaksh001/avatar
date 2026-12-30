// Our own SMS phone, end to end on a throwaway database: a fake "phone"
// pairs, waits for work, gets the sign-in code, reports it sent. No SMS leaves
// this PC (the phone here is this test).
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'loy-smsphone-'));
Object.assign(process.env, { SCAN_DATA: dir, OTP_MODE: 'phone', SCAN_ADMIN_PHONES: '9811111111', SCAN_BRIDGE_SECRET: 'test-secret-test-secret-123', SCAN_PUBLIC_URL: 'https://scan.example' });
delete process.env.SCAN_DEV;
const { app } = await import('../server.mjs');
const { open, sqlNow } = await import('../lib/db.mjs');
const Sms = await import('../lib/smsPhone.mjs');
const server = app.listen(0); await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
const d = open();

let pass = 0, fail = 0;
const check = (name, ok, info = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${name}`, info); } };
const post = async (p, body, headers = {}) => { const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body || {}) }); return { status: r.status, j: await r.json().catch(() => ({})) }; };

// 1. Nobody paired: a customer asking for a code gets a clear answer, nothing queued.
let r = await post('/api/otp', { phone: '9822222222' });
check('no phone: 503', r.status === 503 && /not working/.test(r.j.error), r);
check('no phone: nothing queued', d.prepare('SELECT COUNT(*) n FROM sms_out').get().n === 0);

r = await post('/api/otp', { phone: '9811111111' });
check('owner told to come in from Avatar', r.status === 503 && /from Avatar/.test(r.j.error), r);

// 2. Pairing: wrong code refused; right code gives a token once.
r = await post('/api/sms-phone/pair', { code: 'ABCD-EFGH' });
check('bad pair code', r.status === 400, r);
const pc = Sms.newPairCode(d);
check('pair code shape', /^[0-9A-Z]{4}-[0-9A-Z]{4}$/.test(pc.code), pc);
r = await post('/api/sms-phone/pair', { code: pc.code.toLowerCase(), name: 'Owner iQOO', version: '1.0.0' });
check('pair ok', r.status === 200 && r.j.token?.length === 64, r);
const token = r.j.token;
const auth = { Authorization: `Bearer ${token}` };
r = await post('/api/sms-phone/pair', { code: pc.code });
check('pair code works once', r.status === 400, r);

// 3. Unpaired phone can't take work.
r = await post('/api/sms-phone/next', { waitMs: 0 }, { Authorization: 'Bearer ' + 'x'.repeat(64) });
check('unknown token 401', r.status === 401, r);

// 4. The phone waits; a customer asks for a code; the wait ends with the job.
const t0 = Date.now();
const waiting = post('/api/sms-phone/next', { waitMs: 20000, battery: 81, version: '1.0.0' }, auth);
await new Promise((res) => setTimeout(res, 300));
r = await post('/api/otp', { phone: '9822222222' });
check('otp queued', r.status === 200 && r.j.ok && !r.j.devOtp, r);
const got = await waiting;
check('wait ended quickly', Date.now() - t0 < 5000, Date.now() - t0);
const job = got.j.jobs?.[0];
check('one job', got.j.jobs?.length === 1, got.j);
check('job to +91', job?.to === '+919822222222', job);
const otp = job?.body.match(/^(\d{6}) is your Avatar Loyalty code/)?.[1];
check('job has the code', !!otp, job);

// 5. The code really signs the member in.
r = await post('/api/login', { phone: '9822222222', otp, role: 'electrician', join: { name: 'Test', consent: true } });
check('code signs in', r.status === 200 && r.j.ok, r);

// 6. Phone reports sent: text wiped, status sent.
r = await post('/api/sms-phone/done', { id: job.id, ok: true }, auth);
check('done ok', r.j.updated === 1, r);
const row = d.prepare('SELECT * FROM sms_out WHERE id=?').get(job.id);
check('sent + text wiped', row.status === 'sent' && row.body === '', row);
r = await post('/api/sms-phone/done', { id: job.id, ok: true }, auth);
check('done twice changes nothing', r.j.updated === 0, r);

// 7. A failed send is recorded with its reason.
await post('/api/otp', { phone: '9833333333' });
let n = await post('/api/sms-phone/next', { waitMs: 0 }, auth);
await post('/api/sms-phone/done', { id: n.j.jobs[0].id, ok: false, error: 'RESULT_ERROR_NO_SERVICE' }, auth);
check('failed recorded', d.prepare('SELECT status, error FROM sms_out WHERE id=?').get(n.j.jobs[0].id).error === 'RESULT_ERROR_NO_SERVICE');

// 8. A code older than 10 minutes is dropped, never sent late.
d.prepare("INSERT INTO sms_out(to_phone, body, created_at) VALUES ('9844444444','old',?)").run(sqlNow(Date.now() - 11 * 60e3));
n = await post('/api/sms-phone/next', { waitMs: 0 }, auth);
check('old code not sent', !n.j.jobs.some((j) => j.to.endsWith('9844444444')), n.j);
check('old code expired', d.prepare("SELECT status FROM sms_out WHERE to_phone='9844444444'").get().status === 'expired');

// 9. A job the phone took but never answered goes back once after 2 minutes.
const id9 = Sms.enqueue(d, { to: '9855555555', body: 'x' });
const phone = d.prepare('SELECT * FROM sms_phones').get();
Sms.take(d, phone);
check('not handed twice at once', Sms.take(d, phone).length === 0);
check('stuck job retried', Sms.take(d, phone, Date.now() + 130e3).some((j) => j.id === id9));
check('only once', Sms.take(d, phone, Date.now() + 300e3).length === 0);

// 10. Phone silent for over 90 s = offline: customers get the clear message.
d.prepare('UPDATE sms_phones SET last_seen=?').run(sqlNow(Date.now() - 100e3));
r = await post('/api/otp', { phone: '9866666666' });
check('offline phone: 503', r.status === 503, r);

// 11. Hourly limit protects the SIM.
d.prepare('UPDATE sms_phones SET last_seen=?').run(sqlNow());
const ins = d.prepare("INSERT INTO sms_out(to_phone, body, status, created_at) VALUES ('9877777777','',?,?)");
for (let i = 0; i < Sms.PHONE_HOUR_MAX; i++) ins.run('sent', sqlNow());
let err; try { Sms.enqueue(d, { to: '9888888888', body: 'x' }); } catch (e) { err = e; }
check('hour limit', err?.status === 503 && /Too many/.test(err.message), err);
d.prepare("DELETE FROM sms_out WHERE to_phone='9877777777'").run();

// 12. Admin page data, and removing the phone stops it.
const st = Sms.status(d);
check('status online', st.phones[0]?.online === true && st.phones[0]?.battery === 81, st.phones);
check('numbers masked', st.recent.every((x) => /^\d\d••••\d{4}$/.test(x.to_phone)), st.recent[0]);
r = await post('/api/admin/sms/pair-code', {});
check('admin route needs sign-in', r.status === 401, r);
Sms.revoke(d, phone.id);
r = await post('/api/sms-phone/next', { waitMs: 0 }, auth);
check('removed phone refused', r.status === 401, r);
check('removing twice changes nothing', Sms.revoke(d, phone.id) === 0);

const pairPhone = async (name) => { const c = Sms.newPairCode(d); const x = await post('/api/sms-phone/pair', { code: c.code, name }); return x; };
r = await pairPhone('Phone A');
check('B16 pairing answers with the expiry date', r.status === 200 && !!r.j.expiresAt, r.j);
const authA = { Authorization: `Bearer ${r.j.token}` };
check('B16 phone A works', (await post('/api/sms-phone/next', { waitMs: 0 }, authA)).status === 200);
r = await pairPhone('Phone B');
const tokenB = r.j.token, authB = { Authorization: `Bearer ${tokenB}` };
check('B16 pairing a new phone stops the old one at once', (await post('/api/sms-phone/next', { waitMs: 0 }, authA)).status === 401);
check('B16 the new phone works', (await post('/api/sms-phone/next', { waitMs: 0 }, authB)).status === 200);
const st13 = Sms.status(d);
check('B16 admin status: one paired phone, its expiry and last check-in', st13.phones.length === 1 && st13.paired?.name === 'Phone B' && st13.paired.expired === false && st13.paired.days_left >= 179 && !!st13.paired.expires_at && !!st13.paired.last_seen, st13.paired);
const later = Date.now() + (Sms.PHONE_TOKEN_DAYS + 1) * 86400e3;
check('B16 after 180 days the token stops', Sms.phoneForToken(d, tokenB, later) === null || Sms.phoneForToken(d, tokenB, later) === undefined);
check('B16 after 180 days the phone counts as offline', !Sms.onlinePhone(d, later));
check('B16 status shows it expired, to pair again', Sms.status(d, later).phones[0]?.expired === true && Sms.status(d, later).paired === null);

const phoneB = d.prepare('SELECT * FROM sms_phones WHERE revoked_at IS NULL').get();
d.prepare('DELETE FROM sms_out').run();
const noticeId = d.prepare("INSERT INTO sms_out(to_phone, body, kind, created_at) VALUES ('9811200001','Warranty started','warranty',?)").run(sqlNow()).lastInsertRowid;
const codeId = Sms.enqueue(d, { to: '9811200002', body: '123456 is your Avatar Loyalty code' });
let jobs = Sms.take(d, phoneB, Date.now(), 1);
check('B14 a code queued after a notice still goes first', jobs.length === 1 && jobs[0].id === codeId, jobs);
jobs = Sms.take(d, phoneB);
check('B14 the notice goes next', jobs.some((j) => j.id === noticeId), jobs);
d.prepare('DELETE FROM sms_out').run();
const insN = d.prepare("INSERT INTO sms_out(to_phone, body, kind, status, created_at) VALUES ('9811200003','','warranty','sent',?)");
for (let i = 0; i < Sms.NOTICE_HOUR_MAX; i++) insN.run(sqlNow());
const waitId = d.prepare("INSERT INTO sms_out(to_phone, body, kind, created_at) VALUES ('9811200004','Warranty started','warranty',?)").run(sqlNow()).lastInsertRowid;
const code2 = Sms.enqueue(d, { to: '9811200005', body: '654321 is your Avatar Loyalty code' });
jobs = Sms.take(d, phoneB);
check('B14 notice budget used up: the code still goes', jobs.some((j) => j.id === code2), jobs);
check('B14 notice budget used up: the notice waits, not dropped', !jobs.some((j) => j.id === waitId) && d.prepare('SELECT status FROM sms_out WHERE id=?').get(waitId).status === 'queued');
const st14 = Sms.status(d);
check('B14 admin status splits codes and notices', st14.notices.lastHour === Sms.NOTICE_HOUR_MAX && st14.notices.waiting === 1 && st14.codes.lastHour === 1 && st14.notices.hourMax === Sms.NOTICE_HOUR_MAX, { codes: st14.codes, notices: st14.notices });
check('B14 the next hour the notice goes', Sms.take(d, phoneB, Date.now() + 3601e3).some((j) => j.id === waitId));
d.prepare('DELETE FROM sms_out').run();

const health = async () => { const x = await fetch(base + '/healthz'); return { status: x.status, j: await x.json() }; };
let h = await health();
check('E64 healthz: database ok, phone checked in', h.status === 200 && h.j.db === true && h.j.otp?.mode === 'phone' && h.j.smsPhone?.paired === true && h.j.smsPhone.checkedIn10m === true && !!h.j.smsPhone.lastSeen, h.j);
d.prepare('UPDATE sms_phones SET last_seen=?').run(sqlNow(Date.now() - 20 * 60e3));
h = await health();
check('E64 healthz: phone silent 20 min is shown, still 200', h.status === 200 && h.j.ok === true && h.j.smsPhone?.checkedIn10m === false, h.j);

// 16. GET /api/admin/sms needs an admin.
check('admin sms status needs sign-in', (await fetch(base + '/api/admin/sms')).status === 401);

server.close();
console.log(`smsPhone: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
