import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { processMobileSyncBatch } from '../../cloud/native/src/mobileSyncAdapter.mjs';
import { withScopedMetaDb } from './metaDbRuntime.mjs';
import * as CustomerOps from './customerOperationsStore.mjs';

let passed = 0;
const check = (label, fn) => { fn(); passed += 1; console.log(`ok - ${label}`); };

const database = new Database(':memory:');
const firm = 'alphademo2';
const actor = { id: 'phone-1', name: 'mahendra', role: 'member' };
let clock = 1_758_000_000_000;
const pickup = (uid, code) => processMobileSyncBatch({
  database,
  actor,
  body: { firm, items: [{ idempotencyKey: `replacement:replacement_bundle:${uid}`, entityType: 'replacement_bundle', payload: { uid, code, party_name: `Shop ${code}`, party_mobile: '9876500000', status: 'PICKED', holding_location: 'WITH_PICKUP', updated_at: (clock += 1000) } }] },
}).results[0];
const references = () => withScopedMetaDb(database, () => CustomerOps.listReplacementCases(firm).rows.map((row) => row.reference).sort());

check('three pickups sync', () => {
  for (const [uid, code] of [['u1', 'A1'], ['u2', 'A2'], ['u3', 'A3']]) assert.equal(pickup(uid, code).status, 'Synced');
  assert.equal(references().length, 3);
});

check('the office deletes the middle replacement', () => {
  const middle = withScopedMetaDb(database, () => CustomerOps.listReplacementCases(firm).rows.find((row) => row.reference.endsWith('00002')));
  const deleted = withScopedMetaDb(database, () => CustomerOps.deleteReplacementCase({ firm, replacementId: middle.id, author: 'office' }));
  assert.equal(deleted.ok, true);
  assert.equal(references().length, 2);
});

check('the next pickup still syncs, under a new reference', () => {
  const result = pickup('u4', 'A4');
  assert.equal(result.status, 'Synced', result.error);
  const refs = references();
  assert.equal(refs.length, 3);
  assert.equal(new Set(refs).size, 3, 'no reference is reused');
  assert.ok(refs.at(-1).endsWith('00004'), `numbering continues past the highest (${refs.at(-1)})`);
});

check('and the one after that', () => {
  assert.equal(pickup('u5', 'A5').status, 'Synced');
  assert.equal(new Set(references()).size, 4);
});

console.log(`\n${passed}/${passed} replacement reference checks passed`);
