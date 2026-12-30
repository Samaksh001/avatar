import http from 'node:http';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';

export const MAX_PARTS = 4000;
const MAX_PATH = 900;
const MAX_MS = 10 * 60_000;       
const REST_TIMES = 3;             
const QUIET_REST_TIMES = 1;       
const QUIET_MS = 2000;
const MIN_REST_MS = 8;
const MAX_REST_MS = 3000;
const PART_TIMEOUT_MS = 60_000;
const BEAT_MS = 10_000;           
const FLUSH_MS = 1500;

const ALLOWED = [
  /^\/api\/retailers$/,
  /^\/api\/retailers\/[^/]+$/,
  /^\/api\/retailers\/[^/]+\/(account|unpaid-bills|complaints|sell-these)$/,
  /^\/api\/ledger-statement$/,
  /^\/api\/orders(\/\d+)?$/,
  /^\/api\/orders\/pick-catalogue$/,
  /^\/api\/offline\/(shop|level)-rates$/,
  /^\/api\/(report|vouchers)$/,
  /^\/api\/voucher\/[^/]+\/\d+$/,
  /^\/api\/sales-order-lines$/,
  /^\/api\/credit-control\/(outstanding-risk|promises|payment-holds)$/,
  /^\/api\/account-confirmation\/requests(\/latest-per-retailer)?$/,
  /^\/api\/field-force\/(attendance|attendance\/today|visits|today-shops)$/,
  /^\/api\/tasks(\/types|\/assignees)?$/,
  /^\/api\/sales-targets$/,
  /^\/api\/shortages$/,
  /^\/api\/notifications$/,
  /^\/api\/schemes(\/notices)?$/,
  /^\/api\/stock$/,
  /^\/api\/warehouse\/godowns$/,
  /^\/api\/stock\/by-code$/,
  /^\/api\/price-book\/catalogue$/,
  /^\/api\/dispatch\/bills$/,
  /^\/api\/sales-orders$/,
  /^\/api\/meet\/me$/,
  /^\/api\/field-competitor$/,
  /^\/api\/advertisement\/(item-types|requests)$/,
  /^\/api\/shop-chat\/threads$/,
  /^\/api\/review-card\/link$/,
  /^\/api\/points\/balance$/,
  /^\/api\/product-tasks$/,
  /^\/api\/retailer-prestige\/(tiers|assignments)$/,
];
export function allowedPath(path) {
  if (typeof path !== 'string' || !path || path.length > MAX_PATH || !path.startsWith('/api/')) return false;
  let url;
  try { url = new URL(path, 'http://x'); } catch { return false; }
  if (url.host !== 'x' || `${url.pathname}${url.search}` !== path || url.searchParams.has('token')) return false;
  return ALLOWED.some((re) => re.test(url.pathname));
}
export const hashOf = (text) => createHash('sha256').update(text).digest('base64').slice(0, 22);

const agent = new http.Agent({ keepAlive: true, maxSockets: 2 });
export function loopback(port) {
  return (path, headers) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method: 'GET', agent, headers, timeout: PART_TIMEOUT_MS }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, type: String(res.headers['content-type'] || ''), missing: res.headers['x-books-loading'] || '', body: Buffer.concat(chunks) }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('took too long')));
    req.on('error', reject);
    req.end();
  });
}
function callerHeaders(req) {
  const out = { accept: 'application/json', 'x-avatar-bundle': '1' };
  for (const h of ['authorization', 'user-agent', 'x-forwarded-for', 'x-forwarded-proto', 'host']) if (req.headers[h]) out[h] = req.headers[h];
  return out;
}

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

export function createLine({ sleep = wait, now = () => performance.now(), restTimes = REST_TIMES, quiet = () => false } = {}) {
  let tail = Promise.resolve();
  const stats = { parts: 0, workMs: 0, maxMs: 0 };
  const turn = (run) => {
    const mine = tail.then(async () => {
      const t0 = now();
      try { return await run(); } finally {
        const took = now() - t0;
        stats.parts += 1; stats.workMs += took; stats.maxMs = Math.max(stats.maxMs, took);
        await sleep(Math.min(MAX_REST_MS, Math.max(MIN_REST_MS, took * (quiet() ? Math.min(QUIET_REST_TIMES, restTimes) : restTimes))));
      }
    });
    tail = mine.catch(() => {});
    return mine;
  };
  return { turn, stats };
}

