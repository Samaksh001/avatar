import { assertTestEnvironment } from './testEnvironmentGuard.mjs';
assertTestEnvironment();
import * as Store from './orderManagementStore.mjs';
import * as Attempts from './tallyExportAttempts.mjs';
import * as TallyExport from './tallyExport.mjs';
import { resetProfile, useProfile } from './companyProfileCore.mjs';
import { listCompanies } from './warehouse.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail).slice(0, 600)); }
}
const tick = (ms) => new Promise((r) => setTimeout(r, ms));

const { companies } = listCompanies();
const FIRM = companies?.[0]?.name;
check('found a firm to create synthetic orders in', !!FIRM, companies);

function syntheticOrder(fields = {}) {
  const res = Store.createOrder({
    firm: FIRM, retailerLedgerName: '__TEST_SYNTHETIC_RETAILER_RECOVERY__', salesman: 'Test Salesman',
    orderDate: new Date().toISOString().slice(0, 10), createdBy: 'test',
    items: [{ stockItemName: '__TEST_SYNTHETIC_ITEM__', quantity: 2, unit: 'Nos', rate: 100, amount: 200 }],
  });
  if (!res.ok) throw new Error(`could not create synthetic order: ${JSON.stringify(res)}`);
  Store.updateOrderFields(res.id, { status: 'Approved', ...fields });
  return Store.getOrder(res.id);
}
const sourceOf = (o) => o.source_order_id || o.order_number || `BI-${o.id}`;

function fakeSync({ push, dryRun, hideStatusFor = 0 } = {}) {
  const log = new Map(); 
  const calls = { push: 0, status: 0, dryRun: 0, statusUrls: [], inFlight: 0, maxInFlight: 0 };
  const addLog = (source, row) => log.set(source, [{ sourceOrderId: source, createdAt: new Date().toISOString(), ...row }, ...(log.get(source) || [])]);
  const transport = async (method, path, body) => {
    if (method === 'GET' && path.startsWith('/api/tally-export/sales-order/status/')) {
      calls.status++; calls.statusUrls.push(path);
      const source = decodeURIComponent(path.split('/').pop().split('?')[0]);
      if (calls.status <= hideStatusFor) return { status: 200, body: { ok: true, sourceOrderId: source, logs: [] } };
      return { status: 200, body: { ok: true, sourceOrderId: source, logs: log.get(source) || [] } };
    }
    if (method === 'POST' && path === '/api/tally-export/sales-order/dry-run') {
      calls.dryRun++;
      if (dryRun) return dryRun(body, { addLog, log });
      return { status: 200, body: { ok: true, canPush: true, errors: [], warnings: [], resolvedVoucherType: body.voucherType } };
    }
    if (method === 'POST' && path === '/api/tally-export/sales-order/push') {
      calls.push++; calls.lastPushBody = body; calls.inFlight++; calls.maxInFlight = Math.max(calls.maxInFlight, calls.inFlight);
      try { return await push(body, { addLog, log, n: calls.push }); }
      finally { calls.inFlight--; }
    }
    return { status: 404, body: { ok: false, error: `fake Sync: no route ${method} ${path}` } };
  };
  TallyExport._setBridgeForTests(transport, async () => ({ open: true, host: 'fake', port: 0 }));
  return { calls, addLog, log };
}
const exportedPush = (voucher) => async (body, { addLog }) => {
  addLog(body.sourceOrderId, { status: 'exported', tallyVoucherNumber: voucher, pushedAt: new Date().toISOString() });
  return { status: 200, body: { ok: true, status: 'exported', tallyVoucherNumber: voucher } };
};

