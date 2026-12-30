import { assertTestEnvironment } from './testEnvironmentGuard.mjs';
assertTestEnvironment();
import * as Iam from './iamStore.mjs';
import * as Retailer from './retailer360.mjs';
import { openMetaDb } from './metaDb.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
}

const TEST_USERNAME = `__test_atomic_${Date.now().toString(36)}`;
const list = Retailer.listRetailers({ firm: '__combined__', sort: 'totalSales', limit: 1 });
const sampleRetailer = list.rows?.[0];
check('found a real retailer to test assignment against', !!sampleRetailer, sampleRetailer);

let createdUserId = null;

try {
  if (sampleRetailer) {
    console.log('\natomicUserCreation: successful create assigns retailers in the SAME call');
    const res = Iam.createUser({
      name: 'Test Atomic User', username: TEST_USERNAME, password: 'test-password-not-real',
      role: 'Salesman', active: true, firmAccess: [sampleRetailer.firm],
      initialRetailerAssignments: [{ firm: sampleRetailer.firm, retailerLedgerNames: [sampleRetailer.ledgerName] }],
      author: 'test',
    });
    check('createUser ok', res.ok, res);
    check('user actually created', !!res.user, res.user);
    createdUserId = res.id;
    check('retailerAssignmentCount reflects the one assignment', res.retailerAssignmentCount === 1, res);
    const mapping = Iam.getRetailerMapping(sampleRetailer.firm, sampleRetailer.ledgerName);
    check('retailer mapping actually points at the new user', mapping?.assigned_salesman_user_id === createdUserId, { mapping, createdUserId });

    console.log('\natomicUserCreation: a failure inside the SAME transaction rolls back the user too (true atomicity, not sequential calls)');
    const beforeCount = Iam.listUsers().length;
    let threw = false;
    try {
      Iam.createUser({
        name: 'Test Atomic User 2', username: `${TEST_USERNAME}_rollback`, password: 'test-password-not-real',
        role: 'Salesman', active: true, firmAccess: [sampleRetailer.firm],
        initialRetailerAssignments: [{ firm: sampleRetailer.firm, retailerLedgerNames: [null] }],
        author: 'test',
      });
    } catch (e) { threw = true; }
    check('malformed assignment throws (constraint violation reaches the caller)', threw);
    const afterCount = Iam.listUsers().length;
    check('user count unchanged -- the partially-created user was rolled back, not left orphaned', beforeCount === afterCount, { beforeCount, afterCount });
    check('the rolled-back username was NOT persisted', !Iam.getUserByUsername(`${TEST_USERNAME}_rollback`));

    console.log('\natomicUserCreation: cross-firm restriction rejects assigning a retailer in a firm the user has no access to');
    const beforeCount2 = Iam.listUsers().length;
    let crossFirmThrew = false;
    try {
      Iam.createUser({
        name: 'Test Cross-Firm User', username: `${TEST_USERNAME}_crossfirm`, password: 'test-password-not-real',
        role: 'Salesman', active: true, firmAccess: ['__no_such_firm_this_user_cannot_see__'],
        initialRetailerAssignments: [{ firm: sampleRetailer.firm, retailerLedgerNames: [sampleRetailer.ledgerName] }],
        author: 'test',
      });
    } catch (e) { crossFirmThrew = true; }
    check('cross-firm assignment throws', crossFirmThrew);
    check('cross-firm-rejected user was rolled back, not left orphaned', Iam.listUsers().length === beforeCount2);
    check('cross-firm-rejected username was NOT persisted', !Iam.getUserByUsername(`${TEST_USERNAME}_crossfirm`));

    console.log('\natomicUserCreation: hierarchy integrity (cycle prevention, self-reference, transfer-not-append)');
    const seniorRes = Iam.createUser({ name: 'Test Senior', username: `${TEST_USERNAME}_senior`, password: 'test-password-not-real', role: 'Senior Salesman', active: true, author: 'test' });
    const senior2Res = Iam.createUser({ name: 'Test Senior 2', username: `${TEST_USERNAME}_senior2`, password: 'test-password-not-real', role: 'Senior Salesman', active: true, author: 'test' });
    check('helper Senior Salesman users created', seniorRes.ok && senior2Res.ok, { seniorRes, senior2Res });
    const seniorId = seniorRes.id, senior2Id = senior2Res.id;

    const badSeniorRes = Iam.createUser({ name: 'Test Bad Senior Ref', username: `${TEST_USERNAME}_badref`, password: 'test-password-not-real', role: 'Salesman', active: true, seniorSalesmanId: 999999, author: 'test' });
    check('seniorSalesmanId pointing at a non-existent user is rejected', badSeniorRes.ok === false, badSeniorRes);

    const salesmanRes = Iam.createUser({ name: 'Test Junior', username: `${TEST_USERNAME}_junior`, password: 'test-password-not-real', role: 'Salesman', active: true, seniorSalesmanId: seniorId, author: 'test' });
    check('valid senior reference accepted', salesmanRes.ok, salesmanRes);
    const juniorId = salesmanRes.id;
    check('junior appears under the correct senior', Iam.juniorsOf(seniorId).includes(juniorId), Iam.juniorsOf(seniorId));

    const selfRefRes = Iam.updateUser(juniorId, { seniorSalesmanId: juniorId });
    check('a user cannot be set to report to themselves', selfRefRes.ok === false, selfRefRes);

    const anotherSalesmanRes = Iam.createUser({ name: 'Test Plain Salesman', username: `${TEST_USERNAME}_plain`, password: 'test-password-not-real', role: 'Salesman', active: true, author: 'test' });
    const reportToSalesmanRes = Iam.updateUser(juniorId, { seniorSalesmanId: anotherSalesmanRes.id });
    check('reporting to a non-Senior-Salesman user is rejected (structural cycle prevention)', reportToSalesmanRes.ok === false, reportToSalesmanRes);

    const transferRes = Iam.updateUser(juniorId, { seniorSalesmanId: senior2Id });
    check('transfer to a new senior succeeds', transferRes.ok, transferRes);
    check('junior no longer appears under the OLD senior (transfer, not append)', !Iam.juniorsOf(seniorId).includes(juniorId), Iam.juniorsOf(seniorId));
    check('junior now appears under the NEW senior', Iam.juniorsOf(senior2Id).includes(juniorId), Iam.juniorsOf(senior2Id));

    console.log('\natomicUserCreation: orphan prevention surfaces juniors when their senior is demoted/deactivated');
    const demoteRes = Iam.updateUser(senior2Id, { role: 'Accountant' });
    check('demoting a Senior Salesman succeeds and reports the orphaned junior', demoteRes.ok && demoteRes.orphanedJuniors.includes(juniorId), demoteRes);
    check('junior mapping removed once their senior is no longer a Senior Salesman', !Iam.juniorsOf(senior2Id).includes(juniorId));

    const db2 = openMetaDb();
    for (const uname of [`${TEST_USERNAME}_senior`, `${TEST_USERNAME}_senior2`, `${TEST_USERNAME}_junior`, `${TEST_USERNAME}_plain`]) {
      const u = Iam.getUserByUsername(uname);
      if (u) { db2.prepare('DELETE FROM senior_salesman_mappings WHERE senior_user_id = ? OR junior_user_id = ?').run(u.id, u.id); db2.prepare('DELETE FROM salesman_profiles WHERE user_id = ?').run(u.id); db2.prepare('DELETE FROM users WHERE id = ?').run(u.id); }
    }
    db2.close();
    check('hierarchy test users fully cleaned up', [`${TEST_USERNAME}_senior`, `${TEST_USERNAME}_senior2`, `${TEST_USERNAME}_junior`, `${TEST_USERNAME}_plain`].every((u) => !Iam.getUserByUsername(u)));
  }
} catch (e) {
  fails.push('unexpected throw'); console.log('  FAIL unexpected throw', e);
} finally {
  if (sampleRetailer) {
    try { Iam.upsertRetailerMapping({ firm: sampleRetailer.firm, retailerLedgerName: sampleRetailer.ledgerName, assignedSalesmanUserId: null, source: 'unknown' }, { keepManual: false }); } catch {}
  }
  if (createdUserId) {
    try {
      const db = openMetaDb();
      db.prepare('DELETE FROM user_firm_access WHERE user_id = ?').run(createdUserId);
      db.prepare('DELETE FROM users WHERE id = ?').run(createdUserId);
      db.close();
    } catch (e) { console.log('  cleanup warning:', e.message); }
  }
  const stillThere = Iam.getUserByUsername(TEST_USERNAME);
  check('cleanup: test user removed', !stillThere, stillThere);
}

console.log(`\natomicUserCreation: ${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
