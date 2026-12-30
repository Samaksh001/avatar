import { PUBLIC_API, isPublicApiPath, normalizeApiPath, firmBoundaryViolation, viewsAllFirms, companiesFrom } from './apiPolicy.mjs';

let pass = 0; const fails = [];
function check(name, cond) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name); } }

console.log('\nAllowlist shape');
check('allowlist is exactly the 10 intended entries', PUBLIC_API.length === 10);
check('the books-loading note is public, nothing beside it', isPublicApiPath('/books-status') && !isPublicApiPath('/books') && !isPublicApiPath('/books-status-x'));
check('the loyalty feed is public (key-checked), its admin sign-in is not', isPublicApiPath('/scan-bridge/products') && isPublicApiPath('/scan-bridge/shops') && !isPublicApiPath('/scan/open') && !isPublicApiPath('/scan-bridgex'));
check('the retailer order page catalogue and place are public', isPublicApiPath('/public/order-link/catalogue') && isPublicApiPath('/public/order-link/place'));
check('no other order-link path is public', !isPublicApiPath('/public/order-link/other') && !isPublicApiPath('/public/order-link'));
check('no entry is a bare root', !PUBLIC_API.some((a) => a === '/' || a === ''));
check('no entry contains a wildcard', !PUBLIC_API.some((a) => a.includes('*')));
check('every entry is an absolute path', PUBLIC_API.every((a) => a.startsWith('/')));

console.log('\nPublic paths reachable without a session');
check('/auth/login', isPublicApiPath('/auth/login'));
check('/auth/me', isPublicApiPath('/auth/me'));
check('/auth/logout', isPublicApiPath('/auth/logout'));
check('/companies needs a login', !isPublicApiPath('/companies'));
check('/whatsapp/webhook (Meta callback)', isPublicApiPath('/whatsapp/webhook'));
check('/public/account-confirmation (retailer portal, own token auth)', isPublicApiPath('/public/account-confirmation'));
check('genuine sub-path of the portal prefix stays public', isPublicApiPath('/public/account-confirmation/otp/verify'));

console.log('\nData routes denied without a session');
for (const p of [
  '/system/status',
  '/retailers',
  '/retailer-360/dashboard',
  '/credit-control/overview',
  '/pricing/workbook',
  '/ai-command-centre/guided-queries',
  '/ai-order-writer/parse',
  '/ai/settings',
  '/orders',
  '/dispatch/queue',
  '/sales',
  '/outstanding',
  '/geo-distribution/markets',
  '/iam/users',
  '/audit-logs',
  '/me/preferences',
  '/sync/batch',
  '/whatsapp/conversations',   
  '/account-confirmation/snapshots',   
]) check(`denied ${p}`, !isPublicApiPath(p));

console.log('\nPrefix confusion cannot bypass the gate');
check('/companiesX is not /companies', !isPublicApiPath('/companiesX'));
check('/companies-private is not /companies', !isPublicApiPath('/companies-private'));
check('/auth/loginAsAdmin is not /auth/login', !isPublicApiPath('/auth/loginAsAdmin'));
check('/whatsapp/webhooks is not /whatsapp/webhook', !isPublicApiPath('/whatsapp/webhooks'));
check('/auth/tokens is not public', !isPublicApiPath('/auth/tokens'));
check('/public/account-confirmation-admin is not /public/account-confirmation', !isPublicApiPath('/public/account-confirmation-admin'));
check('genuine sub-path of an entry stays public', isPublicApiPath('/whatsapp/webhook/meta'));

console.log('\nPath normalization');
check('trailing slash tolerated on public path', isPublicApiPath('/books-status/'));
check('trailing slash does not make a private path public', !isPublicApiPath('/retailers/'));
check('query string stripped', isPublicApiPath('/auth/login?next=/home'));
check('query string does not smuggle a private path', !isPublicApiPath('/retailers?firm=/companies'));
check('normalize strips repeated trailing slashes', normalizeApiPath('/companies///') === '/companies');
check('normalize keeps root as /', normalizeApiPath('/') === '/');
check('normalize handles empty/undefined', normalizeApiPath(undefined) === '/');
check('root is not public', !isPublicApiPath('/'));

