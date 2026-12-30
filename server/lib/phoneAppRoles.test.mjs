import { assertTestEnvironment } from './testEnvironmentGuard.mjs';
assertTestEnvironment();
import * as Iam from './iamStore.mjs';
import * as Ops from './customerOperationsStore.mjs';
import * as NativePhone from './nativePhoneApi.mjs';
import * as Phone from './phoneAppRoles.mjs';
import { setFirmNames } from './companyProfileCore.mjs';
import { SERVICE_COMMON_FIRM } from './serviceFirm.mjs';

let failed = 0;
const check = (label, value) => { if (!value) { failed++; console.error(`FAIL ${label}`); } else console.log(`PASS ${label}`); };
Ops.initialize();
const run = String(Date.now()).slice(-7);
const centre = Ops.createServiceCentre({ firm: SERVICE_COMMON_FIRM, ledgerName: `Roles Centre ${run}`, ledgerKey: `roles-centre-${run}`, author: 'test' });
const u = Iam.createUser({ name: 'Pickup Test', username: `pk${run}`, password: 'test-pass-1', role: 'Dispatcher', firmAccess: [], author: 'test' });
check('user made', u.ok && centre.ok);

check('a bad role is refused', Phone.checkPhoneApps({ replacementRole: 'BOSS' }) !== null);
check('a replacement role needs a company', Phone.checkPhoneApps({ replacementRole: 'PICKUP' }) !== null);
check('a centre login needs its centre', Phone.checkPhoneApps({ serviceRole: 'SERVICE_CENTRE' }) !== null);

check('saves both apps', Phone.savePhoneApps(u.id, { replacementRole: 'PICKUP', replacementCompany: 'Beta Pipes', serviceRole: 'SERVICE_CENTRE', serviceCentreId: centre.id }, 'test').ok);
let p = Phone.phoneAppsOf(u.id);
check('reads them back', p?.replacementRole === 'PICKUP' && p.replacementCompany === 'beta pipes' && p.serviceRole === 'SERVICE_CENTRE' && p.serviceCentreId === centre.id && p.serviceCentreName === `Roles Centre ${run}`);
const listed = Phone.withPhoneApps(Iam.listUsers()).find((x) => x.id === u.id);
check('the People list carries them', listed?.phoneApps?.replacementRole === 'PICKUP');
check('clearing the Service role keeps the Replacement role', Phone.savePhoneApps(u.id, { replacementRole: 'PICKUP', replacementCompany: 'Beta Pipes', serviceRole: '' }, 'test').ok && (p = Phone.phoneAppsOf(u.id)) && p.replacementRole === 'PICKUP' && !p.serviceRole);
const both = { replacementRole: 'PICKUP', replacementCompanies: ['Alpha Electricals From 15-Sep', 'Beta Pipes - 26-27'] };
check('no company ticked is refused', Phone.checkPhoneApps({ replacementRole: 'PICKUP', replacementCompanies: [] }) !== null);
check('both companies ticked = every company', Phone.savePhoneApps(u.id, both, 'test').ok && (p = Phone.phoneAppsOf(u.id)) && p.replacementRole === 'PICKUP' && p.replacementCompany === null && p.replacementCompanies.length === 2);
check('one ticked = only that one', Phone.savePhoneApps(u.id, { ...both, replacementCompanies: ['Beta Pipes - 26-27'] }, 'test').ok && (p = Phone.phoneAppsOf(u.id)) && p.replacementCompany === 'beta pipes' && p.replacementCompanies.length === 1);
check('clearing both shows none', Phone.savePhoneApps(u.id, { replacementRole: '', serviceRole: '' }, 'test').ok && Phone.phoneAppsOf(u.id) === null);
check('centre picker lists the centre', Phone.listCentresForLogins().rows.some((c) => c.id === centre.id));

check('an unknown company is refused', Phone.checkPhoneApps({ replacementRole: 'PICKUP', replacementCompanies: ['nobody traders'] }) !== null);

// A business with its own three company names.
setFirmNames(['Gamma Trading', 'Delta Pipes', 'Omega Lights']);
const own = (list) => ({ replacementRole: 'PICKUP', replacementCompanies: list });
check('its own companies are offered', Phone.replacementFamilies().join() === 'delta pipes,gamma trading,omega lights');
check('one own company = only that one', Phone.checkPhoneApps(own(['gamma trading'])) === null && Phone.savePhoneApps(u.id, own(['gamma trading']), 'test').ok && Phone.phoneAppsOf(u.id).replacementCompany === 'gamma trading');
check('it is saved under the firm key', NativePhone.phoneProfileOf(u.id).replacement_company === 'Gamma Trading');
check('all own companies = every company', Phone.savePhoneApps(u.id, own(['gamma trading', 'delta pipes', 'omega lights']), 'test').ok && Phone.phoneAppsOf(u.id).replacementCompany === null);
check('two of three is refused, never cut to one', Phone.checkPhoneApps(own(['gamma trading', 'delta pipes'])) !== null);
check('a demo company is not one of them', Phone.checkPhoneApps(own(['alpha electricals'])) !== null);

console.log(failed ? `${failed} FAILED` : 'phoneAppRoles: all passed');
process.exit(failed ? 1 : 0);
