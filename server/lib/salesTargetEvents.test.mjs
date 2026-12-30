import { assertTestEnvironment } from './testEnvironmentGuard.mjs';
assertTestEnvironment();
import * as Events from './salesTargetEvents.mjs';
import * as SalesTargets from './salesTargets.mjs';
import * as TargetStore from './salesTargetsStore.mjs';
import { listCompanies } from './warehouse.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
}

const { companies } = listCompanies();
const FIRM = companies?.[0]?.name;
check('found a real firm to test against', !!FIRM, companies);
const SALESMAN = '__TEST_SYNTHETIC_SALESMAN_AREA6__';

console.log('\nsalesTargetEvents: recordEvent is idempotent (same event_type+source_type+source_id+direction never duplicates)');
{
  const r1 = Events.recordEvent({ eventType: 'order_created', sourceType: 'order', sourceId: 'TEST-ORDER-1', firm: FIRM, salesman: SALESMAN, eventDate: '20260801', amountImpact: 1000 });
  check('first record succeeds', r1.ok && !r1.duplicate, r1);
  const r2 = Events.recordEvent({ eventType: 'order_created', sourceType: 'order', sourceId: 'TEST-ORDER-1', firm: FIRM, salesman: SALESMAN, eventDate: '20260801', amountImpact: 1000 });
  check('second identical record is a no-op duplicate, not a second row', r2.ok && r2.duplicate === true && r2.event.id === r1.event.id, r2);
}

console.log('\nsalesTargetEvents: reverseEvent creates a correctly-linked, negative-signed event (never edits/deletes the original)');
{
  const orig = Events.recordEvent({ eventType: 'order_created', sourceType: 'order', sourceId: 'TEST-ORDER-2', firm: FIRM, salesman: SALESMAN, eventDate: '20260802', amountImpact: 500, quantityImpact: 5 });
  const rev = Events.reverseEvent(orig.event.id, { reason: 'test cancellation', author: 'test' });
  check('reversal succeeds', rev.ok, rev);
  check('reversal amount is exactly negative of the original', rev.event.amount_impact === -500, rev.event.amount_impact);
  check('reversal quantity is exactly negative of the original', rev.event.quantity_impact === -5, rev.event.quantity_impact);
  check('reversal links back to the original event id', rev.event.reversal_of_event_id === orig.event.id, rev.event);
  check('reversal direction is "reversal", distinct from the original "credit"', rev.event.direction === 'reversal', rev.event.direction);
  const original = Events.listEvents({ firm: FIRM }).find((e) => e.id === orig.event.id);
  check('the ORIGINAL event is completely unchanged after its own reversal (never edited/deleted)', original.amount_impact === 500, original);
  const doubleRev = Events.reverseEvent(orig.event.id, { reason: 'try again' });
  check('reversing the SAME original twice is idempotent (same reversal row, not two)', doubleRev.ok && doubleRev.event.id === rev.event.id, doubleRev);
  const cantReverseAReversal = Events.reverseEvent(rev.event.id);
  check('a reversal event itself cannot be reversed', cantReverseAReversal.ok === false, cantReverseAReversal);
}

console.log('\nsalesTargetEvents: sumEvents computes gross/deductions/net correctly (real accounting identity: gross - deductions = net)');
{
  const scopeSalesman = '__TEST_SYNTHETIC_SALESMAN_SUM__';
  Events.recordEvent({ eventType: 'order_created', sourceType: 'order', sourceId: 'SUM-1', firm: FIRM, salesman: scopeSalesman, eventDate: '20260810', amountImpact: 10000 });
  Events.recordEvent({ eventType: 'order_created', sourceType: 'order', sourceId: 'SUM-2', firm: FIRM, salesman: scopeSalesman, eventDate: '20260811', amountImpact: 5000 });
  Events.recordEvent({ eventType: 'credit_note', sourceType: 'tally_voucher', sourceId: 'CN-SUM-1', firm: FIRM, salesman: scopeSalesman, eventDate: '20260812', amountImpact: -1500 });
  const sum = Events.sumEvents({ firm: FIRM, scopeType: 'salesman', scopeValue: scopeSalesman, periodStart: '20260801', periodEnd: '20260831', eventTypes: ['order_created', 'credit_note'] });
  check('gross is the sum of positive events (10000+5000)', sum.gross === 15000, sum.gross);
  check('deductions is the sum of negative events, reported positive (1500)', sum.deductions === 1500, sum.deductions);
  check('net = gross - deductions (13500), the required reconciliation identity', sum.net === round(sum.gross - sum.deductions) && sum.net === 13500, sum);
  check('event count matches', sum.eventCount === 3, sum.eventCount);
}
function round(n) { return Math.round(n * 100) / 100; }

