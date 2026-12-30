import test from 'node:test';
import assert from 'node:assert/strict';
import * as Ops from './customerOperationsStore.mjs';
import { openMetaDb } from './metaDb.mjs';
import { readServiceState } from '../../cloud/native/src/serviceMobileAdapter.mjs';

assert.ok(process.env.AVATAR_UNDER_TEST === '1' && /test-data-roots/.test(process.env.AVATAR_DATA_ROOT || ''), 'run it through scripts/run-write-tests.mjs');
Ops.initialize();
const db = openMetaDb();
const FIRM = 'T63 test firm';
const centre = (name) => Ops.createServiceCentre({ firm: FIRM, ledgerName: name, ledgerKey: name.toLowerCase(), author: 'test' }).id;
const mine = centre('Own Centre'); const other = centre('Other Centre');
const old = (id, name, role, serviceCentreId) => db.prepare('INSERT INTO service_legacy_records (firm,collection_name,legacy_id,payload_json,payload_sha256,imported_at) VALUES (?,?,?,?,?,?)')
  .run(FIRM, 'users', String(id), JSON.stringify({ name, role, serviceCentreId, email: `${name}@x`.toLowerCase(), mobile: '98765' + id, passwordHash: 'secret', active: true }), 'x', 'now');
old(501, 'Office Admin', 'ADMIN', null); old(502, 'Registrar', 'REGISTRAR', null); old(503, 'Own Mechanic', 'SERVICE_CENTRE', -mine); old(504, 'Other Mechanic', 'SERVICE_CENTRE', -other);
const read = (actor) => readServiceState({ database: db, firm: FIRM, actor });

test('a centre login gets itself and its own centre by name, nobody else', () => {
  const s = read({ id: 'office-77', name: 'Centre Login', email: 'centre1', role: 'member', serviceRole: 'SERVICE_CENTRE', serviceCentreId: mine });
  assert.equal(s.ok, true, s.error);
  assert.deepEqual(s.data.users.map((u) => u.name).sort(), ['Centre Login', 'Own Mechanic']);
  assert.equal(s.data.users.find((u) => u.name === 'Centre Login').role, 'SERVICE_CENTRE', 'it can still see who is signed in');
  const own = s.data.users.find((u) => u.name === 'Own Mechanic');
  assert.deepEqual([own.mobile, own.email, own.passwordHash], ['', '', '']);
  assert.doesNotMatch(JSON.stringify(s.data.users), /Office Admin|Registrar|Other Mechanic|98765|secret/);
});
test('the office still gets every login for its Centres screen', () => {
  for (const serviceRole of ['ADMIN', 'REGISTRAR']) {
    const s = read({ id: 'office-78', name: 'Office', email: 'office', role: 'member', serviceRole });
    assert.equal(s.data.users.length, 5);
    const login = s.data.users.find((u) => u.name === 'Own Mechanic');
    assert.deepEqual([login.email, login.mobile, login.serviceCentreId, login.passwordHash], ['own mechanic@x', '98765503', -mine, '']);
  }
});
