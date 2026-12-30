import { assertTestEnvironment } from './testEnvironmentGuard.mjs';
assertTestEnvironment();
import { startVisit, endVisit, getSettings, reviewVisit } from './fieldForce.mjs';
import { getProfile, upsertProfile } from './retailerStore.mjs';
import { visitRetailerSearch, noticeOutOfScopeVisit, mayReadStatement } from './visitScope.mjs';

let failed = 0;
const check = (label, value, detail) => { if (!value) { failed++; console.error(`FAIL ${label}${detail !== undefined ? ` -> ${JSON.stringify(detail)}` : ''}`); } else console.log(`PASS ${label}`); };

const FIRM = 'Alpha Electricals Testing';
const SALESMAN = { id: 999999, name: 'Test salesman', role: 'Salesman', firmAccess: [FIRM] }; 
const SHOP = `Visit move test shop ${Date.now()}`;
upsertProfile(FIRM, SHOP, { gps_latitude: 29.2183, gps_longitude: 79.5130, gps_source: 'admin_verified' });
const maxM = getSettings().max_distance_m;

const near = startVisit({ firm: FIRM, retailerLedgerName: SHOP, userId: 1, userName: 'Test', lat: 29.21831, lng: 79.51301, accuracy: 10 });
check('a check-in at the shop leaves its location alone', near.ok && !near.farFromShop && getProfile(FIRM, SHOP).gps_latitude === 29.2183, near);
endVisit(near.id, { orderCreated: false, author: 'Test' });

const far = startVisit({ firm: FIRM, retailerLedgerName: SHOP, userId: 1, userName: 'Test', lat: 29.2363, lng: 79.5130, accuracy: 15 });
const after = getProfile(FIRM, SHOP);
check('a check-in far away does not move the shop', far.ok && after.gps_latitude === 29.2183 && after.gps_source === 'admin_verified', after);
check('the visit keeps its real distance and is marked far', far.distanceFromRetailerM > maxM && far.farFromShop === true, far);
const ended = endVisit(far.id, { orderCreated: false, note: 'Shop moved to the new market', author: 'Test' });
check('the visit is flagged as a location mismatch', /Location Mismatch/.test(ended.visit?.review_flag || ''), ended.visit?.review_flag);
check('the note at the end of a visit is kept', /Shop moved to the new market$/.test(ended.visit?.note || ''), ended.visit?.note);

const moved = reviewVisit(far.id, { status: 'OK', author: 'Office', moveShopHere: true });
check('the office can move the shop there after checking', moved.ok && getProfile(FIRM, SHOP).gps_latitude === 29.2363, moved);
const again = startVisit({ firm: FIRM, retailerLedgerName: SHOP, userId: 1, userName: 'Test', lat: 29.23631, lng: 79.51301, accuracy: 10, note: 'Met the owner' });
check('the next visit from the new spot is close', again.ok && again.distanceFromRetailerM < maxM && !again.farFromShop, again);
endVisit(again.id, { orderCreated: true, author: 'Test' });

const admin = visitRetailerSearch({ user: { id: 1, role: 'Admin' }, firm: FIRM, search: 'a' });
check('an admin sees shops as his own', Array.isArray(admin.rows) && admin.rows.every((r) => r.mine));
const salesman = visitRetailerSearch({ user: SALESMAN, firm: FIRM, search: 'el' });
check('a salesman finds every shop from the first letters, name only and marked (owner, 8 Dec 2026)', salesman.rows.length > 0 && salesman.rows.every((r) => r.mine === false && !('outstanding' in r)), salesman.rows.slice(0, 2));
const salesman3 = visitRetailerSearch({ user: SALESMAN, firm: FIRM, search: 'ele' });
check('three letters: other shops still show, name only and marked', salesman3.rows.every((r) => r.mine === false && !('outstanding' in r)), salesman3.rows.slice(0, 2));
if (salesman3.rows[0]) {
  const n = noticeOutOfScopeVisit({ user: SALESMAN, firm: FIRM, retailerLedgerName: salesman3.rows[0].ledgerName, visitId: 1 });
  check('a visit at another salesman\'s shop is marked outside his list', n.outOfScope === true, n);
}
if (salesman3.rows[0]) {
  check('a salesman can read the statement of a shop he searched (owner, 15 Nov 2026)', mayReadStatement({ user: SALESMAN, firm: FIRM, ledger: salesman3.rows[0].ledgerName }) === true);
check('a salesman cannot read a ledger that is no shop', mayReadStatement({ user: SALESMAN, firm: FIRM, ledger: 'Cash' }) === false);
  check('an admin can read any statement', mayReadStatement({ user: { id: 1, role: 'Admin' }, firm: FIRM, ledger: salesman3.rows[0].ledgerName }) === true);
}
check('a salesman asking for no ledger is refused', mayReadStatement({ user: SALESMAN, firm: FIRM, ledger: '' }) === false);
check('an admin is never "outside his list"', noticeOutOfScopeVisit({ user: { id: 1, role: 'Admin' }, firm: FIRM, retailerLedgerName: SHOP }).outOfScope === false);

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
