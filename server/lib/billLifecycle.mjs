import { listFirmDbs } from './sourceDbRuntime.mjs';
import { readBillsNow } from './billMirrorRead.mjs';
import { resolveWarehouses } from './warehouseRuntime.mjs';
import { inCombinedScope } from './combinedFirms.mjs';
import { normName, round2 } from './util.mjs';
import * as Store from './billLifecycleStore.mjs';
import * as Plan from './dispatchPlanStore.mjs';

let _firmDbsOverride = null;
export function _setFirmDbsForTest(fn) { _firmDbsOverride = fn; }

function firmDbs(firm) {
  if (_firmDbsOverride) return _firmDbsOverride(firm);
  return listFirmDbs(firm);
}

export function salesmanMap(whs) {
  const m = new Map();
  for (const wh of whs) {
    for (const l of wh.ledgersArr) m.set(wh.name + '::' + l.norm, l.salesmen);
    for (const [was, now] of wh.ledgerAliases || []) if (!m.has(wh.name + '::' + was)) m.set(wh.name + '::' + was, m.get(wh.name + '::' + now));
  }
  return m;
}

export function syncBillLifecycle(firm, { asOf } = {}) {
  for (const { firm: f, db } of firmDbs(firm)) {
    const stamp = _firmDbsOverride ? null : refreshStamp(f, asOf);
    if (stamp && lastRefresh.get(stamp.books) === stamp.day) continue;
    for (const _step of applySteps(f, readBillsNow(db, pendingKeys(f)), { asOf })) {  }
    if (stamp) lastRefresh.set(stamp.books, stamp.day);
  }
}

export async function syncBillLifecycleInTurns(firm, { asOf, read, run }) {
  for (const { firm: f, db } of firmDbs(firm)) {
    const stamp = _firmDbsOverride ? null : refreshStamp(f, asOf);
    if (stamp && lastRefresh.get(stamp.books) === stamp.day) continue;
    const bills = await read(db, pendingKeys(f));
    await run(applySteps(f, bills, { asOf }));
    if (stamp) lastRefresh.set(stamp.books, stamp.day);
  }
}
const pendingKeys = (f) => Store.listUnconfirmedSnapshots(f).map((s) => s.external_key);

function* applySteps(f, { optional, states }, { asOf } = {}) {
  const known = Store.snapshotStamps(f);
  yield;

  const liveKeys = [];
  for (const v of optional) {
    liveKeys.push(v.external_key);
    const { items } = v;
    const had = known.get(v.external_key);
    if (had && had.alter_id === String(v.alter_id || '') && had.voucher_number === (v.voucher_number || '')
      && had.voucher_date === (v.voucher_date || '') && had.party_ledger_name === (v.party_ledger_name || '')
      && had.voucher_type === (v.voucher_type || '') && had.items_json === JSON.stringify(items)) continue;
    if (items.length === 0) continue; 
    Plan.seedPlan({
      firm: f, externalKey: v.external_key, voucherNumber: v.voucher_number,
      party: v.party_ledger_name, voucherDate: v.voucher_date,
    });
    Store.upsertSnapshot({
      firm: f, externalKey: v.external_key, voucherNumber: v.voucher_number, voucherType: v.voucher_type,
      voucherDate: v.voucher_date, party: v.party_ledger_name, alterId: v.alter_id, items,
    });
    yield;
  }

  for (const snap of Store.listUnconfirmedSnapshots(f)) {
    const v = states.get(snap.external_key);
    if (!v) continue; 
    if (v.is_cancelled === 'Yes') { Plan.markCancelled({ firm: f, externalKey: snap.external_key, note: 'Cancelled in Tally.' }); yield; continue; } 
    if (v.is_optional === 'Yes') continue; 
    if (Store.isConfirmed(f, snap.external_key)) continue; 
    Plan.markDispatched({ firm: f, externalKey: snap.external_key, actualDate: v.voucher_date });
    Store.insertConfirmation({
      firm: f, externalKey: snap.external_key, voucherNumber: v.voucher_number, voucherDate: v.voucher_date,
      party: v.party_ledger_name, originalItems: snap.items, finalItems: v.items,
    });
    yield;
  }

  Store.pruneSnapshotsNotIn(f, liveKeys);
  yield;

  yield* Plan.rollForwardSteps(f, asOf ? { asOf } : {});
}

const lastRefresh = new WeakMap(); 
function refreshStamp(firm, asOf) {
  let books = null;
  try { books = resolveWarehouses(firm)[0] || null; } catch { books = null; }
  if (!books) return null; 
  return { books, day: asOf ? String(asOf) : Plan.today() };
}

let readsRefresh = true;
export function setReadsRefresh(on) { readsRefresh = !!on; }
export function refreshForRead(firm, opts = {}) { if (readsRefresh) syncBillLifecycle(firm, opts); }

export function listPendingBills(firm, { asOf } = {}) {
  refreshForRead(firm, { asOf });
  const whs = resolveWarehouses(firm || '__combined__');
  const smMap = salesmanMap(whs);
  const holds = new Map(Store.listHolds(firm).map((h) => [h.firm + '::' + h.external_key, h]));
  const keep = inCombinedScope(firm); 
  return Store.listUnconfirmedSnapshots(firm).filter((s) => keep(s.firm)).map((s) => {
    const hold = holds.get(s.firm + '::' + s.external_key);
    const amount = round2(s.items.reduce((a, it) => a + (it.amount || 0), 0));
    return {
      firm: s.firm, externalKey: s.external_key, voucherNumber: s.voucher_number, voucherType: s.voucher_type,
      voucherDate: s.voucher_date, retailer: s.party_ledger_name,
      salesman: smMap.get(s.firm + '::' + normName(s.party_ledger_name)) || '',
      itemCount: s.items.length, amount, items: s.items,
      holdStatus: hold && hold.status === 'Held' ? 'Held' : 'None', holdReason: hold?.reason || null,
      capturedAt: s.captured_at,
    };
  }).sort((a, b) => (a.voucherDate < b.voucherDate ? 1 : -1));
}
