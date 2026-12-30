import { assertTestEnvironment } from './testEnvironmentGuard.mjs';
assertTestEnvironment();
import * as Retailer from './retailer360.mjs';
import * as RetailerStore from './retailerStore.mjs';
import * as Prestige from './retailer-prestige/prestigeEngine.mjs';
import * as Bulk from './bulkFormulaEditor.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
}
const SCORE_FIELDS = ['risk_score_override', 'opportunity_score_override', 'credit_limit', 'prestige_score_override', 'note'];
function snapshotRow(before) {
  const row = before || {};
  return Object.fromEntries(SCORE_FIELDS.map((f) => [f, row[f] ?? null]));
}
function restoreExact(firm, ledgerName, snapshot, author) {
  RetailerStore.upsertScoreOverride(firm, ledgerName, snapshot, author);
}

const list = Retailer.listRetailers({ firm: '__combined__', sort: 'totalSales', limit: 5 });
const sample = (list.rows || []).slice(0, 3);
check('found at least 3 real retailers to test against', sample.length >= 3, sample.length);
if (sample.length < 3) { console.log(`\nbulkFormulaEditor: ${pass} passed, ${fails.length} failed`); process.exit(fails.length ? 1 : 0); }

for (const firm of new Set(sample.map((r) => r.firm))) Prestige.recalculateAll({ firm, author: 'test' });
const items = sample.map((r) => ({ firm: r.firm, ledgerName: r.ledgerName }));
const originalSnapshots = items.map(({ firm, ledgerName }) => snapshotRow(RetailerStore.getScoreOverride(firm, ledgerName)));
const originalPrestigeScores = items.map(({ firm, ledgerName }) => Prestige.listAssignments(firm).find((a) => a.retailer_ledger_name === ledgerName)?.score ?? null);

let batchId = null;
let prestigeBatchId = null;

