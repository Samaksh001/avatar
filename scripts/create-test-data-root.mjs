import path from 'path';
import fs from 'fs';
import Database from 'better-sqlite3';
import { fileURLToPath } from 'url';
import { pruneQuietly } from './cleanup-test-artifacts.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const LIVE_DATA_ROOT = path.join(ROOT, 'data');

function ts() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${process.hrtime.bigint().toString(36)}`;
}

const pruned = pruneQuietly({ keep: 2, maxAgeHours: 6 });
if (pruned.removed) {
  console.log(`Pruned ${pruned.removed} old test data root(s), ${(pruned.bytes / 1024 ** 3).toFixed(2)} GB.`);
}

const TEST_ROOT = path.join(ROOT, 'test-data-roots', `write-tests-${ts()}`);
fs.mkdirSync(TEST_ROOT, { recursive: true });

// The tests run on a copy of the made-up books, never on a real company's.
// npm test builds a fresh set and names it in AVATAR_TEST_BOOKS.
const SOURCE = process.env.AVATAR_TEST_BOOKS || path.join(LIVE_DATA_ROOT, 'demo');
const srcDbPath = path.join(SOURCE, 'avatar_meta.db');
if (!fs.existsSync(srcDbPath)) {
  console.error('The made-up books are not there yet. Run: npm run demo:data');
  process.exit(1);
}
const copyDb = async (from, to) => {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  const db = new Database(from, { readonly: true, fileMustExist: true });
  try { await db.backup(to); } finally { db.close(); }
};
const destDbPath = path.join(TEST_ROOT, 'avatar_meta.db');
await copyDb(srcDbPath, destDbPath);
const BOOKS = path.join(TEST_ROOT, 'companies');
for (const company of fs.readdirSync(path.join(SOURCE, 'companies'))) {
  const from = path.join(SOURCE, 'companies', company, 'avatar-sync.db');
  if (!fs.existsSync(from)) continue;
  await copyDb(from, path.join(BOOKS, company, 'avatar-sync.db'));
  // Many tests write only to a company whose name ends in "Testing".
  if (company === 'Alpha Electricals') await copyDb(from, path.join(BOOKS, `${company} Testing`, 'avatar-sync.db'));
}

fs.mkdirSync(path.join(TEST_ROOT, 'uploads'), { recursive: true });
fs.mkdirSync(path.join(TEST_ROOT, 'visit-photos'), { recursive: true });
fs.writeFileSync(path.join(TEST_ROOT, 'settings.json'), JSON.stringify({ dataPath: BOOKS }));

const marker = {
  purpose: 'disposable write-test data root',
  createdAt: new Date().toISOString(),
  clonedFrom: srcDbPath,
  note: 'Safe to delete. Provisioned by scripts/create-test-data-root.mjs. ' +
        'Presence of this file is what testEnvironmentGuard.mjs checks for ' +
        'before allowing write-capable tests to run against DATA_ROOT.',
};
fs.writeFileSync(path.join(TEST_ROOT, '.avatar-test-root-marker.json'), JSON.stringify(marker, null, 2));

const verifyDb = new Database(destDbPath, { readonly: true, fileMustExist: true });
const integrity = verifyDb.pragma('integrity_check', { simple: true });
const tableCount = verifyDb.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table'").get().n;
verifyDb.close();

const result = { testRoot: TEST_ROOT, dbBytes: fs.statSync(destDbPath).size, integrity, tableCount };
console.log(JSON.stringify(result, null, 2));
console.log('\nExport before running write tests:');
console.log(`  NODE_ENV=test AVATAR_TEST_DATA_ROOT="${TEST_ROOT}" AVATAR_DATA_ROOT="${TEST_ROOT}"`);
if (integrity !== 'ok') process.exit(1);
