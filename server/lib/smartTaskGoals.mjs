import { profile } from './companyProfileCore.mjs';
import { normName } from './util.mjs';
import { resolveWarehouses } from './warehouseRuntime.mjs';
import { shopOwnerResolver } from './partyNotify.mjs';
import { firmCore, interCompanyTest } from './priceBook/firms.mjs';
import * as PriceBook from './priceBook/store.mjs';
import { saleQty } from './salesValue.mjs';

export const GOALS = {
  qty: 'Sell a quantity',
  value: 'Sell a ₹ value',
  buyers: 'Sell to N retailers',
  new_buyers: 'Sell to N retailers who never bought it',
  new_retailers: 'Open N new retailers',
  reactivate: 'Bring back N retailers who stopped buying',
};
export const SCOPES = ['items', 'category', 'range', 'any'];
const COUNTS_RETAILERS = new Set(['buyers', 'new_buyers', 'new_retailers', 'reactivate']);

const r2 = (n) => Math.round(n * 100) / 100;
const ymdAdd = (ymd, days) => {
  const d = new Date(`${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10).replace(/-/g, '');
};

export function booksFor(firm) {
  let all;
  try { all = resolveWarehouses('__combined__'); } catch (e) { if (e?.code === 'BOOKS_LOADING') throw e; all = []; }
  const core = firmCore(firm);
  const testing = /testing/i.test(firm);
  const same = all.filter((w) => firmCore(w.name) === core && /testing/i.test(w.name) === testing);
  if (same.length) return same;
  try { return resolveWarehouses(firm); } catch (e) { if (e?.code === 'BOOKS_LOADING') throw e; return []; }
}

export function scopeTest(task) {
  const scope = task.scope || {};
  const type = task.scope_type || (task.target_type === 'category' ? 'category' : 'items');
  if (type === 'any') return () => true;
  if (type === 'category') {
    const c = normName(scope.category || task.target_category || '');
    return (it) => normName(it.directStockGroup) === c || normName(it.rootStockGroup) === c || normName(it.parentStockGroup) === c;
  }
  if (type === 'range') {
    const products = PriceBook.listProducts().filter((p) => p.sheet === scope.sheet && (!scope.section || p.section === scope.section));
    const ids = new Set(products.map((p) => p.id));
    const names = new Set(PriceBook.listLinks().filter((l) => ids.has(l.product_id)).map((l) => normName(l.tally_name)));
    return (it) => names.has(normName(it.name));
  }
  const names = new Set((scope.items || task.targetItems || []).map((n) => normName(n)));
  return (it) => names.has(normName(it.name));
}

function partyInfo(whs, party) {
  for (const wh of whs) {
    const l = wh.ledgers?.get?.(normName(party));
    if (l) return { phone: l.phone || l.mobile || '', city: l.city || l.state || '', address: l.address || '' };
  }
  return { phone: '', city: '', address: '' };
}

function readBooks(task, whs) {
  const inScope = scopeTest(task);
  const isOwn = interCompanyTest();
  const salesman = normName(task.assigned_to_name || '');
  const start = task.period_start; const end = task.period_end;
  const parties = new Map(); 
  const seen = new Map();
  for (const wh of whs) {
    for (const it of wh.items) {
      if (it.cls !== 'SALES') continue;
      if (isOwn(it.party)) continue;
      const key = `${it.date}|${it.voucherNo}|${normName(it.party)}|${normName(it.name)}|${it.mag}`;
      const first = seen.get(key);
      if (first && first !== wh.name) continue; 
      seen.set(key, wh.name);
      const pk = normName(it.party);
      let p = parties.get(pk);
      if (!p) {
        p = { party: it.party, salesman: normName(wh.ledgerGroupOf(it.party)?.salesmen || ''), firstAny: it.date, lastBeforeAny: '', lastBeforeScope: '', everScopeBefore: false, inPeriodAny: 0, inPeriodScope: { qty: 0, value: 0, first: '' }, value365: 0, related180: 0, scopeBefore365: 0 };
        parties.set(pk, p);
      }
      if (it.date < p.firstAny) p.firstAny = it.date;
      const scoped = inScope(it);
      if (it.date < start) {
        if (it.date > p.lastBeforeAny) p.lastBeforeAny = it.date;
        if (it.date >= ymdAdd(start, -365)) p.value365 += it.mag;
        if (scoped) {
          p.everScopeBefore = true;
          if (it.date > p.lastBeforeScope) p.lastBeforeScope = it.date;
          if (it.date >= ymdAdd(start, -365)) p.scopeBefore365 += it.mag;
        }
      }
      if (it.date >= ymdAdd(start, -180) && it.date <= end && it.rootStockGroup && task._groups?.has(normName(it.rootStockGroup))) p.related180 += it.mag;
      if (it.date >= start && it.date <= end) {
        p.inPeriodAny += it.mag;
        if (scoped) {
          p.inPeriodScope.qty += saleQty(it);
          p.inPeriodScope.value += it.mag;
          if (!p.inPeriodScope.first || it.date < p.inPeriodScope.first) p.inPeriodScope.first = it.date;
        }
      }
    }
  }
  let owns = null;
  if (task.assigned_to_user_id) {
    try { const who = shopOwnerResolver(task.firm); const id = Number(task.assigned_to_user_id); owns = (party) => who(party).includes(id); } catch { owns = null; }
  }
  const mine = [...parties.values()].filter((p) => !salesman || p.salesman === salesman || (owns && owns(p.party)));
  return { mine, all: parties };
}

function relatedGroups(task, whs) {
  const inScope = scopeTest(task);
  const groups = new Set();
  for (const wh of whs) for (const meta of wh.itemMeta.values()) if (inScope(meta)) groups.add(normName(meta.rootStockGroup || meta.directStockGroup));
  return groups;
}

export function goalProgress(task, { confirmations = [] } = {}) {
  const goal = task.goal || 'qty';
  const whs = booksFor(task.firm);
  task._groups = relatedGroups(task, whs);
  const { mine } = readBooks(task, whs);
  const opts = task.options || {};
  const minValue = Number(opts.minBillValue ?? profile().money.minBillValue) || 0;
  const minQty = Number(opts.minQty) || 0;
  const dormant = Number(opts.dormantDays) || 90;
  const target = Number(task.target_quantity) || 0;
  const bought = (p) => p.inPeriodScope.value > 0 && p.inPeriodScope.value >= minValue && p.inPeriodScope.qty >= minQty;

  let counted = [];
  let amount = 0;
  if (goal === 'qty') amount = mine.reduce((n, p) => n + p.inPeriodScope.qty, 0);
  else if (goal === 'value') amount = mine.reduce((n, p) => n + p.inPeriodScope.value, 0);
  else if (goal === 'buyers') counted = mine.filter(bought);
  else if (goal === 'new_buyers') counted = mine.filter((p) => bought(p) && !p.everScopeBefore);
  else if (goal === 'reactivate') counted = mine.filter((p) => bought(p) && p.lastBeforeAny && p.lastBeforeAny < ymdAdd(task.period_start, -dormant));
  else if (goal === 'new_retailers') counted = mine.filter((p) => p.firstAny >= task.period_start && p.firstAny <= task.period_end && p.inPeriodAny >= minValue);

  const needsOk = !!opts.accountantConfirms;
  const status = new Map(confirmations.map((c) => [normName(c.party), c.status]));
  const list = counted.map((p) => ({
    party: p.party,
    date: goal === 'new_retailers' ? p.firstAny : p.inPeriodScope.first,
    value: r2(goal === 'new_retailers' ? p.inPeriodAny : p.inPeriodScope.value),
    qty: r2(p.inPeriodScope.qty),
    status: needsOk ? (status.get(normName(p.party)) || 'pending') : 'counted',
  })).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  if (COUNTS_RETAILERS.has(goal)) amount = needsOk ? list.filter((x) => x.status === 'confirmed').length : list.length;
  amount = r2(amount);
  const percent = target > 0 ? Math.min(100, Math.round((amount / target) * 1000) / 10) : 0;
  return {
    ...history(task, whs),
    goal, unit: goal === 'value' ? 'rupees' : COUNTS_RETAILERS.has(goal) ? 'retailers' : 'units',
    done: target > 0 && amount >= target, amount, target, percent,
    soldQty: amount, targetQty: target,
    counted: list, waiting: list.filter((x) => x.status === 'pending').length,
  };
}

export function suggestions(task, { limit = 30 } = {}) {
  const goal = task.goal || 'qty';
  if (goal === 'new_retailers') return { tip: 'New shops are not in Tally yet, so there is no list. Each new retailer billed in the period counts once the accountant confirms it.', rows: [] };
  const whs = booksFor(task.firm);
  task._groups = relatedGroups(task, whs);
  const { mine } = readBooks(task, whs);
  const dormant = Number(task.options?.dormantDays) || 90;
  const cutoff = ymdAdd(task.period_start, -dormant);
  let rows; let tip;
  if (goal === 'new_buyers') {
    rows = mine.filter((p) => !p.everScopeBefore && !(p.inPeriodScope.value > 0)).sort((a, b) => b.related180 - a.related180 || b.value365 - a.value365);
    tip = 'Your retailers who have never bought it -- the ones who buy similar products from us come first.';
  } else if (goal === 'reactivate') {
    rows = mine.filter((p) => p.lastBeforeAny && p.lastBeforeAny < cutoff && !(p.inPeriodAny > 0)).sort((a, b) => b.value365 - a.value365);
    tip = `Your retailers with no bill for ${dormant} days or more, the biggest buyers first.`;
  } else {
    rows = mine.filter((p) => !(p.inPeriodScope.value > 0)).sort((a, b) => b.scopeBefore365 - a.scopeBefore365 || b.related180 - a.related180 || b.value365 - a.value365);
    tip = 'Your retailers who have not bought it yet in this period -- the ones who bought it before come first.';
  }
  return {
    tip, ...history(task, whs),
    rows: rows.slice(0, limit).map((p) => ({
      party: p.party, ...partyInfo(whs, p.party),
      lastBill: p.lastBeforeAny || null, lastBoughtThis: p.lastBeforeScope || null,
      boughtThisBefore: r2(p.scopeBefore365), similar180: r2(p.related180), year: r2(p.value365),
    })),
  };
}

export const countsRetailers = (goal) => COUNTS_RETAILERS.has(goal);

function history(task, whs) {
  const from = whs.map((w) => w.voucherMinDate).filter(Boolean).sort()[0] || null;
  const needs = ['new_buyers', 'new_retailers', 'reactivate'].includes(task.goal);
  const short = needs && (!from || from > ymdAdd(task.period_start, -180));
  return { historyFrom: from, historyShort: short };
}
