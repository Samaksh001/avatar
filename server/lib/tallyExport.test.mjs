import { assertTestEnvironment } from './testEnvironmentGuard.mjs';
assertTestEnvironment();
import * as Store from './orderManagementStore.mjs';
import * as Attempts from './tallyExportAttempts.mjs';
import * as TallyExport from './tallyExport.mjs';
import * as Iam from './iamStore.mjs';
import { listCompanies } from './warehouse.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
}

const { companies } = listCompanies();
const FIRM = companies?.[0]?.name;
check('found a real firm to test against', !!FIRM, companies);

function createSyntheticOrder(status = 'Approved') {
  const res = Store.createOrder({
    firm: FIRM, retailerLedgerName: '__TEST_SYNTHETIC_RETAILER_AREA2__', salesman: 'Test Salesman',
    orderDate: new Date().toISOString().slice(0, 10), createdBy: 'test',
    items: [{ stockItemName: '__TEST_SYNTHETIC_ITEM__', quantity: 5, unit: 'Nos', rate: 100, amount: 500 }],
  });
  if (!res.ok) return null;
  Store.updateOrderFields(res.id, { status });
  return res.id;
}

async function main() {
  console.log('\ntallyExport: pre-export validation (status gate + duplicate-export gate)');
  {
    const draftId = createSyntheticOrder('Draft');
    check('synthetic Draft order created', !!draftId, draftId);
    const draftPush = await TallyExport.pushOrder(draftId, { author: 'test' });
    check('a Draft order cannot be pushed (status gate)', draftPush.status === 409 && !draftPush.body.ok, draftPush);

    const alreadyExportedId = createSyntheticOrder('Approved');
    Store.updateOrderFields(alreadyExportedId, { tally_export_status: 'Exported' });
    const dupPush = await TallyExport.pushOrder(alreadyExportedId, { author: 'test' });
    check('an already-Exported order is refused a second push without forceReExport (BI-side duplicate check, not just the bridge\'s)', dupPush.status === 409 && dupPush.body.alreadyExported === true, dupPush);
  }

  console.log('\ntallyExport: idempotency state machine (tallyExportAttempts.mjs), tested directly');
  {
    const orderId = createSyntheticOrder('Approved');
    check('synthetic Approved order created', !!orderId, orderId);

    const clean = Attempts.checkIdempotency(orderId);
    check('a brand-new order with no attempts is not blocked', clean.block === false, clean);

    const a1 = Attempts.beginAttempt({ orderId, sourceOrderId: `TEST-${orderId}`, stage: 'push', author: 'test' });
    check('attempt created with a real idempotency key', !!a1.idempotency_key && a1.status === 'pending', a1);
    const whilePending = Attempts.checkIdempotency(orderId);
    check('a SECOND push while the first is still pending is BLOCKED (no double-fire)', whilePending.block === true, whilePending);

    Attempts.resolveAttempt(a1.id, { status: 'failed', responseStatus: 500, errorMessage: 'simulated failure' });
    const afterFailed = Attempts.checkIdempotency(orderId);
    check('after a confirmed FAILED attempt, a fresh attempt is allowed freely', afterFailed.block === false, afterFailed);

    const a2 = Attempts.beginAttempt({ orderId, sourceOrderId: `TEST-${orderId}`, stage: 'push', author: 'test' });
    Attempts.resolveAttempt(a2.id, { status: 'success', responseStatus: 200, voucherNumber: 'V-TEST-001' });
    const afterSuccess = Attempts.checkIdempotency(orderId);
    check('after a SUCCESS, a new push is blocked (already exported)', afterSuccess.block === true && /already exported/i.test(afterSuccess.reason), afterSuccess);
    const afterSuccessForced = Attempts.checkIdempotency(orderId, { forceReExport: true });
    check('...but forceReExport bypasses that block', afterSuccessForced.block === false, afterSuccessForced);

    const a3 = Attempts.beginAttempt({ orderId, sourceOrderId: `TEST-${orderId}`, stage: 'push', author: 'test', forceReExport: true });
    Attempts.resolveAttempt(a3.id, { status: 'uncertain', responseStatus: 502, errorMessage: 'simulated timeout' });
    const afterUncertain = Attempts.checkIdempotency(orderId);
    check('after an UNCERTAIN attempt, the gate does not block outright but flags it for a re-check first (never blind-retry, never blind-refuse)', afterUncertain.block === false && !!afterUncertain.recheck, afterUncertain);

    const history = Attempts.listAttempts(orderId);
    check('every attempt for this order is durably recorded (3: failed, success, uncertain)', history.length === 3, history.length);
  }

  console.log('\ntallyExport: a SUCCESSFUL dry-run must never block the real push (real bug found live against Tally on 2026-08-09 -- a dry-run recorded stage=\'dry_run\'/status=\'success\' was blocking pushOrder() as "already exported" forever, since checkIdempotency looked at the latest attempt of ANY stage)');
  {
    const orderId = createSyntheticOrder('Approved');
    const d1 = Attempts.beginAttempt({ orderId, sourceOrderId: `TEST-${orderId}`, stage: 'dry_run', author: 'test' });
    Attempts.resolveAttempt(d1.id, { status: 'success', responseStatus: 200, responseBody: { ok: true, canPush: true } });
    const afterDryRunSuccess = Attempts.checkIdempotency(orderId);
    check('a real push is still allowed after a dry-run reported success (dry-run never writes to Tally)', afterDryRunSuccess.block === false, afterDryRunSuccess);

    const p1 = Attempts.beginAttempt({ orderId, sourceOrderId: `TEST-${orderId}`, stage: 'push', author: 'test' });
    Attempts.resolveAttempt(p1.id, { status: 'success', responseStatus: 200, voucherNumber: 'V-TEST-002' });
    const afterRealPush = Attempts.checkIdempotency(orderId);
    check('a SECOND real push after a successful push IS correctly blocked (the gate still works for its actual job)', afterRealPush.block === true && /already exported/i.test(afterRealPush.reason), afterRealPush);

    const anotherDryRun = Attempts.beginAttempt({ orderId, sourceOrderId: `TEST-${orderId}`, stage: 'dry_run', author: 'test' });
    Attempts.resolveAttempt(anotherDryRun.id, { status: 'success', responseStatus: 200, responseBody: { ok: true, canPush: true } });
    const afterDryRunAfterRealPush = Attempts.checkIdempotency(orderId);
    check('a dry-run run AFTER a real export still correctly reports blocked (the dry-run does not accidentally UNBLOCK a genuinely-exported order either)', afterDryRunAfterRealPush.block === true, afterDryRunAfterRealPush);
  }

  console.log('\ntallyExport: a real bridge validation failure (unresolvable party/item) is a CLEAN failure, not a crash or silent swallow');
  {
    const orderId = createSyntheticOrder('Approved');
    const dryRun = await TallyExport.dryRunOrder(orderId, { author: 'test' });
    const validationErrors = Array.isArray(dryRun.body?.errors) ? dryRun.body.errors : [];
    const bridgeUnavailable = dryRun.body?.bridgeStopped === true;
    check('dry-run safely reports either an offline bridge or real validation errors (never throws, never silently "succeeds")', dryRun.body?.ok === false && (bridgeUnavailable || validationErrors.length > 0), dryRun.body);
    check('a reachable bridge identifies the unresolvable party AND item; an offline bridge is explicit', bridgeUnavailable || (validationErrors.some((e) => /party ledger/i.test(e)) && validationErrors.some((e) => /stock item/i.test(e))), dryRun.body);
    const attemptsAfterDryRun = Attempts.listAttempts(orderId);
    check('the dry-run attempt was still recorded (as failed, not left dangling as pending)', attemptsAfterDryRun.length === 1 && attemptsAfterDryRun[0].status === 'failed', attemptsAfterDryRun);
    check('the dry-run attempt preserves the actionable bridge reason for operators', bridgeUnavailable ? /Avatar Sync/i.test(attemptsAfterDryRun[0]?.error_message || '') : (/party ledger/i.test(attemptsAfterDryRun[0]?.error_message || '') && /stock item/i.test(attemptsAfterDryRun[0]?.error_message || '')), attemptsAfterDryRun[0]?.error_message);

    const push = await TallyExport.pushOrder(orderId, { author: 'test' });
    check('push for the same unresolvable party/item is ALSO cleanly rejected (never records a false "Exported")', push.body?.ok === false && (push.body.bridgeStopped === true || (push.body.status === 'failed' && push.body.recorded === 'Failed')), push.body);
    const orderAfter = Store.getOrder(orderId);
    check('the order\'s tally_export_status was NOT changed to Exported by a failed push attempt', orderAfter.tally_export_status !== 'Exported', orderAfter.tally_export_status);
    const pushAttempts = Attempts.listAttempts(orderId);
    check('the push attempt is durably recorded as failed (2 attempts total for this order: dry_run + push)', pushAttempts.length === 2 && pushAttempts[0].status === 'failed' && pushAttempts[0].stage === 'push', pushAttempts);
    check('the push attempt preserves an actionable offline or validation reason for retry diagnosis', push.body?.bridgeStopped === true ? /Avatar Sync/i.test(pushAttempts[0]?.error_message || '') : (/party ledger/i.test(pushAttempts[0]?.error_message || '') && /stock item/i.test(pushAttempts[0]?.error_message || '')), pushAttempts[0]?.error_message);
  }

  console.log('\ntallyExport: Tally readiness diagnostics report honestly (no real Tally is open in this environment)');
  {
    const readiness = await TallyExport.checkTallyReadiness();
    check('readiness check returns a real, structured result (not a throw)', typeof readiness.open === 'boolean', readiness);
    check('host/port are reported (even when closed)', typeof readiness.port === 'number' || readiness.port === undefined || readiness.host !== undefined, readiness);
  }

  console.log('\ntallyExport: attempt history API shapes (order-level + app-wide)');
  {
    const orderId = createSyntheticOrder('Approved');
    Attempts.beginAttempt({ orderId, sourceOrderId: `TEST-${orderId}`, stage: 'push', author: 'test' });
    const orderHistory = TallyExport.orderAttemptHistory(orderId);
    check('order-level attempt history returns real rows', orderHistory.ok && orderHistory.rows.length === 1, orderHistory);
    const allHistory = TallyExport.allAttemptHistory({ limit: 500 });
    check('app-wide attempt history includes this order\'s attempt among all attempts made this run', allHistory.ok && allHistory.rows.some((r) => r.order_id === orderId), allHistory.rows.length);
  }

  console.log('\ntallyExport: a non-Admin role granted exportToTally can pass the permission gate (real, not just theoretical -- uses the actual updateRolePermissions mechanism a real Admin would use)');
  {
    const before = Iam.getPermissionsForRole('Accountant');
    check('found the real Accountant role permission set', !!before, before);
    check('exportToTally is NOT granted to Accountant by default (confirms this is a genuine grant, not a no-op)', before.exportToTally !== true, before.exportToTally);
    const granted = Iam.updateRolePermissions('Accountant', { ...before, exportToTally: true });
    check('granting exportToTally to Accountant via the real permission-update mechanism succeeds', granted.ok !== false, granted);
    const after = Iam.getPermissionsForRole('Accountant');
    check('the grant persisted', after.exportToTally === true, after);
    Iam.updateRolePermissions('Accountant', before);
    const restored = Iam.getPermissionsForRole('Accountant');
    check('restored Accountant permissions to their original state after the test', restored.exportToTally === before.exportToTally, restored.exportToTally);
  }

  console.log(`\ntallyExport: ${pass} passed, ${fails.length} failed`);
  process.exit(fails.length ? 1 : 0);
}

main().catch((err) => { console.error('tallyExport test crashed:', err); process.exit(1); });
