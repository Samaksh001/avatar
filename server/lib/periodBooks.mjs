import { AsyncLocalStorage } from 'node:async_hooks';
import { bookWindows } from './companyFamily.mjs';
import { normName } from './util.mjs';
import { unplacedLine } from './itemBrand.mjs';
import { LedgerMap, sameLedgers } from './ledgerIdentity.mjs';
import { GroupHierarchy } from './hierarchy.mjs';

export class LookupMap extends Map {
  get size() { return 0; }
  *[Symbol.iterator]() {  }
  *entries() {  }
  *keys() {  }
  *values() {  }
  forEach() {  }
}

function ledgerTree(oldWh, newestWh) {
  const now = newestWh.ledgerHier, old = oldWh.ledgerHier;
  if (!now?.parent || !now.display || !old?.parent || !old.display) return now || old;
  const row = (h, key) => ({ name: h.display.get(key) || key, parent: h.display.get(h.parent.get(key)) || h.parent.get(key) || '' });
  const extra = new Map();
  for (const l of oldWh.ledgersArr || []) {
    if (newestWh.ledgers?.has(l.norm) || sameLedgers(oldWh, newestWh).has(l.norm)) continue;
    for (let key = normName(l.directLedgerGroup); key && old.parent.has(key) && !now.parent.has(key) && !extra.has(key); key = old.parent.get(key)) extra.set(key, row(old, key));
  }
  if (!extra.size) return now;
  return new GroupHierarchy([...[...now.parent.keys()].map((key) => row(now, key)), ...extra.values()], { skipPrimaries: now.skipPrimaries });
}

const regrouped = (it, m) => ({ ...it, group: m.group, directStockGroup: m.directStockGroup, parentStockGroup: m.parentStockGroup, rootStockGroup: m.rootStockGroup, stockGroupPath: m.stockGroupPath, stockSalesmen: m.stockSalesmen || m.salesmen, category: m.category, unit: it.unit || m.unit });
const namedCache = new WeakMap(); 
function itemsByName(itemMeta) {
  let m = namedCache.get(itemMeta);
  if (!m) { m = new Map(); for (const x of itemMeta.values()) m.set(normName(x.name), x); namedCache.set(itemMeta, m); }
  return m;
}

export const OLD_BILLS_ITEM_GROUP = 'own book';

const lineOf = (it) => (String(it.externalKey || '').match(/:VOUCHER:ID:([^:]+):ITEM:(\d+):/) || []).slice(1).join('|');
const sideCache = new WeakMap(); 
function placeIn(other, own) {
  let side = sideCache.get(other);
  if (!side) {
    side = { byGuid: new Map(), byLine: new Map() };
    for (const m of other.itemMeta?.values?.() || []) if (m.guid) side.byGuid.set(m.guid, m);
    for (const x of other.items || []) if (!unplacedLine(x) && lineOf(x)) side.byLine.set(lineOf(x), x);
    sideCache.set(other, side);
  }
  const named = itemsByName(other.itemMeta || new Map());
  const twin = (x) => { const t = side.byLine.get(lineOf(x)); return t && t.qty === x.qty && t.signed === x.signed ? t : null; };
  const renamed = new Map(); 
  for (const x of own.items || []) {
    const t = unplacedLine(x) && twin(x);
    if (t) { const k = normName(x.name); (renamed.get(k) || renamed.set(k, new Map()).get(k)).set(normName(t.name), t); }
  }
  return (it) => {
    const k = normName(it.name);
    const m = named.get(k) || other.itemMeta?.get(k) || other.itemMeta?.get(other.itemOldNames?.get(k)) || side.byGuid.get(own.itemGuids?.get(k));
    if (m) return m;
    const same = renamed.get(k);
    return twin(it) || (same?.size === 1 ? [...same.values()][0] : null);
  };
}

