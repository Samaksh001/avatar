import { assertTestEnvironment } from './testEnvironmentGuard.mjs';
assertTestEnvironment();
import { listCompanies } from './warehouse.mjs';
import { resolveWarehouses } from './warehouseRuntime.mjs';
import * as SalesTargets from './salesTargets.mjs';
import { openMetaDb } from './metaDbRuntime.mjs';
import * as Events from './salesTargetEvents.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail).slice(0, 400)); }
}
const near = (a, b) => Math.abs(Number(a) - Number(b)) < 1;

let pick = null;
for (const c of listCompanies().companies || []) {
  const [wh] = resolveWarehouses(c.name);
  if (!wh) continue;
  const counts = new Map();
  for (const v of wh.vouchers) {
    if (v.cls !== 'SALES' || !v.externalKey) continue;
    const sm = wh.ledgers.get(v.partyNorm)?.salesmen;
    if (!sm) continue;
    const k = `${sm}\u001f${String(v.date).slice(0, 6)}`;
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (best && best[1] >= 3) { const [salesman, ym] = best[0].split('\u001f'); pick = { firm: c.name, salesman, ym, bills: best[1] }; break; }
}
check('found a real firm, salesman and month with Tally sales to test against', !!pick, pick);

if (pick) {
  const from = `${pick.ym}01`;
  const to = `${pick.ym}31`;
  const made = [];
  const idOf = {};
  const mk = (metric) => {
    if (idOf[metric]) return idOf[metric];
    const r = SalesTargets.createTarget({ firm: pick.firm, scopeType: 'salesman', scopeValue: pick.salesman, metric, periodStart: from, periodEnd: to, targetAmount: 100000, countStage: 'tally_sales', setBy: 'test' });
    if (r.ok) { made.push(r.target.id); idOf[metric] = r.target.id; }
    return r.target?.id;
  };
  try {
    Events.listEvents({ firm: pick.firm, limit: 1 });
    openMetaDb().prepare("DELETE FROM sales_target_events WHERE firm = ? AND event_type IN ('tally_sale','credit_note') AND event_date >= ? AND event_date <= ?").run(pick.firm, from, to);

    console.log('\nThe ledger record catches its own period up instead of showing ₹0');
    const totalId = mk('total_sales');
    const ledger = SalesTargets.getTargetLedgerDrilldown(totalId);
    check('ledger record is readable for a Total sales target', ledger.ok === true, ledger.error);
    check('ledger record is no longer empty for a month that has real bills', ledger.eventCount > 0, { eventCount: ledger.eventCount, caughtUp: ledger.caughtUp });
    check('the catch-up wrote this month\'s Tally sales', (ledger.caughtUp?.salesRecorded || 0) > 0, ledger.caughtUp);
    check('every event is inside the target\'s period', ledger.events.every((e) => e.event_date >= from && e.event_date <= to), ledger.events.map((e) => e.event_date).slice(0, 5));
    check('every event belongs to the target\'s salesman', ledger.events.every((e) => String(e.salesman || '').toLowerCase().trim() === pick.salesman.toLowerCase().trim()), [...new Set(ledger.events.map((e) => e.salesman))]);
    const again = SalesTargets.getTargetLedgerDrilldown(totalId);
    check('opening it again adds nothing (idempotent by Tally GUID)', again.eventCount === ledger.eventCount && (again.caughtUp?.salesRecorded || 0) === 0 && (again.caughtUp?.creditNotesRecorded || 0) === 0, again.caughtUp);
    const rec = SalesTargets.reconcileTargetLedger(totalId, { apply: false });
    check('the reconciliation preview sees the same ledger net', rec.ok && near(rec.ledgerNet, ledger.net), { rec: rec.ledgerNet, ledger: ledger.net });

    console.log('\nThe ledger record refuses metrics it cannot represent');
    for (const metric of ['avatar_sales', 'collection']) {
      const id = mk(metric);
      const r = SalesTargets.getTargetLedgerDrilldown(id);
      check(`${metric}: no whole-bill ledger numbers shown for this bar`, r.ok === false && r.unsupported === true, r);
    }

    console.log('\nThe bills listed add up to the bar that was clicked');
    const whs = resolveWarehouses(pick.firm);
    for (const metric of ['total_sales', 'avatar_sales', 'collection']) {
      const id = mk(metric);
      const target = { firm: pick.firm, scope_type: 'salesman', scope_value: pick.salesman, metric, period_start: from, period_end: to, count_stage: 'tally_sales' };
      const bar = SalesTargets.computeActual(whs, target);
      const d = SalesTargets.getTargetDrilldown(id);
      const sum = (d.bills || []).reduce((a, b) => a + b.amount, 0);
      const cities = (d.byCity || []).reduce((a, c) => a + c.amount, 0);
      check(`${metric}: bills (${Math.round(sum)}) add up to the bar (${Math.round(bar)})`, d.ok && near(sum, bar), { sum, bar });
      check(`${metric}: the city rows add up to the same total`, near(cities, sum), { cities, sum });
      if (metric === 'total_sales') {
        const L = SalesTargets.getTargetLedgerDrilldown(id);
        check(`total_sales: the ledger net (${Math.round(L.net)}) matches the bar, both before tax`, L.ok && near(L.net, bar), { net: L.net, bar });
      }
    }
  } finally {
    for (const id of made) SalesTargets.deleteTarget(id, { author: 'test-cleanup' });
  }
}

console.log(`\nsalesTargetDrilldown: ${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
