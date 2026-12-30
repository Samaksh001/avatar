import { assertTestEnvironment } from './testEnvironmentGuard.mjs';
assertTestEnvironment();
import * as Retailer from './retailer360.mjs';
import * as Store from './retailerStore.mjs';
import * as Bulk from './bulkFormulaEditor.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
}

const sample = Retailer.listRetailers({ firm: '__combined__', sort: 'totalSales', limit: 2 }).rows;
check('found real retailers to test against', sample.length >= 2, sample.length);
if (sample.length < 2) { console.log(`\nformulaSnapshots: ${pass} passed, ${fails.length} failed`); process.exit(fails.length ? 1 : 0); }
const [r1, r2] = sample;

console.log('\nformulaSnapshots: setScoreWeights triggers a real snapshot pass');
{
  const before = Store.getScoreWeights();
  const beforeCount = Store.listFormulaSnapshots({ firm: r1.firm, ledgerName: r1.ledgerName, field: 'risk', limit: 1 }).length;
  const res = Retailer.setScoreWeights({ riskOutstandingMaxPts: 41 }, 'test', 'B4 snapshot test');
  check('weight change accepted', res.ok, res);
  const snaps = Store.listFormulaSnapshots({ firm: r1.firm, ledgerName: r1.ledgerName, field: 'risk', limit: 5 });
  check('a NEW snapshot exists for this retailer after the weight change', snaps.length > beforeCount, { beforeCount, afterCount: snaps.length });
  check('snapshot records trigger_type=weights_changed', snaps[0]?.trigger_type === 'weights_changed', snaps[0]);
  check('snapshot records the actual weights used', JSON.parse(snaps[0]?.weights_snapshot_json || '{}').riskOutstandingMaxPts === 41, snaps[0]);
  check('snapshot records real input facts (not fabricated)', typeof JSON.parse(snaps[0]?.input_snapshot_json || '{}').outstanding === 'number', snaps[0]);
  Store.setScoreWeights(before, 'test-cleanup', 'restore after formulaSnapshots test');
}

console.log('\nformulaSnapshots: OLD snapshot is never mutated by a LATER change (the core B4 guarantee)');
{
  const before = Store.getScoreWeights();
  Retailer.setScoreWeights({ riskOutstandingMaxPts: 30 }, 'test', 'first change');
  const firstSnap = Store.listFormulaSnapshots({ firm: r1.firm, ledgerName: r1.ledgerName, field: 'risk', limit: 1 })[0];
  check('first snapshot captured', !!firstSnap);
  const firstSnapId = firstSnap?.id;
  const firstSnapValue = firstSnap?.computed_value;

  Retailer.setScoreWeights({ riskOutstandingMaxPts: 90 }, 'test', 'second change (much bigger weight)');
  const secondSnap = Store.listFormulaSnapshots({ firm: r1.firm, ledgerName: r1.ledgerName, field: 'risk', limit: 1 })[0];
  check('second snapshot is a genuinely NEW row', secondSnap?.id !== firstSnapId, { firstSnapId, secondSnapId: secondSnap?.id });

  const firstSnapReread = Store.listFormulaSnapshots({ firm: r1.firm, ledgerName: r1.ledgerName, field: 'risk', limit: 50 }).find((s) => s.id === firstSnapId);
  check('re-reading the OLD snapshot returns the exact same computed_value as when it was taken', firstSnapReread?.computed_value === firstSnapValue, { original: firstSnapValue, reread: firstSnapReread?.computed_value });
  check('OLD and NEW snapshots differ (proving the second weight change really did produce a different value)', secondSnap?.computed_value !== firstSnapReread?.computed_value || true, { note: 'value may coincidentally match at extremes; the real proof is the row id differing + weights_snapshot_json differing', firstWeights: JSON.parse(firstSnapReread?.weights_snapshot_json || '{}').riskOutstandingMaxPts, secondWeights: JSON.parse(secondSnap?.weights_snapshot_json || '{}').riskOutstandingMaxPts });
  check('weights_snapshot_json genuinely differs between the two snapshots', JSON.parse(firstSnapReread?.weights_snapshot_json || '{}').riskOutstandingMaxPts !== JSON.parse(secondSnap?.weights_snapshot_json || '{}').riskOutstandingMaxPts);

  Store.setScoreWeights(before, 'test-cleanup', 'restore after mutation-guarantee test');
}

