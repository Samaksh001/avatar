import * as PbStore from '../priceBook/store.mjs';
import * as PbEngine from '../priceBook/engine.mjs';
import { readWorkbook, productsFromWorkbook } from '../priceBook/workbookReader.mjs';
import { todayIndiaYmd } from '../util.mjs';

export const DEFAULTS = Object.freeze({ topN: 25, growthPct: 15, baseMonths: 3, rankMonths: 12, payOn: 'all', baseMode: 'lastYear' });
const SETTINGS_KEY = 'distributionScheme';
const OVERRIDES_KEY = 'distributionSchemeOverrides';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const keyOf = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9%]+/g, ' ').trim();

export function getSettings() {
  return { ...DEFAULTS, ...(PbStore.getSetting(SETTINGS_KEY, {}) || {}) };
}

export function cleanSettings(input = {}) {
  const s = { ...getSettingsSafe(), ...input };
  const int = (v, lo, hi, name) => {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n) || n < lo || n > hi) throw Object.assign(new Error(`${name} must be between ${lo} and ${hi}.`), { status: 400 });
    return n;
  };
  const growth = Number(s.growthPct);
  if (!Number.isFinite(growth) || growth < 0 || growth > 500) throw Object.assign(new Error('Growth target must be between 0% and 500%.'), { status: 400 });
  return {
    topN: int(s.topN, 1, 200, 'Number of top retailers'),
    growthPct: r2(growth),
    baseMonths: int(s.baseMonths, 1, 12, 'Months for the usual level'),
    rankMonths: int(s.rankMonths, 1, 24, 'Months for ranking'),
    payOn: s.payOn === 'extra' ? 'extra' : 'all',
    baseMode: s.baseMode === 'avg' ? 'avg' : 'lastYear',
  };
}

export const overrideKey = (firm, party) => `${firm}|${party}`;
export function getOverrides(ym) {
  const all = PbStore.getSetting(OVERRIDES_KEY, {}) || {};
  return all[ym] || {};
}
export function setOverride(ym, firm, party, patch = {}) {
  if (!/^\d{6}$/.test(String(ym || ''))) throw Object.assign(new Error('Month is needed (YYYYMM).'), { status: 400 });
  if (!firm || !party) throw Object.assign(new Error('Shop is needed.'), { status: 400 });
  const all = PbStore.getSetting(OVERRIDES_KEY, {}) || {};
  const month = { ...(all[ym] || {}) };
  const key = overrideKey(firm, party);
  const cur = { ...(month[key] || {}) };
  for (const f of ['target', 'growthPct', 'bonus']) {
    if (!(f in patch)) continue;
    const v = patch[f];
    if (v === null || v === '' || v === undefined) { delete cur[f]; continue; }
    const n = Number(String(v).replace(/[,\s₹%]/g, ''));
    if (!Number.isFinite(n) || n < 0 || (f === 'growthPct' && n > 500)) throw Object.assign(new Error(`${f === 'target' ? 'Target' : f === 'bonus' ? 'Bonus' : 'Growth %'} must be a number of 0 or more.`), { status: 400 });
    cur[f] = r2(n);
  }
  if (Object.keys(cur).length) month[key] = cur; else delete month[key];
  if (Object.keys(month).length) all[ym] = month; else delete all[ym];
  PbStore.setSetting(OVERRIDES_KEY, all);
  return cur;
}
function getSettingsSafe() { try { return getSettings(); } catch { return { ...DEFAULTS }; } }

export function saveSettings(input) {
  const s = cleanSettings(input);
  PbStore.setSetting(SETTINGS_KEY, s);
  return s;
}

export function distributionIndex() {
  const col = PbStore.listColumns().find((c) => keyOf(c.label) === keyOf(PbEngine.DIST_COLUMN) || /distribut/i.test(c.label));
  const map = new Map();
  if (!col) return { column: null, map };
  for (const c of PbStore.listCells()) {
    if (c.column_id !== col.id) continue;
    const n = Number(String(c.value).replace(/[%\s,]/g, ''));
    if (Number.isFinite(n) && n > 0) map.set(c.product_id, n);
  }
  return { column: col.label, map };
}

export function addMonths(ym, n) {
  const y = Number(ym.slice(0, 4)); const m = Number(ym.slice(4, 6)) - 1 + n;
  const yy = y + Math.floor(m / 12); const mm = ((m % 12) + 12) % 12 + 1;
  return `${yy}${String(mm).padStart(2, '0')}`;
}
const monthEnd = (ym) => { const y = Number(ym.slice(0, 4)); const m = Number(ym.slice(4, 6)); return `${ym}${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`; };

