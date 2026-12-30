import test from 'node:test';
import assert from 'node:assert/strict';
import * as Ops from './customerOperationsStore.mjs';
import { openMetaDb } from './metaDb.mjs';
import { officeCodes } from './serviceOfficeCode.mjs';
import { readServiceState } from '../../cloud/native/src/serviceMobileAdapter.mjs';

assert.ok(process.env.AVATAR_UNDER_TEST === '1' && /test-data-roots/.test(process.env.AVATAR_DATA_ROOT || ''), 'run it through scripts/run-write-tests.mjs');
Ops.initialize();
const db = openMetaDb();
const FIRM = 'Office code test firm';
const centre = Ops.createServiceCentre({ firm: FIRM, ledgerName: 'Code Centre', ledgerKey: 'code centre', author: 'test' }).id;
const made = Ops.createComplaint({ firm: FIRM, customerName: 'Code Customer', phone: '9444400001', productName: 'Avatar Fan', issueText: 'Fan is not starting', serviceCentreId: centre, author: 'test' });
const phoneMade = Ops.createComplaint({ firm: FIRM, customerName: 'Phone Customer', phone: '9444400002', productName: 'Avatar Fan', issueText: 'No light', serviceCentreId: centre, happyCode: '4821', author: 'test' });
const read = (serviceRole) => readServiceState({ database: db, firm: FIRM, actor: { id: 'office-90', name: 'Someone', email: 'someone', role: 'member', serviceRole, serviceCentreId: serviceRole === 'SERVICE_CENTRE' ? centre : null } });
const codeOf = (s, name) => s.data.complaints.find((c) => c.customerName === name)?.happyCode;

test('every new code is kept readable for the office', () => {
  assert.ok(made.ok && /^\d{4,8}$/.test(made.happyCode));
  assert.equal(officeCodes().get(made.id), made.happyCode);
  assert.equal(officeCodes().get(phoneMade.id), '4821');
});
test('office logins see the code; a centre login never does', () => {
  for (const c of [made, phoneMade]) assert.ok(Ops.assignComplaintServiceCentre({ firm: FIRM, complaintId: c.id, serviceCentreId: centre, author: 'test' }).ok); // a centre only gets jobs that were sent to it
  for (const role of ['ADMIN', 'REGISTRAR']) { const s = read(role); assert.equal(s.ok, true, s.error); assert.equal(codeOf(s, 'Phone Customer'), '4821'); assert.equal(codeOf(s, 'Code Customer'), made.happyCode); }
  const c = read('SERVICE_CENTRE'); assert.equal(c.ok, true, c.error);
  assert.ok(c.data.complaints.length >= 2);
  assert.ok(c.data.complaints.every((x) => x.happyCode === ''), 'no code reaches a centre');
  assert.doesNotMatch(JSON.stringify(c.data), /4821/);
});
test('a new code replaces the old one, and the old one stops showing', () => {
  const reset = Ops.resetComplaintHappyCode({ firm: FIRM, complaintId: made.id, author: 'test' });
  assert.ok(reset.ok && reset.happyCode && reset.happyCode !== made.happyCode);
  assert.equal(codeOf(read('ADMIN'), 'Code Customer'), reset.happyCode);
});
test('a kept copy that no longer matches the complaint is not shown', () => {
  db.prepare('UPDATE service_office_codes SET code=? WHERE complaint_id=?').run('1111', phoneMade.id);
  assert.equal(codeOf(read('ADMIN'), 'Phone Customer'), '');
});

test('the office sees whether the SMS went; a centre never does', () => {
  const d = openMetaDb();
  const id = Ops.createComplaint({ firm: FIRM, customerName: 'Sms Customer', phone: '9444400003', productName: 'Avatar Fan', issueText: 'x', serviceCentreId: centre, author: 'test' }).id;
  d.prepare("INSERT OR REPLACE INTO complaint_sms (complaint_id, phone, status, created_at, sent_at, scan_id) VALUES (?, '9444400003', 'sent', ?, ?, 5)").run(id, new Date(Date.now() - 60000).toISOString(), new Date(Date.now() - 50000).toISOString());
  const smsOf = (role) => read(role).data.complaints.find((c) => c.customerName === 'Sms Customer').sms;
  assert.equal(smsOf('REGISTRAR').state, 'sent'); assert.equal(smsOf('REGISTRAR').oldCode, false);
  assert.ok(read('SERVICE_CENTRE').data.complaints.every((c) => !('sms' in c)));
  Ops.resetComplaintHappyCode({ firm: FIRM, complaintId: id, author: 'test' });
  assert.equal(smsOf('ADMIN').oldCode, true, 'the code was changed after the SMS');
  assert.equal(read('ADMIN').data.complaints.find((c) => c.customerName === 'Phone Customer').sms.state, 'none');
});
