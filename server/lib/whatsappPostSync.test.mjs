import { syncPermitsRebuild } from './whatsappConnect.mjs';

let pass = 0; const fails = [];
const check = (name, cond) => { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name); } };

console.log('\nA clearly successful run permits the rebuild');
{
  for (const s of ['success', 'Success', 'COMPLETED', 'completed', 'done', 'finished', 'ok']) {
    check(`status "${s}" is allowed`, syncPermitsRebuild({ status: s }).allowed === true);
  }
  check('nested under .run is unwrapped', syncPermitsRebuild({ run: { status: 'Success' } }).allowed === true);
  check('nested under .job is unwrapped', syncPermitsRebuild({ job: { status: 'success' } }).allowed === true);
  check('a "state" field works too', syncPermitsRebuild({ state: 'completed' }).allowed === true);
}

console.log('\nAn IN-PROGRESS sync must never trigger a rebuild (half-written mirror)');
{
  for (const s of ['running', 'Running', 'in_progress', 'in-progress', 'started', 'queued', 'pending']) {
    const v = syncPermitsRebuild({ status: s });
    check(`status "${s}" is refused`, v.allowed === false && /not committed/i.test(v.reason));
  }
}

console.log('\nA FAILED sync must never trigger a rebuild (partial mirror)');
{
  for (const s of ['failed', 'Error', 'aborted', 'cancelled', 'rejected']) {
    const v = syncPermitsRebuild({ status: s });
    check(`status "${s}" is refused`, v.allowed === false && /did not succeed|partial/i.test(v.reason));
  }
}

console.log('\nAnything unrecognised is REFUSED, never assumed successful');
{
  const v = syncPermitsRebuild({ status: 'weird-new-status' });
  check('an unknown status refuses rather than guessing', v.allowed === false && /refusing to rebuild rather than guess/i.test(v.reason));
  check('no status at all is refused', syncPermitsRebuild({ foo: 1 }).allowed === false);
  check('null payload is refused', syncPermitsRebuild(null).allowed === false);
  check('undefined payload is refused', syncPermitsRebuild(undefined).allowed === false);
  check('a non-object payload is refused', syncPermitsRebuild('success').allowed === false);
}

console.log('\nEvery refusal explains itself (this text reaches the operator + audit log)');
{
  for (const p of [null, { status: 'running' }, { status: 'failed' }, { status: 'mystery' }, {}]) {
    const v = syncPermitsRebuild(p);
    if (!(v.allowed === false && typeof v.reason === 'string' && v.reason.length > 10)) { fails.push('refusal reason for ' + JSON.stringify(p)); console.log('  FAIL refusal reason for', JSON.stringify(p)); }
    else pass++;
  }
  console.log('  PASS every refusal carries an actionable reason');
}

console.log(`\nwhatsappPostSync: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.log('  FAILED:', f); process.exit(1); }