const todayCache = new WeakMap(); 
export function todayView(wh, oldWh) {
  const hit = todayCache.get(wh);
  if (hit && hit.old === oldWh) return hit.view;
  const extra = new Map();
  const look = (name) => {
    const k = normName(name);
    if (!k || extra.has(k) || wh.ledgers?.has(k)) return;
    const l = oldWh.ledgers?.get(k);
    if (l) extra.set(k, { ...l, opening: 0, closing: 0 });
  };
  for (const v of wh.vouchers || []) look(v.party);
  for (const e of wh.ledgerEntries || []) look(e.ledger);
  const place = placeIn(oldWh, wh);
  const gone = (it) => (unplacedLine(it) ? place(it) : null);
  const lines = (wh.items || []).some(gone);
  let view = wh;
  if (extra.size || lines) {
    view = { ...wh };
    if (lines) view.items = wh.items.map((it) => { const m = gone(it); return m ? regrouped(it, m) : it; });
    if (extra.size) {
      view.ledgers = new LedgerMap([...(wh.ledgers || []), ...extra], wh.ledgers?.aliases);
      view.ledgerByName = new LedgerMap([...(wh.ledgerByName || []), ...extra], wh.ledgers?.aliases);
      view.ledgerHier = ledgerTree({ ledgersArr: [...extra.values()], ledgerHier: oldWh.ledgerHier }, wh);
      view.ledgerGroupOf = (party) => (extra.has(normName(party)) ? oldWh : wh).ledgerGroupOf(party);
    }
  }
  todayCache.set(wh, { old: oldWh, view });
  return view;
}

const inWindow = (d, w) => (!w.from || String(d || '') >= w.from) && (!w.to || String(d || '') <= w.to);
const viewCache = new WeakMap(); 

export function periodView(oldWh, window, newestWh, nextFrom = '') {
  const sig = `${window.from}|${window.to}|${nextFrom}`;
  let byNewest = viewCache.get(oldWh);
  if (!byNewest) { byNewest = new WeakMap(); viewCache.set(oldWh, byNewest); }
  const hit = byNewest.get(newestWh);
  if (hit && hit.sig === sig) return hit.view;
  const moved = sameLedgers(oldWh, newestWh);
  const aliases = new Map([...(oldWh.ledgers?.aliases || [])].map(([k, v]) => [k, moved.get(v)?.norm || v]));
  for (const [k, v] of newestWh.ledgers?.aliases || []) aliases.set(k, v);
  for (const [k, l] of moved) aliases.set(k, l.norm);
  const today = (x) => {
    const key = x.party !== undefined ? 'party' : 'ledger';
    const l = moved.size ? moved.get(normName(x[key])) : null;
    return l ? { ...x, [key]: l.name, ...(x.partyNorm !== undefined ? { partyNorm: l.norm } : {}) } : x;
  };
  const keep = (arr) => (arr || []).filter((x) => inWindow(x.date, window)).map(today);
  const ledgers = new LedgerMap([...(oldWh.ledgers || [])].filter(([k]) => !moved.has(k)), aliases);
  for (const [k, v] of newestWh.ledgers || []) ledgers.set(k, ledgers.get(k)?.isCustomer && !v.isCustomer ? { ...v, isCustomer: true } : v);
  const ledgerByName = new LedgerMap([...(oldWh.ledgerByName || [])].filter(([k]) => !moved.has(k)), aliases);
  for (const [k, v] of newestWh.ledgerByName || []) ledgerByName.set(k, v);
  const pick = (party) => ((newestWh.ledgers || new Map()).has(normName(party)) ? newestWh : oldWh);
  const ledgersArr = (oldWh.ledgersArr || []).map((l) => { const now = ledgers.get(l.norm) || l; return { ...now, isCustomer: !!(now.isCustomer || l.isCustomer), opening: 0, closing: 0 }; });
  const itemMeta = new LookupMap(oldWh.itemMeta || []);
  for (const [k, v] of newestWh.itemMeta || []) itemMeta.set(k, v);
  const place = placeIn(newestWh, oldWh);
  const withGroup = (it) => {
    const m = unplacedLine(it) ? place(it) || itemMeta.get(normName(it.name)) : OLD_BILLS_ITEM_GROUP === 'today' ? place(it) : null;
    return m ? regrouped(it, m) : it;
  };
  const view = {
    ...oldWh,
    vouchers: keep(oldWh.vouchers),
    items: keep(oldWh.items).map(withGroup),
    ledgerEntries: keep(oldWh.ledgerEntries),
    salesOrders: keep(oldWh.salesOrders),
    optionalBills: [], billRefs: [], soItems: [],
    ledgers, ledgerByName, ownLedgerByName: oldWh.ledgerByName, ledgersArr,
    ledgerHier: ledgerTree(oldWh, newestWh),
    stockSummary: [], trialBalance: [], itemMeta, godowns: [], godownStock: new Map(),
    priceLevelNames: [], itemPriceLevelRate: new Map(),
    ownBook: oldWh, isPeriodView: true, periodFrom: window.from || '', periodTo: window.to || '', nextFrom,
    periodOf: newestWh.name, periodOfKey: newestWh.key,
  };
  view.ledgerGroupOf = (party) => pick(party).ledgerGroupOf(party);
  view.isCashBank = (name) => pick(name).isCashBank(name);
  byNewest.set(newestWh, { sig, view });
  return view;
}

