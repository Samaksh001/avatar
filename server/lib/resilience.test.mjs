import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';

let pass = 0; const fails = [];
function check(name, cond, detail) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); } }

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(__dirname, '..', '..');
const PORT = await new Promise((resolve, reject) => {
  const probe = net.createServer().once('error', reject);
  probe.listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});
const BASE = `http://127.0.0.1:${PORT}`;
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'avatar-resilience-test-'));
const tmpCompanies = path.join(tmpRoot, 'companies');
fs.mkdirSync(tmpCompanies, { recursive: true });
fs.writeFileSync(path.join(tmpRoot, 'settings.json'), JSON.stringify({ dataPath: tmpCompanies }));

function waitForServer(child, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    let buf = '';
    let settled = false;
    const hardTimer = setTimeout(() => { if (!settled) { settled = true; reject(new Error(`server did not become ready within ${timeoutMs}ms; output so far:\n${buf}`)); } }, timeoutMs);
    child.stdout.on('data', (d) => {
      buf += d.toString();
      if (!settled && buf.includes(`http://127.0.0.1:${PORT}`)) { settled = true; clearTimeout(hardTimer); resolve(); }
    });
    child.stderr.on('data', (d) => { buf += d.toString(); });
    child.on('exit', (code) => { if (!settled) { settled = true; clearTimeout(hardTimer); reject(new Error(`server exited early (code ${code}); output:\n${buf}`)); } });
  });
}

async function fetchRetrying(url, opts = {}, { deadlineMs = 120000, retryDelayMs = 1500, timeoutMs = 6000 } = {}) {
  const deadline = Date.now() + deadlineMs;
  let lastErr;
  while (Date.now() < deadline) {
    try {
      return await fetch(url, { ...opts, signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, retryDelayMs));
    }
  }
  throw lastErr;
}

async function main() {
  const child = spawn(process.execPath, [path.join(repoRoot, 'server', 'index.mjs')], {
    cwd: repoRoot,
    env: { ...process.env, PORT: String(PORT), NODE_ENV: 'test', AVATAR_TEST_DATA_ROOT: tmpRoot, AVATAR_DATA_ROOT: tmpRoot },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await waitForServer(child);

    console.log('\nAn unmatched GET under /api/* fails fast with a clean 404 once the server is actually live (used to hang forever regardless of load)');
    {
      const res = await fetchRetrying(`${BASE}/api/this-route-does-not-exist`);
      const body = await res.json().catch(() => null);
      check('status is 401 or 404, not a hang/5xx', res.status === 401 || res.status === 404, res.status);
      check('body is real JSON with an error field', !!body?.error, body);
    }

    console.log('\nAn unmatched POST under /api/* also fails fast with clean JSON');
    {
      const res = await fetchRetrying(`${BASE}/api/also-not-a-route`, { method: 'POST' }, { deadlineMs: 10000 });
      const body = await res.json().catch(() => null);
      check('status is 401 or 404, not a hang/5xx', res.status === 401 || res.status === 404, res.status);
      check('body is real JSON with an error field', !!body?.error, body);
    }

    console.log('\nA malformed JSON POST body gets the app\'s normal { error } JSON shape, not Express\'s default HTML error page');
    {
      const res = await fetchRetrying(`${BASE}/api/auth/login`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{not valid json at all',
      }, { deadlineMs: 10000 });
      const contentType = res.headers.get('content-type') || '';
      check('status is 400', res.status === 400, res.status);
      check('content-type is JSON, not text/html', contentType.includes('application/json'), contentType);
      const body = await res.json().catch(() => null);
      check('body is real JSON with an error field describing malformed JSON', /json/i.test(body?.error || ''), body);
    }

    console.log('\nA genuinely valid request still works normally (the fix did not break the happy path)');
    {
      const res = await fetchRetrying(`${BASE}/api/auth/login`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'no-such-user', password: 'x' }),
      }, { deadlineMs: 10000 });
      const body = await res.json().catch(() => null);
      check('a well-formed request against a real route still gets a normal response', res.status === 200 || res.status === 401, res.status);
      check('body is the expected shape (ok:false for bad creds), not swallowed by the new handlers', body?.ok === false, body);
    }
  } finally {
    child.kill();
    for (let attempt = 0; attempt < 10; attempt++) {
      await new Promise((r) => setTimeout(r, 300));
      try { fs.rmSync(tmpRoot, { recursive: true, force: true }); break; }
      catch (e) { if (attempt === 9) console.warn('cleanup warning (non-fatal):', e.message); }
    }
  }
}

main()
  .then(() => {
    console.log(`\n${pass} passed, ${fails.length} failed`);
    if (fails.length) { console.log('FAILED:', fails.join(', ')); process.exit(1); }
  })
  .catch((e) => { console.error('resilience.test.mjs crashed:', e); process.exit(1); });
