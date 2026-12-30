// Runs test files that need the real better-sqlite3.
//
// The copy in node_modules is built for Electron's ABI (npm run rebuild:native),
// so plain node cannot load it -- it fails with NODE_MODULE_VERSION. Electron
// with ELECTRON_RUN_AS_NODE=1 is the same Node that the app runs, with the ABI
// the native module was built against, so these tests run there instead.
//
// Run: node scripts/run-electron-node-tests.mjs [test file ...]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_TESTS = ['tests/candidate-promotion.test.cjs', 'tests/voucher-fetch-recovery.test.cjs', 'tests/mirror-validation.test.cjs', 'tests/sync-write-plans.test.cjs', 'tests/stale-voucher-removal.test.cjs', 'tests/master-superseded.test.cjs', 'tests/window-never-waits.test.cjs'];
const tests = process.argv.slice(2).length ? process.argv.slice(2) : DEFAULT_TESTS;

const electron = path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe');
if (!fs.existsSync(electron)) {
  console.error(`Electron is not installed at ${electron}. Run npm install first.`);
  process.exit(1);
}
for (const file of tests) {
  if (fs.existsSync(path.join(root, file))) continue;
  console.error(`No such test file: ${file}`);
  process.exit(1);
}

const child = spawn(electron, ['--test', '--test-reporter=spec', ...tests], {
  cwd: root,
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  stdio: 'inherit',
});
child.on('exit', (code) => process.exit(code ?? 1));
