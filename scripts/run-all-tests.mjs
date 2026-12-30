#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const sequence = pkg.scripts?.['test:sequence'];
if (!sequence) {
  console.error('package.json has no "test:sequence" script — cannot determine the suite order.');
  process.exit(2);
}

const suites = sequence.split('&&').map((part) => part.trim()).filter(Boolean).map((cmd) => {
  const match = cmd.match(/^npm run (test:[A-Za-z0-9:_-]+)$/);
  if (!match) {
    console.error(`"test:sequence" contains an entry this runner cannot parse: ${cmd}`);
    console.error('Every entry must be exactly `npm run test:<name>`.');
    process.exit(2);
  }
  return match[1];
});

const GUARD = 'test:no-real-sends';
if (suites[0] !== GUARD) {
  console.error(`"test:sequence" must start with npm run ${GUARD}.`);
  process.exit(2);
}
const blankSecrets = join(tmpdir(), 'avatar-tests-no-whatsapp-secrets.json');
writeFileSync(blankSecrets, '{}');
const env = { ...process.env, AVATAR_WHATSAPP_SECRETS_FILE: blankSecrets, AVATAR_UNDER_TEST: '1' };

const failed = [];
const startedAt = Date.now();

for (const [index, suite] of suites.entries()) {
  console.log(`\n──────── [${index + 1}/${suites.length}] ${suite}`);
  const result = spawnSync(`npm run ${suite}`, { stdio: 'inherit', shell: true, env });
  if (result.status !== 0 && suite === GUARD) {
    console.error('\nThe no-real-sends guard failed, so no other suite was run.');
    process.exit(1);
  }
  if (result.status !== 0) {
    failed.push({
      suite,
      exitCode: result.status,
      signal: result.signal || null,
      error: result.error?.message || null,
    });
  }
}

const seconds = Math.round((Date.now() - startedAt) / 1000);
console.log(`\n════════ ${suites.length - failed.length}/${suites.length} suites passed in ${seconds}s`);
if (failed.length) {
  console.log(`\n${failed.length} suite${failed.length === 1 ? '' : 's'} FAILED:`);
  for (const failure of failed) {
    const reason = failure.error
      ? `spawn error: ${failure.error}`
      : failure.signal
        ? `signal ${failure.signal}`
        : `exit ${failure.exitCode}`;
    console.log(`  ✗ ${failure.suite} (${reason})`);
  }
  console.log('\nRun one on its own to see its output, e.g.  npm run ' + failed[0].suite);
  process.exit(1);
}
console.log('All suites passed.');
