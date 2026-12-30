import Database from 'better-sqlite3';
import { configureLocalMetaDb } from './metaDbRuntime.mjs';
import { withScopedCombinedWarehouses } from './warehouseRuntime.mjs';

const mem = new Database(':memory:');
configureLocalMetaDb(() => mem);
const { withStockEverywhere } = await import('./orderManagement.mjs');

let pass = 0; const fails = [];
function check(name, cond, detail) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); } }

const book = (name, first, last, qty) => ({ key: name, name, voucherMinDate: first, voucherMaxDate: last, godownSource: null, stockSummary: [{ name: 'WIRE 1.5MM', closingQty: qty }] });
const whs = [
  book('Alpha Electricals', '20250401', '20260914', 40), 
  book('Alpha Electricals From 15-Sep', '20260915', '20261202', 12),
  book('Beta Pipes - 17', '20260401', '20261202', 90),
];
const line = [{ id: 1, stock_item_name: 'WIRE 1.5MM', ordered_qty: 5 }];

withScopedCombinedWarehouses(whs, () => {
  const [a] = withStockEverywhere({ firm: 'Alpha Electricals From 15-Sep' }, line);
  const firms = a.stock_elsewhere.map((s) => `${s.firm}${s.own ? ' (own)' : ''}`);
  check('a Alpha order: Alpha\'s current book is its own, BETA is the other', firms.join(' | ') === 'Alpha Electricals From 15-Sep (own) | Beta Pipes - 17', firms);
  check('...and "Available" is Alpha\'s current stock (12), not the old book\'s 40', a.available_stock === 12, a.available_stock);
  const [b] = withStockEverywhere({ firm: 'Alpha Electricals' }, line);
  check('an order filed under the old Alpha name still reads Alpha\'s current book as its own', b.stock_elsewhere.find((s) => s.own)?.firm === 'Alpha Electricals From 15-Sep' && b.available_stock === 12, b.stock_elsewhere);
  const [c] = withStockEverywhere({ firm: 'Beta Pipes - 17' }, line);
  check('an BETA order: BETA own, Alpha other', c.stock_elsewhere.find((s) => s.own)?.firm === 'Beta Pipes - 17' && c.available_stock === 90, c.stock_elsewhere);
});

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