async function main() {
  TallyExport._setTimingForTests({ busyRetries: 3, busyRetryMs: 10, confirmTries: 5, confirmEveryMs: 15, answerWithinMs: 2_000 });

  console.log('\ntimeout -> pending ("Sending… checking Tally") -> confirmed from Sync\'s log');
  {
    const order = syntheticOrder();
    let landLater;
    const sync = fakeSync({
      push: async (body, { addLog }) => {
        landLater = setTimeout(() => addLog(body.sourceOrderId, { status: 'exported', tallyVoucherNumber: 'So/9001', pushedAt: new Date().toISOString() }), 30);
        throw new Error('This operation was aborted');
      },
    });
    const r = await TallyExport.pushOrder(order.id, { author: 'test' });
    check('the unanswered push is reported as sending, not failed', r.status === 202 && r.body.ok === true && r.body.pending === true, r);
    check('the order reads Queued (Sending… checking Tally) meanwhile', Store.getOrder(order.id).tally_export_status === 'Queued', Store.getOrder(order.id));
    check('the attempt is kept as uncertain, not failed', Attempts.latestPushAttempt(order.id)?.status === 'uncertain', Attempts.latestPushAttempt(order.id));
    await Promise.all(TallyExport._pendingConfirmations());
    clearTimeout(landLater);
    const after = Store.getOrder(order.id);
    check('once Sync\'s log says exported, the order is In Tally', after.tally_export_status === 'Exported', after);
    check('with the voucher number Sync logged', after.tally_voucher_number === 'So/9001', after.tally_voucher_number);
    check('the attempt is resolved as success', Attempts.latestPushAttempt(order.id)?.status === 'success', Attempts.latestPushAttempt(order.id));
    check('exactly one push was sent', sync.calls.push === 1, sync.calls);
    check('the status check names the order\'s company', sync.calls.statusUrls.every((u) => u.includes(`?company=${encodeURIComponent(order.tally_company_name || order.firm)}`)), sync.calls.statusUrls);
  }

  console.log('\ntimeout, then Sync logs a failure for this push -> Tally failed with Sync\'s reason');
  {
    const order = syntheticOrder();
    fakeSync({
      push: async (body, { addLog }) => { setTimeout(() => addLog(body.sourceOrderId, { status: 'failed', errorMessage: 'Tally import did not report success.' }), 20); throw new Error('This operation was aborted'); },
    });
    await TallyExport.pushOrder(order.id, { author: 'test' });
    await Promise.all(TallyExport._pendingConfirmations());
    const after = Store.getOrder(order.id);
    check('a failure Sync logged after the push began is recorded as Failed', after.tally_export_status === 'Failed', after);
    check('the attempt carries Sync\'s words', /did not report success/.test(Attempts.latestPushAttempt(order.id)?.error_message || ''), Attempts.latestPushAttempt(order.id));
  }

  console.log('\ntimeout and Sync never answers -> Tally failed, saying a resend is safe');
  {
    const order = syntheticOrder();
    fakeSync({ push: async () => { throw new Error('This operation was aborted'); } });
    await TallyExport.pushOrder(order.id, { author: 'test' });
    await Promise.all(TallyExport._pendingConfirmations());
    const after = Store.getOrder(order.id);
    check('the order ends Failed, not stuck in Sending', after.tally_export_status === 'Failed', after);
    check('the attempt stays uncertain so the next send re-checks first', Attempts.latestPushAttempt(order.id)?.status === 'uncertain', Attempts.latestPushAttempt(order.id));
  }

  console.log('\n"already exported successfully" -> success, not a red error');
  {
    const order = syntheticOrder();
    const sync = fakeSync({
      hideStatusFor: 1,
      push: async (body) => ({ status: 422, body: { ok: false, status: 'failed', errors: [`Source order ${body.sourceOrderId} was already exported successfully.`] } }),
    });
    sync.addLog(sourceOf(order), { status: 'exported', tallyVoucherNumber: 'So/9002' });
    const r = await TallyExport.pushOrder(order.id, { author: 'test' });
    const after = Store.getOrder(order.id);
    check('the push answer is ok', r.status === 200 && r.body.ok === true && r.body.alreadyExported === true, r);
    check('no error is shown', !r.body.error, r.body);
    check('the order is In Tally', after.tally_export_status === 'Exported', after);
    check('with the voucher from Sync\'s export log', after.tally_voucher_number === 'So/9002', after.tally_voucher_number);
    check('the attempt is a success', Attempts.latestPushAttempt(order.id)?.status === 'success', Attempts.latestPushAttempt(order.id));
  }
  {
    const order = syntheticOrder({ tally_export_status: 'Failed' });
    fakeSync({
      dryRun: (body) => ({ status: 200, body: { ok: false, canPush: false, errors: [`Source order ${body.sourceOrderId} was already exported successfully.`], warnings: [] } }),
      push: async () => { throw new Error('must not push'); },
    });
    const d = await TallyExport.dryRunOrder(order.id, { author: 'test' });
    check('a dry run that says "already exported" is ok, with no errors', d.status === 200 && d.body.ok === true && d.body.alreadyExported === true && d.body.errors.length === 0, d);
    check('and records the order as In Tally', Store.getOrder(order.id).tally_export_status === 'Exported', Store.getOrder(order.id));
  }

  console.log('\nSync busy with another Tally job -> wait and retry');
  {
    const order = syntheticOrder();
    const sync = fakeSync({
      push: async (body, ctx) => (ctx.n < 3
        ? { status: 500, body: { ok: false, error: 'Cannot start sales order Tally push while sales order Tally push is running. Wait for the current Tally operation to finish.' } }
        : exportedPush('So/9003')(body, ctx)),
    });
    const r = await TallyExport.pushOrder(order.id, { author: 'test' });
    check('the third try goes through', r.body.ok === true && sync.calls.push === 3, { r, calls: sync.calls });
    check('the order is In Tally', Store.getOrder(order.id).tally_export_status === 'Exported', Store.getOrder(order.id));
  }
  {
    const order = syntheticOrder();
    const sync = fakeSync({ push: async () => ({ status: 500, body: { ok: false, error: 'Cannot start sales order Tally push while staged-sync is running. Wait for the current Tally operation to finish.' } }) });
    const r = await TallyExport.pushOrder(order.id, { author: 'test' });
    check('busy every time: 1 + 3 retries, then stops', sync.calls.push === 4, sync.calls);
    check('the order is Failed with a reason saying nothing was sent', Store.getOrder(order.id).tally_export_status === 'Failed' && /nothing was sent/.test(r.body.error || ''), r.body);
  }

  console.log('\ntwo approvals at once: the second waits for the first (SO-000101)');
  {
    const a = syntheticOrder(); const b = syntheticOrder();
    const sync = fakeSync({ push: async (body, ctx) => { await tick(40); return exportedPush(`So/91${ctx.n}`)(body, ctx); } });
    const [ra, rb] = await Promise.all([TallyExport.pushOrder(a.id, { author: 'test' }), TallyExport.pushOrder(b.id, { author: 'test' })]);
    check('both orders reach Tally', ra.body.ok === true && rb.body.ok === true, { ra, rb });
    check('never two pushes in flight to Sync', sync.calls.maxInFlight === 1, sync.calls);
  }

  console.log('\nresend after a hidden success makes no second voucher (SO-001981)');
  {
    const order = syntheticOrder({ tally_export_status: 'Failed' });
    const first = Attempts.beginAttempt({ orderId: order.id, sourceOrderId: sourceOf(order), stage: 'push', author: 'test' });
    Attempts.resolveAttempt(first.id, { status: 'uncertain', errorMessage: 'Bridge call failed: This operation was aborted' });
    const second = Attempts.beginAttempt({ orderId: order.id, sourceOrderId: sourceOf(order), stage: 'push', author: 'test' });
    Attempts.resolveAttempt(second.id, { status: 'failed', errorMessage: `Source order ${sourceOf(order)} was already exported successfully.` });
    const sync = fakeSync({ push: async () => { throw new Error('a duplicate push was sent'); } });
    sync.addLog(sourceOf(order), { status: 'exported', tallyVoucherNumber: 'So/9004' });
    const r = await TallyExport.pushOrder(order.id, { author: 'test' });
    check('the resend answers ok, found in Tally', r.body.ok === true && r.body.alreadyExported === true, r);
    check('no push reached Sync', sync.calls.push === 0, sync.calls);
    check('the order is In Tally with its voucher', Store.getOrder(order.id).tally_export_status === 'Exported' && Store.getOrder(order.id).tally_voucher_number === 'So/9004', Store.getOrder(order.id));
    const again = await TallyExport.pushOrder(order.id, { author: 'test' });
    check('a further send is refused as already in Tally', again.status === 409 && sync.calls.push === 0, again);
  }
  {
    const order = syntheticOrder();
    const u = Attempts.beginAttempt({ orderId: order.id, sourceOrderId: sourceOf(order), stage: 'push', author: 'test' });
    Attempts.resolveAttempt(u.id, { status: 'uncertain' });
    const sync = fakeSync({ push: exportedPush('So/9005') });
    const r = await TallyExport.pushOrder(order.id, { author: 'test' });
    check('after an uncertain push that never landed, exactly one fresh push', r.body.ok === true && sync.calls.push === 1, { r, calls: sync.calls });
    check('the old uncertain attempt is closed as failed', Attempts.getAttempt(u.id)?.status === 'failed', Attempts.getAttempt(u.id));
  }

  console.log('\na slow Tally answers "Sending…" instead of hanging the page');
  {
    TallyExport._setTimingForTests({ answerWithinMs: 20 });
    const order = syntheticOrder();
    fakeSync({ push: async (body, ctx) => { await tick(120); return exportedPush('So/9006')(body, ctx); } });
    const r = await TallyExport.pushOrderWithin(order.id, { author: 'test' });
    check('the request answers pending', r.status === 202 && r.body.pending === true, r);
    check('the order reads Queued meanwhile', Store.getOrder(order.id).tally_export_status === 'Queued', Store.getOrder(order.id));
    await tick(250);
    check('and In Tally once the push finishes', Store.getOrder(order.id).tally_export_status === 'Exported' && Store.getOrder(order.id).tally_voucher_number === 'So/9006', Store.getOrder(order.id));
    TallyExport._setTimingForTests({ answerWithinMs: 2_000 });
  }

  console.log('\na "pending" attempt cut off by a restart no longer blocks the order');
  {
    const order = syntheticOrder();
    const p = Attempts.beginAttempt({ orderId: order.id, sourceOrderId: sourceOf(order), stage: 'push', author: 'test' });
    check('a fresh pending attempt still blocks a second push', Attempts.checkIdempotency(order.id, { stalePendingMs: 60_000 }).block === true);
    check('an old one is re-checked instead', !!Attempts.checkIdempotency(order.id, { stalePendingMs: -1 }).recheck, Attempts.getAttempt(p.id));
  }

  console.log('\nvoucher type named in Company settings: that one, else refused');
  {
    useProfile({ tallyOrder: { voucherType: 'Web Order', salesLedger: '', godown: '', narration: '' } });
    const typed = (resolved) => fakeSync({
      dryRun: () => (resolved
        ? { status: 200, body: { ok: true, canPush: true, errors: [], warnings: [], resolvedVoucherType: resolved } }
        : { status: 200, body: { ok: false, canPush: false, errors: ["Tally has no voucher type 'Web Order'. Create or rename it in Tally, then resend."] } }),
      push: exportedPush('So/9101'),
    });
    let sync = typed('Web Order');
    let r = await TallyExport.pushOrder(syntheticOrder().id, { author: 'test' });
    const sent = sync.calls.lastPushBody || {};
    check('the payload asks for Web Order exactly',
      sent.voucherType === 'Web Order' && sent.voucherTypeExact === true, sent);
    check('Web Order in Tally: pushed', r.body.ok === true && sync.calls.push === 1, r);
    sync = typed('web  order');
    r = await TallyExport.pushOrder(syntheticOrder().id, { author: 'test' });
    check('the same name in other capitals and spacing: pushed', r.body.ok === true && sync.calls.push === 1, r);
    const none = syntheticOrder();
    sync = typed(null);
    r = await TallyExport.pushOrder(none.id, { author: 'test' });
    check('not in Tally: refused, nothing pushed', r.body.ok === false && r.body.voucherTypeMissing === true && sync.calls.push === 0, { r, calls: sync.calls });
    check('the refusal names the type', /'Web Order'/.test(r.body.error), r.body.error);
    check('and the order is in Tally failed', Store.getOrder(none.id).tally_export_status === 'Failed', Store.getOrder(none.id));
    sync = typed('Sales Order 2026-27');
    r = await TallyExport.pushOrder(syntheticOrder().id, { author: 'test' });
    check('any other type (an older Sync falling back): refused, nothing pushed', r.body.ok === false && sync.calls.push === 0, r);
    typed('Sales Order 2026-27');
    const d = await TallyExport.dryRunOrder(syntheticOrder().id, { author: 'test' });
    check('the dry run shows that refusal as an error', d.body.ok === false && /no voucher type/.test(String(d.body.errors?.[0])), d.body);
    resetProfile();
  }

  console.log('\nstandard voucher type: the company\'s own sales order type is used');
  {
    const typed = (body) => fakeSync({ dryRun: () => ({ status: 200, body }), push: exportedPush('So/9102') });
    let sync = typed({ ok: true, canPush: true, errors: [], warnings: [], resolvedVoucherType: 'Sales Order 2026-27' });
    let r = await TallyExport.pushOrder(syntheticOrder().id, { author: 'test' });
    check('found by Sync: pushed, and not asked for by exact name', r.body.ok === true && sync.calls.push === 1 && sync.calls.lastPushBody.voucherTypeExact === false, r);
    sync = typed({ ok: false, canPush: false, errors: ["Sales Order voucher type not found in synced Tally voucher types. Requested 'Sales Order'. Available examples: none"] });
    r = await TallyExport.pushOrder(syntheticOrder().id, { author: 'test' });
    check('no sales order type at all: refused in plain words, nothing pushed', r.body.voucherTypeMissing === true && /no voucher type 'Sales Order'/.test(r.body.error) && sync.calls.push === 0, r);
  }

  console.log('\nthe voucher is dated the day the order was approved (India time), not the order date');
  {
    const order = syntheticOrder({ order_date: '20261116', approved_at: '2026-11-22T20:00:00.000Z' });
    check('voucherDateOf reads the approval in India time', TallyExport.voucherDateOf(Store.getOrder(order.id)) === '20261123', TallyExport.voucherDateOf(Store.getOrder(order.id)));
    const sync = fakeSync({ push: exportedPush('So/9102') });
    await TallyExport.pushOrder(order.id, { author: 'test' });
    check('the push is dated the approval day', sync.calls.lastPushBody?.orderDate === '20261123' && sync.calls.lastPushBody?.effectiveDate === '20261123', sync.calls.lastPushBody);
    check('an order with no approval time keeps its own date', TallyExport.voucherDateOf({ order_date: '20261116' }) === '20261116');
  }

  console.log('\nIn Tally only when Tally said CREATED (or ALTERED) with ERRORS 0');
  {
    const bad = syntheticOrder();
    fakeSync({ push: async () => ({ status: 200, body: { ok: true, status: 'exported', tallyVoucherNumber: 'So/9103', tallyResponse: JSON.stringify({ ENVELOPE: { BODY: { DATA: { IMPORTRESULT: { CREATED: '0', ALTERED: '0', ERRORS: '1' } } } } }) } }) });
    const r = await TallyExport.pushOrder(bad.id, { author: 'test' });
    check('a reply with ERRORS 1 is not In Tally', r.body.recorded === 'Failed' && Store.getOrder(bad.id).tally_export_status === 'Failed', r.body);
    const good = syntheticOrder();
    fakeSync({ push: async (body, { addLog }) => { addLog(body.sourceOrderId, { status: 'exported', tallyVoucherNumber: 'So/9104' }); return { status: 200, body: { ok: true, status: 'exported', tallyVoucherNumber: 'So/9104', tallyResponse: JSON.stringify({ CREATED: '1', ALTERED: '0', ERRORS: '0', LASTVCHID: '400001' }) } }; } });
    const r2 = await TallyExport.pushOrder(good.id, { author: 'test' });
    check('CREATED 1, ERRORS 0 is In Tally', r2.body.recorded === 'Exported' && Store.getOrder(good.id).tally_export_status === 'Exported', r2.body);
  }

  TallyExport._setBridgeForTests(null, null);
  console.log(`\ntallyExportRecovery: ${pass} passed, ${fails.length} failed`);
  if (fails.length) { console.log('FAILED:', fails); process.exit(1); }
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
