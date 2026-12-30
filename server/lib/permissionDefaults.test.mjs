import Database from 'better-sqlite3';
import * as Iam from './iamDirectory.mjs';

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) { passed++; console.log(`  PASS ${label}`); } else { failed++; console.log(`  FAIL ${label}`, detail ?? ''); } };

const db = new Database(':memory:');
db.exec('CREATE TABLE role_permission_matrix (id INTEGER PRIMARY KEY AUTOINCREMENT, role TEXT NOT NULL UNIQUE, permissions_json TEXT NOT NULL, updated_at TEXT NOT NULL)');
const admin = { viewAllFirms: true, viewAllSalesmen: true, createOrders: true, manageUsers: true, approveOrders: true };
db.prepare('INSERT INTO role_permission_matrix (role, permissions_json, updated_at) VALUES (?,?,?)').run('Admin', JSON.stringify(admin), 'x');

console.log('\n--- a table holding only Admin is filled in ---');
Iam._useDb(db);
const roles = db.prepare('SELECT role FROM role_permission_matrix ORDER BY role').all().map((r) => r.role);
check('every designation now has a row', JSON.stringify(roles) === JSON.stringify([...Iam.ROLES].sort()), roles);
const salesman = Iam.getPermissionsForRole('Salesman');
check('a Salesman may post orders', salesman.createOrders === true, salesman);
check('but not approve them or see every salesman', !salesman.approveOrders && !salesman.viewAllSalesmen, salesman);
const accountant = Iam.getPermissionsForRole('Accountant');
check('an Accountant gets the designation rights (approve orders)', accountant.approveOrders === true, accountant);
check('without opening every company', accountant.viewAllFirms === false, accountant);
check('the Admin row is untouched', JSON.stringify(JSON.parse(db.prepare("SELECT permissions_json FROM role_permission_matrix WHERE role='Admin'").get().permissions_json)).includes('"manageUsers":true'));

console.log('\n--- a row that goes missing later falls back the same way ---');
db.prepare("DELETE FROM role_permission_matrix WHERE role='Dispatcher'").run();
const dispatcher = Iam.getPermissionsForRole('Dispatcher');
check('a Dispatcher with no row gets dispatch rights', dispatcher.manageDispatch === true, dispatcher);
check('and no company-wide access', dispatcher.viewAllFirms === false, dispatcher);

console.log('\n--- an existing row is never overwritten ---');
db.prepare("UPDATE role_permission_matrix SET permissions_json = ? WHERE role='Salesman'").run(JSON.stringify({ createOrders: false }));
Iam._useDb(db);
check("an admin's choice to stop salesmen posting orders stands", Iam.getPermissionsForRole('Salesman').createOrders === false);

console.log(`\n${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