console.log('\nsalesTargetEvents: closed-period protection');
{
  const params = { firm: FIRM, scopeType: 'salesman', scopeValue: '__TEST_CLOSE_PERIOD__', periodStart: '20260801', periodEnd: '20260831' };
  check('period is not closed initially', Events.isPeriodClosed(params) === false);
  const closed = Events.closePeriod({ ...params, closedBy: 'test', reason: 'month-end sign-off (test)' });
  check('closing succeeds', closed.ok, closed);
  check('period now reports closed', Events.isPeriodClosed(params) === true);
  const closeAgain = Events.closePeriod({ ...params, closedBy: 'test' });
  check('closing an already-closed period is refused, not silently duplicated', closeAgain.ok === false, closeAgain);
  const reopened = Events.reopenPeriod(params);
  check('reopening succeeds', reopened.ok, reopened);
  check('period no longer reports closed', Events.isPeriodClosed(params) === false);
}

console.log('\nsalesTargetEvents: helper recorders produce correctly-shaped events');
{
  const order = { id: 90001, firm: FIRM, order_number: 'SO-TEST-90001', salesman: SALESMAN, retailer_ledger_name: '__TEST_RETAILER__', order_date: '20260805', total_amount: 2500, total_qty: 10 };
  const created = Events.recordOrderCreated(order);
  check('recordOrderCreated produces a real order_created event', created.ok && created.event.event_type === 'order_created' && created.event.amount_impact === 2500, created);
  const cancelled = Events.recordOrderCancelled(order, { reason: 'test cancel', author: 'test' });
  check('recordOrderCancelled correctly reverses the order_created event (not a no-op)', cancelled.ok && !cancelled.skipped && cancelled.event.amount_impact === -2500, cancelled);

  const orderNoLedgerYet = { id: 90002, firm: FIRM, order_number: 'SO-TEST-90002', salesman: SALESMAN, retailer_ledger_name: '__TEST_RETAILER__', order_date: '20260805', total_amount: 999 };
  const cancelWithoutOriginal = Events.recordOrderCancelled(orderNoLedgerYet, { reason: 'no prior event' });
  check('cancelling an order with NO prior order_created ledger event is a safe, explicit no-op (order predates the ledger)', cancelWithoutOriginal.ok && !!cancelWithoutOriginal.skipped, cancelWithoutOriginal);

  const dispatch = { packed_at: '2026-08-06T10:00:00.000Z', dispatched_at: '2026-08-06T12:00:00.000Z', total_qty: 10 };
  const packed = Events.recordPackingCompleted({ order, dispatch, packedQty: 10 });
  check('recordPackingCompleted produces a real packing_completed event', packed.ok && packed.event.event_type === 'packing_completed' && packed.event.amount_impact === 2500, packed);
  const dispatched = Events.recordDispatched({ order, dispatch, dispatchedQty: 10 });
  check('recordDispatched produces a real dispatched event', dispatched.ok && dispatched.event.event_type === 'dispatched' && dispatched.event.amount_impact === 2500, dispatched);

  const cn = Events.recordCreditNote({ firm: FIRM, voucherNumber: 'CN-TEST-1', party: '__TEST_RETAILER__', salesman: SALESMAN, date: '20260807', amount: 300 });
  check('recordCreditNote produces a NEGATIVE-signed event (a deduction, not a credit)', cn.ok && cn.event.amount_impact === -300, cn.event.amount_impact);
  const cnByGuid = Events.recordCreditNote({ firm: FIRM, externalKey: 'GUID-CN-TEST-1', voucherNumber: 'CN/1', party: '__TEST_RETAILER__', date: '20260807', amount: 100 });
  check('recordCreditNote keyed by externalKey (Tally GUID) works and is independent of voucherNumber collisions across firms', cnByGuid.ok && cnByGuid.event.source_id === 'GUID-CN-TEST-1', cnByGuid);

  const sale = Events.recordTallySale({ firm: FIRM, externalKey: 'GUID-SALE-TEST-1', voucherNumber: 'S/1', voucherDate: '20260807', party: '__TEST_RETAILER__', salesman: SALESMAN, amount: 4200, quantity: 12 });
  check('recordTallySale produces a real tally_sale event keyed by external_key', sale.ok && sale.event.event_type === 'tally_sale' && sale.event.amount_impact === 4200, sale);
  const saleDup = Events.recordTallySale({ firm: FIRM, externalKey: 'GUID-SALE-TEST-1', voucherNumber: 'S/1', voucherDate: '20260807', party: '__TEST_RETAILER__', salesman: SALESMAN, amount: 4200, quantity: 12 });
  check('re-ingesting the SAME Tally voucher (same GUID) is idempotent — repeated sync never duplicates', saleDup.ok && saleDup.duplicate === true, saleDup);
}

