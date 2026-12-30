import * as Retailer from './retailer360.mjs';
import * as Store from './retailerStore.mjs';
import './warehouse.mjs';
import './metaDb.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
}

console.log('\ncreditLimitFormula: computed suggestion is present and internally consistent');
const list = Retailer.listRetailers({ firm: '__combined__', sort: 'totalSales', limit: 5 });
check('found real retailers to test against', (list.rows || []).length > 0, list);
const sample = list.rows[0];
let restoreNeeded = false;
try {
  const before = Retailer.getRetailer({ id: sample.id });
  check('getRetailer ok', before.ok, before);
  const r = before.retailer;
  check('no override set initially on this sample -> creditLimitManual is false', r.creditLimitManual === false, r);
  check('creditLimit equals creditLimitComputed when no override exists', r.creditLimit === r.creditLimitComputed, { creditLimit: r.creditLimit, computed: r.creditLimitComputed });
  if ((r.creditWindow !== undefined ? r.creditSales : r.totalSales) > 5000) {
    check('a big-enough buyer gets a positive suggested limit', r.creditLimitComputed > 0, r.creditLimitComputed);
    check('suggested limit has an explanatory factor', (r.creditLimitFactors || []).length > 0, r.creditLimitFactors);
    const weights = Store.getScoreWeights();
    check('collection is exposed on the retailer (number, or null when unmeasurable)',
      r.collectedInRange === null || typeof r.collectedInRange === 'number', r.collectedInRange);
    check('the limit has its own fixed 12-month basis', r.creditWindow && typeof r.creditSales === 'number', { creditWindow: r.creditWindow, creditSales: r.creditSales });
    const basisSales = r.creditWindow !== undefined ? r.creditSales : r.totalSales;
    const basisCollected = r.creditWindow !== undefined ? r.creditCollected : r.collectedInRange;
    const months = weights.creditLimitMonths ?? 4;
    const dayNo = (d) => Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8)) / 86400000;
    let span = 12;
    if (r.creditWindow && r.creditFirstSale) { const from = r.creditDataFrom && dayNo(r.creditFirstSale) - dayNo(r.creditDataFrom) < 31 ? r.creditDataFrom : r.creditFirstSale; span = Math.max(1, Math.min(12, Math.round(10 * (dayNo(r.creditWindow.to) - dayNo(from) + 1) / 30.44) / 10)); }
    const expected = Math.max(0, Math.round(((basisSales / span) * months) / 1000) * 1000);
    check('computed limit matches independently-recomputed formula', r.creditLimitComputed === expected, { got: r.creditLimitComputed, expected });
    check('no factor explains the limit by the risk score any more',
      !(r.creditLimitFactors || []).some((f) => /risk score/i.test(f)), r.creditLimitFactors);
    check('the limit is never above months x the whole 12 months of sales',
      r.creditLimitComputed <= Math.round((basisSales * months) / 1000) * 1000 + 1000, { limit: r.creditLimitComputed });
    check('the limit is explained as months of the average monthly sale', (r.creditLimitFactors || []).some((f) => /average monthly sale/.test(f)), r.creditLimitFactors);
  } else {
    check('too-small buyer gets no suggestion (null, not zero)', r.creditLimitComputed === null, r.creditLimitComputed);
  }

  console.log('\ncreditLimitFormula: manual override is distinguishable from the formula, and overCreditLimit reacts to it');
  restoreNeeded = true;
  const overrideLimit = 1; 
  const setRes = Retailer.setScoreOverride(sample.id, { credit_limit: overrideLimit }, 'test');
  check('override saved', setRes.ok, setRes);
  const after = Retailer.getRetailer({ id: sample.id });
  const ra = after.retailer;
  check('creditLimitManual is now true', ra.creditLimitManual === true, ra);
  check('creditLimit reflects the override, not the formula', ra.creditLimit === overrideLimit, ra.creditLimit);
  check('creditLimitComputed still shows the independent formula value (unchanged by the override)', ra.creditLimitComputed === r.creditLimitComputed, { before: r.creditLimitComputed, after: ra.creditLimitComputed });
  if (ra.outstanding > overrideLimit) {
    check('overCreditLimit fires once outstanding exceeds the (overridden) limit', ra.overCreditLimit === true, ra);
  } else {
    console.log('  SKIP sample retailer has zero/negative outstanding — overCreditLimit trigger not exercised');
  }
} catch (e) {
  fails.push('unexpected throw'); console.log('  FAIL unexpected throw', e);
} finally {
  if (restoreNeeded) {
    const clearRes = Retailer.clearScoreOverride(sample.id, ['credit_limit'], 'test');
    check('cleanup: override cleared', clearRes.ok, clearRes);
    const restored = Retailer.getRetailer({ id: sample.id });
    check('cleanup: creditLimitManual back to false after clearing', restored.retailer.creditLimitManual === false, restored.retailer);
  }
}

console.log(`\ncreditLimitFormula: ${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