try {
  console.log('\nbulkFormulaEditor: preview does not write anything');
  const beforePreview = items.map(({ firm, ledgerName }) => RetailerStore.getScoreOverride(firm, ledgerName));
  const preview = Bulk.previewBulkAdjustment({ items, field: 'risk', operation: 'set', amount: 77 });
  check('preview ok', preview.ok, preview);
  check('preview has one row per item', preview.preview?.length === items.length, preview.preview?.length);
  check('preview computes next=77 for a "set" op', preview.preview.every((p) => p.next === 77), preview.preview);
  const afterPreview = items.map(({ firm, ledgerName }) => RetailerStore.getScoreOverride(firm, ledgerName));
  check('preview truly wrote nothing', JSON.stringify(beforePreview) === JSON.stringify(afterPreview), { beforePreview, afterPreview });

  console.log('\nbulkFormulaEditor: relative adjustment computes from CURRENT effective score, not a client-guessed one');
  const opp = Retailer.listRetailers({ firm: items[0].firm, limit: 100000 }).rows.find((r) => r.ledgerName === items[0].ledgerName);
  const currentOpp = opp.opportunityScore;
  const previewInc = Bulk.previewBulkAdjustment({ items: [items[0]], field: 'opportunity', operation: 'increase_amount', amount: 5 });
  check('increase_amount preview = current + 5', previewInc.preview[0].next === Math.round((currentOpp + 5) * 100) / 100, { got: previewInc.preview[0], currentOpp });

  console.log('\nbulkFormulaEditor: apply is atomic and REAL (writes an override per item + a batch record)');
  const applyRes = Bulk.applyBulkAdjustment({ items, field: 'risk', operation: 'set', amount: 42, author: 'test', note: 'bulk-formula-editor test' });
  check('apply ok', applyRes.ok, applyRes);
  check('apply touched all 3 items', applyRes.count === 3, applyRes);
  batchId = applyRes.batchId;
  check('batchId issued', !!batchId, applyRes);
  for (const { firm, ledgerName } of items) {
    const ov = RetailerStore.getScoreOverride(firm, ledgerName);
    check(`override actually set for ${ledgerName}`, ov?.risk_score_override === 42, ov);
  }

  console.log('\nbulkFormulaEditor: batch is listed and inspectable');
  const batches = Bulk.listBatches(10);
  const found = batches.find((b) => b.batchId === batchId);
  check('batch appears in listBatches', !!found, batches.map((b) => b.batchId));
  check('batch itemCount matches', found?.itemCount === 3, found);

  console.log('\nbulkFormulaEditor: rollback restores the EXACT previous risk value recorded at apply time (whatever it genuinely was, including null)');
  const rollbackRes = Bulk.rollbackBatch(batchId, 'test');
  check('rollback ok', rollbackRes.ok && rollbackRes.count === 3, rollbackRes);
  items.forEach(({ firm, ledgerName }, i) => {
    const ov = RetailerStore.getScoreOverride(firm, ledgerName);
    const expected = originalSnapshots[i].risk_score_override;
    check(`risk override restored to its real original value for ${ledgerName}`, (ov?.risk_score_override ?? null) === expected, { got: ov?.risk_score_override, expected });
  });
  check('rollback is idempotent -- rolling back again is a clean no-op, not an error', Bulk.rollbackBatch(batchId, 'test').ok === false);
  batchId = null; 

  console.log('\nbulkFormulaEditor: prestige field also recalculates the assignment (effective score), like the single-retailer path');
  const prestigeBefore = Prestige.listAssignments(items[0].firm).find((a) => a.retailer_ledger_name === items[0].ledgerName);
  const computedScore = prestigeBefore?.score;
  check('found an existing prestige assignment to test against', !!prestigeBefore, prestigeBefore);
  const targetScore = Math.round(computedScore) === 88 ? 15 : 88;
  const prestigeApply = Bulk.applyBulkAdjustment({ items: [items[0]], field: 'prestige', operation: 'set', amount: targetScore, author: 'test' });
  check('prestige apply ok', prestigeApply.ok, prestigeApply);
  prestigeBatchId = prestigeApply.batchId;
  const prestigeAfter = Prestige.listAssignments(items[0].firm).find((a) => a.retailer_ledger_name === items[0].ledgerName);
  check('assignment.score (effective) reflects the bulk override immediately, no separate step needed', prestigeAfter?.score === targetScore, { got: prestigeAfter?.score, targetScore });

  console.log('\nbulkFormulaEditor: rolling back a prestige batch also recalculates the assignment back');
  const prestigeRollback = Bulk.rollbackBatch(prestigeBatchId, 'test');
  check('prestige rollback ok', prestigeRollback.ok, prestigeRollback);
  const prestigeRestored = Prestige.listAssignments(items[0].firm).find((a) => a.retailer_ledger_name === items[0].ledgerName);
  check('assignment.score restored to its real original value after rollback', prestigeRestored?.score === originalPrestigeScores[0], { got: prestigeRestored?.score, expected: originalPrestigeScores[0] });
  prestigeBatchId = null;

  console.log('\nbulkFormulaEditor: validation rejects bad input instead of silently doing nothing wrong');
  check('unknown field rejected', Bulk.previewBulkAdjustment({ items, field: 'nonsense', operation: 'set', amount: 1 }).ok === false);
  check('unknown operation rejected', Bulk.previewBulkAdjustment({ items, field: 'risk', operation: 'nonsense', amount: 1 }).ok === false);
  check('missing amount rejected for non-clear op', Bulk.previewBulkAdjustment({ items, field: 'risk', operation: 'set' }).ok === false);
  check('empty item list rejected', Bulk.applyBulkAdjustment({ items: [], field: 'risk', operation: 'set', amount: 1 }).ok === false);
  check('clear needs no amount', Bulk.previewBulkAdjustment({ items, field: 'risk', operation: 'clear' }).ok === true);
} catch (e) {
  fails.push('unexpected throw'); console.log('  FAIL unexpected throw', e);
} finally {
  if (batchId) Bulk.rollbackBatch(batchId, 'cleanup');
  if (prestigeBatchId) Bulk.rollbackBatch(prestigeBatchId, 'cleanup');
  items.forEach(({ firm, ledgerName }, i) => {
    restoreExact(firm, ledgerName, originalSnapshots[i], 'cleanup-restore');
    Prestige.recalculateOne({ firm, retailerLedgerName: ledgerName, author: 'cleanup' });
  });
  const finalRows = items.map(({ firm, ledgerName }) => RetailerStore.getScoreOverride(firm, ledgerName));
  items.forEach(({ ledgerName }, i) => {
    const got = snapshotRow(finalRows[i]);
    check(`cleanup: ${ledgerName}'s override row is byte-for-byte back to its original state`, JSON.stringify(got) === JSON.stringify(originalSnapshots[i]), { got, expected: originalSnapshots[i] });
  });
}

console.log(`\nbulkFormulaEditor: ${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
