import assert from 'node:assert/strict';
import test from 'node:test';
import { checkBudgets, checkNewBudgets, createUsageGuard, describeRequest, DAILY_BUDGETS } from './usageGuard.mjs';

function response() {
  const handlers = new Map();
  return {
    statusCode: 200,
    headers: new Map(),
    once(event, callback) { handlers.set(event, callback); },
    setHeader(key, value) { this.headers.set(key, value); },
    getHeader(key) { return this.headers.get(key); },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    finish(code = 200) { this.statusCode = code; handlers.get('finish')?.(); },
  };
}

function request(path, user = { id: 'u-1', name: 'Asha' }, method = 'POST') {
  return { method, originalUrl: path, path, user, headers: {} };
}

test('classifies expensive API routes without looking at request content', () => {
  assert.equal(describeRequest(request('/api/ai-command-centre/ask')).category, 'ai');
  assert.equal(describeRequest(request('/api/orders/42/tally-push')).category, 'tally_push');
  assert.equal(describeRequest(request('/api/tally-export/sales-order/pdf')).category, 'export');
  assert.equal(describeRequest(request('/api/sync-control/sync')).category, 'bridge');
  assert.equal(Object.prototype.hasOwnProperty.call(DAILY_BUDGETS, 'bridge'), false);
  assert.equal(describeRequest(request('/api/ai-settings', { id: 'u-1' }, 'GET')).category, 'read');
  assert.equal(describeRequest(request('/api/whatsapp/conversations', { id: 'u-1' }, 'GET')).category, 'read');
  assert.equal(describeRequest(request('/api/retailers', undefined, 'GET')).category, 'read');
  assert.equal(describeRequest(request('/api/whatsapp/webhook', undefined, 'POST')).skip, true);
});

test('enforces a daily user budget while keeping normal users independent', () => {
  const guard = createUsageGuard({
    persist: false,
    budgets: { ai: { perUser: 2, perAccount: 3 } },
    now: () => new Date('2026-08-02T10:00:00'),
    flushEveryMs: 3600000,
  });
  for (const user of ['u-1', 'u-1', 'u-2']) {
    const req = request('/api/ai-command-centre/ask', { id: user, name: user });
    const res = response();
    let advanced = false;
    guard.middleware(req, res, () => { advanced = true; });
    assert.equal(advanced, true);
    res.finish();
  }
  const blocked = response();
  guard.middleware(request('/api/ai-command-centre/ask', { id: 'u-1', name: 'u-1' }), blocked, () => assert.fail('over-budget request advanced'));
  assert.equal(blocked.statusCode, 429);
  assert.equal(blocked.body.category, 'ai');
  const report = guard.summary();
  assert.equal(report.categories.ai.requestCount, 3);
  assert.equal(report.categories.ai.blockedCount, 1);
  assert.equal(report.topUsers.find((row) => row.subjectKey === 'u-1').requestCount, 2);
  guard.close();
});

test('counts real AI questions, invoice PDFs and route names properly', () => {
  assert.equal(describeRequest(request('/api/ai/settings')).category, 'write');
  assert.equal(describeRequest(request('/api/ai/providers/keys')).category, 'write');
  assert.equal(describeRequest(request('/api/ai/agent')).category, 'ai');
  assert.equal(describeRequest(request('/api/chat/messages')).category, 'write');
  assert.equal(describeRequest(request('/api/whatsapp/send')).category, 'messaging');
  assert.equal(describeRequest(request('/api/vouchers/x/invoice.pdf', undefined, 'GET')).category, 'export');
  assert.equal(describeRequest(request('/api/distribution-schemes-overview/12', undefined, 'GET')).route, '/api/distribution-schemes-overview/:id');
  assert.equal(describeRequest(request('/api/x/0123456789abcdef0123', undefined, 'GET')).route, '/api/x/:id');
});

test('a refused call gives its place back, and an admin can change limits and reset a person', () => {
  const guard = createUsageGuard({ persist: false, budgets: { messaging: { perUser: 1, perAccount: 10 } }, flushEveryMs: 3600000 });
  const go = (code) => { const res = response(); let on = false; guard.middleware(request('/api/whatsapp/send'), res, () => { on = true; }); if (on) res.finish(code); return on; };
  assert.equal(go(429), true);
  assert.equal(go(200), true);
  assert.equal(go(200), false);
  guard.resetUser('u-1');
  assert.equal(go(200), true);
  assert.equal(go(200), false);
  guard.setBudgets({ messaging: { perUser: 5, perAccount: 10 } });
  assert.equal(go(200), true);
  guard.close();
  assert.throws(() => checkBudgets({ ai: { perUser: -1, perAccount: 5 } }), /whole number/);
  assert.throws(() => checkBudgets({ ai: { perUser: 50, perAccount: 5 } }), /cannot be more/);
  assert.equal(checkBudgets({ ai: { perUser: 5, perAccount: 50 } }).ai.perUser, 5);
});

test('the limits page works after a limit is reached, and a limit that stops the firm is refused', () => {
  const guard = createUsageGuard({ persist: false, budgets: { write: { perUser: 1, perAccount: 1 } }, flushEveryMs: 3600000 });
  const go = (url) => { const res = response(); let on = false; guard.middleware(request(url), res, () => { on = true; }); if (on) res.finish(200); return on; };
  assert.equal(go('/api/tasks'), true);
  assert.equal(go('/api/tasks'), false);
  assert.equal(go('/api/system/usage-budget'), true);
  assert.equal(go('/api/system/usage-budget/reset'), true);
  assert.equal(go('/api/system/usage-budget-other'), false);
  assert.deepEqual(guard.used('write'), { perUser: 1, perAccount: 1 });
  guard.close();
  assert.throws(() => checkNewBudgets({ write: { perUser: 1, perAccount: 1 } }), /200 or more/);
  assert.throws(() => checkNewBudgets({ write: { perUser: 300, perAccount: 900 } }, { perUser: 300, perAccount: 400 }), /already made 300/);
  assert.throws(() => checkNewBudgets({ write: { perUser: 300, perAccount: 350 } }, { perUser: 10, perAccount: 400 }), /firm already made 400/);
  assert.equal(checkNewBudgets({ write: { perUser: 300, perAccount: 900 }, ai: { perUser: 1, perAccount: 1 } }, { perUser: 10, perAccount: 40 }).write.perUser, 300);
});