export function computeScheme(lines, { month, settings = DEFAULTS, distOf, today = todayIndiaYmd(), overrides = {} } = {}) {
  const s = { ...DEFAULTS, ...settings };
  const lastYm = addMonths(month, -12);
  const baseFrom = addMonths(month, -s.baseMonths);
  const rankFrom = addMonths(month, -s.rankMonths);
  const shops = new Map();
  const shopOf = (l) => {
    const k = `${l.firm}\u001f${l.party}`;
    if (!shops.has(k)) shops.set(k, { key: k, firm: l.firm, party: l.party, salesman: l.salesman || '(No salesman)', rankSales: 0, lastYear: 0, byMonth: new Map(), now: { all: 0, eligible: 0, dist: 0 } });
    return shops.get(k);
  };
  for (const l of lines) {
    const ym = String(l.date).slice(0, 6);
    if (ym < rankFrom && ym < baseFrom && ym !== lastYm) continue;
    if (ym > month) continue;
    const pct = (l.productId != null && distOf(l.productId)) || 0;
    const eligible = pct > 0 ? l.value : 0;
    const dist = pct > 0 ? (l.value * pct) / (100 + pct) : 0;
    const shop = shopOf(l);
    if (l.salesman) shop.salesman = l.salesman;
    if (l.book && String(l.date) >= (shop.bookDate || '')) { shop.book = l.book; shop.bookDate = String(l.date); }
    if (ym === month) { shop.now.all += l.value; shop.now.eligible += eligible; shop.now.dist += dist; continue; }
    if (ym === lastYm) shop.lastYear += eligible;
    if (ym >= rankFrom) shop.rankSales += l.value;
    if (ym >= baseFrom) {
      const b = shop.byMonth.get(ym) || { eligible: 0 }; b.eligible += eligible; shop.byMonth.set(ym, b);
    }
  }

  const all = [...shops.values()];
  const byFirm = new Map();
  for (const x of all.filter((y) => y.rankSales > 0).sort((a, b) => b.rankSales - a.rankSales)) {
    if (!byFirm.has(x.firm)) byFirm.set(x.firm, []);
    byFirm.get(x.firm).push(x);
  }
  const ranked = [...byFirm.values()].flatMap((list) => list.slice(0, s.topN).map((x, i) => ({ x, i })));
  const topKeys = new Set(ranked.map(({ x }) => x.key));
  const baseMonthsList = Array.from({ length: s.baseMonths }, (_, i) => addMonths(month, -s.baseMonths + i));

  const end = monthEnd(month);
  const daysIn = Number(end.slice(6));
  const dayNow = today.slice(0, 6) === month ? Number(today.slice(6)) : (today > end ? daysIn : 0);
  const elapsed = daysIn ? dayNow / daysIn : 1;

  const top = ranked.map(({ x, i }) => {
    const months = baseMonthsList.map((m) => ({ month: m, eligible: r2(x.byMonth.get(m)?.eligible || 0) }));
    const avg = months.reduce((n, m) => n + m.eligible, 0) / s.baseMonths;
    const useLastYear = s.baseMode !== 'avg' && x.lastYear > 0;
    const usual = useLastYear ? x.lastYear : avg;
    const custom = overrides[overrideKey(x.firm, x.party)] || {};
    const growth = custom.growthPct != null ? custom.growthPct : s.growthPct;
    const target = custom.target != null ? custom.target : usual * (1 + growth / 100);
    const sales = x.now.eligible;
    const qualified = target > 0 && sales >= target;
    const extraShare = sales > 0 ? Math.max(0, sales - usual) / sales : 0;
    const bonusIfMet = custom.bonus != null ? custom.bonus : s.payOn === 'extra' ? x.now.dist * extraShare : x.now.dist;
    const pace = elapsed > 0 && elapsed < 1 ? sales / elapsed : sales;
    return {
      rank: i + 1, firm: x.firm, party: x.party, salesman: x.salesman, book: x.book || '',
      rankSales: r2(x.rankSales), months, usual: r2(usual), target: r2(target),
      basis: useLastYear ? 'lastYear' : 'avg', lastYear: r2(x.lastYear), lastYearMonth: lastYm, average: r2(avg), growthTarget: growth,
      custom: Object.keys(custom).length ? custom : null,
      sales: r2(sales), allSales: r2(x.now.all), growthPct: usual > 0 ? r2(((sales - usual) / usual) * 100) : null,
      toGo: r2(Math.max(0, target - sales)), qualified,
      onPace: usual > 0 && !qualified && pace >= target,
      newShop: usual <= 0 && custom.target == null,
      markup: r2(x.now.dist), bonus: r2(qualified ? bonusIfMet : 0), bonusIfMet: r2(bonusIfMet),
    };
  });

  const bySalesman = new Map();
  let budget = 0; let otherEligible = 0; let otherShops = 0;
  for (const x of all) {
    if (topKeys.has(x.key) || !x.now.dist) continue;
    otherShops++;
    budget += x.now.dist; otherEligible += x.now.eligible;
    const k = x.salesman || '(No salesman)';
    const b = bySalesman.get(k) || { salesman: k, shops: 0, eligible: 0, budget: 0, topShops: [] };
    b.shops++; b.eligible += x.now.eligible; b.budget += x.now.dist;
    b.topShops.push({ firm: x.firm, book: x.book || '', party: x.party, eligible: x.now.eligible, budget: x.now.dist });
    bySalesman.set(k, b);
  }
  const salesmen = [...bySalesman.values()].sort((a, b) => b.budget - a.budget).map((b) => ({
    salesman: b.salesman, shops: b.shops, eligible: r2(b.eligible), budget: r2(b.budget),
    topShops: b.topShops.sort((p, q) => q.budget - p.budget).slice(0, 8).map((t) => ({ ...t, eligible: r2(t.eligible), budget: r2(t.budget) })),
  }));

  const topMarkup = top.reduce((n, t) => n + t.markup, 0);
  const paid = top.reduce((n, t) => n + t.bonus, 0);
  return {
    month, settings: s, elapsedPct: r2(elapsed * 100), baseMonths: baseMonthsList, lastYearMonth: lastYm,
    rankWindow: { from: rankFrom, to: addMonths(month, -1) },
    top,
    totals: {
      topShops: top.length, qualified: top.filter((t) => t.qualified).length, onPace: top.filter((t) => t.onPace).length,
      topMarkup: r2(topMarkup), bonus: r2(paid), kept: r2(topMarkup - paid),
      budget: r2(budget), otherEligible: r2(otherEligible), otherShops,
    },
    salesmen,
  };
}

