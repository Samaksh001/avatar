import Database from 'better-sqlite3';
import { buildWarehouseFromDb, mixedBookProblem, MixedBookError } from './warehouseCore.mjs';

let pass = 0; const fails = [];
const check = (name, cond, detail) => { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail ?? ''); } };

const db = new Database(':memory:');
check('no companies table: nothing to compare', mixedBookProblem(db) === null);
db.exec("CREATE TABLE companies (id INTEGER PRIMARY KEY, company_name TEXT)");
check('empty companies table is fine', mixedBookProblem(db) === null);
db.prepare('INSERT INTO companies(company_name) VALUES (?)').run('Beta Pipes - 17');
check('one company is fine', mixedBookProblem(db) === null);
db.prepare('INSERT INTO companies(company_name) VALUES (?)').run('Alpha Electricals From 15-Sep');
const p = mixedBookProblem(db);
check('two companies are named in the problem', /holds 2 companies/.test(p || '') && p.includes('Alpha Electricals From 15-Sep') && p.includes('Beta Pipes - 17'), p);
let err = null;
try { buildWarehouseFromDb({ meta: { name: 'Beta Pipes - 17', key: 'k' }, db }); } catch (e) { err = e; }
check('the book is refused before any figure is read', err instanceof MixedBookError && err.code === 'MIXED_BOOK' && err.message.startsWith('Beta Pipes - 17:'), err?.message);
db.prepare("DELETE FROM companies WHERE company_name LIKE 'Alpha%'").run();
check('after the repair the check passes again', mixedBookProblem(db) === null);

console.log(`\nmixedBook: ${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
