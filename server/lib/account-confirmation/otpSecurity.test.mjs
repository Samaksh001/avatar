import { assertTestEnvironment } from '../testEnvironmentGuard.mjs';
assertTestEnvironment();
import * as Store from './accountConfirmationStore.mjs';
import * as OtpService from './otpService.mjs';
import * as Portal from './publicPortal.mjs';
import * as Snapshot from './statementSnapshotService.mjs';
import * as Confirmation from './confirmationService.mjs';
import { resolveRetailerPhone } from './phoneResolver.mjs';
import { openMetaDb } from '../metaDb.mjs';
import { listCompanies } from '../warehouse.mjs';
import { givePhonesToShops } from '../testShopPhones.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
}

givePhonesToShops(6);
const { companies } = listCompanies();
const realFirms = new Set((companies || []).map((company) => company.name));
const meta = openMetaDb();
const phoneCandidates = [
  ...meta.prepare("SELECT firm, retailer_ledger_name AS ledgerName FROM wa_retailer_links WHERE status = 'active' AND retailer_ledger_name IS NOT NULL ORDER BY CASE WHEN approved_by IS NOT NULL THEN 0 ELSE 1 END, id LIMIT 200").all(),
  ...meta.prepare("SELECT DISTINCT firm, retailer_ledger_name AS ledgerName FROM wa_phone_index WHERE status = 'active' AND retailer_ledger_name IS NOT NULL LIMIT 500").all(),
].filter((row) => realFirms.has(row.firm));
check('found real phone identity candidates in synced firms', phoneCandidates.length > 0, { companies, candidateCount: phoneCandidates.length });
if (!phoneCandidates.length) { console.log(`\notpSecurity: ${pass} passed, ${fails.length} failed`); process.exit(fails.length ? 1 : 0); }

async function createTestInvitation(excludeRetailerKeys = []) {
  for (const r of phoneCandidates) {
    const retailerKey = `${r.firm}::${r.ledgerName}`;
    if (excludeRetailerKeys.includes(retailerKey) || !resolveRetailerPhone(r.firm, r.ledgerName).ok) continue;
    const snap = await Snapshot.generateSnapshot({ firm: r.firm, retailerLedgerName: r.ledgerName, generatedBy: 'test', forceStale: true, staleOverrideReason: 'otpSecurity test' });
    if (!snap.ok) continue;
    const invite = Portal.createInvitation({ firm: r.firm, retailerLedgerName: r.ledgerName, snapshotId: snap.snapshotId, createdBy: 'test' });
    if (invite.ok) return { ...invite, firm: r.firm, ledgerName: r.ledgerName, retailerKey };
  }
  return null;
}

