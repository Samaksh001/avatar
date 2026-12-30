import { normName } from './util.mjs';

export class LedgerMap extends Map {
  constructor(entries, aliases) { super(entries); this.aliases = aliases || new Map(); }
  get(k) { return super.has(k) ? super.get(k) : super.get(this.aliases?.get(k)); }
  has(k) { return super.has(k) || (!!this.aliases?.has(k) && super.has(this.aliases.get(k))); }
}

export const todayName = (wh, name) => wh?.ledgers?.get?.(normName(name))?.name || name;
export const todayNorm = (wh, name) => { const k = normName(name); return wh?.ledgers?.get?.(k)?.norm || k; };

export function ownerAt(seen, at) {
  if (!at || !seen.length || seen.some((x) => !x.at)) return null;
  const after = seen.find((x) => x.at >= at);
  const before = seen.findLast((x) => x.at <= at);
  return before && after && before.id !== after.id ? null : before || after;
}

export function readLedgerIdentity(db) {
  const all = (sql, ...args) => { try { return db.prepare(sql).all(...args); } catch { return []; } };
  const none = { ledger: () => null, gone: () => false, shared: new Map(), aliases: new Map(), oldNames: new Map(), listed: new Set() };
  const today = new Map(); 
  const twice = new Set();
  for (const r of all('SELECT name, guid, parent, last_synced_at FROM tally_ledger_index WHERE COALESCE(is_deleted, 0) = 0')) {
    if (!r.guid || !r.name) continue;
    if (today.has(r.guid)) twice.add(r.guid);
    today.set(r.guid, { name: r.name, parent: r.parent || '', guid: r.guid, at: String(r.last_synced_at || '') });
  }
  for (const g of twice) today.delete(g); 
  const rows = all('SELECT ledger_name, parent_group, tally_guid FROM ledgers');
  if (!today.size || !rows.length) return none;

  const rowKey = (r) => `${r.tally_guid}|${r.ledger_name}`;
  const byRow = new Map();
  const idsOf = new Map(); 
  const spelt = new Map(); 
  const seen = (name, guid) => { const k = normName(name); if (k && guid) { (idsOf.get(k) || idsOf.set(k, new Set()).get(k)).add(guid); spelt.set(k, name); } };
  const current = new Set([...today.values()].map((t) => normName(t.name)));
  const rowSeen = []; 
  for (const r of rows) {
    const t = today.get(r.tally_guid);
    if (!t) { current.add(normName(r.ledger_name)); continue; }
    if (t.name !== r.ledger_name || t.parent !== (r.parent_group || '')) {
      const at = String(all('SELECT last_synced_at AS at FROM ledgers WHERE ledger_name = ? AND tally_guid = ?', r.ledger_name, r.tally_guid)[0]?.at || '');
      if (at && t.at && at > t.at) { seen(t.name, t.guid); current.delete(normName(t.name)); t.name = r.ledger_name; t.parent = r.parent_group || ''; t.at = at; current.add(normName(t.name)); }
      else { seen(r.ledger_name, t.guid); rowSeen.push({ k: normName(r.ledger_name), id: t.guid, at }); }
    }
    byRow.set(rowKey(r), t);
  }
  const idNow = new Map([...today.values()].map((t) => [normName(t.name), t.guid]));
  const rowIds = new Set(rows.map((r) => r.tally_guid));
  const gone = new Set(rows.filter((r) => !today.has(r.tally_guid) && !twice.has(r.tally_guid) && rowIds.has(idNow.get(normName(r.ledger_name)))).map(rowKey));
  const listed = new Set();
  const spellings = new Map(); 
  for (const table of ['receivables', 'payables']) {
    for (const { n } of all(`SELECT DISTINCT ledger_name AS n FROM ${table}`)) {
      const k = normName(n);
      listed.add(k);
      (spellings.get(k) || spellings.set(k, []).get(k)).push([table, n]);
      if (idNow.has(k)) { seen(n, idNow.get(k)); seen(n, all(`SELECT tally_guid AS g FROM ${table} WHERE ledger_name = ? ORDER BY id LIMIT 1`, n)[0]?.g); }
      else if (!current.has(k)) for (const { g } of all(`SELECT DISTINCT tally_guid AS g FROM ${table} WHERE ledger_name = ?`, n)) seen(n, g);
    }
  }
  const shared = new Map();
  for (const [k, ids] of idsOf) {
    if (ids.size < 2 && !(ids.size && idNow.has(k) && !ids.has(idNow.get(k)))) continue;
    const at = rowSeen.filter((x) => x.k === k);
    if (idNow.has(k)) at.push({ id: idNow.get(k), at: today.get(idNow.get(k)).at });
    for (const [table, n] of spellings.get(k) || []) at.push(...all(`SELECT tally_guid AS id, last_synced_at AS at FROM ${table} WHERE ledger_name = ?`, n).filter((x) => x.id));
    shared.set(k, at.map((x) => ({ at: String(x.at || ''), id: x.id, name: today.get(x.id)?.name || '' })).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)));
  }
  const aliases = new Map();
  const oldNames = new Map();
  for (const [k, ids] of idsOf) {
    const t = ids.size === 1 && !current.has(k) ? today.get([...ids][0]) : null;
    if (!t) continue;
    aliases.set(k, t.name);
    const now = normName(t.name);
    oldNames.set(now, [...(oldNames.get(now) || []), spelt.get(k)]);
  }
  return { ledger: (r) => byRow.get(rowKey(r)) || null, gone: (r) => gone.has(rowKey(r)), shared, aliases, oldNames, listed };
}