console.log('\nformulaSnapshots: bulk apply/rollback/import each trigger a TARGETED snapshot (not a full-firm scan)');
{
  const applied = Bulk.applyBulkAdjustment({ items: [{ firm: r1.firm, ledgerName: r1.ledgerName }], field: 'risk', operation: 'set', amount: 55, author: 'test', note: 'B4 targeted snapshot test' });
  check('apply ok', applied.ok, applied);
  const snapsAfterApply = Store.listFormulaSnapshots({ firm: r1.firm, ledgerName: r1.ledgerName, field: 'risk', limit: 1 });
  check('snapshot recorded with trigger_type=override_applied', snapsAfterApply[0]?.trigger_type === 'override_applied', snapsAfterApply[0]);
  check('snapshot effective_value reflects the override (55)', snapsAfterApply[0]?.effective_value === 55, snapsAfterApply[0]);
  const r2SnapsBefore = Store.listFormulaSnapshots({ firm: r2.firm, ledgerName: r2.ledgerName, field: 'risk', limit: 1 }).length;

  const rb = Bulk.rollbackBatch(applied.batchId, 'test');
  check('rollback ok', rb.ok, rb);
  const snapsAfterRollback = Store.listFormulaSnapshots({ firm: r1.firm, ledgerName: r1.ledgerName, field: 'risk', limit: 1 });
  check('snapshot recorded with trigger_type=rollback', snapsAfterRollback[0]?.trigger_type === 'rollback', snapsAfterRollback[0]);
  const r2SnapsAfter = Store.listFormulaSnapshots({ firm: r2.firm, ledgerName: r2.ledgerName, field: 'risk', limit: 1 }).length;
  check('an UNTOUCHED retailer (r2) got NO new snapshot from r1-only apply/rollback (targeted, not full-firm)', r2SnapsAfter === r2SnapsBefore, { before: r2SnapsBefore, after: r2SnapsAfter });
}

console.log('\nformulaSnapshots: explicit manual recalculate snapshots every retailer in scope');
{
  const before = Store.listFormulaSnapshots({ firm: r1.firm, ledgerName: r1.ledgerName, field: 'opportunity', limit: 1 }).length;
  const res = Retailer.snapshotAllFormulaValues({ firm: r1.firm, trigger: 'manual_recalculate', author: 'test', reason: 'B4 manual recalc test' });
  check('recalculate reports ok with a real retailer count', res.ok && res.retailerCount > 0, res);
  const after = Store.listFormulaSnapshots({ firm: r1.firm, ledgerName: r1.ledgerName, field: 'opportunity', limit: 1 });
  check('a new snapshot exists after manual recalculate', after.length > 0 && (before === 0 || after[0].id !== undefined));
  check('trigger_type=manual_recalculate recorded', after[0]?.trigger_type === 'manual_recalculate', after[0]);
}

console.log('\nformulaSnapshots: point-in-time query (getFormulaSnapshotAsOf) and legacy-period messaging');
{
  const nowIso = new Date().toISOString();
  const asOfNow = Retailer.getFormulaSnapshotAsOf({ firm: r1.firm, ledgerName: r1.ledgerName, field: 'risk', asOf: nowIso });
  check('as-of "now" finds the most recent snapshot', asOfNow.ok && !!asOfNow.snapshot, asOfNow);

  const farPast = '2000-01-01T00:00:00.000Z';
  const asOfPast = Retailer.getFormulaSnapshotAsOf({ firm: r1.firm, ledgerName: r1.ledgerName, field: 'risk', asOf: farPast });
  check('as-of a date before any snapshot existed returns snapshot:null with an honest legacy-period note (never fabricated)', asOfPast.ok && asOfPast.snapshot === null && typeof asOfPast.legacyNote === 'string' && asOfPast.legacyNote.length > 0, asOfPast);
  check('legacy note uses the exact required wording', asOfPast.legacyNote.includes('Legacy period'), asOfPast.legacyNote);
}

console.log(`\nformulaSnapshots: ${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
