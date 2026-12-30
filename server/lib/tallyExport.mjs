import { discoverSyncBridge } from './syncControl.mjs';
import { ensureBridge, getTallyStatus, bridgeIsRemote, OFFICE_PC_UNREACHABLE } from './orchestrator.mjs';
import * as Store from './orderManagementStore.mjs';
import { recordTallyExport } from './orderManagement.mjs';
import * as Attempts from './tallyExportAttempts.mjs';
import { orderTypeIsChosen, orderVoucherType, sourceIdOf, voucherDateOf, buildSalesOrderPayload, tallyOrderLines } from './tallyOrderPayload.mjs';
import { resolveWarehouses } from './warehouseRuntime.mjs';

export { voucherDateOf };

const CALL_TIMEOUT = 30000; 
const PUSH_TIMEOUT_MS = 4 * 60_000;
const BRIDGE_START_WAIT_MS = 12000; 
const BRIDGE_START_POLL_MS = 1500;

export const TIMING = {
  busyRetries: 20, 
  busyRetryMs: 3_000,
  confirmTries: 12, 
  confirmEveryMs: 20_000,
  answerWithinMs: 45_000, 
  stalePendingMs: 15 * 60_000, 
};
export function _setTimingForTests(patch) { Object.assign(TIMING, patch); }

let testTransport = null;
let testReadiness = null;
export function _setBridgeForTests(transport, readiness) {
  testTransport = transport || null;
  testReadiness = readiness || null;
}

const noSuchType = () => `Tally has no voucher type '${orderVoucherType()}', so nothing was sent. Create it in Tally or change the name in Company settings, then resend.`;
const sameName = (a, b) => String(a || '').trim().toLowerCase().replace(/\s+/g, ' ') === String(b || '').trim().toLowerCase().replace(/\s+/g, ' ');
function voucherTypeProblem(dryBody) {
  if (!dryBody || typeof dryBody !== 'object') return 'Could not check the voucher type with Avatar Sync, so nothing was sent.';
  const said = bridgeFailureDetail(dryBody);
  if (/has no voucher type|voucher type not found|generic\/closed parent type/i.test(said)) return noSuchType();
  if (!dryBody.resolvedVoucherType) return dryBody.ok === false ? null : 'Avatar Sync did not say which voucher type it would use, so nothing was sent.';
  if (!orderTypeIsChosen()) return null;
  return sameName(dryBody.resolvedVoucherType, orderVoucherType()) ? null : noSuchType();
}
function tallyCounts(text) {
  const t = typeof text === 'string' ? text : JSON.stringify(text || '');
  const n = (name) => { const m = t.match(new RegExp(`"?${name}"?\\s*[:>]\\s*"?(\\d+)`, 'i')); return m ? Number(m[1]) : null; };
  const created = n('CREATED'); const altered = n('ALTERED'); const errors = n('ERRORS');
  return created === null && altered === null && errors === null ? null : { created: created || 0, altered: altered || 0, errors: errors || 0 };
}
const tallyTookIt = (c) => !c || (c.errors === 0 && (c.created >= 1 || c.altered >= 1));

const ALREADY_EXPORTED = /already exported successfully/i;
const BRIDGE_BUSY = /Cannot start .+ while .+ is running/i;

const TALLY_DATE_REFUSAL = /voucher date is missing/i;
function explainTallyDate(detail, order) {
  if (!TALLY_DATE_REFUSAL.test(detail)) return detail;
  const ymd = String(order?.order_date || '');
  const valid = /^\d{8}$/.test(ymd);
  const shown = valid ? `${ymd.slice(6)}-${ymd.slice(4, 6)}-${ymd.slice(0, 4)}` : 'its own date';
  const day = valid ? Number(ymd.slice(6)) : 0;
  const educational = day && ![1, 2, 31].includes(day)
    ? 'Most likely Tally is running in Educational mode (its licence is not active), which accepts only the 1st, 2nd and 31st of a month -- reactivate the licence in Tally, then push again. '
    : '';
  return `Tally refused this order's date (${shown}); "voucher date is missing" is how Tally says it will not take that date, not that the date was left out. ${educational}Otherwise the date is outside the period the company is open for -- move the company's period in Tally to cover ${shown}. Tally's own words: ${detail}`;
}

