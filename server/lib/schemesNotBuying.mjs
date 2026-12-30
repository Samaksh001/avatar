import { resolveWarehouses } from './warehouseRuntime.mjs';
import { normName } from './util.mjs';
import * as Store from './schemeStore.mjs';
import * as Perm from './permissions.mjs';
import * as Assignment from './retailerAssignment.mjs';

const ymd = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
const ymdAddDays = (s, days) => { const d = new Date(Number(s.slice(0, 4)), Number(s.slice(4, 6)) - 1, Number(s.slice(6, 8))); d.setDate(d.getDate() + days); return ymd(d); };

function matchesScheme(scheme, it) {
  const v = normName(scheme.product_filter_value);
  if (scheme.product_filter_type === 'stockGroup') {
    return normName(it.parentStockGroup) === v || normName(it.directStockGroup) === v || normName(it.rootStockGroup) === v;
  }
  return normName(it.name) === v;
}

function applicableSalesman(scheme, salesman) {
  let list = [];
  try { list = JSON.parse(scheme.applicable_salesman || '[]') || []; } catch { list = []; }
  if (!Array.isArray(list) || !list.length) return true;
  return list.some((s) => normName(s) === normName(salesman || ''));
}

function familyOf(scheme, whs) {
  const v = normName(scheme.product_filter_value);
  const groups = new Set();
  const roots = new Set();
  for (const wh of whs) {
    for (const it of wh.items) {
      if (it.cls !== 'SALES' || !matchesScheme(scheme, it)) continue;
      const root = normName(it.rootStockGroup);
      if (scheme.product_filter_type === 'stockGroup') { if (root) roots.add(root); }
      else {
        if (it.directStockGroup) groups.add(normName(it.directStockGroup));
        if (it.parentStockGroup && normName(it.parentStockGroup) !== root) groups.add(normName(it.parentStockGroup));
      }
    }
  }
  if (scheme.product_filter_type === 'stockGroup') {
    if (!roots.size) roots.add(v);
    return { label: [...roots].join(', '), test: (it) => roots.has(normName(it.rootStockGroup)) };
  }
  return {
    label: [...groups].join(', '),
    test: (it) => groups.has(normName(it.directStockGroup)) || groups.has(normName(it.parentStockGroup)),
    empty: !groups.size,
  };
}

const cache = new Map(); 
const TTL_MS = 5 * 60 * 1000;

function compute(scheme, lookbackDays) {
  const whs = resolveWarehouses(scheme.firm);
  const fam = familyOf(scheme, whs);
  if (fam.empty) return { family: '', rows: [], note: 'This product has no bills yet, so its product group is not known.' };
  const start = String(scheme.start_date || '');
  const end = String(scheme.end_date || '');
  const today = ymd(new Date());
  const from = start ? ymdAddDays(start, -lookbackDays) : '';
  const to = end && end < today ? end : today;
  const bought = new Set();   
  const shops = new Map();    
  const skip = new Set();     
  for (const wh of whs) {
    for (const it of wh.items) {
      if (it.cls !== 'SALES' || !it.party) continue;
      const d = String(it.date || '');
      const key = `${wh.name}|${normName(it.party)}`;
      if (matchesScheme(scheme, it) && (!start || d >= start) && (!end || d <= end)) { bought.add(key); continue; }
      if ((from && d < from) || d > to || skip.has(key) || !fam.test(it)) continue;
      let r = shops.get(key);
      if (!r) {
        const salesman = wh.ledgerGroupOf?.(it.party)?.salesmen || '';
        if (!applicableSalesman(scheme, salesman)) { skip.add(key); continue; }
        let phone = '';
        try { const l = wh.ledgers?.get(normName(it.party)); phone = String(l?.mobile || l?.phone || ''); } catch {  }
        r = { firm: wh.name, party: it.party, salesman, phone, familyValue: 0, familyBills: 0, lastFamilyDate: '' };
        shops.set(key, r);
      }
      r.familyValue += Number(it.mag) || 0;
      r.familyBills += 1;
      if (d > r.lastFamilyDate) r.lastFamilyDate = d;
    }
  }
  const rows = [...shops.entries()].filter(([k, r]) => !bought.has(k) && r.familyValue > 0).map(([, r]) => ({ ...r, familyValue: Math.round(r.familyValue) }));
  rows.sort((a, b) => b.familyValue - a.familyValue || a.party.localeCompare(b.party));
  return { family: fam.label, from, to, boughtShops: bought.size, rows };
}

const MAX_ROWS = 500;

export function shopsNotBuyingYet(schemeId, { user, lookbackDays = 180, refresh = false } = {}) {
  const scheme = Store.getScheme(Number(schemeId));
  if (!scheme) throw Object.assign(new Error('Scheme not found'), { status: 404 });
  const hit = cache.get(scheme.id);
  let data = hit && !refresh && Date.now() - hit.at < TTL_MS && hit.key === `${scheme.firm}|${scheme.start_date}|${scheme.end_date}|${scheme.product_filter_type}|${scheme.product_filter_value}` ? hit.data : null;
  if (!data) {
    data = compute(scheme, lookbackDays);
    cache.set(scheme.id, { at: Date.now(), key: `${scheme.firm}|${scheme.start_date}|${scheme.end_date}|${scheme.product_filter_type}|${scheme.product_filter_value}`, data });
  }
  const isSales = user && (user.role === 'Salesman' || user.role === 'Senior Salesman');
  const visibleIds = isSales ? Perm.visibleSalesmanUserIds(user) : null;
  const scoped = Assignment.filterRowsBySalesmanScope(data.rows, visibleIds);
  return {
    ok: true, schemeId: scheme.id, family: data.family, from: data.from || '', to: data.to || '',
    boughtShops: data.boughtShops || 0, note: data.note || '', lookbackDays,
    total: scoped.length, rows: scoped.slice(0, MAX_ROWS),
  };
}
