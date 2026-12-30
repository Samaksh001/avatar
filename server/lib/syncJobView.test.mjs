import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const source = fs.readFileSync(path.join(root, 'src/lib/syncJobView.ts'), 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
const tmp = path.join(root, 'test-data-roots', `syncJobView-${process.pid}.mjs`);
fs.mkdirSync(path.dirname(tmp), { recursive: true });
fs.writeFileSync(tmp, js);
const { syncJobView, isTerminalJobStatus, NOT_RESPONDING_AFTER_MS } = await import(pathToFileURL(tmp).href);
fs.rmSync(tmp, { force: true });

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`  PASS ${name}`); };
const now = Date.parse('2026-09-13T08:15:00.000Z');
const ago = (ms) => new Date(now - ms).toISOString();
const running = { status: 'running', progress: { entityType: 'reconciliation', stage: 'Validating mirror', percent: 96 }, heartbeatAt: ago(3_000) };

check('the 12 September case: Avatar Sync no longer knows the job, so it has ended', () => {
  const view = syncJobView(running, { notFound: true }, now);
  assert.equal(view.terminal, true);
  assert.match(view.label, /Ended/);
  assert.doesNotMatch(view.label, /Running|Validating/);
});

check('Avatar Sync not running ends the job on screen too', () => {
  const view = syncJobView(running, { bridgeStopped: true }, now);
  assert.equal(view.terminal, true);
  assert.equal(view.tone, 'bad');
});

check('a minute of failed polls reads Not responding, never Running', () => {
  assert.equal(syncJobView(running, { unreachableSince: now - NOT_RESPONDING_AFTER_MS - 1 }, now).label, 'Not responding');
  assert.equal(syncJobView(running, { unreachableSince: now - 5_000 }, now).label, 'Running');
});

check('a stale heartbeat reads Not responding even while polls succeed', () => {
  assert.equal(syncJobView({ ...running, heartbeatAt: ago(NOT_RESPONDING_AFTER_MS + 1) }, {}, now).label, 'Not responding');
});

check('final results win over everything else', () => {
  assert.equal(syncJobView({ ...running, status: 'failed' }, { unreachableSince: now - 999_999 }, now).label, 'Failed');
  assert.equal(syncJobView({ status: 'success' }, {}, now).label, 'Completed');
  assert.equal(syncJobView({ status: 'partial' }, {}, now).label, 'Completed with problems');
  assert.equal(syncJobView({ status: 'cancelled' }, {}, now).label, 'Cancelled');
  for (const status of ['success', 'partial', 'failed', 'cancelled']) assert.equal(isTerminalJobStatus(status), true);
  for (const status of ['queued', 'running']) assert.equal(isTerminalJobStatus(status), false);
});

check('the bridge\'s own display status is shown as it is', () => {
  assert.equal(syncJobView({ ...running, displayStatus: 'Waiting for Tally' }, {}, now).label, 'Waiting for Tally');
  assert.equal(syncJobView({ ...running, displayStatus: 'Finishing safe handover' }, {}, now).label, 'Finishing safe handover');
});

check('an older bridge without display status gets the same words from the job', () => {
  assert.equal(syncJobView({ ...running, progress: { entityType: 'promotion' }, stopRequestedAt: ago(1_000) }, {}, now).label, 'Finishing safe handover');
  assert.equal(syncJobView({ ...running, stopRequestedAt: ago(1_000) }, {}, now).label, 'Stopping');
});

console.log(`\nsyncJobView: ${passed} passed, 0 failed`);