function bridgeFailureDetail(body) {
  if (!body || typeof body !== 'object') return 'Bridge returned an unsuccessful response without a diagnostic payload.';
  const details = [
    body.error,
    body.message,
    ...(Array.isArray(body.errors) ? body.errors : []),
    ...(Array.isArray(body.validationErrors) ? body.validationErrors : []),
  ].map((value) => String(value || '').trim()).filter(Boolean);
  const unique = [...new Set(details)];
  if (unique.length) return unique.join(' | ').slice(0, 4_000);
  const status = String(body.status || '').trim();
  return status ? `Bridge reported ${status} without a diagnostic message.` : 'Bridge returned an unsuccessful response without a diagnostic message.';
}
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function discoverOrStartBridge({ patientMs = 0 } = {}) {
  const patient = patientMs > 0;
  let bridge = await discoverSyncBridge({ patient });
  const until = Date.now() + (process.env.NODE_ENV === 'test' ? 0 : patientMs);
  while (!bridge.running && Date.now() < until) { await sleep(500); bridge = await discoverSyncBridge({ patient }); }
  if (bridge.running) return bridge;
  if (process.env.NODE_ENV === 'test') {
    return { running: false, startAttempted: true, startFailedReason: 'bridge auto-start is disabled under NODE_ENV=test (test-safety guard)' };
  }
  const started = await ensureBridge({ mode: 'background' });
  if (!started.started && !started.alreadyRunning) {
    return { running: false, startAttempted: true, startFailedReason: started.reason || 'could not start the bridge' };
  }
  const deadline = Date.now() + BRIDGE_START_WAIT_MS;
  while (Date.now() < deadline) {
    await sleep(BRIDGE_START_POLL_MS);
    bridge = await discoverSyncBridge();
    if (bridge.running) return { ...bridge, autoStarted: true };
  }
  return { running: false, startAttempted: true, startFailedReason: 'bridge did not become ready in time after starting' };
}

const BRIDGE_FRESH_MS = 20_000;
let freshBridge = { bridge: null, at: 0 };
const bridgeIsFresh = () => !!freshBridge.bridge && Date.now() - freshBridge.at < BRIDGE_FRESH_MS;

