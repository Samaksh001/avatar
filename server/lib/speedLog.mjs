import fs from 'fs';
import path from 'path';
import { monitorEventLoopDelay } from 'perf_hooks';

const SLOW_MS = 1000;
const STALL_MS = 500;
const MAX_FILE = 2 * 1024 * 1024;
const KEEP_IN_MEMORY = 3000;

let file = null;
const recent = [];

export function routeKey(url) {
  const p = String(url || '').split('?')[0];
  return p.split('/').map((seg, i) => {
    if (i < 2 || !seg) return seg;
    if (/^\d+$/.test(seg)) return ':n';
    if (seg.length > 24 || /%|::|[A-Za-z0-9_-]{20,}={0,2}$/.test(seg)) return ':id';
    return seg;
  }).join('/');
}

const STEP = 1.1;
const STEPS = 128; 
const HOURS_KEPT = 24;
const MAX_ROUTES = 600; 
const byHour = new Map(); 
const stepOf = (ms) => (ms <= 1 ? 0 : Math.min(STEPS - 1, Math.ceil(Math.log(ms) / Math.log(STEP))));

export function countRequest(route, ms, at = Date.now()) {
  const hour = Math.floor(at / 3600_000);
  let routes = byHour.get(hour);
  if (!routes) {
    byHour.set(hour, routes = new Map());
    for (const h of byHour.keys()) if (h <= hour - HOURS_KEPT) byHour.delete(h);
  }
  const key = routes.has(route) || routes.size < MAX_ROUTES ? route : 'other';
  let g = routes.get(key);
  if (!g) routes.set(key, g = { count: 0, max: 0, steps: new Uint32Array(STEPS) });
  g.count++; g.max = Math.max(g.max, ms); g.steps[stepOf(ms)]++;
}

function within(g, share) {
  let left = Math.ceil(g.count * share);
  for (let i = 0; i < STEPS; i++) { left -= g.steps[i]; if (left <= 0) return Math.round(Math.min(g.max, STEP ** i)); }
  return Math.round(g.max);
}

export function timings({ hours = HOURS_KEPT, now = Date.now(), fewest = 5 } = {}) {
  const from = Math.floor(now / 3600_000) - Math.min(HOURS_KEPT, Math.max(1, hours)) + 1;
  const all = { count: 0, max: 0, steps: new Uint32Array(STEPS) };
  const sums = new Map();
  const add = (to, g) => { to.count += g.count; to.max = Math.max(to.max, g.max); for (let i = 0; i < STEPS; i++) to.steps[i] += g.steps[i]; };
  for (const [hour, routes] of byHour) {
    if (hour < from) continue;
    for (const [route, g] of routes) {
      if (!sums.has(route)) sums.set(route, { count: 0, max: 0, steps: new Uint32Array(STEPS) });
      add(sums.get(route), g); add(all, g);
    }
  }
  const line = (g) => ({ count: g.count, p50Ms: within(g, 0.5), p95Ms: within(g, 0.95), p99Ms: within(g, 0.99), worstMs: Math.round(g.max) });
  return {
    countedSince: new Date(Math.max(STARTED, from * 3600_000)).toISOString(),
    all: all.count ? line(all) : null,
    routes: [...sums].filter(([, g]) => g.count >= fewest).map(([route, g]) => ({ route, ...line(g) })).sort((a, b) => b.p95Ms - a.p95Ms).slice(0, 60),
  };
}
const STARTED = Date.now();

function note(entry) {
  recent.push(entry);
  if (recent.length > KEEP_IN_MEMORY) recent.splice(0, recent.length - KEEP_IN_MEMORY);
  if (!file) return;
  fs.stat(file, (err, st) => {
    const write = () => fs.appendFile(file, `${JSON.stringify(entry)}\n`, () => {});
    if (!err && st.size > MAX_FILE) fs.rename(file, `${file}.1`, write);
    else write();
  });
}

export function installSpeedLog(app, { dataRoot } = {}) {
  if (dataRoot) {
    try { fs.mkdirSync(dataRoot, { recursive: true }); file = path.join(dataRoot, 'speed-log.jsonl'); } catch { file = null; }
  }
  app.use((req, res, next) => {
    if (!req.path.startsWith('/api/')) return next();
    const start = process.hrtime.bigint();
    res.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - start) / 1e6;
      const route = `${req.method} ${routeKey(req.originalUrl || req.url)}`;
      countRequest(route, ms);
      if (ms < SLOW_MS) return;
      note({ at: new Date().toISOString(), kind: 'slow', route, ms: Math.round(ms), status: res.statusCode, user: req.user?.role || null });
    });
    next();
  });
  const h = monitorEventLoopDelay({ resolution: 20 });
  h.enable();
  const timer = setInterval(() => {
    const max = h.max / 1e6;
    if (max >= STALL_MS) note({ at: new Date().toISOString(), kind: 'stall', ms: Math.round(max), p99: Math.round(h.percentile(99) / 1e6) });
    h.reset();
  }, 60_000);
  timer.unref?.();
}

export function speedSummary({ hours = 24 } = {}) {
  const since = Date.now() - hours * 3600_000;
  let rows = recent;
  if (file) {
    try {
      const text = [`${file}.1`, file].map((f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } }).join('');
      rows = text.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    } catch { rows = recent; }
  }
  rows = rows.filter((r) => Date.parse(r.at) >= since);
  const byRoute = new Map();
  for (const r of rows.filter((x) => x.kind === 'slow')) {
    const g = byRoute.get(r.route) || { route: r.route, count: 0, times: [] };
    g.count++; g.times.push(r.ms); byRoute.set(r.route, g);
  }
  const pct = (a, q) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
  const routes = [...byRoute.values()].map((g) => ({ route: g.route, slowCount: g.count, typicalMs: pct(g.times, 0.5), worstMs: Math.max(...g.times) }))
    .sort((a, b) => b.slowCount * b.typicalMs - a.slowCount * a.typicalMs);
  const stalls = rows.filter((x) => x.kind === 'stall');
  return { ok: true, hours, slowRequests: rows.filter((x) => x.kind === 'slow').length, stalls: stalls.length, worstStallMs: stalls.length ? Math.max(...stalls.map((s) => s.ms)) : 0, routes: routes.slice(0, 60), lastStalls: stalls.slice(-20), timings: timings({ hours }) };
}
