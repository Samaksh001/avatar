import { assertTestEnvironment } from './testEnvironmentGuard.mjs';
assertTestEnvironment();
import * as FV from './formulaValidation.mjs';
import * as Store from './retailerStore.mjs';
import * as Retailer from './retailer360.mjs';
import * as Bulk from './bulkFormulaEditor.mjs';
import * as Prestige from './retailer-prestige/prestigeEngine.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
}

console.log('\nformulaValidation: validateScoreWeights');
{
  check('valid weights pass', FV.validateScoreWeights({ riskOutstandingMaxPts: 40 }).ok);
  check('negative weight rejected', !FV.validateScoreWeights({ riskOutstandingMaxPts: -1 }).ok);
  check('non-numeric weight rejected', !FV.validateScoreWeights({ riskOutstandingMaxPts: 'abc' }).ok);
  check('over-max weight rejected', !FV.validateScoreWeights({ creditLimitSalesPct: 500 }).ok);
  check('unknown key rejected', !FV.validateScoreWeights({ notARealField: 5 }).ok);
  check('empty patch is valid (no-op)', FV.validateScoreWeights({}).ok);
  check('collection floor over 100 rejected', !FV.validateScoreWeights({ creditLimitCollectionFloorPct: 101 }).ok);
  check('collection floor of 0 is allowed (a hard line, but a legitimate one)', FV.validateScoreWeights({ creditLimitCollectionFloorPct: 0 }).ok);
  check('retired weight field is accepted, not rejected as unknown', FV.validateScoreWeights({ creditLimitRiskDiscountPerPt: 6 }).ok);
  check('a retired field is not demanded of new payloads', !FV.REQUIRED_WEIGHT_FIELDS.includes('creditLimitRiskDiscountPerPt'));
}

console.log('\nformulaValidation: validateTierDefinitions');
{
  const good = [
    { tier_key: 'bronze', tier_order: 1, min_score: 0, max_score: 39 },
    { tier_key: 'silver', tier_order: 2, min_score: 40, max_score: 69 },
    { tier_key: 'gold', tier_order: 3, min_score: 70, max_score: 100 },
  ];
  check('non-overlapping, contiguous ladder is valid', FV.validateTierDefinitions(good).ok);

  const gatedOverlap = [
    { tier_key: 'silver', tier_order: 1, min_score: 30, max_score: 100, gates: { minScore: 30 } },
    { tier_key: 'gold', tier_order: 2, min_score: 50, max_score: 100, gates: { minScore: 50 } },
  ];
  const gatedOverlapRes = FV.validateTierDefinitions(gatedOverlap);
  check('overlapping tiers differentiated by gates are VALID (matches the real seeded ladder shape)', gatedOverlapRes.ok, gatedOverlapRes);

  const unreachable = [
    { tier_key: 'bronze', tier_order: 1, min_score: 0, max_score: 100, gates: {} },
    { tier_key: 'silver', tier_order: 2, min_score: 0, max_score: 100, gates: {} },
  ];
  const unreachableRes = FV.validateTierDefinitions(unreachable);
  check('a tier fully shadowed by a higher, ungated tier is rejected as unreachable', !unreachableRes.ok, unreachableRes);

  const gap = [
    { tier_key: 'bronze', tier_order: 1, min_score: 0, max_score: 30 },
    { tier_key: 'gold', tier_order: 2, min_score: 70, max_score: 100 },
  ];
  const gapRes = FV.validateTierDefinitions(gap);
  check('a gap between tiers is a WARNING, not a hard rejection', gapRes.ok && gapRes.warnings.length > 0, gapRes);

  const dupeKey = [
    { tier_key: 'gold', tier_order: 1, min_score: 0, max_score: 50 },
    { tier_key: 'gold', tier_order: 2, min_score: 51, max_score: 100 },
  ];
  check('duplicate tier_key rejected', !FV.validateTierDefinitions(dupeKey).ok);

  const inverted = [{ tier_key: 'bronze', tier_order: 1, min_score: 80, max_score: 20 }];
  check('min > max rejected (unreachable tier)', !FV.validateTierDefinitions(inverted).ok);

  const outOfBounds = [{ tier_key: 'bronze', tier_order: 1, min_score: -10, max_score: 200 }];
  check('range outside 0-100 rejected', !FV.validateTierDefinitions(outOfBounds).ok);

  check('empty ladder rejected', !FV.validateTierDefinitions([]).ok);
}

