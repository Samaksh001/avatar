import { stockShortOf, lineChangeText } from './orderApprovalRules.mjs';
import { isOverCreditLimit } from './creditLimitRule.mjs';

let pass = 0; const fails = [];
const check = (name, cond, detail) => {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : `-> ${JSON.stringify(detail)}`); }
};

check('10084 owes 1,59,429 of a 2,19,000 limit: not over', isOverCreditLimit(159429, 219000) === false);
check('Dayal owes 22,160 of a 7,000 limit: over', isOverCreditLimit(22160, 7000) === true);
check('no limit: never over by limit', isOverCreditLimit(500000, null) === false && isOverCreditLimit(500000, '') === false);
check('limit 0 with money owed: over', isOverCreditLimit(1, 0) === true);
check('exactly at the limit: not over', isOverCreditLimit(7000, 7000) === false);

check('cut with plenty in stock: 0 short', stockShortOf(6, 3, 442) === 0);
check('cut with 4 in stock: 2 short', stockShortOf(6, 3, 4) === 2);
check('cut with none in stock: whole cut short', stockShortOf(6, 3, 0) === 3);
check('negative stock counts as none', stockShortOf(6, 0, -5) === 6);
check('stock unknown: cut read as short (as before)', stockShortOf(6, 3, null) === 3 && stockShortOf(6, 3, undefined) === 3);
check('nothing cut: 0 short', stockShortOf(6, 6, 0) === 0);

const item = { display_product_name: '75018 Fan', stock_item_name: '75018 Fan', ordered_qty: 4, rate: 76.91, unit: 'PCS' };
const t1 = lineChangeText(item, { qty: 6, rate: 76.91 }, 307.64, 461.46);
check('qty change written with unit and order total', t1 === 'Line changed: 75018 Fan — qty 4 → 6 PCS. Order ₹307.64 → ₹461.46', t1);
const t2 = lineChangeText(item, { name: '75019 Fan', qty: 4, rate: 80 }, 307.64, 320);
check('product change named', t2.startsWith('Line changed: product 75018 Fan → 75019 Fan') && t2.includes('rate ₹76.91 → ₹80'), t2);
check('Indian grouping in totals', lineChangeText(item, { qty: 2000, rate: 76.91 }, 307.64, 153820).includes('₹1,53,820'));

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
