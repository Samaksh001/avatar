import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const testFiles = process.argv.slice(2);

if (testFiles.length === 0) {
  console.error('Usage: node scripts/run-write-tests.mjs <testFile...>');
  process.exit(1);
}

let testRoot = process.env.AVATAR_TEST_DATA_ROOT;
if (!testRoot) {
  const provision = spawnSync('node', [path.join(__dirname, 'create-test-data-root.mjs')], {
    cwd: ROOT, encoding: 'utf8',
  });
  if (provision.status !== 0) {
    console.error('Failed to provision isolated test data root:\n' + provision.stdout + provision.stderr);
    process.exit(1);
  }
  const match = provision.stdout.match(/"testRoot":\s*"((?:[^"\\]|\\.)*)"/);
  if (!match) {
    console.error('Could not parse test root path from provisioning output:\n' + provision.stdout);
    process.exit(1);
  }
  testRoot = JSON.parse(`"${match[1]}"`);
  console.log(`Provisioned isolated test data root: ${testRoot}`);
}

let secretsFile = process.env.AVATAR_WHATSAPP_SECRETS_FILE;
if (!secretsFile) {
  secretsFile = path.join(os.tmpdir(), 'avatar-tests-no-whatsapp-secrets.json');
  fs.writeFileSync(secretsFile, '{}');
}
const childEnv = { ...process.env, NODE_ENV: 'test', AVATAR_TEST_DATA_ROOT: testRoot, AVATAR_DATA_ROOT: testRoot, AVATAR_WHATSAPP_SECRETS_FILE: secretsFile, AVATAR_UNDER_TEST: '1', AVATAR_SYNC_DATA: path.join(testRoot, 'companies'), AVATAR_SYNC_BRIDGE_URL: 'http://127.0.0.1:9', OLLAMA_URL: 'http://127.0.0.1:9' };

let allOk = true;
for (const file of testFiles) {
  console.log(`\n=== ${file} (isolated root: ${testRoot}) ===`);
  const r = spawnSync('node', ['--import', './server/lib/metaDb.mjs', '--import', './server/lib/warehouse.mjs', file], { cwd: ROOT, env: childEnv, stdio: 'inherit' });
  if (r.status !== 0) allOk = false;
}

if (!allOk) process.exit(1);
