import { mkdtempSync, rmSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'loy-kyc-'));
Object.assign(process.env, { SCAN_DATA: dir, SCAN_DEV: '1', OTP_MODE: 'dev', SCAN_ADMIN_PHONES: '9811111111', SCAN_PUBLIC_URL: 'https://scan.example' });
const { app } = await import('../server.mjs');
const { open, close, seedOldKyc } = await import('../lib/db.mjs');
const K = await import('../lib/kyc.mjs');
const server = app.listen(0); await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;

(await import('../lib/db.mjs')).setSetting('kycForPayout', 1);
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
    return { status: res.status, headers: res.headers, json: ct.includes('json') ? await res.json() : null, buf: ct.includes('json') ? null : Buffer.from(await res.arrayBuffer()) };
  };
  const login = async (phone, role, join) => { const o = await call('/api/otp', { phone }); return call('/api/login', { phone, otp: o.json.devOtp, role, join }); };
  return { call, login };
}
const jpeg = (n = 600) => { const b = Buffer.alloc(n, 7); b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; return b; };
const aadhaarOf = (eleven) => eleven + K.verhoeffDigit(eleven);

// ---------- pure rules ----------
const AAD = aadhaarOf('23456789012'); // test number, generated, valid checksum
check('Verhoeff: generated number passes', K.verhoeffOk(AAD) && K.aadhaarOk(AAD));
check('Verhoeff: one digit changed fails', !K.aadhaarOk(AAD.slice(0, 11) + String((+AAD[11] + 1) % 10)));
check('Aadhaar cannot start with 0 or 1', !K.aadhaarOk('1' + AAD.slice(1)) && !K.aadhaarOk('0' + AAD.slice(1)));
check('Aadhaar with spaces is cleaned', K.cleanAadhaar(`${AAD.slice(0, 4)} ${AAD.slice(4, 8)} ${AAD.slice(8)}`) === AAD);
check('PAN pattern', K.PAN_RE.test('ABCDE1234F') && !K.PAN_RE.test('ABCD1234F') && !K.PAN_RE.test('abcde1234f') && !K.PAN_RE.test('ABCDE12345'));
check('IFSC pattern', K.IFSC_RE.test('SBIN0001234') && K.IFSC_RE.test('HDFC0ABC123') && !K.IFSC_RE.test('SBIN1001234') && !K.IFSC_RE.test('SBI0001234'));
check('photo check refuses non-images', (() => { try { K.checkFile(Buffer.alloc(600, 65)); return false; } catch (e) { return e.status === 400; } })());

// ---------- people ----------
const boss = client(); await boss.login('9811111111');
const join = { consent: true, name: 'Ramesh', years: '8', jobs: ['Homes'], brands: ['Avatar'] };
const A = client(), B = client(), guest = client(), cust = client();
await A.login('9833333301', 'electrician', join);
await B.login('9833333302', 'electrician', { ...join, name: 'Suresh' });
const idA = (await A.call('/api/me')).json.user.id, idB = (await B.call('/api/me')).json.user.id;
await boss.call(`/api/admin/people/${idA}/approve`, {}); await boss.call(`/api/admin/people/${idB}/approve`, {});
const d = open();
d.prepare("INSERT INTO points(user_id, code, role, part, amount, status) VALUES (?,?,?,?,?,?)").run(idA, 'TEST-KYC', 'electrician', 'bonus', 500, 'available');

check('no sign-in, no KYC (customers are not accounts)', (await cust.call('/api/my/kyc')).status === 401);
const empty = await A.call('/api/my/kyc');
check('new member: KYC not started, consent text given', empty.json?.kyc?.status === 'none' && /agree|consent/i.test(empty.json.consent.text) && empty.json.consent.ver === K.CONSENT_VER);
check('wallet says KYC needed', (await A.call('/api/my/wallet')).json?.kyc?.needed === true);

// payout refused before KYC
const p0 = await A.call('/api/my/payout', {});
check('payout refused without approved KYC', p0.status === 403 && /KYC/.test(p0.json?.error), p0.json);

// photos
const names = {};
for (const kind of ['aadhaar_front', 'aadhaar_back', 'pan_photo']) { const r = await A.call(`/api/my/kyc/photo?kind=${kind}`, undefined, { raw: jpeg() }); names[kind] = r.json?.name; }
check('photos saved under DATA_DIR/kyc', Object.values(names).every((n) => /^kyc-[0-9a-f]{32}\.jpg$/.test(n || '')) && existsSync(path.join(dir, 'kyc', names.pan_photo)), names);
check('a wrong photo kind is refused', (await A.call('/api/my/kyc/photo?kind=selfie', undefined, { raw: jpeg() })).status === 400);
check('a text file as photo is refused', (await A.call('/api/my/kyc/photo?kind=pan_photo', undefined, { raw: Buffer.alloc(600, 65) })).status === 400);