export function sharedNames(db, shared) {
  const moved = new Map(), unsure = new Set(), times = new Map();
  const live = new Map([...shared].map(([k, seen]) => [k, seen.filter((x) => x.name)]));
  const syncedAt = (id) => {
    if (!times.has(id)) { let at = ''; try { at = db.prepare('SELECT last_synced_at AS at FROM vouchers WHERE id = ?').get(id)?.at; } catch {  } times.set(id, String(at || '')); }
    return times.get(id);
  };
  const nameOn = (name, id, key) => {
    const k = normName(name), seen = live.get(k);
    if (!seen?.length) return name;
    const who = new Set(seen.map((x) => x.id)).size === 1 ? seen[0] : ownerAt(seen, syncedAt(id));
    if (!who) { for (const x of seen) unsure.add(normName(x.name)); return name; }
    if (normName(who.name) !== k && key) moved.set(`${key}|${k}`, who.name);
    return who.name;
  };
  return { nameOn, moved, unsure };
}
export const movedName = (wh, name, voucherKey) => (wh?.ledgerMoved?.size && wh.ledgerMoved.get(`${voucherKey}|${normName(name)}`)) || todayName(wh, name);

export function markClosingOnly({ db, ledgers, ledgersArr, ledgerEntries, vouchers, identity, unsure, entryIds }) {
  for (const l of ledgersArr) if (unsure.has(l.norm)) l.closingOnly = true;
  const names = new Map();
  let shop = false;
  for (const e of ledgerEntries) {
    const k = normName(e.ledger);
    if (!e.postsToLedger || !k || ledgers.has(k)) continue;
    names.set(k, e.ledger);
    if (!identity.shared.has(k) && e.amount > 0 && (e.cls === 'RECEIPT' || e.cls === 'JOURNAL')) shop = true;
  }
  if (!names.size) return [];
  if (!shop) for (const v of vouchers) if ((v.cls === 'SALES' || v.cls === 'CREDIT_NOTE' || v.cls === 'RECEIPT') && names.has(v.partyNorm) && !identity.shared.has(v.partyNorm)) { shop = true; break; }
  const explained = shop ? closingExplained({ db, ledgerEntries, identity, entryIds }) : () => true;
  for (const l of ledgersArr) if (!identity.listed.has(l.norm) || !explained(l)) l.closingOnly = true;
  return [...names.values()];
}