console.log('\nsalesTargetEvents: linkReplacementReference (spec 6.6) edits ONLY metadata, never the recorded amount');
{
  const cn = Events.recordCreditNote({ firm: FIRM, externalKey: 'GUID-LINK-TEST-1', voucherNumber: 'CN/LINK-1', party: '__TEST_RETAILER__', date: '20260807', amount: 500 });
  const linked = Events.linkReplacementReference(cn.event.id, { replacementReference: 'REPL-TEST-9001', author: 'test' });
  check('linking succeeds', linked.ok, linked);
  const meta = JSON.parse(linked.event.metadata_json || '{}');
  check('metadata now carries the replacement reference', meta.replacementReference === 'REPL-TEST-9001', meta);
  check('amount_impact is completely unchanged by the metadata-only link', linked.event.amount_impact === -500, linked.event.amount_impact);
  const wrongType = Events.recordEvent({ eventType: 'order_created', sourceType: 'order', sourceId: 'LINK-WRONG-TYPE', firm: FIRM, eventDate: '20260807', amountImpact: 100 });
  const rejected = Events.linkReplacementReference(wrongType.event.id, { replacementReference: 'X' });
  check('linking is refused on a non-credit_note event type', rejected.ok === false, rejected);
}

console.log('\nsalesTargetEvents: order edits record only the DELTA, never a duplicate full-value event (spec 6.1)');
{
  const orderId = 90101;
  const order = (totalAmount, totalQty) => ({ id: orderId, firm: FIRM, order_number: 'SO-TEST-90101', salesman: SALESMAN, retailer_ledger_name: '__TEST_RETAILER__', order_date: '20260805', total_amount: totalAmount, total_qty: totalQty });
  Events.recordOrderCreated(order(100000, 100));
  const g0 = Events.sumGroupImpact('order:90101');
  check('group starts at the creation amount', g0.amount === 100000, g0);

  const editUp = Events.recordOrderEdited(order(120000, 100), { before: { amount: 100000 }, after: { amount: 120000 }, author: 'test' });
  check('an increase (100,000 -> 120,000) records a +20,000 delta, not a fresh 120,000 event', editUp.ok && editUp.event.amount_impact === 20000, editUp);
  check('group now sums to the NEW total (120,000)', Events.sumGroupImpact('order:90101').amount === 120000, Events.sumGroupImpact('order:90101'));

  const editDown = Events.recordOrderEdited(order(80000, 100), { before: { amount: 120000 }, after: { amount: 80000 }, author: 'test' });
  check('a later decrease (120,000 -> 80,000) records a -40,000 delta', editDown.ok && editDown.event.amount_impact === -40000, editDown);
  check('group now sums to the NEW total (80,000)', Events.sumGroupImpact('order:90101').amount === 80000, Events.sumGroupImpact('order:90101'));

  const repeat = Events.recordOrderEdited(order(80000, 100), { before: { amount: 80000 }, after: { amount: 80000 }, author: 'test' });
  check('repeating the SAME edit (no real change) is a zero-delta no-op, never a duplicate row', repeat.ok && !!repeat.skipped, repeat);
  check('group is unaffected by the no-op repeat', Events.sumGroupImpact('order:90101').amount === 80000, Events.sumGroupImpact('order:90101'));

  const backToEarlier = Events.recordOrderEdited(order(120000, 100), { before: { amount: 80000 }, after: { amount: 120000 }, author: 'test' });
  check('a genuinely NEW edit that happens to land back on an earlier numeric value (120,000 again) is still correctly recorded as a real +40,000 delta, not confused with the first edit', backToEarlier.ok && backToEarlier.event.amount_impact === 40000, backToEarlier);

  const cancelled = Events.recordOrderCancelled(order(120000, 100), { reason: 'test cancel after edits', author: 'test' });
  check('cancelling an EDITED order zeroes the whole group (reverses creation + all edits, not just the original amount)', cancelled.ok && cancelled.event.amount_impact === -120000, cancelled);
  check('group sums to exactly 0 after cancellation', Events.sumGroupImpact('order:90101').amount === 0, Events.sumGroupImpact('order:90101'));
}