// submit: consent and checks
const form = { aadhaar: `${AAD.slice(0, 4)} ${AAD.slice(4, 8)} ${AAD.slice(8)}`, pan: 'ABCDE1234F', panName: 'RAMESH KUMAR', pref: 'upi', upi: 'ramesh@okaxis' };
check('submit needs consent', (await A.call('/api/my/kyc', form)).status === 400);
check('bad Aadhaar checksum refused', (await A.call('/api/my/kyc', { ...form, aadhaar: AAD.slice(0, 11) + String((+AAD[11] + 1) % 10), consent: true })).status === 400);
check('bad PAN refused', (await A.call('/api/my/kyc', { ...form, pan: 'ABCD1234F', consent: true })).status === 400);
check('bad IFSC refused', (await A.call('/api/my/kyc', { ...form, pref: 'bank', bankHolder: 'Ramesh', bankName: 'SBI', accountNo: '12345678901', accountNo2: '12345678901', ifsc: 'SBIN1234', passbook: 1, consent: true })).status === 400);
const sub = await A.call('/api/my/kyc', { ...form, consent: true });
check('submit goes to review', sub.status === 200 && sub.json?.kyc?.status === 'submitted', sub.json);
check('only the last 4 Aadhaar digits come back', sub.json?.kyc?.aadhaarLast4 === AAD.slice(-4) && !JSON.stringify(sub.json).includes(AAD));
const row = d.prepare('SELECT * FROM kyc WHERE user_id=?').get(idA);
check('consent version and time recorded', row.consent_ver === K.CONSENT_VER && !!row.consent_at);
check('users.upi and users.pan kept in step', d.prepare('SELECT upi, pan FROM users WHERE id=?').get(idA).upi === 'ramesh@okaxis' && d.prepare('SELECT pan FROM users WHERE id=?').get(idA).pan === 'ABCDE1234F');
d.pragma('wal_checkpoint(TRUNCATE)');
const bytes = readdirSync(dir).filter((f) => f.startsWith('scan.db')).map((f) => readFileSync(path.join(dir, f))).reduce((a, b) => Buffer.concat([a, b]), Buffer.alloc(0));
check('the full Aadhaar number is nowhere in the database bytes', bytes.length > 1000 && !bytes.includes(Buffer.from(AAD)) && !bytes.includes(Buffer.from(form.aadhaar)));
check('overview counts KYC waiting', (await boss.call('/api/admin/overview')).json?.waiting?.kyc === 1);

// files are private
const f = names.aadhaar_front;
check('anonymous cannot read a KYC file', (await guest.call(`/api/admin/kyc-file/${f}`)).status === 401);
check('another member cannot read it (admin route)', (await B.call(`/api/admin/kyc-file/${f}`)).status === 403);
check('another member cannot read it (member route)', (await B.call(`/api/my/kyc-file/${f}`)).status === 403);
check('KYC files are not under /photos', (await guest.call(`/photos/${f}`)).status === 404);
const own = await A.call(`/api/my/kyc-file/${f}`);
check('the owner can see his own photo', own.status === 200 && own.buf?.length === 600);
const adm = await boss.call(`/api/admin/kyc-file/${f}`);
check('admin reads it, no-store and nosniff', adm.status === 200 && /no-store/.test(adm.headers.get('cache-control')) && adm.headers.get('x-content-type-options') === 'nosniff');
check('path tricks refused', [400, 404].includes((await boss.call('/api/admin/kyc-file/..%2Fscan.db')).status));

// reject, re-submit, approve
check('reject needs a reason', (await boss.call(`/api/admin/kyc/${idA}/decide`, { status: 'rejected' })).status === 400);
const rej = await boss.call(`/api/admin/kyc/${idA}/decide`, { status: 'rejected', reason: 'Photo not clear' });
check('admin rejects with a reason', rej.json?.kyc?.status === 'rejected');
const mine = (await A.call('/api/my/kyc')).json.kyc;
check('member sees rejected and why', mine.status === 'rejected' && mine.reason === 'Photo not clear');
check('payout still refused (says why)', /not approved/.test((await A.call('/api/my/payout', {})).json?.error || ''));
await A.call('/api/my/kyc/photo?kind=aadhaar_front', undefined, { raw: jpeg(700) });
check('old photo file deleted on replace', !existsSync(path.join(dir, 'kyc', f)));
const re = await A.call('/api/my/kyc', { consent: true });
check('re-submit after rejection goes back to review', re.json?.kyc?.status === 'submitted' && !re.json.kyc.reason, re.json);
const ok = await boss.call(`/api/admin/kyc/${idA}/decide`, { status: 'approved' });
check('admin approves', ok.json?.kyc?.status === 'approved');
check('audit has submit, reject and approve', ['kyc.submit', 'kyc.reject', 'kyc.approve'].every((w) => d.prepare('SELECT 1 FROM audit WHERE what=?').get(w)));
const pay = await A.call('/api/my/payout', {});
check('payout allowed once KYC approved', pay.status === 200 && pay.json?.amount === 500, pay.json);

