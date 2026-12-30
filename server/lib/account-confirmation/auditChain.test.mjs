import { assertTestEnvironment } from '../testEnvironmentGuard.mjs';
assertTestEnvironment();
import path from 'path';
import { fileURLToPath } from 'url';
import { spawn } from 'child_process';
import * as Store from './accountConfirmationStore.mjs';
import * as EvidenceVault from './evidenceVaultService.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKER = path.join(__dirname, 'auditChainConcurrencyWorker.mjs');

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
}

function runWorker(workerId, count, actionPrefix) {
  return new Promise((resolve, reject) => {
    const child = spawn('node', [WORKER, String(workerId), String(count), actionPrefix], { env: process.env });
    let out = '';
    child.stdout.on('data', (d) => { out += d.toString(); });
    let err = '';
    child.stderr.on('data', (d) => { err += d.toString(); });
    child.on('exit', (code) => {
      if (code !== 0) return reject(new Error(`worker ${workerId} exited ${code}: ${err}`));
      const lines = out.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
      resolve(lines);
    });
  });
}

function maxId() {
  const all = Store.listAllAuditEvents();
  return all.length ? all[all.length - 1].id : 0;
}
function newRowsSince(baselineId) {
  return Store.listAllAuditEvents().filter((r) => r.id > baselineId);
}

function checkNoForkAndLinear(rows, anchorHash) {
  const prevHashCounts = new Map();
  for (const r of rows) {
    const key = r.prev_event_hash || '__root__';
    prevHashCounts.set(key, (prevHashCounts.get(key) || 0) + 1);
  }
  const forked = [...prevHashCounts.entries()].filter(([, n]) => n > 1);
  let linear = true;
  let prevHash = anchorHash;
  for (const r of rows) {
    if ((r.prev_event_hash || null) !== (prevHash || null)) { linear = false; break; }
    prevHash = r.event_hash;
  }
  return { noFork: forked.length === 0, forked, linear };
}

async function main() {
  const testStartId = maxId();

  console.log('\nauditChain: 2 CONCURRENT OTP-style events from 2 separate real processes (the exact scenario the root-cause note described)');
  {
    const baselineId = maxId();
    const anchorHash = Store.getLastAuditEvent()?.event_hash || null;
    await Promise.all([
      runWorker('otpA', 1, 'phone_otp_requested'),
      runWorker('otpB', 1, 'phone_otp_requested'),
    ]);
    const newRows = newRowsSince(baselineId);
    check('both concurrent writes succeeded (2 new rows)', newRows.length === 2, newRows.length);
    const { noFork, forked, linear } = checkNoForkAndLinear(newRows, anchorHash);
    check('no fork among the 2 concurrent events (no two rows share a prev_event_hash)', noFork, forked);
    check('chain stays linear (each row chains off the immediately-prior row, correctly anchored into pre-existing history)', linear);
  }

  console.log('\nauditChain: 10 CONCURRENT audit events across multiple real processes, MIXED event types');
  {
    const baselineId = maxId();
    const anchorHash = Store.getLastAuditEvent()?.event_hash || null;
    const results = await Promise.all([
      runWorker('mixA', 3, 'otp_verified'),
      runWorker('mixB', 3, 'statement_viewed'),
      runWorker('mixC', 2, 'invitation_reissued'),
      runWorker('mixD', 2, 'dispute_resolved'),
    ]);
    const totalWritten = results.reduce((sum, r) => sum + r.length, 0);
    check('exactly 10 events were attempted across the 4 workers', totalWritten === 10, totalWritten);
    const newRows = newRowsSince(baselineId);
    check('all 10 concurrent, mixed-type events landed (no silent drop, no crash)', newRows.length === 10, newRows.length);
    const { noFork, forked, linear } = checkNoForkAndLinear(newRows, anchorHash);
    check('no fork among the 10 concurrent mixed-type events', noFork, forked);
    check('chain stays linear across all 10', linear);
  }

  console.log('\nauditChain: verifyChain() reports every event THIS TEST wrote (steps above) as individually intact');
  {
    const result = EvidenceVault.verifyChain();
    check('verifyChain() returns ok:true', result.ok === true, result);
    const testEvents = result.events.filter((e) => e.id > testStartId);
    check('found exactly the 12 events this test wrote across the two concurrency steps', testEvents.length === 12, testEvents.length);
    check('every one of this test\'s own new events reports ok:true (correct hash AND correct link)', testEvents.every((e) => e.ok === true), testEvents.filter((e) => !e.ok));
  }

  console.log('\nauditChain: a historical broken link stays DETECTABLE and is never silently repaired (no "fix the chain" behavior exists)');
  {
    const baselineId = maxId();
    Store.insertAuditEvent({
      prevEventHash: 'deliberately-wrong-hash-simulating-tamper-or-legacy-bug',
      eventHash: 'also-fabricated',
      actorType: 'staff', actorId: 'test-tamper-simulation', action: 'deliberate_tamper_test',
      metadata: null, requestId: null, createdAt: new Date().toISOString(),
    });

    const afterTamper = EvidenceVault.verifyChain();
    check('verifyChain() now reports chainIntact:false (the break is detected, not hidden)', afterTamper.chainIntact === false, afterTamper.chainIntact);
    const brokenEvent = afterTamper.events.find((e) => e.action === 'deliberate_tamper_test');
    check('the specific tampered row is flagged ok:false', brokenEvent?.ok === false, brokenEvent);

    const afterNewEvent = Store.appendAuditEvent({ requestId: null, actorType: 'staff', actorId: 'test', action: 'post_tamper_real_event', metadata: null });
    check('a new real event can still be appended after a historical break (operation is not blocked)', !!afterNewEvent.id, afterNewEvent);
    const finalCheck = EvidenceVault.verifyChain();
    check('the historical break is STILL reported after new activity (never silently repaired)', finalCheck.chainIntact === false, finalCheck.chainIntact);
    const stillBroken = finalCheck.events.find((e) => e.action === 'deliberate_tamper_test');
    check('the original tampered row is STILL flagged ok:false (its hash was never rewritten)', stillBroken?.ok === false, stillBroken);
    const newEventRow = finalCheck.events.find((e) => e.action === 'post_tamper_real_event');
    check('the new post-tamper event itself is internally consistent (its OWN hash is correct, even though the chain as a whole is broken upstream)', newEventRow?.hashMatches === true, newEventRow);
    check('the new post-tamper event correctly links to the (broken) row immediately before it, not to some earlier clean ancestor', newEventRow?.linkMatches === true, newEventRow);
  }

  console.log(`\nauditChain: ${pass} passed, ${fails.length} failed`);
  process.exit(fails.length ? 1 : 0);
}

main().catch((err) => { console.error('auditChain test crashed:', err); process.exit(1); });
