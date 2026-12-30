import { openMetaDb } from './metaDbRuntime.mjs';

export const DAILY_BUDGETS = Object.freeze({
  ai: { perUser: 100, perAccount: 1500 },
  messaging: { perUser: 150, perAccount: 3000 },
  export: { perUser: 40, perAccount: 600 },
  tally_push: { perUser: 60, perAccount: 500 },
  write: { perUser: 2500, perAccount: 50000 },
});

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const COUNTER_COLUMNS = ['request_count', 'success_count', 'error_count', 'blocked_count', 'input_bytes', 'output_bytes'];

const LABELS = { ai: 'AI questions', messaging: 'WhatsApp actions', export: 'exports and PDFs', tally_push: 'orders sent to Tally', write: 'saves and changes' };
/** The limits an admin saved, checked. Throws a plain 400 for a wrong number. */
export function checkBudgets(input, base = DAILY_BUDGETS) {
  const bad = (message) => { throw Object.assign(new Error(message), { status: 400 }); };
  if (!input || typeof input !== 'object' || Array.isArray(input)) bad('Type the limits first.');
  const out = {};
  for (const [key, now] of Object.entries(base)) {
    const row = input[key] === undefined ? now : input[key];
    const perUser = Number(row?.perUser), perAccount = Number(row?.perAccount);
    for (const n of [perUser, perAccount]) if (!Number.isInteger(n) || n < 1 || n > 1000000) bad(`The limit for ${LABELS[key]} must be a whole number from 1 to 10,00,000.`);
    if (perUser > perAccount) bad(`For ${LABELS[key]}, one person's limit cannot be more than the limit for everybody.`);
    out[key] = { perUser, perAccount };
  }
  return out;
}
export const MIN_WRITES = 200;
/** New limits typed by an admin. "Saves and changes" is all normal work, so it cannot be set so low that the firm stops at once. */
export function checkNewBudgets(input, used = { perUser: 0, perAccount: 0 }) {
  const out = checkBudgets(input);
  const bad = (message) => { throw Object.assign(new Error(message), { status: 400 }); };
  if (out.write.perUser < MIN_WRITES) bad(`The limit for ${LABELS.write} must be ${MIN_WRITES} or more for one person. Every order, visit and setting counts as one, so a smaller limit stops the work.`);
  if (out.write.perUser <= used.perUser) bad(`One person already made ${used.perUser} ${LABELS.write} today. Type a higher limit, or the work stops now.`);
  if (out.write.perAccount <= used.perAccount) bad(`The firm already made ${used.perAccount} ${LABELS.write} today. Type a higher limit, or the work stops now.`);
  return out;
}
/** Only real questions to an AI count as AI. Saving a setting or a key does not. */
const AI_CALLS = /^\/api\/(ai\/agent|ai\/providers\/test|ai\/model-lab\/test|ai-command-centre\/(ask|insights\/explain|report)|ai-order-writer\/parse(-chat)?)\/?$/;

