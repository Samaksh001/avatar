import { checkDatabaseIntegrity, checkJsonFile, checkWritePermission, EXPECTED_TABLES } from './dbHealthCheck.mjs';
import { META_DB } from './metaDb.mjs';
import { makeAllTables } from './allTables.mjs';
import fs from 'fs';
import path from 'path';
import os from 'os';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
}

console.log('dbHealthCheck: the server makes every table when it starts');
const made = makeAllTables();
check('no store failed to make its tables', made.ok, made.failed);
check('a second start is fine too', makeAllTables().ok);

console.log('\ndbHealthCheck: real metadata DB integrity (read-only)');
const result = checkDatabaseIntegrity(META_DB);
check('real DB exists', result.exists, result);
check('real DB passes integrity_check', result.integrityOk, result.integrityDetail);
check('real DB has no missing expected tables', result.missingTables.length === 0, result.missingTables);
check('EXPECTED_TABLES list is non-trivial', EXPECTED_TABLES.length > 50, EXPECTED_TABLES.length);

console.log('\ndbHealthCheck: missing DB file reports cleanly, not a crash');
const missing = checkDatabaseIntegrity('D:\\this-path-does-not-exist\\nope.db');
check('missing file -> ok:false, exists:false, no throw', missing.ok === false && missing.exists === false, missing);

console.log('\ndbHealthCheck: JSON validity');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'avatar-dbhealth-test-'));
try {
  const validJson = path.join(tmpDir, 'valid.json');
  const invalidJson = path.join(tmpDir, 'invalid.json');
  fs.writeFileSync(validJson, '{"a":1}');
  fs.writeFileSync(invalidJson, '{not valid json');
  check('valid JSON passes', checkJsonFile(validJson).ok === true);
  check('invalid JSON fails with detail', checkJsonFile(invalidJson).ok === false && !!checkJsonFile(invalidJson).error);
  check('missing file is ok:true, exists:false (absent config is not corrupt)', checkJsonFile(path.join(tmpDir, 'missing.json')).ok === true);

  console.log('\ndbHealthCheck: write-permission probe');
  const writable = checkWritePermission(tmpDir);
  check('writable temp dir reports ok', writable.ok === true, writable);
  check('probe file does not linger after the check', fs.readdirSync(tmpDir).length === 2, fs.readdirSync(tmpDir));
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

console.log(`\ndbHealthCheck: ${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
