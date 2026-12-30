import { clientIpFromRequest } from './proxyTrust.mjs';


export const LIMITS = {
  login: { windowMs: 15 * 60_000, max: 10 },
  loginIp: { windowMs: 15 * 60_000, max: 40 },
  loginName: { windowMs: 15 * 60_000, max: 50 },
  ai: { windowMs: 60_000, max: 60 },
  messaging: { windowMs: 60_000, max: 30 },
  export: { windowMs: 60_000, max: 20 },
  write: { windowMs: 60_000, max: 240 },
  otp: { windowMs: 15 * 60_000, max: 20 },
};

export function createStore() { return new Map(); }

export function consume(store, key, limit, nowMs) {
  const entry = store.get(key);
  if (!entry || nowMs >= entry.resetAt) {
    const resetAt = nowMs + limit.windowMs;
    store.set(key, { count: 1, resetAt });
    return { allowed: true, remaining: limit.max - 1, retryAfterSec: 0, resetAt };
  }
  if (entry.count >= limit.max) {
    return { allowed: false, remaining: 0, retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - nowMs) / 1000)), resetAt: entry.resetAt };
  }
  entry.count += 1;
  return { allowed: true, remaining: limit.max - entry.count, retryAfterSec: 0, resetAt: entry.resetAt };
}

export function reset(store, key) { store.delete(key); }

/** While an address is over its limit, each name still gets this many wrong tries: made-up names must not lock the real ones out. */
const TRIES_WHEN_FULL = 3;
/** Wrong passwords only: 40 from one address, 10 for one name from one address, 50 for one name from anywhere, in 15 minutes. */
export function loginTries(store, { name, ip, prefix = 'login', limits = LIMITS }, nowMs = Date.now()) {
  const who = String(name ?? '').trim().toLowerCase().slice(0, 80);
  const own = `${prefix}:${who}:${ip}`;
  const address = `${prefix}Ip:${ip}`;
  const keys = [[address, limits.loginIp], [own, limits.login], [`${prefix}Name:${who}`, limits.loginName || LIMITS.loginName]];
  const live = (key) => { const e = store.get(key); return e && nowMs < e.resetAt ? e : null; };
  return {
    /** Minutes to wait, or 0 when he may try. */
    wait() {
      let until = 0;
      for (const [key, limit] of keys) {
        const e = live(key);
        if (!e || e.count < limit.max || (key === address && (live(own)?.count || 0) < TRIES_WHEN_FULL)) continue;
        until = Math.max(until, e.resetAt);
      }
      return until ? Math.max(1, Math.ceil((until - nowMs) / 60_000)) : 0;
    },
    failed() { for (const [key, limit] of keys) consume(store, key, limit, nowMs); },
    passed() { store.delete(own); },
  };
}
export const waitText = (minutes) => `Too many wrong tries. Wait ${minutes} minute${minutes === 1 ? '' : 's'} and try again.`;

export function sweep(store, nowMs) {
  let removed = 0;
  for (const [key, entry] of store) if (nowMs >= entry.resetAt) { store.delete(key); removed += 1; }
  return removed;
}

export function callerKey(req) {
  if (req?.user?.id) return `u:${req.user.id}`;
  return `ip:${clientIp(req)}`;
}

export function clientIp(req) {
  return clientIpFromRequest(req);
}

export function limiter(category, store, options = {}) {
  const limit = LIMITS[category];
  if (!limit) throw new Error(`unknown rate-limit category "${category}"`);
  const keyOf = options.key || ((req) => `${category}:${callerKey(req)}`);
  return function rateLimitMiddleware(req, res, next) {
    const now = Date.now();
    if (Math.random() < 0.01) sweep(store, now); 
    const decision = consume(store, keyOf(req), limit, now);
    res.setHeader('X-RateLimit-Limit', String(limit.max));
    res.setHeader('X-RateLimit-Remaining', String(decision.remaining));
    if (!decision.allowed) {
      res.setHeader('Retry-After', String(decision.retryAfterSec));
      return res.status(429).json({
        error: 'Too many requests. Please wait and try again.',
        category,
        retryAfterSec: decision.retryAfterSec,
      });
    }
    return next();
  };
}
