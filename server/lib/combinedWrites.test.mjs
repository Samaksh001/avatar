import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import Database from 'better-sqlite3';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : ' -> ' + JSON.stringify(detail)); }
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(__dirname, '..', '..');
const PORT = 5394;
const BASE = `http://127.0.0.1:${PORT}`;
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'avatar-combined-test-'));
const COMBINED = '__combined__';

function waitForServer(child, timeoutMs = 90_000) {
  return new Promise((resolve, reject) => {
    let buf = '';
    let settled = false;
    const timer = setTimeout(() => { if (!settled) { settled = true; reject(new Error(`server not ready in ${timeoutMs}ms:\n${buf}`)); } }, timeoutMs);
    child.stdout.on('data', (d) => {
      buf += d.toString();
      if (!settled && buf.includes(`http://127.0.0.1:${PORT}`)) { settled = true; clearTimeout(timer); resolve(); }
    });
    child.stderr.on('data', (d) => { buf += d.toString(); });
    child.on('exit', (code) => { if (!settled) { settled = true; clearTimeout(timer); reject(new Error(`server exited early (${code}):\n${buf}`)); } });
  });
}

async function call(method, url, { token, body } = {}, deadlineMs = 60_000) {
  const until = Date.now() + deadlineMs;
  let lastError = null;
  while (Date.now() < until) {
    try {
      const res = await fetch(`${BASE}${url}`, {
        method,
        headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch {  }
      return { status: res.status, json, text };
    } catch (error) {
      lastError = error;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Error(`${method} ${url} never answered: ${lastError?.message}`);
}

const stamp = Date.now();
const ATTEMPTS = [
  {
    what: 'a sales target',
    url: '/api/sales-targets',
    body: { firm: COMBINED, scopeType: 'salesman', scopeValue: `COMBINED TEST ${stamp}`, metric: 'total_sales', periodStart: '20260901', periodEnd: '20260930', targetAmount: 100000, countStage: 'tally_sales' },
  },
  {
    what: 'a collection target',
    url: '/api/credit-control/collection-target',
    body: { firm: COMBINED, month: '2026-09', targetAmount: 250000 },
  },
  {
    what: 'an order draft',
    url: '/api/order-drafts',
    body: { firm: COMBINED, retailerLedgerName: `COMBINED TEST RETAILER ${stamp}`, lines: [{ product: 'ind 12w', quantity: 10 }], note: 'combined-write probe' },
  },
  {
    what: 'a taught product alias',
    url: '/api/ai-training/alias',
    body: { firm: COMBINED, alias: `combined probe ${stamp}`, itemName: 'Anything' },
  },
  {
    what: 'a manual training note',
    url: '/api/ai-training/note',
    body: { firm: COMBINED, scope: 'order', instruction: `combined probe ${stamp}` },
  },
  {
    what: 'a retailer visit',
    url: '/api/field-force/visits/start',
    body: { firm: COMBINED, retailerLedgerName: `COMBINED TEST RETAILER ${stamp}`, lat: 26.92, lng: 75.79, accuracy: 10 },
  },
  {
    what: 'a field-force check-in',
    url: '/api/field-force/check-in',
    body: { firm: COMBINED, lat: 26.92, lng: 75.79, accuracy: 10 },
  },
  {
    what: 'a payment hold',
    url: '/api/credit-control/payment-holds',
    body: { firm: COMBINED, retailerLedgerName: `COMBINED TEST RETAILER ${stamp}`, reason: 'combined-write probe', amount: 1000 },
  },
  {
    what: 'a payment promise',
    url: '/api/credit-control/promises',
    body: { firm: COMBINED, retailerLedgerName: `COMBINED TEST RETAILER ${stamp}`, amount: 1000, promisedDate: '20260930' },
  },
  {
    what: 'a product task',
    url: '/api/tasks',
    body: { firm: COMBINED, title: `combined probe ${stamp}`, points: 10, itemName: 'Anything' },
  },
  {
    what: 'a dispatch hold on a pending bill',
    url: '/api/dispatch/pending-bills/hold',
    body: { firm: COMBINED, billNumber: `COMBINED-${stamp}`, reason: 'combined-write probe' },
  },
  {
    what: 'an advertisement request',
    url: '/api/advertisement/requests',
    body: { firm: COMBINED, retailerLedgerName: `COMBINED TEST RETAILER ${stamp}`, itemType: 'Board', quantity: 1, reason: 'combined-write probe' },
  },
  {
    what: 'a customer complaint',
    url: '/api/customer-operations/complaints',
    body: { firm: COMBINED, retailerLedgerName: `COMBINED TEST RETAILER ${stamp}`, productName: 'Anything', issue: 'combined-write probe' },
  },
  {
    what: 'a replacement',
    url: '/api/customer-operations/replacements',
    body: { firm: COMBINED, retailerLedgerName: `COMBINED TEST RETAILER ${stamp}`, itemName: 'Anything', quantity: 1, reason: 'combined-write probe' },
  },
  {
    what: 'an account-confirmation campaign',
    url: '/api/account-confirmation/campaigns',
    body: { firm: COMBINED, name: `combined probe ${stamp}`, asOfDate: '20260930' },
  },
  {
    what: 'a collections campaign',
    url: '/api/collections/campaigns',
    body: { firm: COMBINED, name: `combined probe ${stamp}`, strategy: 'reminder' },
  },
];

const child = spawn(process.execPath, [path.join(repoRoot, 'server', 'index.mjs')], {
  cwd: repoRoot,
  env: { ...process.env, PORT: String(PORT), NODE_ENV: 'test', AVATAR_FIRST_ADMIN_USER: 'admin', AVATAR_FIRST_ADMIN_PASSWORD: 'admin123', AVATAR_TEST_DATA_ROOT: tmpRoot, AVATAR_DATA_ROOT: tmpRoot },
  stdio: ['ignore', 'pipe', 'pipe'],
});

try {
  await waitForServer(child);

  const login = await call('POST', '/api/auth/login', { body: { username: 'admin', password: 'admin123' } });
  if (login.status !== 200 || !login.json?.token) {
    console.log('  SKIP  this build does not seed a default administrator on a fresh root; nothing to drive the test with');
    child.kill();
    process.exit(0);
  }
  const token = login.json.token;

  console.log('\n--- 1. what each route says when asked to create it under Combined ---');
  const accepted = [];
  for (const attempt of ATTEMPTS) {
    const res = await call('POST', attempt.url, { token, body: attempt.body });
    const refused = res.status >= 400 || res.json?.ok === false || !!res.json?.error;
    const mentionsCompany = /combined|compan|firm/i.test(String(res.json?.error || res.text || ''));
    if (refused) {
      check(`${attempt.what}: refused`, true);
      if (!mentionsCompany) {
        console.log(`        note: refused for another reason -- "${String(res.json?.error || '').slice(0, 90)}"`);
      }
    } else {
      accepted.push(attempt);
      check(`${attempt.what}: refused`, false, { status: res.status, body: String(res.text).slice(0, 200) });
    }
  }

  const listsA = await call('GET', '/api/pricing/price-lists?firm=beta', { token });
  const listsB = await call('GET', '/api/pricing/price-lists?firm=alpha', { token });
  const ids = (r) => (Array.isArray(r.json) ? r.json.map((l) => l.id).join(',') : '');
  check('the four shared price lists open, and are the same lists whichever company is on top',
    listsA.status === 200 && Array.isArray(listsA.json) && listsA.json.length === 4 && ids(listsA) === ids(listsB),
    { a: listsA.status, b: listsB.status, idsA: ids(listsA), idsB: ids(listsB) });

  console.log('\n--- 2. and what the database actually holds afterwards ---');
  const metaPath = path.join(tmpRoot, 'avatar_meta.db');
  check('the throwaway database exists, so the probe really reached a store', fs.existsSync(metaPath), metaPath);

  const db = new Database(metaPath, { readonly: true });
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
  const looksLikeFirmColumn = (name) => /(^|_)(firm|company)(_name)?$/i.test(name);
  const orphans = [];
  let scanned = 0;
  for (const { name: table } of tables) {
    const cols = db.prepare(`PRAGMA table_info("${table}")`).all().filter((c) => looksLikeFirmColumn(c.name));
    for (const col of cols) {
      scanned++;
      const n = db.prepare(`SELECT COUNT(*) AS n FROM "${table}" WHERE "${col.name}" = ?`).get(COMBINED).n;
      if (n > 0) orphans.push({ table, column: col.name, rows: n });
    }
  }
  db.close();

  const DELIBERATELY_FIRM_UNIVERSAL = new Set(['pricing_versions']);
  const unexpected = orphans.filter((o) => !DELIBERATELY_FIRM_UNIVERSAL.has(o.table));
  const expected = orphans.filter((o) => DELIBERATELY_FIRM_UNIVERSAL.has(o.table));

  console.log(`  scanned ${scanned} company columns across ${tables.length} tables`);
  for (const o of expected) console.log(`        by design  ${o.table}.${o.column} = ${o.rows} row(s) (firm-universal price lists)`);
  for (const o of unexpected) console.log(`        ORPHAN     ${o.table}.${o.column} = ${o.rows} row(s)`);
  check('no business record was stored against Combined', unexpected.length === 0, unexpected);
  check('and the one firm-universal table is still firm-universal, not silently changed', expected.length === 1, expected);

  console.log('\n--- 3. Combined still reads, because that is the whole point of it ---');
  const read = await call('GET', '/api/sales-targets?firm=__combined__', { token });
  check('a Combined READ is allowed and answers', read.status === 200, { status: read.status });

  if (accepted.length) {
    console.log('\n  Routes that accepted a Combined record:');
    for (const a of accepted) console.log(`        ${a.url}  (${a.what})`);
  }
} finally {
  child.kill();
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {  }
}

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
