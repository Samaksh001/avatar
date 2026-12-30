import { LIMITS, createStore, consume, reset, sweep, callerKey, clientIp, limiter } from './rateLimit.mjs';

let pass = 0; const fails = [];
function check(name, cond) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name); } }

console.log('\nLimit table');
const required = ['login', 'loginIp', 'ai', 'messaging', 'export', 'write'];
check('all required categories present', required.every((k) => !!LIMITS[k]));
check('every max is a positive integer', Object.values(LIMITS).every((l) => Number.isInteger(l.max) && l.max > 0));
check('every window is positive', Object.values(LIMITS).every((l) => l.windowMs > 0));
check('login is the strictest bucket', LIMITS.login.max < LIMITS.write.max);

console.log('\nCounting core');
{
  const s = createStore();
  const lim = { windowMs: 1000, max: 3 };
  const a = consume(s, 'k', lim, 0);
  const b = consume(s, 'k', lim, 10);
  const c = consume(s, 'k', lim, 20);
  const d = consume(s, 'k', lim, 30);
  check('first request allowed', a.allowed === true);
  check('remaining decrements', a.remaining === 2 && b.remaining === 1 && c.remaining === 0);
  check('request over max is blocked', d.allowed === false);
  check('blocked response carries retryAfterSec >= 1', d.retryAfterSec >= 1);
  check('blocked remaining is 0', d.remaining === 0);
}
{
  const s = createStore();
  const lim = { windowMs: 1000, max: 2 };
  consume(s, 'k', lim, 0); consume(s, 'k', lim, 1);
  check('blocked at window end', consume(s, 'k', lim, 999).allowed === false);
  check('allowed again once window rolls over', consume(s, 'k', lim, 1000).allowed === true);
}
{
  const s = createStore();
  const lim = { windowMs: 1000, max: 1 };
  consume(s, 'u:1', lim, 0);
  check('separate keys have independent budgets', consume(s, 'u:2', lim, 0).allowed === true);
  check('same key still blocked', consume(s, 'u:1', lim, 0).allowed === false);
}

console.log('\nReset');
{
  const s = createStore();
  const lim = { windowMs: 1000, max: 2 };
  consume(s, 'k', lim, 0); consume(s, 'k', lim, 0);
  check('exhausted before reset', consume(s, 'k', lim, 0).allowed === false);
  reset(s, 'k');
  check('allowed after reset (successful login clears failures)', consume(s, 'k', lim, 0).allowed === true);
}

console.log('\nSweep');
{
  const s = createStore();
  const lim = { windowMs: 100, max: 5 };
  consume(s, 'a', lim, 0); consume(s, 'b', lim, 0);
  check('nothing swept before expiry', sweep(s, 50) === 0 && s.size === 2);
  check('expired windows removed', sweep(s, 1000) === 2 && s.size === 0);
}

console.log('\nCaller identity');
check('authenticated caller keyed by user id', callerKey({ user: { id: 7 } }) === 'u:7');
check('anonymous caller keyed by ip', callerKey({ ip: '10.0.0.5' }) === 'ip:10.0.0.5');
check('raw x-forwarded-for cannot choose the limiter identity', clientIp({ ip: '10.0.0.5', headers: { 'x-forwarded-for': '1.1.1.1, 9.9.9.9' } }) === '10.0.0.5');
check('falls back to socket address', clientIp({ headers: {}, socket: { remoteAddress: '127.0.0.1' } }) === '127.0.0.1');
check('never throws on a malformed request', clientIp({}) === 'unknown');

console.log('\nMiddleware');
{
  const store = createStore();
  const mw = limiter('login', store, { key: () => 'fixed' });
  function run() {
    const headers = {}; let statusCode = 0; let body = null; let nexted = false;
    const res = {
      setHeader: (k, v) => { headers[k] = v; },
      status(c) { statusCode = c; return this; },
      json(b) { body = b; return this; },
    };
    mw({ headers: {}, ip: '1.2.3.4' }, res, () => { nexted = true; });
    return { headers, statusCode, body, nexted };
  }
  let last = null;
  for (let i = 0; i < LIMITS.login.max; i++) last = run();
  check('allowed requests call next()', last.nexted === true);
  check('sets X-RateLimit-Limit header', last.headers['X-RateLimit-Limit'] === String(LIMITS.login.max));
  const blocked = run();
  check('over-limit does NOT call next()', blocked.nexted === false);
  check('over-limit returns 429', blocked.statusCode === 429);
  check('429 sets Retry-After', !!blocked.headers['Retry-After']);
  check('429 body names the category', blocked.body?.category === 'login');
  check('429 body has a human-readable error', typeof blocked.body?.error === 'string' && blocked.body.error.length > 0);
  check('429 body does not leak internals', !JSON.stringify(blocked.body).includes('store'));
}
check('unknown category throws at wiring time', (() => {
  try { limiter('nope', createStore()); return false; } catch { return true; }
})());

console.log(`\nrateLimit: ${pass} passed, ${fails.length} failed`);
if (fails.length) { fails.forEach((f) => console.log('  -', f)); process.exit(1); }
