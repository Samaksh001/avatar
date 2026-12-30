import { assertTestEnvironment } from './testEnvironmentGuard.mjs';
assertTestEnvironment();
import { successionOf, sameBusiness, companyFamily } from './companyFamily.mjs';
import { canViewFirm } from './permissions.mjs';
import { notificationsMuted, setRetiredCompanyCheck } from './notificationScope.mjs';

let failed = 0;
const check = (label, value) => { if (!value) { failed++; console.error(`FAIL ${label}`); } else console.log(`PASS ${label}`); };
const rows = [
  { name: 'Alpha Electricals 25-26', first: '20250401', last: '20260930' },
  { name: 'Alpha Electricals From 15-Sep', first: '20260915', last: '20261120' },
  { name: 'Beta Pipes', first: '20250401', last: '20261115' },
  { name: 'Beta Pipes - 26-27', first: '20260401', last: '20261115' },
  { name: 'Beta Pipes Testing', first: '20250401', last: '20260926' },
];
const s = successionOf(rows);
check('old BETA is retired in favour of "- 26-27"', s.get('Beta Pipes').successor === 'Beta Pipes - 26-27' && !s.get('Beta Pipes - 26-27').retired);
check('Alpha 25-26 is retired in favour of From 15-Sep', s.get('Alpha Electricals 25-26').successor === 'Alpha Electricals From 15-Sep');
check('a Testing copy is never retired or a successor', !s.get('Beta Pipes Testing').retired);
check('a later "- 27-28" would take over from "- 26-27"', successionOf([...rows, { name: 'Beta Pipes - 27-28', first: '20270401', last: '20270501' }]).get('Beta Pipes - 26-27').successor === 'Beta Pipes - 27-28');
check('family names', companyFamily('Beta Pipes - 26-27') === 'beta pipes' && companyFamily('Alpha Electricals From 15-Sep') === 'alpha electricals');
check('Testing never counts as the same business', !sameBusiness('Beta Pipes', 'Beta Pipes Testing'));
const salesman = { id: 1, role: 'Salesman', firmAccess: ['Beta Pipes'] };
check('BETA staff can open "- 26-27"', canViewFirm(salesman, 'Beta Pipes - 26-27'));
check('…but not Alpha', !canViewFirm(salesman, 'Alpha Electricals From 15-Sep'));
check('…nor the BETA Testing copy', !canViewFirm(salesman, 'Beta Pipes Testing'));
setRetiredCompanyCheck((n) => n === 'Beta Pipes');
check('old books are muted', notificationsMuted('Beta Pipes') && !notificationsMuted('Beta Pipes - 26-27'));
setRetiredCompanyCheck(null);
console.log(failed ? `${failed} FAILED` : 'companySuccession: all passed');
process.exit(failed ? 1 : 0);