function closingExplained({ db, ledgerEntries, identity, entryIds }) {
  const lines = new Map();
  ledgerEntries.forEach((e, i) => { if (e.postsToLedger) { const k = normName(e.ledger); (lines.get(k) || lines.set(k, []).get(k)).push(i); } });
  const first = (sql, name) => { try { return String(db.prepare(sql).get(name)?.at || ''); } catch { return ''; } };
  const closedAt = (l) => {
    const names = [l.name, ...(identity.oldNames.get(l.norm) || [])];
    for (const sql of ['SELECT max(last_synced_at) AS at FROM ledger_report_balances WHERE ledger_name = ?', 'SELECT max(last_synced_at) AS at FROM ledgers WHERE ledger_name = ?']) for (const n of names) { const at = first(sql, n); if (at) return at; }
    return '';
  };
  const sorted = [...entryIds].sort((a, b) => a - b), cuts = new Map();
  const storedUpTo = (at) => {
    if (!cuts.has(at)) {
      let lo = 0, hi = sorted.length, known = true;
      while (lo < hi && known) { const mid = (lo + hi) >> 1, t = first('SELECT created_at AS at FROM voucher_ledger_entries WHERE id = ?', sorted[mid]); known = !!t; if (t <= at) lo = mid + 1; else hi = mid; }
      cuts.set(at, !known ? null : lo < sorted.length ? sorted[lo] : Infinity);
    }
    return cuts.get(at);
  };
  return (l) => {
    const mine = lines.get(l.norm) || [];
    const gives = (list) => Math.abs((l.isRevenue ? 0 : l.opening) + list.reduce((a, i) => a + ledgerEntries[i].amount, 0) - l.closing) < 0.005;
    if (gives(mine)) return true;
    const at = closedAt(l);
    const cut = at ? storedUpTo(at) : null;
    if (cut === null) return false;
    if (gives(mine.filter((i) => entryIds[i] < cut))) return true;
    const had = (i) => { const t = first('SELECT created_at AS at FROM vouchers WHERE id = ?', ledgerEntries[i].voucherId); return !!t && t <= at; };
    return gives(mine.filter((i) => entryIds[i] < cut || had(i)));
  };
}

const byIdCache = new WeakMap();
export function ledgersById(wh) {
  let m = byIdCache.get(wh);
  if (!m) { m = new Map((wh.ledgersArr || []).filter((l) => l.guid).map((l) => [l.guid, l])); byIdCache.set(wh, m); }
  return m;
}

const acrossCache = new WeakMap(); 
export function sameLedgers(oldWh, newWh) {
  let byNew = acrossCache.get(oldWh);
  if (!byNew) { byNew = new WeakMap(); acrossCache.set(oldWh, byNew); }
  let m = byNew.get(newWh);
  if (m) return m;
  m = new Map();
  const byId = ledgersById(newWh);
  for (const l of oldWh.ledgersArr || []) { const now = l.guid && byId.get(l.guid); if (now && now.norm !== l.norm) m.set(l.norm, now); }
  byNew.set(newWh, m);
  return m;
}

export function readItemIdentity(db) {
  const all = (sql) => { try { return db.prepare(sql).all(); } catch { return []; } };
  const groups = all('SELECT name, parent FROM tally_stock_group_index WHERE COALESCE(is_deleted, 0) = 0').filter((g) => g.name);
  const items = all('SELECT name, guid, parent FROM tally_stock_item_index WHERE COALESCE(is_deleted, 0) = 0').filter((r) => r.name);
  if (!groups.length || !items.length) return null;
  const now = new Map(), byId = new Map(), ids = new Map();
  for (const r of items) { const x = { name: r.name, parent: r.parent || '', guid: r.guid || '' }; now.set(normName(r.name), x); if (r.guid) byId.set(r.guid, byId.has(r.guid) ? null : x); }
  const note = (n, g) => { const k = normName(n); if (k && g) (ids.get(k) || ids.set(k, new Set()).get(k)).add(g); };
  for (const r of items) note(r.name, r.guid);
  for (const r of all('SELECT item_name, tally_guid FROM stock_items')) note(r.item_name, r.tally_guid);
  for (const r of all('SELECT DISTINCT item_name, tally_guid FROM stock_summary_lines')) note(r.item_name, r.tally_guid);
  const guids = new Map(), oldNames = new Map();
  for (const [k, s] of ids) {
    if (s.size !== 1) continue;
    const [g] = s; guids.set(k, g);
    const x = byId.get(g);
    if (x && !now.has(k)) oldNames.set(k, normName(x.name));
  }
  return { groups: groups.map((g) => ({ name: g.name, parent: g.parent || '' })), now, oldNames, guids };
}
