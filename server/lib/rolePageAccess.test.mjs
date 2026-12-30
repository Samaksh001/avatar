import './metaDb.mjs';
import * as Iam from './iamDirectory.mjs';

let pass = 0; const fails = [];
const check = (name, cond, detail) => {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
};

const ROLE = 'Dispatcher';
const PAGE = '/sales';
const OTHER = '/outstanding/receivable';

const before = Iam.getPageAccessForRole(ROLE);

const denied = Iam.updateRolePageAccess(ROLE, { [PAGE]: false });
check('a page can be closed for a designation', denied.ok === true, denied);
check('and reads back as closed', Iam.getPageAccessForRole(ROLE)[PAGE] === false, Iam.getPageAccessForRole(ROLE));

const opened = Iam.updateRolePageAccess(ROLE, { [OTHER]: true });
check('a page can be opened for a designation', opened.ok === true, opened);
const both = Iam.getPageAccessForRole(ROLE);
check('one page does not overwrite the other', both[PAGE] === false && both[OTHER] === true, both);

check('only the pages actually set are stored',
  Object.keys(both).length === Object.keys({ ...before, [PAGE]: false, [OTHER]: true }).length, Object.keys(both));
check('a page never mentioned has no entry at all', both['/a-page-that-ships-next-release'] === undefined);

const cleared = Iam.updateRolePageAccess(ROLE, { [PAGE]: null });
check('null returns a page to its built-in default', cleared.ok === true && Iam.getPageAccessForRole(ROLE)[PAGE] === undefined,
  Iam.getPageAccessForRole(ROLE));

const admin = Iam.updateRolePageAccess('Admin', { [PAGE]: false });
check('Admin cannot be locked out of a page', admin.ok === false, admin);
check('and nothing was written for Admin', Object.keys(Iam.getPageAccessForRole('Admin')).length === 0,
  Iam.getPageAccessForRole('Admin'));

const bogusRole = Iam.updateRolePageAccess('Chief Vibes Officer', { [PAGE]: false });
check('an unknown designation is refused', bogusRole.ok === false, bogusRole);

const bogusPath = Iam.updateRolePageAccess(ROLE, { 'sales-without-a-slash': false, 'https://evil.example': true });
check('a value that is not a page is refused, and nothing is written',
  bogusPath.ok === false && Iam.getPageAccessForRole(ROLE)['sales-without-a-slash'] === undefined,
  Iam.getPageAccessForRole(ROLE));

const listed = Iam.getPageAccess();
check('the whole matrix reads back as rows with a role and a paths map',
  Array.isArray(listed) && listed.every((row) => typeof row.role === 'string' && row.paths && typeof row.paths === 'object'),
  listed.map((row) => row.role));

const restore = {};
for (const path of Object.keys(Iam.getPageAccessForRole(ROLE))) restore[path] = null;
for (const [path, value] of Object.entries(before)) restore[path] = value;
Iam.updateRolePageAccess(ROLE, restore);
Iam.updateRolePageAccess(ROLE, { [OTHER]: before[OTHER] === undefined ? null : before[OTHER] });
check('the store is left as it was found',
  JSON.stringify(Iam.getPageAccessForRole(ROLE)) === JSON.stringify(before),
  { now: Iam.getPageAccessForRole(ROLE), before });

console.log(`\nrolePageAccess: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const name of fails) console.log('  FAILED:', name); process.exit(1); }