export function mountOfflineBundle(app, { requireAuth, port, enabled = () => true, ask = null, quietFor = () => 0, line = createLine({ quiet: () => quietFor() >= QUIET_MS }), mayOpenShop = () => false, shopRates = null, levelRates = null } = {}) {
  const running = new Map(); 
  const askPart = ask || loopback(port);

  const rates = (path, work) => work && app.get(path, requireAuth, async (req, res) => {
    const firm = String(req.query.firm || ''); const ledger = String(req.query.retailer || '');
    if (!firm || firm === '__combined__' || !ledger) return res.status(400).json({ error: 'Choose the company and the shop.' });
    try {
      if (!mayOpenShop(req.user, firm, ledger)) return res.status(403).json({ error: 'This shop is not one of your parties.' });
      return res.json(await work({ firm, retailerLedgerName: ledger }));
    } catch (e) {
      const busy = e?.status === 503 || e?.code === 'BOOKS_LOADING';
      return res.status(busy ? 503 : 500).json({ error: busy ? e.message : 'Rates could not be read.' });
    }
  });
  rates('/api/offline/shop-rates', shopRates);
  rates('/api/offline/level-rates', levelRates);

  app.post('/api/offline/bundle', requireAuth, async (req, res) => {
    const role = req.user?.role;
    if (role !== 'Salesman' && role !== 'Senior Salesman') return res.status(403).json({ error: 'Offline saving is for salesman logins.' });
    if (!enabled()) return res.status(503).json({ error: 'Offline bundle is switched off.', off: true });
    const parts = Array.isArray(req.body?.parts) ? req.body.parts.slice(0, MAX_PARTS) : [];
    if (!parts.length) return res.status(400).json({ error: 'Nothing asked.' });

    let stopped = false;
    const stop = () => { stopped = true; };
    running.get(req.user.id)?.();
    running.set(req.user.id, stop);
    res.on('close', stop);

    const zip = /\bgzip\b/.test(String(req.headers['accept-encoding'] || '')) ? zlib.createGzip({ level: 5 }) : null;
    res.status(200).set({ 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no', Vary: 'Accept-Encoding', ...(zip ? { 'Content-Encoding': 'gzip' } : {}) });
    if (zip) zip.pipe(res);
    const out = zip || res;
    let lastFlush = Date.now(); let dirty = false;
    const flush = () => { if (dirty) { dirty = false; lastFlush = Date.now(); if (zip) zip.flush(zlib.constants.Z_SYNC_FLUSH); } };
    const write = async (data) => {
      if (stopped) return;
      dirty = true;
      if (!out.write(data)) await new Promise((r) => { const done = () => { out.off('drain', done); res.off('close', done); r(); }; out.on('drain', done); res.on('close', done); });
      if (Date.now() - lastFlush > FLUSH_MS) flush();
    };
    const beat = setInterval(() => { if (!stopped && Date.now() - lastFlush >= BEAT_MS) { out.write('\n'); dirty = true; flush(); } }, BEAT_MS / 2);
    const headers = callerHeaders(req);
    const began = Date.now();
    let last = { end: 1 };
    try {
      for (let i = 0; i < parts.length; i += 1) {
        if (stopped) break;
        if (Date.now() - began > MAX_MS) { last = { more: 1, left: parts.length - i }; break; }
        const [path, have] = Array.isArray(parts[i]) ? parts[i] : [parts[i], ''];
        if (!allowedPath(path)) { await write(`{"i":${i},"s":400}\n`); continue; }
        let got;
        try { got = await line.turn(() => (stopped ? null : askPart(path, headers))); } catch { got = { status: 504, type: '', body: Buffer.alloc(0) }; }
        if (!got) break;
        if (got.status === 401) { last = { stop: 401 }; break; }
        const text = got.status === 200 && got.type.includes('json') ? got.body.toString('utf8') : null;
        if (text === null) { await write(`{"i":${i},"s":${got.status === 200 ? 415 : got.status}}\n`); continue; }
        if (got.missing) { await write(`{"i":${i},"s":503}\n`); continue; }
        const h = hashOf(got.body);
        if (h === have) { await write(`{"i":${i},"same":1}\n`); continue; }
        if (text.includes('\n')) { await write(`{"i":${i},"s":415}\n`); continue; }
        await write(`{"i":${i},"s":200,"h":"${h}"}\n${text}\n`);
      }
      await write(`${JSON.stringify(last)}\n`);
    } finally {
      clearInterval(beat);
      if (running.get(req.user.id) === stop) running.delete(req.user.id);
      if (!res.destroyed) out.end();
    }
    return undefined;
  });
  return { line };
}
