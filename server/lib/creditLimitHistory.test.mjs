import { assertTestEnvironment } from './testEnvironmentGuard.mjs';
assertTestEnvironment();
import { noteLimitChange } from './creditControl.mjs';
import { openMetaDb } from './metaDb.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); } }

const FIRM = 'Alpha Electricals Testing';
const SHOP = `10065 T177 History ${Date.now()}`;
noteLimitChange({ firm: FIRM, retailer: SHOP, before: null, after: 35000, formula: 32000, reason: 'retest', author: 'Test Accountant' });
noteLimitChange({ firm: FIRM, retailer: SHOP, before: 35000, after: null, formula: '32000', reason: 'Undo of: retest', author: 'Test Accountant' });
noteLimitChange({ firm: FIRM, retailer: SHOP, before: 35000, after: 40000, reason: 'no formula sent', author: 'Test Accountant' });
const rows = openMetaDb().prepare("SELECT before_json, after_json, note, author FROM credit_audit_log WHERE action = 'Credit limit changed' AND after_json LIKE ? ORDER BY id").all(`%${SHOP}%`);
check('three rows kept', rows.length === 3, rows.length);
const [a, b, c] = rows.map((r) => ({ before: JSON.parse(r.before_json), after: JSON.parse(r.after_json), note: r.note, author: r.author }));
check('the shop name is on both sides', a.before.retailer === SHOP && a.after.retailer === SHOP, a);
check('formula -> 35,000 with the formula amount', a.before.limit === 'formula' && a.before.formula === 32000 && a.after.limit === 35000, a);
check('undo: 35,000 -> formula (32,000)', b.before.limit === 35000 && b.after.limit === 'formula' && b.after.formula === 32000, b);
check('no formula sent: no formula field', !('formula' in c.before) && c.after.limit === 40000, c);
check('why and who kept', a.note === 'retest' && a.author === 'Test Accountant', a);
openMetaDb().prepare("DELETE FROM credit_audit_log WHERE action = 'Credit limit changed' AND after_json LIKE ?").run(`%${SHOP}%`);
console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