console.log('\nformulaValidation: validateOverrideValue');
{
  check('blank clears (always valid)', FV.validateOverrideValue('risk', '').ok);
  check('valid risk score passes', FV.validateOverrideValue('risk', 50).ok);
  check('risk score over 100 rejected', !FV.validateOverrideValue('risk', 150).ok);
  check('non-numeric rejected', !FV.validateOverrideValue('risk', 'not-a-number').ok);
  check('credit limit has no max (large value ok)', FV.validateOverrideValue('credit', 999999).ok);
  check('unknown field rejected', !FV.validateOverrideValue('not_a_field', 5).ok);
}

console.log('\nformulaValidation: safeDivide / isSafeNumber');
{
  check('safeDivide handles division by zero', FV.safeDivide(10, 0, -1) === -1);
  check('safeDivide computes normally', FV.safeDivide(10, 2) === 5);
  check('isSafeNumber rejects NaN', !FV.isSafeNumber(NaN));
  check('isSafeNumber rejects Infinity', !FV.isSafeNumber(Infinity));
  check('isSafeNumber accepts a real number', FV.isSafeNumber(42));
}

console.log('\nformulaValidation: setScoreWeights rejects invalid input instead of silently dropping it (isolated clone)');
{
  const before = Store.getScoreWeights();
  const rejected = Store.setScoreWeights({ riskOutstandingMaxPts: -5 }, 'test', 'bad');
  check('negative weight rejected by setScoreWeights', rejected.ok === false, rejected);
  const afterRejected = Store.getScoreWeights();
  check('rejected write did not change anything', JSON.stringify(before) === JSON.stringify(afterRejected));

  const unknownKeyRejected = Store.setScoreWeights({ bogusField: 5 }, 'test', 'bad');
  check('unknown field rejected by setScoreWeights', unknownKeyRejected.ok === false, unknownKeyRejected);

  const accepted = Store.setScoreWeights({ riskOutstandingMaxPts: 42 }, 'test', 'valid change');
  check('valid weight change accepted', accepted.ok === true && accepted.weights.riskOutstandingMaxPts === 42, accepted);

  Store.setScoreWeights(before, 'test-cleanup', 'restore after formulaValidation test');
  const restored = Store.getScoreWeights();
  check('restored to exact prior state', JSON.stringify(restored) === JSON.stringify(before));
}

console.log('\nformulaValidation: upsertTierDefinition rejects a tier that would shadow every existing tier (isolated clone)');
{
  const firm = '__combined__';
  const before = Prestige.getTierDirectory(firm);
  const existing = before[0];
  check('found at least one existing tier to test against', !!existing, before.length);
  if (existing) {
    const overlapAttempt = Prestige.upsertTierDefinition({
      firm, tierKey: '__test_overlap_tier__', name: 'Test Overlap Tier', tierOrder: 999,
      minScore: existing.min_score, maxScore: existing.max_score,
    });
    check('tier that would shadow the real ladder is rejected as unreachable', overlapAttempt.ok === false && /can never be reached/.test(overlapAttempt.error || ''), overlapAttempt);
    const after = Prestige.getTierDirectory(firm);
    check('rejected tier was not actually created', after.length === before.length, { beforeCount: before.length, afterCount: after.length });
  }
}

console.log('\nformulaValidation (B4): listFormulaHistory maps the short field key to the real DB column');
{
  const sample = Retailer.listRetailers({ firm: '__combined__', sort: 'totalSales', limit: 1 }).rows[0];
  check('found a real retailer to generate history against', !!sample);
  if (sample) {
    const applied = Bulk.applyDirectValues({ field: 'risk', items: [{ firm: sample.firm, ledgerName: sample.ledgerName, value: 33 }], author: 'test' });
    check('setup: applied a real risk override', applied.ok, applied);
    const historyByShortKey = Retailer.listFormulaHistory({ firm: sample.firm, ledgerName: sample.ledgerName, field: 'risk', limit: 5 });
    check('history found using the short field key "risk"', historyByShortKey.rows.some((r) => r.batch_id === applied.batchId), historyByShortKey);
    check('returned rows actually store the long column name', historyByShortKey.rows.every((r) => r.field === 'risk_score_override'), historyByShortKey.rows[0]);
    Bulk.rollbackBatch(applied.batchId, 'test-cleanup');
  }
}

console.log(`\nformulaValidation: ${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