async function call(method, path, body, { timeoutMs = CALL_TIMEOUT, patient = false } = {}) {
  if (testTransport) {
    try { return await testTransport(method, path, body, { timeoutMs }); }
    catch (e) { return { status: 502, body: { ok: false, error: `Bridge call failed: ${String(e.message || e)}`, uncertain: true } }; }
  }
  const isPush = method === 'POST' && path.endsWith('/push');
  const bridge = !isPush && bridgeIsFresh() ? freshBridge.bridge : await discoverOrStartBridge({ patientMs: method === 'POST' || patient ? 10_000 : 0 });
  if (bridge.running) { if (bridge !== freshBridge.bridge) freshBridge = { bridge, at: Date.now() }; }
  else freshBridge = { bridge: null, at: 0 };
  if (!bridge.running) {
    return {
      status: 503,
      body: {
        ok: false,
        bridgeStopped: true,
        error: bridgeIsRemote()
          ? `Avatar Sync is not reachable on the office PC, so nothing was sent to Tally. ${OFFICE_PC_UNREACHABLE} Try again when the PC is back.`
          : bridge.startAttempted
          ? `Avatar Sync could not be started automatically (${bridge.startFailedReason}). Check the bridge folder is set on the System & Startup page, or start it manually.`
          : 'Avatar Sync is not running and could not be located to auto-start. Set it up once on the System & Startup page.',
      },
    };
  }
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(`${bridge.baseUrl}${path}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    clearTimeout(t);
    const json = await res.json().catch(() => ({ ok: false, error: `bridge returned non-JSON (HTTP ${res.status})` }));
    return { status: res.status, body: json, bridgeAutoStarted: !!bridge.autoStarted };
  } catch (e) {
    freshBridge = { bridge: null, at: 0 };
    return { status: 502, body: { ok: false, error: `Bridge call failed: ${String(e.message || e)}`, uncertain: true } };
  }
}

export function exportCapabilities() { return call('GET', '/api/tally-export/capabilities'); }
export function exportLogs() { return call('GET', '/api/tally-export/sales-order/logs'); }

export async function checkTallyReadiness() {
  const tally = testReadiness ? await testReadiness() : await getTallyStatus();
  return {
    ok: tally.open,
    open: tally.open,
    host: tally.host,
    port: tally.port,
    selectedCompany: tally.selectedCompany,
    lastSyncTime: tally.lastSyncTime,
    reason: tally.reason,
  };
}

const PUSHABLE_STATUSES = ['Approved', 'Partially Approved', 'Sent to Dispatch'];

const NO_LOCAL_HISTORY = {
  beginAttempt: () => ({ id: null }),
  resolveAttempt: () => {},
  checkIdempotency: () => ({ block: false }),
};
const historyFor = (opts) => (opts?.remoteOrder ? NO_LOCAL_HISTORY : Attempts);
const recorderFor = (opts) => (opts?.remoteOrder ? () => {} : recordTallyExport);

const buildPayload = (order, items, opts = {}) => buildSalesOrderPayload(order, items, opts);

function loadPushableOrder(id, { forceReExport, remoteOrder } = {}) {
  const order = remoteOrder?.order || Store.getOrder(Number(id));
  if (!order) return { error: { status: 404, body: { ok: false, error: 'order not found' } } };
  if (!PUSHABLE_STATUSES.includes(order.status)) {
    return { error: { status: 409, body: { ok: false, error: `Only ${PUSHABLE_STATUSES.join(' / ')} orders can be pushed to Tally. This order is "${order.status}".` } } };
  }
  const items = remoteOrder?.items || Store.getOrderItems(order.id);
  if (!items.length) return { error: { status: 409, body: { ok: false, error: 'order has no items' } } };
  if (!tallyOrderLines(items).length) return { error: { status: 409, body: { ok: false, error: 'No line on this order was approved, so there is nothing to send to Tally.' } } };
  if (order.tally_export_status === 'Exported' && !forceReExport) {
    return { error: { status: 409, body: { ok: false, error: 'This order has already been exported to Tally. Pass forceReExport with a reason to push again.', alreadyExported: true } } };
  }
  return { order, items };
}

export async function dryRunOrder(id, opts = {}) {
  const { order, items, error } = loadPushableOrder(id, opts);
  if (error) return error;
  const history = historyFor(opts);
  const tallyReadiness = await checkTallyReadiness();
  const attempt = history.beginAttempt({
    orderId: order.id, sourceOrderId: sourceIdOf(order), stage: 'dry_run',
    tallyOpen: tallyReadiness.open, requestSummary: { items: items.length }, author: opts.author,
  });
  const r = await call('POST', '/api/tally-export/sales-order/dry-run', buildPayload(order, items, opts));
  if (r.body && typeof r.body === 'object') { r.body.orderNumber = order.order_number; r.body.tallyReadiness = tallyReadiness; }
  if (!opts.forceReExport && r.body && typeof r.body === 'object' && r.body.ok === false && ALREADY_EXPORTED.test(bridgeFailureDetail(r.body))) {
    const state = await readExportState(order);
    const voucherNumber = state.voucherNumber || null;
    history.resolveAttempt(attempt.id, { status: 'success', responseStatus: r.status, responseBody: r.body, voucherNumber, errorMessage: null });
    recorderFor(opts)(order.id, { status: 'Exported', voucherNumber: voucherNumber || undefined, author: opts.author });
    return { status: 200, body: { ok: true, alreadyExported: true, canPush: false, errors: [], validationErrors: [], warnings: [], voucherNumber, tallyVoucherNumber: voucherNumber, orderNumber: order.order_number, recorded: 'Exported', tallyReadiness } };
  }
  const typeProblem = r.status < 300 ? voucherTypeProblem(r.body) : null;
  if (typeProblem && r.body && typeof r.body === 'object') {
    r.body.ok = false; r.body.canPush = false;
    r.body.errors = [typeProblem, ...(Array.isArray(r.body.errors) ? r.body.errors.filter((e) => !sameName(e, typeProblem)) : [])];
  }
  const okDry = r.status < 300 && r.body && r.body.ok !== false;
  history.resolveAttempt(attempt.id, { status: okDry ? 'success' : (r.body?.uncertain ? 'uncertain' : 'failed'), responseStatus: r.status, responseBody: r.body, errorMessage: okDry ? null : bridgeFailureDetail(r.body) });
  return r;
}

async function readExportState(order) {
  const source = sourceIdOf(order);
  const company = order.tally_company_name || order.firm || '';
  const r = await call('GET', `/api/tally-export/sales-order/status/${encodeURIComponent(source)}${company ? `?company=${encodeURIComponent(company)}` : ''}`, undefined, { patient: true });
  const b = r.body && typeof r.body === 'object' ? r.body : null;
  if (!(r.status < 300) || !b || b.ok === false) return { known: false, exported: false, voucherNumber: null, latest: null, status: r.status, body: b };
  const logs = Array.isArray(b.logs) ? b.logs.filter((l) => l && typeof l === 'object' && (!l.sourceOrderId || l.sourceOrderId === source)) : [];
  const exportedLog = logs.find((l) => l.status === 'exported');
  const tally = b.tally && typeof b.tally === 'object' ? b.tally : null;
  const counts = tally && (tally.created || tally.altered || tally.errors) ? { created: Number(tally.created) || 0, altered: Number(tally.altered) || 0, errors: Number(tally.errors) || 0 } : null;
  const exported = (b.exported === true || !!exportedLog || String(b.status || '').toLowerCase() === 'exported') && tallyTookIt(counts);
  const logged = b.tallyVoucherNumber || exportedLog?.tallyVoucherNumber || b.voucherNumber || null;
  const voucherNumber = exported ? ((testTransport ? null : mirrorVoucherNumber(source)) || logged || null) : null;
  return { known: true, exported, voucherNumber, tally, latest: logs[0] || null, status: r.status, body: b };
}

let pushChain = Promise.resolve();
function oneAtATime(task) {
  const run = pushChain.then(task, task);
  pushChain = run.catch(() => {});
  return run;
}

const confirming = new Map();
export function _pendingConfirmations() { return [...confirming.values()]; }

export function pushOrder(id, opts = {}) {
  return oneAtATime(() => (opts.remoteOrder ? pushOrderNow(id, opts) : Attempts.whileSending(id, () => pushOrderNow(id, opts))));
}

export async function pushOrderWithin(id, opts = {}, waitMs = TIMING.answerWithinMs) {
  const run = pushOrder(id, opts);
  let timer;
  const late = new Promise((resolve) => { timer = setTimeout(() => resolve(null), waitMs); });
  const first = await Promise.race([run, late]);
  clearTimeout(timer);
  if (first) return first;
  run.catch((e) => console.error(`Tally push for order ${id} failed after answering "sending": ${String(e?.message || e)}`));
  const order = opts.remoteOrder ? null : Store.getOrder(Number(id));
  if (order && order.tally_export_status !== 'Exported') recorderFor(opts)(order.id, { status: 'Queued', author: opts.author });
  return { status: 202, body: { ok: true, pending: true, recorded: 'Queued', orderNumber: order?.order_number, message: 'Sending to Tally -- Tally is busy; the order updates by itself when it is in.' } };
}

async function pushOrderNow(id, opts = {}) {
  const { order, items, error } = loadPushableOrder(id, opts);
  if (error) return error;
  const { author, forceReExport, forceReason } = opts;
  const history = historyFor(opts);
  const record = recorderFor(opts);

  const gate = history.checkIdempotency(order.id, { forceReExport, stalePendingMs: TIMING.stalePendingMs });
  if (gate.block) {
    return { status: 409, body: { ok: false, error: gate.reason, idempotencyBlocked: true, priorAttempt: gate.attempt ? { id: gate.attempt.id, status: gate.attempt.status, voucherNumber: gate.attempt.voucher_number, createdAt: gate.attempt.created_at } : null } };
  }
  if (!forceReExport) {
    const state = await readExportState(order);
    if (state.exported) {
      const voucherNumber = state.voucherNumber || null;
      if (gate.recheck) {
        history.resolveAttempt(gate.recheck.id, { status: 'success', responseStatus: state.status, responseBody: state.body, voucherNumber });
      } else {
        const found = history.beginAttempt({ orderId: order.id, sourceOrderId: sourceIdOf(order), stage: 'push', tallyOpen: null, requestSummary: { foundInTally: true }, author });
        history.resolveAttempt(found.id, { status: 'success', responseStatus: state.status, responseBody: state.body, voucherNumber, errorMessage: null });
      }
      record(order.id, { status: 'Exported', voucherNumber: voucherNumber || undefined, author });
      return { status: 200, body: { ok: true, alreadyExported: true, resolvedFromRecheck: !!gate.recheck, voucherNumber, tallyVoucherNumber: voucherNumber, orderNumber: order.order_number, recorded: 'Exported' } };
    }
    if (gate.recheck) {
      history.resolveAttempt(gate.recheck.id, { status: 'failed', responseStatus: state.status, responseBody: state.body, errorMessage: state.known ? 'Re-check after an unanswered push found no voucher in Tally -- treated as failed.' : 'Could not re-check with Avatar Sync; sent again (Sync refuses a second voucher for the same order).' });
    }
  }

  const tallyReadiness = !testReadiness && bridgeIsRemote() && bridgeIsFresh() ? { open: null } : await checkTallyReadiness();
  const attempt = history.beginAttempt({
    orderId: order.id, sourceOrderId: sourceIdOf(order), stage: 'push', tallyOpen: tallyReadiness.open,
    requestSummary: { items: items.length, party: order.retailer_ledger_name, firm: order.firm },
    forceReExport, forceReason, author,
  });
  const startedAt = Date.now();

  const dry = await call('POST', '/api/tally-export/sales-order/dry-run', buildPayload(order, items, opts));
  if (dry.body && typeof dry.body === 'object' && dry.body.bridgeStopped) {
    history.resolveAttempt(attempt.id, { status: 'failed', responseStatus: dry.status, responseBody: dry.body, errorMessage: dry.body.error });
    return dry;
  }
  const typeProblem = dry.status < 300 ? voucherTypeProblem(dry.body) : 'Could not check the voucher type with Avatar Sync, so nothing was sent.';
  if (typeProblem) {
    const others = (Array.isArray(dry.body?.errors) ? dry.body.errors : []).map(String).filter((e) => !/has no voucher type/i.test(e));
    const reason = others.length ? `${typeProblem} Also: ${others.join(' | ').slice(0, 1500)}` : typeProblem;
    history.resolveAttempt(attempt.id, { status: 'failed', responseStatus: dry.status, responseBody: dry.body, errorMessage: reason });
    record(order.id, { status: 'Failed', author, reason });
    return { status: 422, body: { ok: false, status: 'failed', recorded: 'Failed', voucherTypeMissing: true, error: reason, orderNumber: order.order_number } };
  }

  let r;
  for (let tryNo = 0; ; tryNo++) {
    r = await call('POST', '/api/tally-export/sales-order/push', buildPayload(order, items, opts), { timeoutMs: PUSH_TIMEOUT_MS });
    const busy = r.status >= 300 && r.body && typeof r.body === 'object' && !r.body.uncertain && BRIDGE_BUSY.test(bridgeFailureDetail(r.body));
    if (!busy || tryNo >= TIMING.busyRetries) break;
    await sleep(TIMING.busyRetryMs);
  }
  const networkUncertain = !!(r.body && r.body.uncertain);
  const bridgeStopped = !!(r.body && r.body.bridgeStopped);
  if (bridgeStopped) {
    history.resolveAttempt(attempt.id, { status: 'failed', responseStatus: r.status, responseBody: r.body, errorMessage: r.body.error });
    return r;
  }
  if (networkUncertain) {
    history.resolveAttempt(attempt.id, { status: 'uncertain', responseStatus: r.status, responseBody: r.body, errorMessage: r.body.error });
    const check = confirmUnansweredPush(order, { attemptId: attempt.id, startedAt, opts });
    if (opts.remoteOrder) {
      const outcome = await check;
      if (outcome.exported) return { status: 200, body: { ok: true, confirmedAfterTimeout: true, voucherNumber: outcome.voucherNumber, tallyVoucherNumber: outcome.voucherNumber, orderNumber: order.order_number, recorded: 'Exported' } };
      if (r.body && typeof r.body === 'object') r.body.orderNumber = order.order_number;
      return r;
    }
    record(order.id, { status: 'Queued', author });
    return { status: 202, body: { ok: true, pending: true, recorded: 'Queued', orderNumber: order.order_number, message: 'Sending to Tally -- Tally has not answered yet; checking Avatar Sync until it does.' } };
  }

  const detail = bridgeFailureDetail(r.body);
  const counts = tallyCounts(r.body?.tallyResponse);
  const okPush = r.status < 300 && r.body && r.body.ok !== false && (r.body.status ? String(r.body.status).toLowerCase() !== 'failed' : true)
    && tallyTookIt(counts);
  if (!okPush && counts && !tallyTookIt(counts) && r.body && typeof r.body === 'object' && r.status < 300) {
    r.body.errors = [`Tally's reply did not confirm a voucher (CREATED ${counts.created}, ALTERED ${counts.altered}, ERRORS ${counts.errors}).`, ...(Array.isArray(r.body.errors) ? r.body.errors : [])];
  }
  if (!okPush && !forceReExport && ALREADY_EXPORTED.test(detail)) {
    const state = await readExportState(order);
    const voucherNumber = state.voucherNumber || null;
    history.resolveAttempt(attempt.id, { status: 'success', responseStatus: r.status, responseBody: r.body, voucherNumber, errorMessage: null });
    record(order.id, { status: 'Exported', voucherNumber: voucherNumber || undefined, author });
    return { status: 200, body: { ok: true, alreadyExported: true, voucherNumber, tallyVoucherNumber: voucherNumber, orderNumber: order.order_number, recorded: 'Exported' } };
  }
  const voucherNumber = r.body?.tallyVoucherNumber || r.body?.voucherNumber || r.body?.result?.voucherNumber || null;
  const stillBusy = !okPush && BRIDGE_BUSY.test(detail);
  const pushFailure = okPush ? null : stillBusy
    ? `Avatar Sync was busy with another Tally job the whole time, so nothing was sent. Send it again; it is checked against Tally first. (${detail})`
    : explainTallyDate(detail, { order_date: voucherDateOf(order) });
  history.resolveAttempt(attempt.id, { status: okPush ? 'success' : 'failed', responseStatus: r.status, responseBody: r.body, voucherNumber, errorMessage: pushFailure });
  record(order.id, { status: okPush ? 'Exported' : 'Failed', voucherNumber: voucherNumber || undefined, author, reason: pushFailure || undefined });
  if (r.body && typeof r.body === 'object') {
    r.body.recorded = okPush ? 'Exported' : 'Failed';
    r.body.orderNumber = order.order_number;
    if (pushFailure) r.body.error = pushFailure;
  }

  if (okPush) {
    try {
      const rb = await readExportState(order);
      const readBackVoucher = (rb.body && (rb.body.tallyVoucherNumber || (Array.isArray(rb.body.logs) ? rb.body.logs.find((l) => l && l.status === 'exported' && l.tallyVoucherNumber)?.tallyVoucherNumber : null))) || null;
      const matches = !!voucherNumber && !!readBackVoucher && voucherNumber === readBackVoucher;
      if (r.body && typeof r.body === 'object') {
        r.body.readBack = { checked: rb.known, status: rb.exported ? 'exported' : (rb.latest?.status || null), voucherNumber: readBackVoucher, matchesPushResponse: matches };
        r.body.tally = rb.tally || null;
      }
      if (!matches) {
        console.error(`Tally export read-back MISMATCH for order ${order.id}: push said voucher ${voucherNumber}, bridge log says ${readBackVoucher}`);
      }
    } catch (e) {
      if (r.body && typeof r.body === 'object') r.body.readBack = { checked: false, error: String(e.message || e) };
    }
  }
  return r;
}