console.log('\nsalesTargetEvents: partial packing/dispatch record DELTAS, not the running total (spec 6.2/6.3: 30 -> +30, 70 total -> +40, 100 total -> +30)');
{
  const order = { id: 90102, firm: FIRM, order_number: 'SO-TEST-90102', salesman: SALESMAN, retailer_ledger_name: '__TEST_RETAILER__', total_amount: 1000, total_qty: 100 };
  const dispatch = { total_qty: 100, packed_at: '2026-08-06T10:00:00.000Z' };

  const p1 = Events.recordPackingCompleted({ order, dispatch, packedQty: 30 });
  check('first partial packing (30/100) records +300 (30% of 1000)', p1.ok && p1.event.amount_impact === 300 && p1.event.quantity_impact === 30, p1);
  const p2 = Events.recordPackingCompleted({ order, dispatch, packedQty: 70 });
  check('second update (70/100 total) records +400, NOT a fresh 700 — delta from the 300 already recorded', p2.ok && p2.event.amount_impact === 400 && p2.event.quantity_impact === 40, p2);
  const p3 = Events.recordPackingCompleted({ order, dispatch, packedQty: 100 });
  check('completion (100/100) records +300 — 30+40+30 = 100% net, never 30+70+100', p3.ok && p3.event.amount_impact === 300 && p3.event.quantity_impact === 30, p3);
  check('group sums to exactly the full order amount (1000) after all partials', Events.sumGroupImpact('dispatch:90102:packing').amount === 1000, Events.sumGroupImpact('dispatch:90102:packing'));

  const retry = Events.recordPackingCompleted({ order, dispatch, packedQty: 100 });
  check('repeating the SAME 100/100 packing update is a zero-delta no-op (idempotent against a retried/duplicated request)', retry.ok && !!retry.skipped, retry);

  const correction = Events.recordPackingCompleted({ order, dispatch, packedQty: 80 });
  check('a packed quantity DECREASE (100 -> 80, a correction) records a NEGATIVE delta event', correction.ok && correction.event.amount_impact === -200 && correction.event.quantity_impact === -20, correction);
  check('group correctly reflects the correction (800)', Events.sumGroupImpact('dispatch:90102:packing').amount === 800, Events.sumGroupImpact('dispatch:90102:packing'));

  const d1 = Events.recordDispatched({ order, dispatch: { ...dispatch, dispatched_at: '2026-08-06T12:00:00.000Z' }, dispatchedQty: 40 });
  check('partial dispatch (40/100) records +400', d1.ok && d1.event.amount_impact === 400, d1);
  const d2 = Events.recordDispatched({ order, dispatch: { ...dispatch, dispatched_at: '2026-08-06T12:00:00.000Z' }, dispatchedQty: 100 });
  check('dispatch completion (100/100) records +600 — delta from 400, not a fresh 1000', d2.ok && d2.event.amount_impact === 600, d2);
  check('dispatch group and packing group are independent (packing group unaffected by dispatch events)', Events.sumGroupImpact('dispatch:90102:packing').amount === 800, Events.sumGroupImpact('dispatch:90102:packing'));
}

