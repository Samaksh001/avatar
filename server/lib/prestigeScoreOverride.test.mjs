import * as Retailer from './retailer360.mjs';
import * as RetailerStore from './retailerStore.mjs';
import * as Prestige from './retailer-prestige/prestigeEngine.mjs';
import './warehouse.mjs';
import './metaDb.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
}

const list = Retailer.listRetailers({ firm: '__combined__', sort: 'totalSales', limit: 5 });
const sample = list.rows?.[0];
check('found a real retailer to test against', !!sample, sample);
if (!sample) { console.log(`\nprestigeScoreOverride: ${pass} passed, ${fails.length} failed`); process.exit(fails.length ? 1 : 0); }

const firm = sample.firm;
const ledgerName = sample.ledgerName;
let overrideApplied = false;

try {
  console.log('\nprestigeScoreOverride: baseline (no override)');
  const before = Prestige.recalculateOne({ firm, retailerLedgerName: ledgerName, author: 'test' });
  check('recalculateOne ok', before.ok, before);
  const detailBefore = Prestige.getRetailerPrestige({ firm, retailerLedgerName: ledgerName, ruleScope: firm });
  check('no override -> scoreOverride.prestige_score_override is null', detailBefore.scoreOverride?.prestige_score_override == null, detailBefore.scoreOverride);
  check('no override -> assignment.score equals snapshot.total_score', detailBefore.assignment.score === detailBefore.snapshot.total_score, { score: detailBefore.assignment.score, totalScore: detailBefore.snapshot.total_score });
  check('no override -> explanation.score also agrees (no header/tab mismatch)', detailBefore.explanation?.score === detailBefore.assignment.score, detailBefore.explanation?.score);
  check('no override -> explanation.scoreManual is false', detailBefore.explanation?.scoreManual === false, detailBefore.explanation?.scoreManual);
  const computedScore = detailBefore.snapshot.total_score;

  console.log('\nprestigeScoreOverride: setting an override changes the effective score, not the computed one');
  const overrideScore = Math.max(0, Math.min(100, Math.round(computedScore) === 10 ? 90 : 10)); 
  const id = Retailer.encodeRetailerId(firm, ledgerName);
  const setRes = RetailerStore.upsertScoreOverride(firm, ledgerName, { prestige_score_override: overrideScore, note: 'automated test' }, 'test');
  check('override saved', setRes.ok, setRes);
  overrideApplied = true;

  const after = Prestige.recalculateOne({ firm, retailerLedgerName: ledgerName, author: 'test' });
  check('recalculate after override ok', after.ok, after);
  check('result.score reflects the override (effective score)', after.score === overrideScore, { score: after.score, overrideScore });
  check('result.scoreComputed still reflects the real formula output', after.scoreComputed === computedScore, { scoreComputed: after.scoreComputed, computedScore });
  check('result.scoreManual is true', after.scoreManual === true, after);

  const detailAfter = Prestige.getRetailerPrestige({ firm, retailerLedgerName: ledgerName, ruleScope: firm });
  check('assignment.score (effective) equals the override', detailAfter.assignment.score === overrideScore, detailAfter.assignment.score);
  check('snapshot.total_score (computed) is untouched by the override -- historical integrity', detailAfter.snapshot.total_score === computedScore, detailAfter.snapshot.total_score);
  check('scoreOverride row is visible on the detail read', detailAfter.scoreOverride?.prestige_score_override === overrideScore, detailAfter.scoreOverride);
  check('explanation.score (shown in the Prestige tab) matches assignment.score, not the stale computed value', detailAfter.explanation?.score === overrideScore, detailAfter.explanation?.score);
  check('explanation.scoreComputed still exposes the real formula output separately', detailAfter.explanation?.scoreComputed === computedScore, detailAfter.explanation?.scoreComputed);
  check('explanation.scoreManual is true', detailAfter.explanation?.scoreManual === true, detailAfter.explanation?.scoreManual);
  check('explanation summary narrates the override, not just the computed number', detailAfter.explanation?.summary.includes(String(overrideScore)) && detailAfter.explanation?.summary.includes('manually set'), detailAfter.explanation?.summary);

  console.log('\nprestigeScoreOverride: bulk override endpoint works for Prestige (shared framework)');
  const bulkRes = Retailer.bulkSetScoreOverride([id], { prestige_score_override: overrideScore + 1 }, 'test');
  check('bulk override ok', bulkRes.ok && bulkRes.count === 1, bulkRes);
  const afterBulk = RetailerStore.getScoreOverride(firm, ledgerName);
  check('bulk override actually changed the stored value', afterBulk.prestige_score_override === overrideScore + 1, afterBulk);

  console.log('\nprestigeScoreOverride: clearing restores the formula-computed score as effective');
  const clearRes = RetailerStore.clearScoreOverride(firm, ledgerName, ['prestige_score_override'], 'test');
  check('clear ok', clearRes.ok, clearRes);
  overrideApplied = false;
  const afterClear = Prestige.recalculateOne({ firm, retailerLedgerName: ledgerName, author: 'test' });
  check('after clearing, score reverts to the real computed value', afterClear.score === computedScore, { score: afterClear.score, computedScore });
  check('after clearing, scoreManual is false', afterClear.scoreManual === false, afterClear);
} catch (e) {
  fails.push('unexpected throw'); console.log('  FAIL unexpected throw', e);
} finally {
  RetailerStore.clearScoreOverride(firm, ledgerName, ['prestige_score_override'], 'test');
  Prestige.recalculateOne({ firm, retailerLedgerName: ledgerName, author: 'cleanup' });
  const restored = RetailerStore.getScoreOverride(firm, ledgerName);
  check('cleanup: override cleared from the real retailer', !restored || restored.prestige_score_override == null, restored);
}

console.log(`\nprestigeScoreOverride: ${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
