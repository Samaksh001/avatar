#!/usr/bin/env node
// Runs every app test file, several at once, on a fresh set of made-up books.
//   npm test                      all of them
//   npm test -- order whatsapp    only files whose path contains one of these words
// Nothing here reads or writes ./data: the books are built in test-data-roots and removed at the end.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const GUARD = 'server/lib/testRun.test.mjs'; // proves that tests cannot send real messages
const OWN_ROOT = /(whatsappCloudIngest|whatsappKeysAndBackup)\.test\.mjs$/; // these two make their own data folder
const LIMIT_MS = 240000;
const SKIP = new Set(['node_modules', 'sync', 'loyalty', 'dist', 'data', 'test-data-roots']);

const files = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = dir ? `${dir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) { if (!entry.name.startsWith('.') && !(dir === '' && SKIP.has(entry.name)) && entry.name !== 'node_modules') walk(rel); }
    else if (entry.name.endsWith('.test.mjs') && rel !== GUARD) files.push(rel);
  }
})('');
const words = process.argv.slice(2);
const wanted = files.sort().filter((f) => !words.length || words.some((w) => f.toLowerCase().includes(w.toLowerCase())));

const books = path.join(ROOT, 'test-data-roots', `books-${process.pid}`);
const noSecrets = path.join(books, 'no-secrets.json');
fs.mkdirSync(books, { recursive: true });
process.on('exit', () => { try { fs.rmSync(books, { recursive: true, force: true }); } catch { /* a slow file lock: harmless */ } });
process.on('SIGINT', () => process.exit(130));
fs.writeFileSync(noSecrets, '{}');
const env = {
  ...process.env,
  AVATAR_UNDER_TEST: '1',
  AVATAR_TEST_BOOKS: books,
  AVATAR_WHATSAPP_SECRETS_FILE: noSecrets,
  AVATAR_ORDER_AI: '0',
  OLLAMA_URL: 'http://127.0.0.1:9',
  CODEX_HOME: path.join(books, 'no-codex'),
  // Production no longer seeds a built-in admin / admin123; the tests pin that
  // known first-run pair so the "first password" and sign-in paths stay testable.
  AVATAR_FIRST_ADMIN_USER: 'admin',
  AVATAR_FIRST_ADMIN_PASSWORD: 'admin123',
};

console.log('Making the made-up books...');
const made = spawnSync(process.execPath, ['demo/make-demo.mjs'], { cwd: ROOT, env: { ...env, AVATAR_DATA_ROOT: books, AVATAR_DEMO_FIRMS: '', AVATAR_DEMO_BRAND: '' }, encoding: 'utf8' });
if (made.status !== 0) { console.error(`Could not make the books:\n${made.stdout}${made.stderr}`); process.exit(1); }

// Each file gets its own copy of the books, made by scripts/create-test-data-root.mjs. Remove that copy when the file is done.
const clear = (out) => {
  const made = out.match(/^Provisioned isolated test data root: (.+)$/m)?.[1]?.trim();
  if (made && path.dirname(made) === path.join(ROOT, 'test-data-roots') && path.basename(made).startsWith('write-tests-')) {
    try { fs.rmSync(made, { recursive: true, force: true, maxRetries: 3 }); } catch { /* cleaned up by a later run */ }
  }
};

const run = (file) => new Promise((done) => {
  const own = OWN_ROOT.test(file);
  const childEnv = { ...env };
  if (/whatsappKeysAndBackup/.test(file)) delete childEnv.AVATAR_WHATSAPP_SECRETS_FILE;
  const child = spawn(process.execPath, own ? [file] : ['scripts/run-write-tests.mjs', file], { cwd: ROOT, env: childEnv });
  let out = '';
  let late = false;
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  const timer = setTimeout(() => { late = true; child.kill(); }, LIMIT_MS);
  child.on('close', (code) => { clearTimeout(timer); clear(out); done({ file, ok: code === 0, why: late ? 'took over 4 minutes' : `exit ${code}`, out }); });
});

const startedAt = Date.now();
const guard = await run(GUARD);
if (!guard.ok) {
  console.error(`${guard.out}\nThe check that tests cannot send real messages failed, so nothing else was run.`);
  process.exit(1);
}
const atOnce = Math.max(2, Math.min(7, Number(process.env.AVATAR_TEST_JOBS) || os.availableParallelism() - 1));
console.log(`Running ${wanted.length + 1} test files, ${atOnce} at a time.`);
const failed = [];
const queue = [...wanted];
await Promise.all(Array.from({ length: atOnce }, async () => {
  while (queue.length) {
    const r = await run(queue.shift());
    console.log(`  ${r.ok ? 'ok  ' : 'FAIL'} ${r.file}`);
    if (!r.ok) failed.push(r);
  }
}));

// What went wrong first (each failed check with the lines after it), then the end of the output.
const story = (out) => {
  const lines = out.split('\n');
  const at = lines.flatMap((l, i) => (/^\s*(not ok|FAIL|✖|✗)\b/.test(l) ? [i] : [])).slice(0, 5);
  return [...at.flatMap((i) => [...lines.slice(i, i + 22), '  ...']), ...lines.slice(at.length ? -12 : -60)].join('\n');
};
for (const r of failed) console.log(`\n──────── ${r.file} (${r.why})\n${story(r.out)}`);
console.log(`\n${wanted.length + 1 - failed.length} of ${wanted.length + 1} test files passed in ${Math.round((Date.now() - startedAt) / 1000)}s`);
if (failed.length) { for (const r of failed) console.log(`  FAILED ${r.file}`); process.exit(1); }