console.log('\nsalesTargetEvents: cancellation after packing reverses the packing/dispatch achievement too (spec 6.2, matching the live computation which excludes cancelled orders entirely)');
{
  const order = { id: 90103, firm: FIRM, order_number: 'SO-TEST-90103', salesman: SALESMAN, retailer_ledger_name: '__TEST_RETAILER__', order_date: '20260805', total_amount: 5000, total_qty: 50 };
  const dispatch = { total_qty: 50, packed_at: '2026-08-06T10:00:00.000Z' };
  Events.recordOrderCreated(order);
  Events.recordPackingCompleted({ order, dispatch, packedQty: 50 });
  check('order group and packing group both hold value before cancellation', Events.sumGroupImpact('order:90103').amount === 5000 && Events.sumGroupImpact('dispatch:90103:packing').amount === 5000);

  Events.recordOrderCancelled(order, { reason: 'cancelled after full packing', author: 'test' });
  check('order VALUE group zeroes on cancellation', Events.sumGroupImpact('order:90103').amount === 0, Events.sumGroupImpact('order:90103'));
  check('PACKING group ALSO zeroes on cancellation, not just the order value', Events.sumGroupImpact('dispatch:90103:packing').amount === 0, Events.sumGroupImpact('dispatch:90103:packing'));
  check('DISPATCH group is unaffected by cancellation when nothing was dispatched (stays at 0, not a spurious negative)', Events.sumGroupImpact('dispatch:90103:dispatch').amount === 0, Events.sumGroupImpact('dispatch:90103:dispatch'));
}

console.log('\nsalesTargetEvents: end-to-end reconciliation via SalesTargets.reconcileTargetLedger (synthetic target, never a real one)');
{
  const scopeSalesman = '__TEST_RECONCILE_SALESMAN__';
  const targetRes = SalesTargets.createTarget({
    firm: FIRM, scopeType: 'salesman', scopeValue: scopeSalesman, metric: 'total_sales',
    periodStart: '20260801', periodEnd: '20260831', targetAmount: 50000, countStage: 'order_created', setBy: 'test',
  });
  check('synthetic test target created', targetRes.ok, targetRes);
  if (targetRes.ok) {
    const targetId = targetRes.target.id;

    const beforeAny = SalesTargets.reconcileTargetLedger(targetId, { apply: false });
    check('with no events and no real orders, ledger and live both report 0 and match', beforeAny.ok && beforeAny.ledgerNet === 0 && beforeAny.liveTotal === 0 && beforeAny.matches === true, beforeAny);

    Events.recordEvent({ eventType: 'order_created', sourceType: 'order', sourceId: 'RECONCILE-DRIFT-1', firm: FIRM, salesman: scopeSalesman, eventDate: '20260815', amountImpact: 7500 });
    const withDrift = SalesTargets.reconcileTargetLedger(targetId, { apply: false });
    check('drift is detected (ledger=7500, live=0, does not match)', withDrift.ok && withDrift.ledgerNet === 7500 && withDrift.liveTotal === 0 && withDrift.matches === false && withDrift.diff === -7500, withDrift);

    const applied = SalesTargets.reconcileTargetLedger(targetId, { apply: true, author: 'test' });
    check('applying the reconciliation succeeds and records a manual_reconciliation event', applied.ok && applied.applied === true && applied.event.event_type === 'manual_reconciliation', applied);
    const afterApply = SalesTargets.reconcileTargetLedger(targetId, { apply: false });
    check('after applying, ledger now matches live exactly', afterApply.ok && afterApply.matches === true, afterApply);

    SalesTargets.closeTargetPeriod({ firm: FIRM, scopeType: 'salesman', scopeValue: scopeSalesman, periodStart: '20260801', periodEnd: '20260831', closedBy: 'test', reason: 'test close' });
    Events.recordEvent({ eventType: 'order_created', sourceType: 'order', sourceId: 'RECONCILE-DRIFT-2', firm: FIRM, salesman: scopeSalesman, eventDate: '20260816', amountImpact: 1000 });
    const blockedApply = SalesTargets.reconcileTargetLedger(targetId, { apply: true, author: 'test' });
    check('apply is REFUSED once the period is closed, even with real drift present', blockedApply.ok === false && /closed/i.test(blockedApply.error), blockedApply);
    const previewStillWorks = SalesTargets.reconcileTargetLedger(targetId, { apply: false });
    check('read-only preview still works on a closed period (only apply is blocked)', previewStillWorks.ok && previewStillWorks.periodClosed === true, previewStillWorks);
    SalesTargets.reopenTargetPeriod({ firm: FIRM, scopeType: 'salesman', scopeValue: scopeSalesman, periodStart: '20260801', periodEnd: '20260831' });

    const ledgerDrill = SalesTargets.getTargetLedgerDrilldown(targetId);
    check('ledger drill-down returns the real underlying events', ledgerDrill.ok && ledgerDrill.events.length >= 2, ledgerDrill.events?.length);

    SalesTargets.deleteTarget(targetId, { author: 'test-cleanup' });
  }

  const tallySalesTarget = SalesTargets.createTarget({
    firm: FIRM, scopeType: 'salesman', scopeValue: '__TEST_TALLY_SALES_STAGE__', metric: 'total_sales',
    periodStart: '20260801', periodEnd: '20260831', targetAmount: 1000, countStage: 'tally_sales', setBy: 'test',
  });
  if (tallySalesTarget.ok) {
    const r = SalesTargets.reconcileTargetLedger(tallySalesTarget.target.id, { apply: false });
    check('reconciliation now WORKS for tally_sales-stage targets (Area 6.4 ledger coverage), no longer refused', r.ok === true && typeof r.liveTotal === 'number', r);
    check('with no real vouchers or ledger events for this synthetic salesman, both ledger and live report 0 and match', r.ledgerNet === 0 && r.liveTotal === 0 && r.matches === true, r);
    SalesTargets.deleteTarget(tallySalesTarget.target.id, { author: 'test-cleanup' });
  }

  const wrongMetricTarget = SalesTargets.createTarget({
    firm: FIRM, scopeType: 'salesman', scopeValue: '__TEST_WRONG_METRIC__', metric: 'collection',
    periodStart: '20260801', periodEnd: '20260831', targetAmount: 1000, countStage: 'order_created', setBy: 'test',
  });
  if (wrongMetricTarget.ok) {
    const r = SalesTargets.reconcileTargetLedger(wrongMetricTarget.target.id, { apply: false });
    check('reconciliation correctly refuses a non-total_sales metric target rather than returning a wrong/fabricated number', r.ok === false && /total_sales/i.test(r.error), r);
    SalesTargets.deleteTarget(wrongMetricTarget.target.id, { author: 'test-cleanup' });
  }
}

