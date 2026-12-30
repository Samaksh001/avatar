import { analyzeRetailerSales, resolveRootGroup } from './whatsappAnalytics.mjs';

let pass = 0;
const fails = [];
const check = (name, condition) => {
  if (condition) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name); }
};

let sequence = 0;
const item = (overrides = {}) => ({
  externalKey: `row-${++sequence}`,
  voucherId: 1,
  voucherNo: 'S/1',
  cls: 'SALES',
  date: '20260601',
  party: '10001 Retailer A',
  name: '3W Light',
  rootStockGroup: 'Avatar',
  directStockGroup: 'Outdoor Lights',
  stockGroupPath: 'Avatar / Lighting / Outdoor Lights',
  qty: 10,
  mag: 1000,
  ...overrides,
});

const warehouses = [{
  latestVoucherDate: '20260630',
  items: [
    item({ externalKey: 'a', voucherId: 1, mag: 1000 }),
    item({ externalKey: 'b', voucherId: 2, name: 'Switch', rootStockGroup: 'Bajaj', stockGroupPath: 'Bajaj / Switches', directStockGroup: 'Switches', mag: 1400 }),
    item({ externalKey: 'c', voucherId: 3, cls: 'CREDIT_NOTE', mag: 500, qty: 2 }),
    item({ externalKey: 'd', voucherId: 4, party: '10002 Retailer B', mag: 999999 }),
    item({ externalKey: 'e', voucherId: 5, date: '20250331', mag: 750 }),
    item({ externalKey: 'f', voucherId: 6, name: 'Panel', stockGroupPath: 'Avatar / Panels', directStockGroup: 'Panels', mag: 300 }),
  ],
}];

console.log('\nRetailer scope and credit-note netting');
{
  const result = analyzeRetailerSales({ warehouses, retailerName: '10001   Retailer A', dimension: 'brand' });
  check('analysis succeeds', result.ok);
  check('latest mirror fiscal year starts 1-Apr-2026', result.period.from === '20260401');
  check('Bajaj ranks first at 1400', result.rows[0].name === 'Bajaj' && result.rows[0].amount === 1400);
  check('Avatar nets sales and credit note to 800', result.rows.find((row) => row.name === 'Avatar')?.amount === 800);
  check('other retailer is excluded', result.rows.every((row) => row.amount < 999999));
  check('old fiscal-year item is excluded', !result.rows.some((row) => row.amount === 1550));
}

console.log('\nImmediate child-group analysis and typo correction');
{
  const result = analyzeRetailerSales({
    warehouses,
    retailerName: '10001 Retailer A',
    dimension: 'subcategory',
    rootGroup: 'avatr',
  });
  check('A misspelt "avatr" resolves deterministically to Avatar', result.ok && result.rootGroup === 'Avatar' && result.rootMatch === 'fuzzy');
  check('immediate child below Avatar is used', result.rows.some((row) => row.name === 'Lighting'));
  check('second immediate child is preserved', result.rows.some((row) => row.name === 'Panels'));
}

console.log('\nUnknown root is never guessed');
{
  const resolved = resolveRootGroup(warehouses[0].items, 'totally unrelated');
  check('unknown root is rejected', !resolved.ok && resolved.reason === 'not_found');
}

console.log(`\nwhatsappAnalytics: ${pass} passed, ${fails.length} failed`);
if (fails.length) {
  for (const failure of fails) console.log('  FAILED:', failure);
  process.exit(1);
}