function confirmUnansweredPush(order, { attemptId, startedAt, opts }) {
  const history = historyFor(opts);
  const record = recorderFor(opts);
  const key = `${order.id}:${attemptId ?? startedAt}`;
  const run = (async () => {
    for (let i = 0; i < TIMING.confirmTries; i++) {
      await sleep(TIMING.confirmEveryMs);
      let state;
      try { state = await readExportState(order); } catch { continue; }
      if (state.exported) {
        history.resolveAttempt(attemptId, { status: 'success', responseStatus: state.status, responseBody: state.body, voucherNumber: state.voucherNumber, errorMessage: null });
        record(order.id, { status: 'Exported', voucherNumber: state.voucherNumber || undefined, author: opts.author });
        return { exported: true, voucherNumber: state.voucherNumber || null };
      }
      const latest = state.latest;
      const loggedAt = Date.parse(latest?.createdAt || latest?.updatedAt || '');
      if (state.known && latest && latest.status === 'failed' && Number.isFinite(loggedAt) && loggedAt >= startedAt - 5_000) {
        const reason = explainTallyDate(String(latest.errorMessage || 'Tally did not take the voucher.'), { order_date: voucherDateOf(order) });
        history.resolveAttempt(attemptId, { status: 'failed', responseStatus: state.status, responseBody: state.body, errorMessage: reason });
        record(order.id, { status: 'Failed', author: opts.author, reason });
        return { exported: false, failed: true, reason };
      }
    }
    const reason = 'Tally did not confirm this order in time. Send it again -- it is checked against Tally first, so it will not make a second voucher.';
    if (!opts.remoteOrder) {
      const now = Store.getOrder(order.id);
      if (now && now.tally_export_status === 'Queued') record(order.id, { status: 'Failed', author: opts.author, reason });
    }
    return { exported: false, unknown: true, reason };
  })().finally(() => confirming.delete(key));
  confirming.set(key, run);
  return run;
}