console.log('\nFirm boundary');
const admin = { role: 'Admin', firmAccess: [] };
const salesman = { role: 'Salesman', firmAccess: ['Alpha Electricals'] };
const legacy = { role: 'Accountant', firmAccess: [] }; 

check('no firm requested -> allowed', firmBoundaryViolation(salesman, undefined, false) === null);
check('own firm -> allowed', firmBoundaryViolation(salesman, 'Alpha Electricals', false) === null);

const other = firmBoundaryViolation(salesman, 'Avatar Enterprises', false);
check('another firm -> 403', other?.status === 403 && other.error === 'Firm access denied');

const comb = firmBoundaryViolation(salesman, '__combined__', false);
check('__combined__ without viewAllFirms -> 403', comb?.status === 403 && comb.error === 'Not permitted to view all firms');

check('__combined__ with viewAllFirms -> allowed', firmBoundaryViolation(admin, '__combined__', true) === null);
check('viewAllFirms reaches any firm', firmBoundaryViolation(admin, 'Avatar Enterprises', true) === null);
check('a login with no company ticked opens no company', firmBoundaryViolation(legacy, 'Alpha Electricals', false)?.status === 403);
check('legacy account still cannot view all firms', firmBoundaryViolation(legacy, '__combined__', false)?.status === 403);
check('unauthenticated is left to the deny gate', firmBoundaryViolation(null, '__combined__', false) === null);

console.log('\nAll-firms view');
const limitedAccountant = { role: 'Accountant', firmAccess: ['Alpha Electricals'] };
check('Admin sees every company', viewsAllFirms(admin, true) === true);
check('Admin with a named list still sees every company here', viewsAllFirms({ role: 'Admin', firmAccess: ['Alpha Electricals'] }, true) === true);
check('viewAllFirms with no named companies sees every company', viewsAllFirms(legacy, true) === true);
check('viewAllFirms with a named company does not', viewsAllFirms(limitedAccountant, true) === false);
check('the sentinel alone is not a named company', viewsAllFirms({ role: 'Accountant', firmAccess: ['__combined__'] }, true) === true);
check('no viewAllFirms, no all-firms view', viewsAllFirms(salesman, false) === false);
check('limited accountant: another company -> 403', firmBoundaryViolation(limitedAccountant, 'Avatar Enterprises', viewsAllFirms(limitedAccountant, true))?.status === 403);
check('limited accountant: All Firms -> 403', firmBoundaryViolation(limitedAccountant, '__combined__', viewsAllFirms(limitedAccountant, true))?.status === 403);
check('limited accountant: own company -> allowed', firmBoundaryViolation(limitedAccountant, 'Alpha Electricals', viewsAllFirms(limitedAccountant, true)) === null);

companiesFrom(() => [{ key: 'alpha', name: 'Alpha Electricals' }, { key: 'beta', name: 'बीटा Pipes & Sons' }]);
check('every company ticked, by key or by name, sees all firms together', viewsAllFirms({ role: 'Accountant', firmAccess: ['alpha', 'बीटा Pipes & Sons'] }, true) === true);
check('one of two ticked does not', viewsAllFirms({ role: 'Accountant', firmAccess: ['alpha'] }, true) === false);
check('every company ticked but the role may not see all firms', viewsAllFirms({ role: 'Salesman', firmAccess: ['alpha', 'beta'] }, false) === false);
companiesFrom(() => { throw new Error('books not ready'); });
check('no company list to compare with: only the ticked ones', viewsAllFirms({ role: 'Accountant', firmAccess: ['alpha', 'beta'] }, true) === false);
companiesFrom(() => []);
check('an empty company list does not open all firms', viewsAllFirms({ role: 'Accountant', firmAccess: ['alpha'] }, true) === false);

console.log(`\napiPolicy: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.log('  FAILED:', f); process.exit(1); }