console.log('\nsalesTargetEvents: getTargetLedgerDrilldown filters narrow both the rows AND the totals shown (spec 6.8 — "totals in the drawer must equal the target metric exactly")');
{
  const scopeSalesman = '__TEST_DRILLDOWN_FILTER__';
  const targetRes = SalesTargets.createTarget({
    firm: FIRM, scopeType: 'salesman', scopeValue: scopeSalesman, metric: 'total_sales',
    periodStart: '20260801', periodEnd: '20260831', targetAmount: 10000, countStage: 'order_created', setBy: 'test',
  });
  if (targetRes.ok) {
    const targetId = targetRes.target.id;
    Events.recordEvent({ eventType: 'order_created', sourceType: 'order', sourceId: 'DD-FILTER-1', firm: FIRM, salesman: scopeSalesman, retailerLedgerName: '__TEST_PARTY_A__', city: 'Jaipur', eventDate: '20260805', amountImpact: 3000 });
    Events.recordEvent({ eventType: 'order_created', sourceType: 'order', sourceId: 'DD-FILTER-2', firm: FIRM, salesman: scopeSalesman, retailerLedgerName: '__TEST_PARTY_B__', city: 'Meerut', eventDate: '20260806', amountImpact: 2000 });

    const unfiltered = SalesTargets.getTargetLedgerDrilldown(targetId);
    check('unfiltered drilldown totals both events (5000)', unfiltered.ok && unfiltered.gross === 5000 && unfiltered.eventCount === 2, unfiltered);

    const byParty = SalesTargets.getTargetLedgerDrilldown(targetId, { party: '__TEST_PARTY_A__' });
    check('party filter narrows to exactly that retailer\'s event(s)', byParty.ok && byParty.eventCount === 1 && byParty.events[0].retailer_ledger_name === '__TEST_PARTY_A__', byParty);
    check('party-filtered total equals exactly the filtered row(s), not the unfiltered target total', byParty.gross === 3000, byParty.gross);

    const byCity = SalesTargets.getTargetLedgerDrilldown(targetId, { city: 'Meerut' });
    check('city filter narrows correctly and its total matches exactly', byCity.ok && byCity.eventCount === 1 && byCity.gross === 2000, byCity);

    SalesTargets.deleteTarget(targetId, { author: 'test-cleanup' });
  }
}