async function main() {
  const invA = await createTestInvitation();
  check('created a real test invitation (retailer A)', !!invA, invA);
  if (!invA) { console.log(`\notpSecurity: ${pass} passed, ${fails.length} failed`); process.exit(1); }
  const invB = await createTestInvitation([invA.retailerKey]);
  check('created a SECOND, distinct real test invitation (retailer B)', !!invB && invB.requestId !== invA.requestId, invB);
  const invC = await createTestInvitation([invA.retailerKey, invB?.retailerKey].filter(Boolean));
  check('created a THIRD, distinct real test invitation (retailer C -- kept phone-fresh for the daily-limit test)', !!invC && invC.requestId !== invA.requestId && invC.requestId !== invB?.requestId, invC);

  console.log('\notpSecurity: pre-OTP invitation summary leaks NO financial data (balance leakage protection)');
  {
    const summary = Portal.getInvitationSummary(invA.token);
    check('summary call succeeds', summary.ok, summary);
    const keys = Object.keys(summary);
    const leaked = keys.filter((k) => /balance|amount|outstanding|debit|credit/i.test(k));
    check('no balance/amount/outstanding field present anywhere in the pre-OTP summary', leaked.length === 0, { keys, leaked });
  }

  console.log('\notpSecurity: invitation enumeration protection (garbage vs. well-formed-but-nonexistent token)');
  {
    const garbage = Portal.getInvitationSummary('not-a-real-token-at-all');
    const wellFormedFake = Portal.getInvitationSummary('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
    check('both a garbage token and a well-formed-but-nonexistent token fail', !garbage.ok && !wellFormedFake.ok, { garbage, wellFormedFake });
    check('both return the SAME generic error (no distinguishing signal)', garbage.error === wellFormedFake.error, { garbage: garbage.error, wellFormedFake: wellFormedFake.error });
  }

  console.log('\notpSecurity: expired invitation is rejected (Area 5.5 expired-invitation check)');
  {
    const db = openMetaDb();
    db.prepare('UPDATE account_confirmation_requests SET invitation_expires_at = ? WHERE id = ?').run(new Date(Date.now() - 60_000).toISOString(), invB.requestId);
    const summary = Portal.getInvitationSummary(invB.token);
    check('expired invitation summary is rejected', !summary.ok && /expired/i.test(summary.error || ''), summary);
    db.prepare('UPDATE account_confirmation_requests SET invitation_expires_at = ? WHERE id = ?').run(invB.expiresAt, invB.requestId);
  }

  console.log('\notpSecurity: resend cooldown blocks an immediate second OTP request for the same phone');
  {
    const r1 = await OtpService.requestOtp({ requestId: invA.requestId, phone: invA.phone, ipAddress: '10.0.0.1' });
    check('first OTP request succeeds', r1.ok, r1);
    const r2 = await OtpService.requestOtp({ requestId: invA.requestId, phone: invA.phone, ipAddress: '10.0.0.1' });
    check('immediate second request is blocked by cooldown', !r2.ok && typeof r2.retryAfterSec === 'number' && r2.retryAfterSec > 0, r2);
  }

  console.log('\notpSecurity: wrong-attempt limit locks the challenge, even the correct code no longer works after');
  {
    const db = openMetaDb();
    db.prepare(`UPDATE account_otp_challenges SET created_at = ? WHERE phone_normalized = ?`).run(new Date(Date.now() - 120_000).toISOString(), invA.phone);
    const r = await OtpService.requestOtp({ requestId: invA.requestId, phone: invA.phone, ipAddress: '10.0.0.1' });
    check('fresh OTP challenge issued', r.ok, r);
    const challengeId = r.challengeId;
    const realCode = db.prepare('SELECT dev_mode_code FROM account_otp_challenges WHERE id = ?').get(challengeId)?.dev_mode_code;
    check('dev-mode code captured for the test (no real provider configured in this environment)', !!realCode, r.delivery);
    const settings = Store.getSettings();
    for (let i = 0; i < settings.otp_max_attempts; i++) {
      await OtpService.verifyOtp({ challengeId, code: '000000', requestId: invA.requestId, retailerId: invA.requestId, phone: invA.phone });
    }
    const lockedOut = await OtpService.verifyOtp({ challengeId, code: realCode, requestId: invA.requestId, retailerId: invA.requestId, phone: invA.phone });
    check(`after ${settings.otp_max_attempts} wrong attempts, even the CORRECT code is rejected (locked out, not just declined)`, !lockedOut.ok && /no attempts remaining|too many/i.test(lockedOut.error || ''), lockedOut);
  }

  console.log('\notpSecurity: OTP expiration is enforced');
  {
    const db = openMetaDb();
    db.prepare(`UPDATE account_otp_challenges SET created_at = ? WHERE phone_normalized = ?`).run(new Date(Date.now() - 120_000).toISOString(), invB.phone);
    const r = await OtpService.requestOtp({ requestId: invB.requestId, phone: invB.phone, ipAddress: '10.0.0.2' });
    check('fresh OTP challenge issued for retailer B', r.ok, r);
    const challengeId = r.challengeId;
    const realCode = db.prepare('SELECT dev_mode_code FROM account_otp_challenges WHERE id = ?').get(challengeId)?.dev_mode_code;
    db.prepare('UPDATE account_otp_challenges SET expires_at = ? WHERE id = ?').run(new Date(Date.now() - 1000).toISOString(), challengeId);
    const expiredResult = await OtpService.verifyOtp({ challengeId, code: realCode, requestId: invB.requestId, retailerId: invB.requestId, phone: invB.phone });
    check('verifying a genuinely expired OTP (even with the correct code) is rejected', !expiredResult.ok && /expired/i.test(expiredResult.error || ''), expiredResult);
  }

  console.log('\notpSecurity: replay prevention -- a consumed OTP cannot be verified a second time');
  {
    const db = openMetaDb();
    db.prepare(`UPDATE account_otp_challenges SET created_at = ? WHERE phone_normalized = ?`).run(new Date(Date.now() - 120_000).toISOString(), invA.phone);
    const r = await OtpService.requestOtp({ requestId: invA.requestId, phone: invA.phone, ipAddress: '10.0.0.1' });
    const challengeId = r.challengeId;
    const realCode = db.prepare('SELECT dev_mode_code FROM account_otp_challenges WHERE id = ?').get(challengeId)?.dev_mode_code;
    const first = await OtpService.verifyOtp({ challengeId, code: realCode, requestId: invA.requestId, retailerId: invA.requestId, phone: invA.phone });
    check('first (correct) verification succeeds', first.ok, first);
    const replay = await OtpService.verifyOtp({ challengeId, code: realCode, requestId: invA.requestId, retailerId: invA.requestId, phone: invA.phone });
    check('replaying the SAME challenge+code a second time is rejected (already used)', !replay.ok && /already been used/i.test(replay.error || ''), replay);

    console.log('\notpSecurity: cross-retailer session isolation -- session A can never resolve to retailer B\'s statement');
    const stmtA = Portal.getStatementForSession(first.sessionToken);
    check('session A resolves to retailer A\'s own statement', stmtA.ok && stmtA.snapshot?.retailer_ledger_name === invA.ledgerName, { got: stmtA.snapshot?.retailer_ledger_name, expected: invA.ledgerName });
    check('session A\'s statement is NOT retailer B\'s', stmtA.snapshot?.retailer_ledger_name !== invB.ledgerName, stmtA.snapshot?.retailer_ledger_name);
  }

  console.log('\notpSecurity: daily phone limit is enforced');
  if (invC) {
    const before = Store.getSettings();
    Store.saveSettings({ otp_daily_phone_limit: 1 });
    const db = openMetaDb();
    const r1 = await OtpService.requestOtp({ requestId: invC.requestId, phone: invC.phone, ipAddress: '10.0.0.3' });
    check('first request today succeeds (limit=1)', r1.ok, r1);
    db.prepare(`UPDATE account_otp_challenges SET created_at = ? WHERE phone_normalized = ?`).run(new Date(Date.now() - 120_000).toISOString(), invC.phone);
    const r2 = await OtpService.requestOtp({ requestId: invC.requestId, phone: invC.phone, ipAddress: '10.0.0.3' });
    check('second request today is blocked by the daily limit', !r2.ok && /too many/i.test(r2.error || ''), r2);
    Store.saveSettings({ otp_daily_phone_limit: before.otp_daily_phone_limit });
  } else {
    console.log('  (skipped -- could not create a third distinct test invitation)');
  }

  console.log('\notpSecurity: already-consumed (fully confirmed) invitation rejects a second confirmation attempt');
  {
    const db = openMetaDb();
    db.prepare(`UPDATE account_otp_challenges SET created_at = ? WHERE phone_normalized = ?`).run(new Date(Date.now() - 120_000).toISOString(), invB.phone);
    const r = await OtpService.requestOtp({ requestId: invB.requestId, phone: invB.phone, ipAddress: '10.0.0.2' });
    const code = db.prepare('SELECT dev_mode_code FROM account_otp_challenges WHERE id = ?').get(r.challengeId)?.dev_mode_code;
    const verified = await OtpService.verifyOtp({ challengeId: r.challengeId, code, requestId: invB.requestId, retailerId: invB.requestId, phone: invB.phone });
    check('OTP verified for retailer B', verified.ok, verified);
    const confirmed = Confirmation.submitFullConfirmation(verified.sessionToken, { authorizedName: 'Test Owner', authorizedDesignation: 'Proprietor', termsAccepted: true }, { ipAddress: '10.0.0.2', userAgent: 'test' });
    check('full confirmation succeeds', confirmed.ok, confirmed);
    const secondAttempt = Confirmation.submitFullConfirmation(verified.sessionToken, { authorizedName: 'Test Owner', authorizedDesignation: 'Proprietor', termsAccepted: true }, { ipAddress: '10.0.0.2', userAgent: 'test' });
    check('a second confirmation attempt on the same already-confirmed request is rejected', !secondAttempt.ok && /already been responded to/i.test(secondAttempt.error || ''), secondAttempt);
  }

  console.log(`\notpSecurity: ${pass} passed, ${fails.length} failed`);
  process.exit(fails.length ? 1 : 0);
}

main().catch((err) => { console.error('otpSecurity test crashed:', err); process.exit(1); });