function dateKey(value) {
  const date = value instanceof Date ? value : new Date(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function requestPath(req) {
  const raw = String(req.originalUrl || req.baseUrl || req.path || '').split('?')[0];
  return raw || '/';
}

function requestBytes(req) {
  const header = Number(req.headers?.['content-length']);
  return Number.isFinite(header) && header > 0 ? Math.floor(header) : 0;
}

function responseBytes(res) {
  const header = Number(res.getHeader?.('content-length'));
  return Number.isFinite(header) && header > 0 ? Math.floor(header) : 0;
}

function routeKey(path) {
  return path
    .replace(/\/orders\/[^/]+/g, '/orders/:id')
    .replace(/\/retailers\/[^/]+/g, '/retailers/:id')
    .replace(/\/vouchers\/[^/]+/g, '/vouchers/:id')
    .replace(/\/(?=[^/]*\d)[^/]{18,}(?=\/|$)/g, '/:id')
    .replace(/\/\d+(?=\/|$)/g, '/:id');
}

export function describeRequest(req) {
  const path = requestPath(req);
  const method = String(req.method || 'GET').toUpperCase();
  const mutating = MUTATING.has(method);

  // Signing in and out, and the page that raises a limit, must work after the limit is reached.
  if (/^\/api\/auth\/(login|logout|change-password)\/?$/i.test(path) || /^\/api\/system\/usage-budget(\/reset)?\/?$/i.test(path) || path.startsWith('/api/public/') || path.startsWith('/api/whatsapp/webhook')) {
    return { skip: true, path, route: routeKey(path), category: 'excluded' };
  }
  if (mutating && AI_CALLS.test(path)) {
    return { path, route: routeKey(path), category: 'ai' };
  }
  if (mutating && path.includes('/tally-push')) return { path, route: routeKey(path), category: 'tally_push' };
  if (mutating && (path.startsWith('/api/sync-control') || path.includes('/tally-dry-run'))) {
    return { path, route: routeKey(path), category: 'bridge' };
  }
  if (/\/(export|download|pdf|attachment)(\/|$)|\.pdf$/i.test(path)) {
    return { path, route: routeKey(path), category: 'export' };
  }
  // Chat inside the app costs nothing, so only WhatsApp has the small limit.
  if (mutating && path.startsWith('/api/whatsapp') && !/^\/api\/whatsapp\/(settings|keys)/.test(path)) {
    return { path, route: routeKey(path), category: 'messaging' };
  }
  return { path, route: routeKey(path), category: mutating ? 'write' : 'read' };
}

function emptyEntry(day, scope, subjectKey, category, route) {
  return {
    usageDay: day, scope, subjectKey, category, route,
    requestCount: 0, successCount: 0, errorCount: 0, blockedCount: 0,
    inputBytes: 0, outputBytes: 0, updatedAt: new Date().toISOString(),
  };
}

function keyFor(entry) {
  return [entry.scope, entry.subjectKey, entry.category, entry.route].join('|');
}

function addCounts(target, source) {
  for (const column of COUNTER_COLUMNS) {
    const property = column.replace(/_([a-z])/g, (_match, letter) => letter.toUpperCase());
    target[property] += Number(source[property] || source[column] || 0);
  }
}

function publicEntry(entry) {
  return {
    day: entry.usageDay, scope: entry.scope, subjectKey: entry.subjectKey, category: entry.category, route: entry.route,
    requestCount: entry.requestCount, successCount: entry.successCount, errorCount: entry.errorCount, blockedCount: entry.blockedCount,
    inputBytes: entry.inputBytes, outputBytes: entry.outputBytes, updatedAt: entry.updatedAt,
  };
}

export function createUsageGuard({ now = () => new Date(), budgets: firstBudgets = DAILY_BUDGETS, persist = true, dbFactory = openMetaDb, flushEveryMs = 60000 } = {}) {
  let budgets = firstBudgets;
  let activeDay = '';
  let hydrated = false;
  let lastFlushedAt = null;
  const totals = new Map();
  const pending = new Map();

  function migrate(db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS api_usage_daily (
        usage_day TEXT NOT NULL, scope TEXT NOT NULL, subject_key TEXT NOT NULL, category TEXT NOT NULL, route TEXT NOT NULL,
        request_count INTEGER NOT NULL DEFAULT 0, success_count INTEGER NOT NULL DEFAULT 0, error_count INTEGER NOT NULL DEFAULT 0,
        blocked_count INTEGER NOT NULL DEFAULT 0, input_bytes INTEGER NOT NULL DEFAULT 0, output_bytes INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL, PRIMARY KEY (usage_day, scope, subject_key, category, route)
      );
      CREATE INDEX IF NOT EXISTS idx_api_usage_daily_day_category ON api_usage_daily (usage_day, category);
    `);
  }

  function entry(scope, subjectKey, category, route) {
    const key = [scope, subjectKey, category, route].join('|');
    if (!totals.has(key)) totals.set(key, emptyEntry(activeDay, scope, subjectKey, category, route));
    return totals.get(key);
  }

  function pendingEntry(source) {
    const key = keyFor(source);
    if (!pending.has(key)) pending.set(key, emptyEntry(activeDay, source.scope, source.subjectKey, source.category, source.route));
    return pending.get(key);
  }

  function hydrate() {
    if (!persist || hydrated) return;
    let db;
    try {
      db = dbFactory();
      migrate(db);
      const rows = db.prepare('SELECT * FROM api_usage_daily WHERE usage_day = ?').all(activeDay);
      for (const row of rows) {
        const target = entry(row.scope, row.subject_key, row.category, row.route);
        addCounts(target, row);
        target.updatedAt = row.updated_at;
      }
    } catch (error) {
      console.error('API usage guard could not load its local counters:', error.message || error);
    } finally {
      db?.close?.();
      hydrated = true;
    }
  }

  function ensureDay() {
    const nextDay = dateKey(now());
    if (activeDay && activeDay !== nextDay) {
      flush();
      totals.clear();
      pending.clear();
      hydrated = false;
    }
    activeDay = nextDay;
    hydrate();
  }

  function increment(scope, subjectKey, category, route, delta) {
    const target = entry(scope, subjectKey, category, route);
    const queued = pendingEntry(target);
    for (const [property, value] of Object.entries(delta)) {
      target[property] += value;
      queued[property] += value;
    }
    const timestamp = now().toISOString();
    target.updatedAt = timestamp;
    queued.updatedAt = timestamp;
    return target;
  }

  function flush() {
    if (!persist || pending.size === 0 || !activeDay) return;
    let db;
    try {
      db = dbFactory();
      migrate(db);
      const statement = db.prepare(`
        INSERT INTO api_usage_daily (
          usage_day, scope, subject_key, category, route,
          request_count, success_count, error_count, blocked_count, input_bytes, output_bytes, updated_at
        ) VALUES (
          @usageDay, @scope, @subjectKey, @category, @route,
          @requestCount, @successCount, @errorCount, @blockedCount, @inputBytes, @outputBytes, @updatedAt
        ) ON CONFLICT(usage_day, scope, subject_key, category, route) DO UPDATE SET
          request_count = request_count + excluded.request_count,
          success_count = success_count + excluded.success_count,
          error_count = error_count + excluded.error_count,
          blocked_count = blocked_count + excluded.blocked_count,
          input_bytes = input_bytes + excluded.input_bytes,
          output_bytes = output_bytes + excluded.output_bytes,
          updated_at = excluded.updated_at
      `);
      db.transaction((rows) => rows.forEach((row) => statement.run(row)))([...pending.values()]);
      pending.clear();
      lastFlushedAt = now().toISOString();
    } catch (error) {
      console.error('API usage guard could not persist its local counters:', error.message || error);
    } finally {
      db?.close?.();
    }
  }

  /** Calls that went through. A refused or failed call gives its place back. */
  function count(scope, subjectKey, category, route) {
    const e = entry(scope, subjectKey, category, route);
    return e.requestCount - e.errorCount;
  }
  /** Today's highest count of one person, and the firm's count. */
  function used(category) {
    ensureDay();
    const most = (scope) => Math.max(0, ...[...totals.values()].filter((r) => r.scope === scope && r.category === category && r.route === '*').map((r) => r.requestCount - r.errorCount));
    return { perUser: most('user'), perAccount: most('account') };
  }
  function setBudgets(next) { budgets = next; }
  /** Gives one person today's limits back. The whole firm's count stays. */
  function resetUser(subjectKey) {
    ensureDay();
    for (const row of [...totals.values()].filter((r) => r.scope === 'user' && r.subjectKey === String(subjectKey))) {
      increment('user', row.subjectKey, row.category, row.route, { requestCount: -row.requestCount, successCount: -row.successCount, errorCount: -row.errorCount, blockedCount: -row.blockedCount });
    }
    flush();
  }

  function recordOutcome(targets, statusCode, inputBytes, outputBytes) {
    const outcome = statusCode >= 400 ? { errorCount: 1 } : { successCount: 1 };
    for (const target of targets) increment(target.scope, target.subjectKey, target.category, target.route, { ...outcome, inputBytes, outputBytes });
  }

  function middleware(req, res, next) {
    if (!req.user) return next();
    ensureDay();
    const descriptor = describeRequest(req);
    if (descriptor.skip) return next();

    const userKey = String(req.user.id || req.user.name || 'unknown-user');
    const accountKey = 'account';
    const categoryBudget = budgets[descriptor.category];
    const userUsed = count('user', userKey, descriptor.category, '*');
    const accountUsed = count('account', accountKey, descriptor.category, '*');

    if (categoryBudget && (userUsed >= categoryBudget.perUser || accountUsed >= categoryBudget.perAccount)) {
      const targets = [
        { scope: 'user', subjectKey: userKey, category: descriptor.category, route: '*' },
        { scope: 'account', subjectKey: accountKey, category: descriptor.category, route: '*' },
        { scope: 'account-route', subjectKey: accountKey, category: descriptor.category, route: descriptor.route },
      ];
      for (const target of targets) increment(target.scope, target.subjectKey, target.category, target.route, { blockedCount: 1 });
      const tomorrow = new Date(now());
      tomorrow.setHours(24, 0, 0, 0);
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((tomorrow.getTime() - now().getTime()) / 1000))));
      return res.status(429).json({
        error: userUsed >= categoryBudget.perUser
          ? `You have used today's limit for ${LABELS[descriptor.category]} (${categoryBudget.perUser}). It starts again at midnight. An admin can raise it on the API Usage page.`
          : `The firm has used today's limit for ${LABELS[descriptor.category]} (${categoryBudget.perAccount}). It starts again at midnight. An admin can raise it on the API Usage page.`,
        category: descriptor.category,
        userRemaining: Math.max(0, categoryBudget.perUser - userUsed),
        accountRemaining: Math.max(0, categoryBudget.perAccount - accountUsed),
      });
    }

    const targets = [
      { scope: 'user', subjectKey: userKey, category: descriptor.category, route: '*' },
      { scope: 'account', subjectKey: accountKey, category: descriptor.category, route: '*' },
      { scope: 'account-route', subjectKey: accountKey, category: descriptor.category, route: descriptor.route },
    ];
    for (const target of targets) increment(target.scope, target.subjectKey, target.category, target.route, { requestCount: 1 });
    if (categoryBudget) {
      res.setHeader('X-Avatar-Daily-Category', descriptor.category);
      res.setHeader('X-Avatar-Daily-User-Remaining', String(Math.max(0, categoryBudget.perUser - userUsed - 1)));
      res.setHeader('X-Avatar-Daily-Account-Remaining', String(Math.max(0, categoryBudget.perAccount - accountUsed - 1)));
    }
    res.once('finish', () => recordOutcome(targets, Number(res.statusCode || 500), requestBytes(req), responseBytes(res)));
    return next();
  }

  function summary() {
    ensureDay();
    const all = [...totals.values()];
    const accountTotals = all.filter((row) => row.scope === 'account');
    const byCategory = Object.fromEntries(accountTotals.map((row) => [row.category, publicEntry(row)]));
    const topRoutes = all.filter((row) => row.scope === 'account-route').sort((a, b) => b.requestCount - a.requestCount).slice(0, 15).map(publicEntry);
    const topUsers = all.filter((row) => row.scope === 'user').sort((a, b) => b.requestCount - a.requestCount).slice(0, 20).map(publicEntry);
    return {
      day: activeDay,
      totalRequests: accountTotals.reduce((sum, row) => sum + row.requestCount, 0),
      totalBlocked: accountTotals.reduce((sum, row) => sum + row.blockedCount, 0),
      budgets, categories: byCategory, topRoutes, topUsers,
      bufferedRows: pending.size, lastFlushedAt,
      notes: [
        'This is a local operational meter. It does not call Cloudflare and it does not contain request content or accounting data.',
        'Daily safety budgets protect paid AI, messaging, export, and write-heavy app paths. Local Avatar Sync bridge calls are metered but not hard-blocked here; the bridge owns sync safety.',
        'Cloudflare billing remains the source of truth after deployment; this screen prevents avoidable surprises before a request reaches it.',
      ],
    };
  }

  const timer = setInterval(flush, flushEveryMs);
  timer.unref?.();
  return { middleware, summary, used, setBudgets, resetUser, flush, close: () => { clearInterval(timer); flush(); }, describeRequest };
}

