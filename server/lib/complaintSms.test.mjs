import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { mobileOf, complaintSmsText, smsComplaintCustomer, smsChecker, smsForOffice } from './complaintSms.mjs';
import { openMetaDb, withScopedMetaDb } from './metaDbRuntime.mjs';

let pass = 0; let fail = 0;
async function t(name, fn) { try { await fn(); pass++; console.log('ok -', name); } catch (e) { fail++; console.log('not ok -', name, e.message); } }
const on = () => false;

await t('mobile numbers are cleaned; landlines and junk are refused', () => {
  assert.equal(mobileOf('+91 98765-43210'), '9876543210');
  assert.equal(mobileOf('09876543210'), '9876543210');
  assert.equal(mobileOf('0581 2345678'), '');
  assert.equal(mobileOf('12345'), '');
  assert.equal(mobileOf(''), '');
});

await t('the text has the number and Happy Code and fits one SMS', () => {
  const s = complaintSmsText({ reference: 'SC-000123', happyCode: '4821' });
  assert.match(s, /SC-000123/); assert.match(s, /Happy Code 4821/); assert.ok(s.length <= 160, String(s.length));
  assert.doesNotMatch(complaintSmsText({ reference: 'SC-1', happyCode: '' }), /Happy Code/);
});

await t('one SMS per complaint, to the right number', async () => {
  const db = new Database(':memory:'); const sent = [];
  const sendSms = async (m) => { sent.push(m); return { status: 'queued' }; };
  const a = await smsComplaintCustomer({ complaintId: 7, phone: '9876543210', reference: 'SC-7', happyCode: '1234' }, { db, sendSms, off: on });
  const b = await smsComplaintCustomer({ complaintId: 7, phone: '9876543210', reference: 'SC-7', happyCode: '1234' }, { db, sendSms, off: on });
  assert.equal(a.status, 'queued'); assert.equal(b.status, 'already'); assert.equal(sent.length, 1); assert.equal(sent[0].to, '9876543210');
  assert.equal(db.prepare('SELECT status FROM complaint_sms WHERE complaint_id=7').get().status, 'queued');
});

await t('no mobile number or switched off: nothing is sent', async () => {
  const db = new Database(':memory:'); let n = 0; const sendSms = async () => { n++; return { status: 'queued' }; };
  assert.equal((await smsComplaintCustomer({ complaintId: 1, phone: '', reference: 'SC-1' }, { db, sendSms, off: on })).status, 'skipped');
  assert.equal((await smsComplaintCustomer({ complaintId: 2, phone: '9876543210', reference: 'SC-2' }, { db, sendSms, off: () => true })).status, 'skipped');
  assert.equal(n, 0);
});

await t('a test run never sends for real', async () => {
  const r = await smsComplaintCustomer({ complaintId: 3, phone: '9876543210', reference: 'SC-3' });
  assert.equal(r.status, 'skipped'); assert.equal(r.why, 'test run');
});

await t('a failed send is recorded, not thrown', async () => {
  const db = new Database(':memory:');
  const r = await smsComplaintCustomer({ complaintId: 9, phone: '9876543210', reference: 'SC-9' }, { db, off: on, sendSms: async () => { throw new Error('boom'); } });
  assert.equal(r.status, 'failed');
});

await t('the answer is saved even after the request scope has ended', async () => {
  const real = new Database(':memory:');
  const slow = () => new Promise((r) => { setTimeout(() => r({ status: 'queued', scanId: 41 }), 20); });
  let p; withScopedMetaDb(real, () => { p = smsComplaintCustomer({ complaintId: 5, phone: '9876543210', reference: 'SC-5' }, { db: openMetaDb(), sendSms: slow, off: on }); });
  assert.equal((await p).status, 'queued');
  assert.deepEqual({ ...real.prepare('SELECT status, scan_id FROM complaint_sms WHERE complaint_id=5').get() }, { status: 'queued', scan_id: 41 });
  let check; withScopedMetaDb(real, () => { check = smsChecker(openMetaDb(), async () => [{ id: 41, status: 'sent', doneAt: '2026-12-24T11:58:31Z' }, { id: 99, status: 'sent' }]); });
  assert.equal(await check(), 1);
  const row = real.prepare('SELECT * FROM complaint_sms WHERE complaint_id=5').get();
  const s = smsForOffice(row, { phone: '9876543210' });
  assert.equal(s.state, 'sent'); assert.equal(s.at, Date.parse('2026-12-24T11:58:31Z')); assert.equal(s.oldCode, false); assert.equal(s.otherNumber, false);
  assert.equal(smsForOffice(row, { phone: '9876500000', codeChangedAt: '2099-01-01T00:00:00Z' }).oldCode, true);
  assert.equal(smsForOffice(row, { phone: '9876500000' }).otherNumber, true);
});

await t('an old table gets the new columns and keeps its rows', async () => {
  const db = new Database(':memory:');
  db.exec("CREATE TABLE complaint_sms (complaint_id INTEGER PRIMARY KEY, phone TEXT NOT NULL, status TEXT NOT NULL, error TEXT, created_at TEXT NOT NULL); INSERT INTO complaint_sms VALUES (266,'9876543210','pending',NULL,'2026-12-24T11:58:00Z')");
  await smsComplaintCustomer({ complaintId: 267, phone: '9876543210', reference: 'SC-267' }, { db, sendSms: async () => ({ status: 'queued', scanId: 7 }), off: on });
  assert.equal(smsForOffice(db.prepare('SELECT * FROM complaint_sms WHERE complaint_id=266').get(), {}).state, 'unknown');
  assert.equal(await smsChecker(db, async () => [{ id: 7, status: 'expired' }])(), 1);
  assert.equal(smsForOffice(db.prepare('SELECT * FROM complaint_sms WHERE complaint_id=267').get(), {}).state, 'failed');
  assert.match(smsForOffice(undefined, { phone: '0581 23456' }).why, /10-digit/);
});

console.log(`complaintSms: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