const sameAgain = await A.call('/api/my/kyc', { consent: true });
check('re-sending the same details stays approved', sameAgain.json?.kyc?.status === 'approved');
await A.call('/api/profile', { upi: 'ramesh@oksbi' });
check('changing UPI in Profile sends KYC back to review', d.prepare('SELECT status, upi FROM kyc WHERE user_id=?').get(idA).status === 'submitted' && d.prepare('SELECT upi FROM kyc WHERE user_id=?').get(idA).upi === 'ramesh@oksbi');
await boss.call(`/api/admin/kyc/${idA}/decide`, { status: 'approved' });
const toBank = await A.call('/api/my/kyc', { pref: 'bank', bankHolder: 'Ramesh Kumar', bankName: 'SBI', accountNo: '1234 5678 9012', accountNo2: '123456789012', ifsc: 'sbin0001234', consent: true });
check('bank needs the passbook photo', toBank.status === 400 && /passbook|cheque/i.test(toBank.json?.error), toBank.json);
await A.call('/api/my/kyc/photo?kind=passbook_photo', undefined, { raw: jpeg() });
const toBank2 = await A.call('/api/my/kyc', { pref: 'bank', bankHolder: 'Ramesh Kumar', bankName: 'SBI', accountNo: '1234 5678 9012', accountNo2: '123456789012', ifsc: 'sbin0001234', consent: true });
check('changing to bank after approval goes back to review', toBank2.json?.kyc?.status === 'submitted' && toBank2.json.kyc.account === '••••9012', toBank2.json);
check('account numbers must match', (await A.call('/api/my/kyc', { accountNo: '111122223333', accountNo2: '111122223334', consent: true })).status === 400);
const rv = await boss.call(`/api/admin/kyc/${idA}/reveal`, {});
check('admin reveal is audited', rv.json?.accountNo === '123456789012' && !!d.prepare("SELECT 1 FROM audit WHERE what='kyc.reveal'").get());
const ed = await boss.call(`/api/admin/kyc/${idA}`, { ifsc: 'HDFC0001234' });
check('admin edit is audited', ed.status === 200 && !!d.prepare("SELECT 1 FROM audit WHERE what='kyc.edit'").get(), ed.json);
check('KYC queue lists him', (await boss.call('/api/admin/t/kyc')).json?.rows?.some((r) => r.user_id === idA));

// setting off: no gate
await boss.call('/api/admin/settings', { kycForPayout: 0 });
check('kycForPayout off: no block', K.payoutBlock(d, { id: idB }) === null);
await boss.call('/api/admin/settings', { kycForPayout: 1 });
check('kycForPayout on: B blocked', !!K.payoutBlock(d, { id: idB }));

const bu = d.prepare("INSERT INTO users(role, phone, name, status, profile, upi) VALUES ('electrician','9844444401','Old','approved',?, 'old@upi')").run(JSON.stringify({ kyc: 'Verified', docMasked: 'XXXX-XXXX-4321' })).lastInsertRowid;
seedOldKyc(d);
const bk = d.prepare('SELECT * FROM kyc WHERE user_id=?').get(bu);
check('Old Verified member imported as approved', bk?.status === 'approved' && bk.reason === 'Verified in the old system (imported)' && bk.decided_by === 'import' && bk.aadhaar_last4 === '4321' && bk.pref === 'upi', bk);

// delete my data wipes the KYC row and files
const files = Object.values(K.view(K.rowOf(d, idA)).files).filter(Boolean);
await A.call('/api/my/delete', {});
check('delete-my-data removes the KYC row', !d.prepare('SELECT 1 FROM kyc WHERE user_id=?').get(idA));
check('delete-my-data removes the KYC files', files.length >= 4 && files.every((n) => !existsSync(path.join(dir, 'kyc', n))));

server.close(); close();
rmSync(dir, { recursive: true, force: true });
console.log(`kyc: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
