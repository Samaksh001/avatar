import Database from 'better-sqlite3';
import { withScopedMetaDb } from './metaDbRuntime.mjs';
import * as Items from './dispatchItemsStore.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
}

withScopedMetaDb(new Database(':memory:'), () => {
  const a = Items.saveAtomic({ firm: 'F', orderKey: 'APP-SO-1', seed: { totalQty: 5, source: 'app' }, fields: { status: 'Packed', dispatcher: 'X', not_a_column: 1 }, items: [{ key: '1', name: 'A', unit: 'pc', orderedQty: 5, sentQty: 2, shortQty: 1 }], author: 'X', nowIso: '2026-12-03T00:00:00.000Z' });
  check('first save writes the row', !a.conflict && a.after.status === 'Packed' && a.after.dispatcher === 'X', a);
  check('unknown columns are ignored', a.after.not_a_column === undefined);
  const stale = Items.saveAtomic({ firm: 'F', orderKey: 'APP-SO-1', fields: { status: 'Dispatched' }, items: null, author: 'Y', nowIso: '2026-12-03T00:01:00.000Z', expectUpdatedAt: 'an-old-copy' });
  check('a save on an old copy is refused', stale.conflict === true && stale.current.status === 'Packed', stale);
  const fresh = Items.saveAtomic({ firm: 'F', orderKey: 'APP-SO-1', fields: { status: 'Dispatched' }, items: null, author: 'Y', nowIso: '2026-12-03T00:01:00.000Z', expectUpdatedAt: '2026-12-03T00:00:00.000Z' });
  check('a save on the current copy goes through', !fresh.conflict && fresh.after.status === 'Dispatched', fresh);
  const recs = Items.itemRecords('F', 'APP-SO-1');
  check('per-item sent and short kept', recs.length === 1 && recs[0].sent_qty === 2 && recs[0].short_qty === 1, recs);
  check('extra dispatch columns exist', ['last_sent_at', 'last_by', 'prev_json', 'bilty_photo'].every((c) => Items.dispatchColumns().includes(c)));
  Items.replaceItems({ firm: 'F', orderKey: 'APP-SO-1', items: [], author: 'Y', nowIso: 'z' });
  check('undo can put back an empty item list', Items.itemRecords('F', 'APP-SO-1').length === 0);
});

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
