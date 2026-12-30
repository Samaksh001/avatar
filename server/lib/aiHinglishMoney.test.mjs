import { intentIdsMatching, extractPeriod } from './aiCommandCentreCore.mjs';

let pass = 0; const fails = [];
function check(name, cond) { if (cond) { pass += 1; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name); } }
const first = (q) => intentIdsMatching(q).filter((id) => !['retailer_lookup', 'retailer_disambiguate', 'product_lookup'].includes(id))[0] || null;

console.log('\nWho paid us the most');
check('"Is mahine kisne sabse zyada payment diya? Top 5 batao"', first('Is mahine kisne sabse zyada payment diya? Top 5 batao') === 'top_payers');
check('"sabse zyada payment kisne diya"', first('sabse zyada payment kisne diya') === 'top_payers');
check('"who paid the most this month"', first('who paid the most this month') === 'top_payers');
check('"top 5 payers"', first('top 5 payers') === 'top_payers');
check('"is mahine" is this month', !!extractPeriod('Is mahine kisne sabse zyada payment diya? Top 5 batao'));

console.log('\nWho owes us the most');
check('"kiska sabse zyada baaki hai"', first('kiska sabse zyada baaki hai') === 'top_outstanding');
check('"sabse zyada udhaar kis par hai"', first('sabse zyada udhaar kis par hai') === 'top_outstanding');
check('"who owes the most" (unchanged)', first('who owes the most') === 'top_outstanding');

console.log('\nWho bought the most');
check('"kisne sabse zyada kharida is mahine"', first('kisne sabse zyada kharida is mahine') === 'top_retailers_firm');
check('"sabse zyada maal kisne liya"', first('sabse zyada maal kisne liya') === 'top_retailers_firm');
check('"top 10 customers" (unchanged)', first('top 10 customers') === 'top_retailers_firm');

console.log('\nOther questions keep their old answers');
check('"How much did we collect this month?" is still the collection total', first('How much did we collect this month?') === 'collection_summary');
check('"payment received this month" is still the collection total', first('payment received this month') === 'collection_summary');

console.log(`\naiHinglishMoney: ${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