export function addOlderBooks(current, deps) {
  const out = [...current];
  const loading = [];
  let windows;
  try { windows = bookWindows((deps.companies || []).map((c) => ({ name: c.name, first: deps.firstOf(c) }))); }
  catch { return out; }
  const have = new Set(current.map((w) => w.name));
  for (const wh of current) {
    const w = windows.get(wh.name);
    if (!w || w.newest !== wh.name || !w.older.length) continue;
    for (const name of w.older) {
      if (have.has(name)) continue;
      const c = deps.companies.find((x) => x.name === name);
      if (!c) continue;
      let old = null;
      try { old = deps.isLoaded(c.key) ? deps.get(c.key) : null; } catch { old = null; }
      if (!old) { loading.push(name); try { deps.load(c.key); } catch {  } continue; }
      const ow = windows.get(name);
      const later = [...w.older.slice(w.older.indexOf(name) + 1), wh.name].map((n) => windows.get(n)?.from).find(Boolean) || '';
      out.push(periodView(old, ow, wh, later));
      if (name === w.older[w.older.length - 1]) out[out.indexOf(wh)] = todayView(wh, old);
      have.add(name);
    }
  }
  if (loading.length) Object.defineProperty(out, 'booksLoading', { value: loading, enumerable: false });
  const missed = missedScope.getStore();
  if (missed) for (const name of loading) missed.add(name);
  return out;
}

const missedScope = new AsyncLocalStorage();
function withMissedBooks(run) { const missed = new Set(); return missedScope.run(missed, () => run(missed)); }
export const BOOKS_HEADER = 'X-Books-Loading';
export function missedBooksMiddleware(_req, res, next) {
  withMissedBooks((missed) => {
    const tell = () => { if (missed.size && !res.headersSent) res.setHeader(BOOKS_HEADER, encodeURIComponent([...missed].join(', '))); };
    const json = res.json.bind(res);
    res.json = (body) => {
      tell();
      return json(incompleteAnswer(body, missed));
    };
    const writeHead = res.writeHead;
    if (typeof writeHead === 'function') res.writeHead = function (...args) { tell(); return writeHead.apply(this, args); };
    next();
  });
}
export function markIncomplete(run) { return withMissedBooks((missed) => incompleteAnswer(run(), missed)); }
function incompleteAnswer(result, missed) {
  if (!missed.size || !result || typeof result !== 'object' || Array.isArray(result) || typeof result.then === 'function') return result;
  const booksLoading = [...missed];
  const note = booksLoadingNote({ booksLoading });
  const had = Array.isArray(result.warnings) ? result.warnings : [];
  return { ...result, incomplete: true, booksLoading, warnings: had.includes(note) ? had : [...had, note] };
}


export function booksLoadingNote(whs) {
  const names = whs?.booksLoading || [];
  return names.length ? `Older books still loading (${names.join(', ')}): dates they hold are not in these figures yet. Try again in a few minutes.` : '';
}