const cache = new Map();
export function schemeReport({ month, firm = 'all', refresh = false } = {}) {
  const today = todayIndiaYmd();
  const ym = /^\d{6}$/.test(String(month || '')) ? String(month) : today.slice(0, 6);
  const settings = getSettings();
  const dist = distributionIndex();
  const overrides = getOverrides(ym);
  const ck = `${ym}|${firm}|${JSON.stringify(settings)}|${JSON.stringify(overrides)}|${dist.map.size}`;
  const hit = cache.get(ck);
  if (!refresh && hit && Date.now() - hit.at < 10 * 60_000) return hit.out;
  const from = `${addMonths(ym, -Math.max(settings.rankMonths, settings.baseMonths, 12))}01`;
  const to = monthEnd(ym) < today ? monthEnd(ym) : today;
  const lines = [];
  const m = PbEngine.margins({
    from, to, firm, traded: false,
    onLine: (l) => lines.push({ firm: l.firm, party: l.party, salesman: l.salesman, date: l.date, value: l.value, productId: l.productId, book: l.book }),
  });
  const out = {
    ...computeScheme(lines, { month: ym, settings, distOf: (id) => dist.map.get(id) || 0, today, overrides }),
    firm, column: dist.column, productsWithMarkup: dist.map.size,
    books: m.books, loading: m.loading || [],
  };
  if (!(m.loading && m.loading.length)) { cache.set(ck, { at: Date.now(), out }); while (cache.size > 12) cache.delete(cache.keys().next().value); }
  return out;
}
export function clearCache() { cache.clear(); }

export function fillFromWorkbook(buffer, { by } = {}) {
  const rows = productsFromWorkbook(readWorkbook(buffer)).filter((r) => r.distPct != null);
  if (!rows.length) throw Object.assign(new Error('No "4% DISTRIBUTION" column was found in that workbook.'), { status: 400 });
  const products = PbStore.listProducts().filter((p) => p.active);
  const bySource = new Map(products.map((p) => [p.source, p]));
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const byCodeName = new Map(products.map((p) => [`${p.sheet}|${p.code}|${norm(p.name)}`, p]));
  let col = PbStore.listColumns().find((c) => keyOf(c.label) === keyOf(PbEngine.DIST_COLUMN));
  const colId = col ? col.id : PbStore.addColumn({ label: PbEngine.DIST_COLUMN, kind: 'number' }, { by });
  const edits = []; const used = new Set(); let unmatched = 0;
  for (const r of rows) {
    let p = bySource.get(`${r.sheet}!${r.sourceRow}`);
    if (p && p.code && r.code && p.code !== r.code) p = null;
    if (!p) p = byCodeName.get(`${r.sheet}|${r.code}|${norm(r.name)}`);
    if (!p || used.has(p.id)) { unmatched++; continue; }
    used.add(p.id);
    edits.push({ productId: p.id, field: `col:${colId}`, value: String(r.distPct) });
  }
  const res = PbStore.applyEdits(edits, { by, label: 'Distribution % from the price sheet' });
  clearCache();
  return { ok: true, rows: rows.length, matched: edits.length, unmatched, withMarkup: rows.filter((r) => r.distPct > 0).length, changed: res?.changed ?? null };
}
