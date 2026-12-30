import * as Perm from './permissions.mjs';
import './metaDb.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
}

const CAPS = ['viewFormulaScores', 'viewFormulaCalculationDetails', 'editDraftFormulas', 'publishFormulas', 'applyIndividualOverride', 'applyBulkOverride', 'rollbackFormulaVersions', 'exportImportFormulaValues'];

console.log('\nformulaPermissions: Admin has every granular capability');
const admin = { role: 'Admin' };
for (const cap of CAPS) check(`Admin can ${cap}`, Perm.can(admin, cap), cap);

console.log('\nformulaPermissions: Salesman can view but not touch anything');
const salesman = { role: 'Salesman' };
check('Salesman can viewFormulaScores', Perm.can(salesman, 'viewFormulaScores'));
for (const cap of CAPS.filter((c) => c !== 'viewFormulaScores')) check(`Salesman cannot ${cap}`, !Perm.can(salesman, cap), cap);

console.log('\nformulaPermissions: Senior Salesman same boundary as Salesman');
const senior = { role: 'Senior Salesman' };
check('Senior Salesman can viewFormulaScores', Perm.can(senior, 'viewFormulaScores'));
for (const cap of CAPS.filter((c) => c !== 'viewFormulaScores')) check(`Senior Salesman cannot ${cap}`, !Perm.can(senior, cap), cap);

console.log('\nformulaPermissions: Dispatcher has none (no reason to see credit/risk formulas)');
const dispatcher = { role: 'Dispatcher' };
for (const cap of CAPS) check(`Dispatcher cannot ${cap}`, !Perm.can(dispatcher, cap), cap);

console.log('\nformulaPermissions: Accountant can view + individual-override, but NOT bulk/publish/rollback -- the exact boundary this permission set exists to draw');
const accountant = { role: 'Accountant' };
check('Accountant can viewFormulaScores', Perm.can(accountant, 'viewFormulaScores'));
check('Accountant can viewFormulaCalculationDetails', Perm.can(accountant, 'viewFormulaCalculationDetails'));
check('Accountant can applyIndividualOverride', Perm.can(accountant, 'applyIndividualOverride'));
check('Accountant can exportImportFormulaValues', Perm.can(accountant, 'exportImportFormulaValues'));
check('Accountant CANNOT editDraftFormulas', !Perm.can(accountant, 'editDraftFormulas'));
check('Accountant CANNOT publishFormulas', !Perm.can(accountant, 'publishFormulas'));
check('Accountant CANNOT applyBulkOverride', !Perm.can(accountant, 'applyBulkOverride'));
check('Accountant CANNOT rollbackFormulaVersions', !Perm.can(accountant, 'rollbackFormulaVersions'));

console.log(`\nformulaPermissions: ${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
