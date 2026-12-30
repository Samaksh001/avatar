import fs from 'node:fs';
import { openMetaDb } from './metaDb.mjs';
import * as Store from './account-confirmation/accountConfirmationStore.mjs';
import { resolveRetailerPhone } from './account-confirmation/phoneResolver.mjs';
import { generateSnapshot } from './account-confirmation/statementSnapshotService.mjs';
import * as AcctPortal from './account-confirmation/publicPortal.mjs';
import * as PortalCore from './account-confirmation/publicPortalCore.mjs';
import * as WaStore from './whatsappStore.mjs';
import { givePhonesToShops } from './testShopPhones.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
}

const db = openMetaDb();
let requestId = null;
let snapshotId = null;
let pdfPath = null;
let phone = null;
let collisionPhone = null;
let collisionRequestId = null;

async function run() {
  givePhonesToShops(3);
  console.log('\naccountConfirmationPhoneFirst: set up a real request against a real, phone-resolvable retailer');
  const candidates = [
    ...db.prepare(`SELECT firm, retailer_ledger_name AS ledgerName
      FROM wa_retailer_links
      WHERE status = 'active' AND retailer_ledger_name IS NOT NULL
      ORDER BY CASE WHEN approved_by IS NOT NULL THEN 0 ELSE 1 END, id
      LIMIT 100`).all(),
    ...db.prepare(`SELECT DISTINCT firm, retailer_ledger_name AS ledgerName
      FROM wa_phone_index
      WHERE status = 'active' AND retailer_ledger_name IS NOT NULL
      LIMIT 300`).all(),
  ];
  check('found real phone identity candidates', candidates.length > 0, { count: candidates.length });
  let target = null;
  for (const r of candidates) {
    const p = resolveRetailerPhone(r.firm, r.ledgerName);
    if (p.ok) { target = { firm: r.firm, ledgerName: r.ledgerName, phone: p.phone }; break; }
  }
  check('found at least one retailer with an unambiguous phone on file', !!target, target);
  if (!target) { console.log(`\naccountConfirmationPhoneFirst: ${pass} passed, ${fails.length} failed`); if (fails.length) process.exit(1); return; }
  phone = target.phone;

  const snap = await generateSnapshot({ firm: target.firm, retailerLedgerName: target.ledgerName, cutoffDate: new Date().toISOString().slice(0, 10).replace(/-/g, ''), generatedBy: 'test', forceStale: true, staleOverrideReason: 'automated test — accountConfirmationPhoneFirst.test.mjs' });
  check('snapshot generated', snap.ok, snap);
  snapshotId = snap.ok ? snap.snapshotId : null;
  pdfPath = snap.ok ? snap.pdfPath : null;

  console.log('\naccountConfirmationPhoneFirst: approved link wins a same-retailer phone-index collision');
  for (let suffix = 1000; suffix < 2000; suffix++) {
    const candidate = `+91900000${String(suffix).padStart(4, '0')}`;
    const occupied = db.prepare('SELECT 1 FROM wa_phone_index WHERE phone_normalized=? UNION ALL SELECT 1 FROM wa_retailer_links WHERE phone_normalized=? LIMIT 1').get(candidate, candidate);
    if (!occupied) { collisionPhone = candidate; break; }
  }
  check('found an unused synthetic phone for collision coverage', !!collisionPhone, collisionPhone);
  if (collisionPhone) {
    const now = new Date().toISOString();
    const approvedRetailerId = `approved::${target.firm}::${target.ledgerName}`;
    const indexedRetailerId = `indexed::${target.firm}::${target.ledgerName}`;
    db.prepare(`INSERT INTO wa_phone_index
      (firm, company_name, retailer_ledger_id, retailer_ledger_name, phone_raw, phone_normalized, source_field, source_last_synced_at, status, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
      .run(target.firm, 'test', indexedRetailerId, target.ledgerName, collisionPhone, collisionPhone, 'mobile', now, 'active', now, now);
    WaStore.upsertLink({
      phoneNormalized: collisionPhone, firm: target.firm,
      retailerLedgerId: approvedRetailerId, retailerLedgerName: target.ledgerName,
      status: 'active', source: 'approved_link', approvedBy: 'test',
      note: 'accountConfirmationPhoneFirst collision precedence regression',
    });
    const collisionRows = PortalCore.resolveOrCreatePhoneRequests(collisionPhone);
    collisionRequestId = collisionRows.find((row) => row.firm === target.firm && row.retailerLedgerName === target.ledgerName)?.requestId || null;
    const collisionRequest = collisionRequestId ? db.prepare('SELECT retailer_id FROM account_confirmation_requests WHERE id=?').get(collisionRequestId) : null;
    check('approved link remains authoritative when the Tally index has the same retailer key', collisionRequest?.retailer_id === approvedRetailerId, { collisionRows, collisionRequest });
  }

  const inv = AcctPortal.createInvitation({ firm: target.firm, retailerLedgerName: target.ledgerName, snapshotId, createdBy: 'test' });
  check('invitation/request created with the expected phone', inv.ok && inv.phone === phone, inv);
  requestId = inv.ok ? inv.requestId : null;

  console.log('\naccountConfirmationPhoneFirst: phone-only OTP request + verify');
  const started = await AcctPortal.startPhoneOtp(phone, '127.0.0.1');
  check('OTP requested for the raw (non-normalized-looking) phone', started.ok, started);
  check('devCode never appears in the public response', started.devCode === undefined, started);
  const challengeId = started.challengeId;

  const challengeRow = db.prepare('SELECT * FROM account_otp_challenges WHERE id = ?').get(challengeId);
  check('challenge row has no request_id (phone-first, not tied to one request yet)', challengeRow && challengeRow.request_id == null, challengeRow);
  const realCode = challengeRow?.dev_mode_code;
  check('a dev-mode code exists to verify against (no real SMS/WhatsApp provider configured in this environment)', !!realCode, challengeRow);

  const wrongAttempt = await AcctPortal.verifyPhoneOtp(phone, challengeId, '000000');
  check('wrong code is rejected', wrongAttempt.ok === false, wrongAttempt);

  const wrongPhoneAttempt = await AcctPortal.verifyPhoneOtp('9999999999', challengeId, realCode);
  check('a mismatched phone cannot consume a challenge issued to a different phone', wrongPhoneAttempt.ok === false, wrongPhoneAttempt);

  const verified = await AcctPortal.verifyPhoneOtp(phone, challengeId, realCode);
  check('correct code verifies', verified.ok === true, verified);

  const replay = await AcctPortal.verifyPhoneOtp(phone, challengeId, realCode);
  check('the same challenge cannot be verified twice (already consumed)', replay.ok === false, replay);

  console.log('\naccountConfirmationPhoneFirst: listing + selecting a request for the verified phone');
  const badList = AcctPortal.listRequestsForVerifiedPhone(phone, 999999999);
  check('an unrelated/unverified challengeId cannot list requests', badList.ok === false, badList);

  const listed = AcctPortal.listRequestsForVerifiedPhone(phone, challengeId);
  check('verified phone can list its own requests', listed.ok === true, listed);
  const found = (listed.requests || []).find((r) => r.requestId === requestId);
  check('the request created above is in the list', !!found, listed.requests);
  check('the list carries no balance/financial data (only summary fields)', found && !('closingBalancePaise' in found) && !('snapshot' in found), found);

  const wrongPhoneSelect = AcctPortal.selectPhoneRequest('9999999999', challengeId, requestId, '127.0.0.1', 'test-agent');
  check('a mismatched phone cannot select a request that belongs to a different phone', wrongPhoneSelect.ok === false, wrongPhoneSelect);

  const selected = AcctPortal.selectPhoneRequest(phone, challengeId, requestId, '127.0.0.1', 'test-agent');
  check('selecting the request mints a real session', selected.ok === true && !!selected.sessionToken, selected);

  console.log('\naccountConfirmationPhoneFirst: the minted session reaches the exact same statement flow as the token-based path');
  const stmt = AcctPortal.getStatementForSession(selected.sessionToken);
  check('session resolves to the real statement, matching the request created above', stmt.ok && stmt.request.id === requestId, stmt.ok ? { requestId: stmt.request.id } : stmt);
}

try {
  await run();
} catch (e) {
  fails.push('unexpected throw'); console.log('  FAIL unexpected throw', e);
} finally {
  if (!collisionRequestId && collisionPhone) {
    collisionRequestId = db.prepare(`SELECT id FROM account_confirmation_requests
      WHERE phone_normalized = ? ORDER BY created_at DESC LIMIT 1`).get(collisionPhone)?.id || null;
  }
  if (collisionRequestId) {
    db.prepare('DELETE FROM account_portal_sessions WHERE request_id = ?').run(collisionRequestId);
    db.prepare('DELETE FROM account_confirmation_audit_events WHERE request_id = ?').run(String(collisionRequestId));
    db.prepare('DELETE FROM account_confirmation_requests WHERE id = ?').run(collisionRequestId);
  }
  if (collisionPhone) {
    db.prepare('DELETE FROM wa_retailer_links WHERE phone_normalized = ? AND approved_by = ?').run(collisionPhone, 'test');
    db.prepare('DELETE FROM wa_phone_index WHERE phone_normalized = ? AND company_name = ?').run(collisionPhone, 'test');
  }
  if (requestId) {
    db.prepare('DELETE FROM account_portal_sessions WHERE request_id = ?').run(requestId);
    db.prepare('DELETE FROM account_confirmation_audit_events WHERE request_id = ?').run(String(requestId));
    db.prepare('DELETE FROM account_confirmation_requests WHERE id = ?').run(requestId);
  }
  if (phone) db.prepare('DELETE FROM account_otp_challenges WHERE phone_normalized = ? AND request_id IS NULL').run(phone);
  if (snapshotId) {
    db.prepare('DELETE FROM account_statement_entries WHERE snapshot_id = ?').run(snapshotId);
    db.prepare('DELETE FROM account_statement_snapshots WHERE id = ?').run(snapshotId);
  }
  if (pdfPath) { try { fs.unlinkSync(pdfPath); } catch {} }
  check('cleanup: test request no longer present', requestId ? !db.prepare('SELECT id FROM account_confirmation_requests WHERE id = ?').get(requestId) : true);
}

console.log(`\naccountConfirmationPhoneFirst: ${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
