import { monitorEventLoopDelay } from 'node:perf_hooks';

const open = new Map(); 
let nextId = 1;
let on = false;

let askedAt = 0;
export const quietFor = (now = Date.now()) => now - askedAt;
export function trackRequests(req, res, next) {
  const id = nextId++;
  if (!req.headers?.['x-avatar-bundle']) askedAt = Date.now();
  open.set(id, { what: `${req.method} ${String(req.originalUrl || req.url).split('?')[0].slice(0, 90)}`, at: Date.now() });
  const done = () => {
    const r = open.get(id); if (!r) return; open.delete(id);
    const ms = Date.now() - r.at;
    ended(r.what, ms);
    if (on && ms >= 2000 && !/\/events|\/stream|\/sse|\/wait|\/poll|\/offline\/bundle/i.test(r.what)) console.warn(`  Slow answer: ${r.what} took ${(ms / 1000).toFixed(1)} s`);
  };
  res.once('finish', done);
  res.once('close', done);
  next();
}

let over = [];
function ended(what, ms) { if (on && ms >= 500 && over.length < 20) over.push({ what, ms }); }

export const noteRan = (label, ms) => ended(`job: ${label}`, ms);
export function runLabelled(label, fn) {
  const at = Date.now();
  try { return fn(); } finally { ended(`job: ${label}`, Date.now() - at); }
}
export const labelled = (label, fn) => (...args) => runLabelled(label, () => fn(...args));

export function holdLine(gapMs, finished, seenOpen) {
  const ran = [...finished].sort((a, b) => b.ms - a.ms).slice(0, 4).map((r) => `${r.what} (${(r.ms / 1000).toFixed(1)} s)`);
  const openThen = seenOpen.length ? `; open then: ${seenOpen.join(' | ')}` : '';
  return `  Server held for ${(gapMs / 1000).toFixed(1)} s; ${ran.length ? `ran in it: ${ran.join(' | ')}` : 'nothing named ran in it (a background job with no label)'}${openThen}`;
}

export function startHeldLog({ thresholdMs = 2000 } = {}) {
  if (on) return; on = true;
  const loop = monitorEventLoopDelay({ resolution: 50 });
  loop.enable();
  let lastTick = Date.now();
  let seenOpen = [];
  setInterval(() => {
    const now = Date.now();
    const gap = now - lastTick;
    if (gap >= thresholdMs) console.warn(holdLine(gap, over, seenOpen));
    over = [];
    lastTick = now;
    seenOpen = [...open.values()].sort((a, b) => a.at - b.at).slice(0, 6).map((r) => `${r.what} (${Math.round((now - r.at) / 1000)} s)`);
  }, 250).unref();
  return loop;
}