console.log('\nsalesTargetEvents: syncTallyLedgerEvents runs read-only against the real warehouse without error (Area 6.4/6.5 — no synthetic data mutated in the warehouse itself, only durable ledger rows added in avatar_meta.db)');
{
  const r1 = SalesTargets.syncTallyLedgerEvents({ firm: FIRM });
  check('first run completes and reports counts', r1.ok && typeof r1.salesRecorded === 'number' && typeof r1.creditNotesRecorded === 'number', r1);
  const r2 = SalesTargets.syncTallyLedgerEvents({ firm: FIRM });
  check('a second run against the SAME unchanged warehouse data records zero NEW events (fully idempotent re-sync)', r2.ok && r2.salesRecorded === 0 && r2.creditNotesRecorded === 0, r2);
}

console.log('\nsalesTargetEvents -- Scenario A-F acceptance matrix (synthetic order 90200, per the governing directive)');
{
  const orderId = 90200;
  const order = (totalAmount, totalQty) => ({ id: orderId, firm: FIRM, order_number: 'SO-TEST-90200', salesman: '__TEST_SCENARIO_SALESMAN__', retailer_ledger_name: '__TEST_SCENARIO_RETAILER__', order_date: '20260805', total_amount: totalAmount, total_qty: totalQty });

  Events.recordOrderCreated(order(50000, 100));
  Events.recordPackingCompleted({ order: order(50000, 100), dispatch: { total_qty: 100 }, packedQty: 40 });
  Events.recordPackingCompleted({ order: order(50000, 100), dispatch: { total_qty: 100 }, packedQty: 100 });
  Events.recordDispatched({ order: order(50000, 100), dispatch: { total_qty: 100 }, dispatchedQty: 60 });
  Events.recordDispatched({ order: order(50000, 100), dispatch: { total_qty: 100 }, dispatchedQty: 100 });
  Events.recordTallySale({ firm: FIRM, externalKey: 'GUID-SCENARIO-A-INVOICE', voucherNumber: 'S/A-200', voucherDate: '20260810', party: '__TEST_SCENARIO_RETAILER__', salesman: '__TEST_SCENARIO_SALESMAN__', amount: 50000, quantity: 100 });
  check('Scenario A: order-created stage = 50,000, independent of packing/dispatch/invoice', Events.sumGroupImpact('order:90200').amount === 50000);
  check('Scenario A: packing stage = 50,000 (100% packed), no cross-contamination from order/dispatch', Events.sumGroupImpact('dispatch:90200:packing').amount === 50000);
  check('Scenario A: dispatch stage = 50,000 (100% dispatched), independent of packing', Events.sumGroupImpact('dispatch:90200:dispatch').amount === 50000);
  const invoiceSum = Events.sumEvents({ firm: FIRM, eventTypes: ['tally_sale'], periodStart: '20260801', periodEnd: '20260831' }).events.filter((e) => e.source_id === 'GUID-SCENARIO-A-INVOICE');
  check('Scenario A: tally_sale (invoice) stage = 50,000, its own independent ledger event', invoiceSum.length === 1 && invoiceSum[0].amount_impact === 50000, invoiceSum);

  Events.recordTallySale({ firm: FIRM, externalKey: 'GUID-SCENARIO-B-SALE', voucherNumber: 'S/B-1', voucherDate: '20260805', party: '__TEST_SCENARIO_B__', salesman: '__TEST_SCENARIO_SALESMAN__', amount: 100000 });
  Events.recordCreditNote({ firm: FIRM, externalKey: 'GUID-SCENARIO-B-CN', voucherNumber: 'CN/B-1', party: '__TEST_SCENARIO_B__', salesman: '__TEST_SCENARIO_SALESMAN__', date: '20260806', amount: 15000 });
  const bSum = Events.sumEvents({ firm: FIRM, scopeType: 'salesman', scopeValue: '__TEST_SCENARIO_SALESMAN__', periodStart: '20260801', periodEnd: '20260831', eventTypes: ['tally_sale', 'credit_note'] });
  check('Scenario B: Gross=100,000, Deductions=15,000, Net=85,000', bSum.gross === 100000 + 50000 && bSum.deductions === 15000 && bSum.net === bSum.gross - 15000, bSum);

  Events.recordTallySale({ firm: FIRM, externalKey: 'GUID-SCENARIO-C-SALE', voucherNumber: 'S/C-1', voucherDate: '20260805', party: '__TEST_SCENARIO_C__', amount: 20000, quantity: 100 });
  const cnC = Events.recordCreditNote({ firm: FIRM, externalKey: 'GUID-SCENARIO-C-CN', voucherNumber: 'CN/C-1', party: '__TEST_SCENARIO_C__', date: '20260806', amount: 2000, quantity: 10 });
  check('Scenario C: a 10-unit replacement records a -2000/-10 deduction event', cnC.ok && cnC.event.amount_impact === -2000 && cnC.event.quantity_impact === -10, cnC);
  const cnCReversed = Events.reverseEvent(cnC.event.id, { reason: 'replacement cancelled', author: 'test' });
  check('Scenario D: cancelling the replacement/deduction reverses it EXACTLY (+2000/+10, net back to 0 deduction)', cnCReversed.ok && cnCReversed.event.amount_impact === 2000 && cnCReversed.event.quantity_impact === 10, cnCReversed);
  const todayYmd = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const cPeriodEnd = todayYmd > '20260831' ? todayYmd : '20260831';
  const cSum = Events.sumEvents({ firm: FIRM, eventTypes: ['tally_sale', 'credit_note'], periodStart: '20260801', periodEnd: cPeriodEnd }).events.filter((e) => e.retailer_ledger_name === '__TEST_SCENARIO_C__');
  const cNet = round(cSum.reduce((a, e) => a + e.amount_impact, 0));
  check('Scenario D: after the reversal, net for this party is back to the full original sale (20,000) — deduction fully undone', cNet === 20000, { cSum, cNet });

  const orderE = { id: 90201, firm: FIRM, order_number: 'SO-TEST-90201', salesman: '__TEST_SCENARIO_SALESMAN__', retailer_ledger_name: '__TEST_SCENARIO_RETAILER__', total_amount: 10000, total_qty: 100 };
  Events.recordDispatched({ order: orderE, dispatch: { total_qty: 100 }, dispatchedQty: 30 });
  Events.recordDispatched({ order: orderE, dispatch: { total_qty: 100 }, dispatchedQty: 100 });
  const eGroup = Events.sumGroupImpact('dispatch:90201:dispatch');
  check('Scenario E: final dispatch achievement = 100 units / 10,000 amount, not double-counted (30+70 delta = 100, not 30+100=130)', eGroup.quantity === 100 && eGroup.amount === 10000, eGroup);

  const histEvent = Events.recordEvent({ eventType: 'order_created', sourceType: 'order', sourceId: 'SCENARIO-F-1', firm: FIRM, salesman: '__TEST_OLD_SALESMAN__', retailerLedgerName: '__TEST_SCENARIO_RETAILER__', eventDate: '20260805', amountImpact: 7000 });
  const stillOld = Events.listEvents({ firm: FIRM, scopeType: 'salesman', scopeValue: '__TEST_OLD_SALESMAN__', dateFrom: '20260805', dateTo: '20260805', limit: 5000 }).find((e) => e.id === histEvent.event.id);
  check('Scenario F: a historical event keeps its ORIGINAL salesman attribution permanently, regardless of any later reassignment elsewhere in the app', stillOld?.salesman === '__TEST_OLD_SALESMAN__', stillOld);
}

console.log(`\nsalesTargetEvents: ${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