function mirrorVoucherNumber(sourceOrderId) {
  if (!sourceOrderId) return null;
  const marker = `Avatar source order: ${sourceOrderId}`;
  try {
    for (const wh of resolveWarehouses('__combined__')) {
      const hit = (wh.salesOrders || []).find((o) => String(o.narration || '').includes(marker));
      if (hit && hit.no) return String(hit.no);
    }
  } catch {  }
  return null;
}

export function orderExportStatus(id, { sourceOrderId, company } = {}) {
  const local = sourceOrderId && company ? null : Store.getOrder(Number(id));
  const source = sourceOrderId || (local ? sourceIdOf(local) : null);
  const tallyCompany = company || (local ? (local.tally_company_name || local.firm || '') : '');
  if (!source) return Promise.resolve({ status: 404, body: { ok: false, error: 'order not found' } });
  return call('GET', `/api/tally-export/sales-order/status/${encodeURIComponent(source)}${tallyCompany ? `?company=${encodeURIComponent(tallyCompany)}` : ''}`).then((response) => {
    const real = mirrorVoucherNumber(source);
    if (real && response.body && typeof response.body === 'object') response.body.mirrorVoucherNumber = real;
    return response;
  });
}

export function orderAttemptHistory(id) { return { ok: true, rows: Attempts.listAttempts(Number(id)) }; }
export function allAttemptHistory(filters) { return { ok: true, rows: Attempts.listAllAttempts(filters) }; }
