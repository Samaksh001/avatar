import { isReplacementType, companyOf, familyOfItem, shopCore, undoNotes } from '../productHealth.mjs';
import { ownFirmTest } from '../ownParties.mjs'; 
import { isAvatarRootGroup, isAvatarItem } from '../util.mjs';
import { hasOwnBrand } from '../companyProfileCore.mjs';
import { backPer100, isAvatarLine } from '../replacementRatio.mjs';
import { saleQty } from '../salesValue.mjs';

const round = (n) => Math.round(Number(n) || 0);
const r1 = (n) => Math.round(n * 10) / 10;
const ms = (d) => Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8));
const ymd = (d) => String(d || '').replace(/-/g, '').slice(0, 8);

export const monthsBack = (s, n) => { const d = new Date(Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1 - n, 1)); return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${s.slice(6, 8)}`; };
export const yearBack = (s) => String(Number(s) - 10000);
const monthsIn = (from, to) => Math.max(0.5, (ms(to) - ms(from) + 864e5) / (30.44 * 864e5));

export function levelsOf(f) {
  const path = String(f.stockGroupPath || '').split(' / ').map((x) => x.trim()).filter(Boolean);
  const top = f.rootStockGroup && f.rootStockGroup !== '(Ungrouped)' ? f.rootStockGroup : (path[0] || f.directStockGroup || '');
  const group = path[1] || (f.directStockGroup && f.directStockGroup !== top ? f.directStockGroup : top || '(no group)');
  const sub = path.length > 2 ? path[path.length - 1] : '—';
  return { group, sub, avatar: !hasOwnBrand() || isAvatarRootGroup(top) || isAvatarRootGroup(path[0]) };
}

export const FEW = 20;
export const per100 = (replQ, baseQ, months, before = 12) => {
  if (!(baseQ > 0 && months > 0)) return null;
  const v = backPer100({ back: replQ, sold: baseQ, months, monthsBefore: before });
  return v == null ? null : r1(v);
};
export function monthsBefore(first, from) {
  if (!from || !first) return 0;
  if (first >= from) return 0;
  const start = monthsBack(from, 12);
  if (first <= start || ms(first) - ms(start) <= 7 * 864e5) return 12;
  return Math.min(12, Math.max(0, (ms(from) - ms(first)) / (30.44 * 864e5)));
}
export function monthsBeforeIn(lines, from) {
  let first = null;
  for (const l of lines) if (l.kind !== 'REPL' && !l.inPeriod && (!first || l.d < first)) first = l.d;
  return monthsBefore(first, from);
}
export function booksStart(books) {
  const out = {};
  for (const wh of books || []) {
    const co = companyOf(wh.name);
    for (const f of wh.items || []) {
      const d = ymd(f.date); if (!/^\d{8}$/.test(d)) continue;
      if (!out[co] || d < out[co]) out[co] = d;
      if (!out.all || d < out.all) out.all = d;
    }
  }
  return out;
}

export function serviceLines(books, until, { from, to, company = 'all', coster = null } = {}) {
  const isOwnCompany = ownFirmTest();
  const lines = []; const seen = new Map();
  const start = from ? monthsBack(from, 12) : null;
  const famCache = new Map();
  const famOf = (f) => { const k = `${f.stockGroupPath}\u001f${f.name}`; if (!famCache.has(k)) famCache.set(k, familyOfItem(f.stockGroupPath, f.name)); return famCache.get(k); };
  const buyCache = new Map();
  const costOf = (wh, f, qty, amt) => {
    const k = `${wh.name}|${f.name}|${ymd(f.date).slice(0, 6)}`;
    if (!buyCache.has(k)) buyCache.set(k, coster(wh.name, f));
    const c = buyCache.get(k); const ratio = c && qty > 0 && amt > 0 ? c.unit / (amt / qty) : null;
    return c && (ratio == null || (ratio >= 0.25 && ratio <= 2.5)) ? c : null;
  };
  for (const wh of books || []) {
    const co = companyOf(wh.name);
    if (company !== 'all' && co !== company) continue;
    const last = until?.get?.(wh.name) || '99991231';
    for (const f of wh.items || []) {
      const d = ymd(f.date);
      if (d > last || (start && d < start) || (to && d > to)) continue;
      const repl = isReplacementType(f.voucherType);
      if (repl && Number(f.signed) > 0) continue;
      if (!repl && f.cls !== 'SALES') continue;
      if (isOwnCompany(f.party)) continue;
      const lv = levelsOf(f);
      if (!isAvatarLine(f, wh.name, coster?.linked)) continue;
      const k = `${co}|${d}|${f.voucherNo}|${f.party}|${f.name}|${f.mag}`;
      if (seen.has(k) && seen.get(k) !== wh.name) continue; seen.set(k, wh.name);
      const qty = repl ? Math.abs(Number(f.qty) || 0) : saleQty(f); const amt = repl ? Math.abs(Number(f.mag) || 0) : Number(f.mag) || 0;
      const fam = famOf(f);
      const l = { book: wh.name, company: co, d, inPeriod: !from || d >= from, vid: f.voucherId, vno: f.voucherNo, kind: repl ? 'REPL' : 'SALES', party: f.party || '', item: f.name, qty, amt, group: lv.group, sub: lv.sub, family: fam?.family || null, spare: !!fam?.spare };
      if (!repl && coster && l.inPeriod) { const c = costOf(wh, f, Math.abs(qty), Math.abs(amt)); if (c) l.buyUnit = c.unit; }
      if (repl && coster) {
        const c = coster(wh.name, f);
        const ratio = c && qty > 0 && amt > 0 ? c.unit / (amt / qty) : null;
        if (c && (ratio == null || (ratio >= 0.25 && ratio <= 2.5))) { l.unitCost = c.unit; l.costSource = c.source; }
      }
      lines.push(l);
    }
  }
  const corrections = undoNotes(lines);
  for (const l of lines) l.correction = l.kind === 'REPL' && corrections.has(`${l.book}|${l.vid}`);
  const starts = booksStart((books || []).filter((wh) => company === 'all' || companyOf(wh.name) === company));
  Object.defineProperty(lines, 'booksFrom', { value: starts.all || null, enumerable: false });
  return lines;
}

const NOT_A_RETURN = /\bshort|less (qty|pcs|pieces|maal)|\bextra\b|excess|rate diff|\bgst\b|scheme|incentive|discount|wrong (rate|bill)/i;
export function supplierReturns(books, until, { from, to, coster = null } = {}) {
  const isOwnCompany = ownFirmTest();
  const lyFrom = yearBack(from); const lyTo = yearBack(to);
  const notes = new Map();
  for (const wh of books || []) {
    const co = companyOf(wh.name); const last = until?.get?.(wh.name) || '99991231';
    const vOf = (id) => (wh.voucherById?.get ? wh.voucherById.get(id) : wh.voucherById?.[id]) || null;
    for (const f of wh.items || []) {
      if (f.cls !== 'DEBIT_NOTE' && !/debit note/i.test(f.voucherType || '')) continue;
      const d = ymd(f.date);
      if (d > last || !((d >= from && d <= to) || (d >= lyFrom && d <= lyTo))) continue;
      if (!f.party || isOwnCompany(f.party) || /^\s*\d{4,}\b/.test(f.party) || /misc\s*exp/i.test(f.name)) continue;
      const qty = Math.abs(Number(f.qty) || 0); if (!qty) continue;
      if (!levelsOf(f).avatar && !isAvatarItem(f) && !coster?.linked?.(wh.name, f.name)) continue;
      const narration = vOf(f.voucherId)?.narration || '';
      if (NOT_A_RETURN.test(narration)) continue;
      const k = `${wh.name}|${f.voucherId}`; let o = notes.get(k);
      if (!o) notes.set(k, o = { date: d, note: f.voucherNo, type: f.voucherType, company: co, party: f.party, narration: narration.slice(0, 160), pieces: 0, value: 0, items: new Set(), byItem: {}, inPeriod: d >= from && d <= to });
      o.pieces += qty; o.value += Math.abs(Number(f.mag) || 0); o.items.add(f.name);
      const fam = familyOfItem(f.stockGroupPath, f.name); const bi = o.byItem[f.name] ||= { family: fam?.family || null, group: levelsOf(f).group, pieces: 0, value: 0 };
      bi.pieces += qty; bi.value += Math.abs(Number(f.mag) || 0);
    }
  }
  const list = [...notes.values()].map((o) => ({ ...o, value: round(o.value), items: [...o.items].slice(0, 4) })).sort((a, b) => b.date.localeCompare(a.date));
  return list;
}
export const recoveredOf = (list, company = 'all') => {
  const mine = list.filter((o) => company === 'all' || o.company === company);
  const now = mine.filter((o) => o.inPeriod);
  const byItem = {};
  for (const o of now) for (const [item, x] of Object.entries(o.byItem || {})) { const b = byItem[item] ||= { family: x.family, group: x.group, pieces: 0, value: 0 }; b.pieces += x.pieces; b.value += x.value; }
  const byMonth = {};
  for (const o of mine) byMonth[o.date.slice(0, 6)] = (byMonth[o.date.slice(0, 6)] || 0) + o.value;
  return { value: round(now.reduce((a, o) => a + o.value, 0)), pieces: round(now.reduce((a, o) => a + o.pieces, 0)), last: round(mine.filter((o) => !o.inPeriod).reduce((a, o) => a + o.value, 0)), notes: now.slice(0, 60).map(({ byItem: _b, ...n }) => n), byItem, byMonth };
};

export function costLines(lines) {
  let c = 0; let v = 0;
  for (const l of lines) if (l.kind === 'REPL' && !l.correction && l.unitCost != null && l.amt > 0) { c += l.unitCost * l.qty; v += l.amt; }
  const ratio = v > 0 ? c / v : 0.75;
  for (const l of lines) if (l.kind === 'REPL') { l.estimated = l.unitCost == null; l.cost = l.estimated ? l.amt * ratio : l.unitCost * l.qty; }
  return r1(ratio * 100);
}

const blank = () => ({ soldQ: 0, soldV: 0, baseQ: 0, prevQ: 0, replQ: 0, replV: 0, cost: 0, estQ: 0 });
const addLine = (o, l) => {
  if (l.kind === 'REPL') { if (l.inPeriod) { o.replQ += l.qty; o.replV += l.amt; o.cost += l.cost; if (l.estimated) o.estQ += l.qty; } return; }
  o.baseQ += l.qty;
  if (l.inPeriod) { o.soldQ += l.qty; o.soldV += l.amt; } else o.prevQ += l.qty;
};
const finish = (o, months, before = 12) => {
  const fell = o.prevQ >= FEW && months > 0 && before > 0 && o.soldQ / months < 0.5 * (o.prevQ / before);
  return { ...o, soldV: round(o.soldV), replV: round(o.replV), cost: round(o.cost), replPer100: o.baseQ >= FEW && o.replQ <= o.baseQ ? per100(o.replQ, o.baseQ, months, before) : null,
    periodPer100: o.soldQ >= FEW && o.replQ <= o.soldQ ? per100(o.replQ, o.soldQ, months, 0) : null, ...(o.replQ > o.baseQ ? { older: true } : {}), costPctOfSales: o.soldV ? r1(o.cost / o.soldV * 100) : null, ...(fell ? { salesFell: true } : {}) };
};

export function serviceCost(lines, jobs = [], { from, to, running = null, recovered = null, target = null, today = null, costRatioPct = null, booksFrom = null, townOf = () => '', salesmanOf = () => '' } = {}) {
  const pFrom = from; const pTo = to;
  const months = monthsIn(pFrom, pTo);
  const lyFrom = yearBack(pFrom); const lyTo = yearBack(pTo);
  const costRatio = costRatioPct ?? costLines(lines);
  const good = lines.filter((l) => !l.correction);
  const first = booksFrom || lines.booksFrom || null;
  const before = first ? monthsBefore(first, pFrom) : monthsBeforeIn(good, pFrom);

  const tree = new Map();
  const node = (map, key) => { let o = map.get(key); if (!o) map.set(key, o = { key, ...blank(), children: new Map() }); return o; };
  const total = blank();
  for (const l of good) {
    addLine(total, l);
    const g = node(tree, l.group); const s = node(g.children, l.sub); const i = node(s.children, l.item);
    for (const o of [g, s, i]) addLine(o, l);
  }
  const out = (map, depth, path) => [...map.values()].map(({ children, ...o }) => ({ ...finish(o, months, before), ...(depth < 2 ? { children: out(children, depth + 1, [...path, o.key]) } : { path }) }))
    .filter((o) => o.replQ > 0 || o.soldQ > 0).sort((a, b) => b.cost - a.cost || b.soldV - a.soldV);
  const groups = out(tree, 0, []);
  const all = finish(total, months, before);

  const inP = (c) => c.date >= pFrom && c.date <= pTo; const inLY = (c) => c.date >= lyFrom && c.date <= lyTo;
  const share = (c) => (Number.isFinite(c.share) ? c.share : 1);
  const repairs = jobs.filter((c) => !c.install && c.outcome !== 'Not reached / cancelled');
  const installs = jobs.filter((c) => c.install);
  const feeSum = (list) => list.reduce((a, c) => a + (c.fee || 0) * share(c), 0);
  const jobSum = (list) => list.reduce((a, c) => a + share(c), 0);
  const pieces = (c) => Math.max(1, Number(c.units) || 1);
  const pieceSum = (list) => list.reduce((a, c) => a + pieces(c) * share(c), 0);
  const service = { jobs: round(jobSum(repairs.filter(inP))), pieces: round(pieceSum(repairs.filter(inP))), fees: round(feeSum(repairs.filter(inP))), shared: round(jobSum(repairs.filter((c) => inP(c) && share(c) < 1))) };
  const rateOf = (c) => (Number.isFinite(c.rate) ? c.rate : round((c.fee || 0) / pieces(c)));
  const feeCounts = new Map(); for (const c of repairs.filter((x) => inP(x) && x.status !== 'Pending')) { const k = rateOf(c); const o = feeCounts.get(k) || { fee: k, jobs: 0, pieces: 0 }; o.jobs += 1; o.pieces += pieces(c); feeCounts.set(k, o); }
  service.feeRates = [...feeCounts.values()].sort((a, b) => b.pieces - a.pieces);
  const installsNow = installs.filter(inP);
  const byKey = (list, keyOf) => { const m = new Map(); for (const c of list) { const k = keyOf(c); const o = m.get(k) || { key: k, jobs: 0, units: 0, fees: 0 }; o.jobs += share(c); o.units += pieces(c) * share(c); o.fees += (c.fee || 0) * share(c); m.set(k, o); } return [...m.values()].map((o) => ({ ...o, jobs: round(o.jobs), units: round(o.units), fees: round(o.fees) })).sort((a, b) => b.units - a.units); };
  const installation = {
    jobs: round(jobSum(installsNow)), units: round(pieceSum(installsNow)), fees: round(feeSum(installsNow)),
    last: { jobs: round(jobSum(installs.filter(inLY))), units: round(pieceSum(installs.filter(inLY))), fees: round(feeSum(installs.filter(inLY))) },
    byFamily: byKey(installsNow, (c) => c.family || '(product not known)').slice(0, 12),
    byCentre: byKey(installsNow, (c) => c.centre || '(no centre)'),
  };

  const runItems = (running?.items || []).filter((x) => !x.check);
  const runNow = round(runItems.reduce((a, x) => a + (x.amount || 0), 0));
  const runLast = round(runItems.reduce((a, x) => a + (x.last || 0), 0));
  const back = round(recovered?.value || 0); const backLast = round(recovered?.last || 0);
  const ly = blank(); for (const l of good) if (l.d >= lyFrom && l.d <= lyTo) addLine(ly, { ...l, inPeriod: true });
  const lyFees = round(feeSum(repairs.filter(inLY)));
  const value = round(all.cost - back + service.fees + runNow);
  const lastValue = round(ly.cost - backLast + lyFees + runLast);
  const pct = (v, s) => (s > 0 ? r1(v / s * 100) : null);
  let forecast = null;
  if (pFrom.slice(4) === '0401' && today && pTo >= today) {
    const fyEnd = `${Number(pFrom.slice(0, 4)) + 1}0331`;
    const done = (ms(pTo) - ms(pFrom)) / 864e5 + 1; const whole = (ms(fyEnd) - ms(pFrom)) / 864e5 + 1;
    if (done >= 30) forecast = { to: fyEnd, value: round(value * whole / done), sales: round(all.soldV * whole / done) };
  }

  const mon = new Map();
  const mo = (m) => { let o = mon.get(m); if (!o) mon.set(m, o = { month: m, sales: 0, soldQ: 0, replQ: 0, repl: 0, back: 0, fees: 0, running: 0 }); return o; };
  for (let m = pFrom.slice(0, 6); m <= pTo.slice(0, 6); m = monthsBack(`${m}01`, -1).slice(0, 6)) { mo(m); mo(yearBack(`${m}01`).slice(0, 6)); }
  for (const l of good) {
    if (!((l.d >= pFrom && l.d <= pTo) || (l.d >= lyFrom && l.d <= lyTo))) continue;
    const o = mo(l.d.slice(0, 6));
    if (l.kind === 'REPL') { o.replQ += l.qty; o.repl += l.cost; } else { o.sales += l.amt; if (!l.spare) o.soldQ += l.qty; }
  }
  for (const c of repairs) if (inP(c) || inLY(c)) mo(c.date.slice(0, 6)).fees += (c.fee || 0) * share(c);
  for (const x of runItems) for (const [m, a] of Object.entries(x.byMonth || {})) if (mon.has(m)) mon.get(m).running += a;
  for (const [m, a] of Object.entries(recovered?.byMonth || {})) if (mon.has(m)) mon.get(m).back += a;
  const fin = (o) => { const cost = o.repl - o.back + o.fees + o.running; return { ...o, sales: round(o.sales), repl: round(o.repl), back: round(o.back), fees: round(o.fees), running: round(o.running), cost: round(cost), pct: pct(cost, o.sales) }; };
  const trend = [];
  for (let m = pFrom.slice(0, 6); m <= pTo.slice(0, 6); m = monthsBack(`${m}01`, -1).slice(0, 6)) trend.push({ ...fin(mon.get(m)), last: fin(mon.get(yearBack(`${m}01`).slice(0, 6))), part: m === pTo.slice(0, 6) && pTo.slice(6) < '28' });

  const leaves = [];
  const walk = (list, path) => { for (const o of list) { if (o.children) walk(o.children, [...path, o]); else leaves.push({ ...o, parent: path[path.length - 1] }); } };
  walk(groups, []);
  const byItem = new Map();
  for (const o of leaves) {
    const x = byItem.get(o.key);
    if (!x) { byItem.set(o.key, { ...o }); continue; }
    for (const k of ['soldQ', 'soldV', 'baseQ', 'prevQ', 'replQ', 'replV', 'cost', 'estQ']) x[k] = (x[k] || 0) + (o[k] || 0);
    x.replPer100 = x.baseQ >= FEW && x.replQ <= x.baseQ ? per100(x.replQ, x.baseQ, months, before) : null;
    x.older = x.replQ > x.baseQ;
    x.salesFell = x.prevQ >= FEW && before > 0 && x.soldQ / months < 0.5 * (x.prevQ / before);
  }
  const bar = all.replPer100 || 0;
  const act = [...byItem.values()].filter((o) => o.replQ >= 5 && o.baseQ >= FEW && o.replPer100 != null && (o.replPer100 >= Math.max(5, bar * 1.5) || o.replPer100 >= 15))
    .sort((a, b) => b.cost - a.cost).slice(0, 10)
    .map((o) => ({ item: o.key, path: (o.path || []).filter((x) => x && x !== '—'), soldQ: o.soldQ, baseQ: o.baseQ, prevQ: o.prevQ, replQ: o.replQ, cost: o.cost, replPer100: o.replPer100, groupPer100: o.parent?.replPer100 ?? null, salesFell: !!o.salesFell }));

  const shops = new Map();
  for (const l of good) {
    if (!l.party) continue;
    const k = `${l.company}|${l.party}`; let o = shops.get(k);
    if (!o) shops.set(k, o = { key: k, shop: l.party, company: l.company, town: townOf(l), salesman: salesmanOf(l), ...blank() });
    addLine(o, l);
  }
  const shopList = [...shops.values()].map((o) => finish(o, months, before));
  const roll = (field) => {
    const m = new Map();
    for (const s of shopList) { const k = s[field] || '(not known)'; let o = m.get(k); if (!o) m.set(k, o = { key: k, shops: 0, ...blank() }); o.shops += s.replQ > 0 ? 1 : 0; for (const f of Object.keys(blank())) o[f] += s[f]; }
    return [...m.values()].map((o) => finish(o, months, before)).filter((o) => o.replQ > 0).sort((a, b) => b.cost - a.cost);
  };
  const hot = (s) => s.replPer100 != null && bar > 0 && s.replPer100 >= bar * 2 && s.replQ >= 10;
  const shopsOut = shopList.filter((s) => s.replQ > 0).sort((a, b) => b.cost - a.cost).slice(0, 60).map((s) => ({ ...s, high: hot(s) }));

  const centres = new Map(); const reasons = new Map();
  const centreOf = (c) => { const k = c.centre || '(no centre)'; let o = centres.get(k); if (!o) centres.set(k, o = { centre: k, jobs: 0, pieces: 0, fees: 0, repaired: 0, swapped: 0, pending: 0, otherWhat: new Map(), days: [], installs: 0, installPieces: 0, installFees: 0 }); return o; };
  for (const c of repairs.filter(inP)) {
    const o = centreOf(c);
    o.jobs += share(c); o.pieces += pieces(c) * share(c); o.fees += (c.fee || 0) * share(c);
    if (c.outcome === 'Repaired') o.repaired += share(c); else if (c.outcome === 'Replaced (tag)') o.swapped += share(c); else if (c.outcome === 'Pending') { o.pending += share(c); o.pendingJobs = (o.pendingJobs || 0) + 1; }
    else { const w = c.outcome || 'Done (no detail)'; o.otherWhat.set(w, (o.otherWhat.get(w) || 0) + share(c)); }
    if (c.resolved && c.resolved >= c.date) o.days.push((ms(c.resolved) - ms(c.date)) / 864e5);
    const fam = c.family || '(product not known)'; let r = reasons.get(fam);
    if (!r) reasons.set(fam, r = { family: fam, jobs: 0, pieces: 0, what: new Map() });
    r.jobs += 1; r.pieces += pieces(c); const w = c.part ? `Repaired: ${c.part}` : c.outcome || 'Done (no detail)'; r.what.set(w, (r.what.get(w) || 0) + 1);
  }
  for (const c of installsNow) { const o = centreOf(c); o.installs += share(c); o.installPieces += pieces(c) * share(c); o.installFees += (c.fee || 0) * share(c); }
  const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return r1(s[Math.floor(s.length / 2)]); };
  const centreList = [...centres.values()].map(({ days, otherWhat, ...o }) => ({ ...o, jobs: round(o.jobs), repaired: round(o.repaired), swapped: round(o.swapped), pending: round(o.pending),
    other: Math.max(0, round(o.jobs) - round(o.repaired) - round(o.swapped) - round(o.pending)),
    otherWhat: [...otherWhat].map(([what, n]) => ({ what, n: round(n) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n), pieces: round(o.pieces), fees: round(o.fees), perJob: o.jobs ? round(o.fees / o.jobs) : null, perPiece: o.pieces ? round(o.fees / o.pieces) : null, installs: round(o.installs), installPieces: round(o.installPieces), installFees: round(o.installFees), medianDays: median(days) })).sort((a, b) => b.fees - a.fees || b.installFees - a.installFees);
  const reasonList = [...reasons.values()].map((r) => ({ family: r.family, jobs: r.jobs, pieces: r.pieces, what: [...r.what].map(([what, n]) => ({ what, n })).sort((a, b) => b.n - a.n).slice(0, 5) })).sort((a, b) => b.jobs - a.jobs).slice(0, 12);

  const corr = lines.filter((l) => l.correction && l.inPeriod);
  const products = productPrices(good, repairs.filter(inP), { months, before, recovered, running: runNow, share });
  return {
    period: { from: pFrom, to: pTo, baseFrom: before > 0 ? monthsBack(pFrom, Math.round(before)) : pFrom, before: r1(before), months: r1(months), lastFrom: lyFrom, lastTo: lyTo },
    answer: {
      value, sales: all.soldV, pct: pct(value, all.soldV), target,
      parts: { replacements: all.cost, recovered: back, serviceFees: service.fees, running: runNow, billValue: all.replV },
      last: { value: lastValue, sales: round(ly.soldV), pct: pct(lastValue, ly.soldV), replacements: round(ly.cost), serviceFees: lyFees, running: runLast, replQ: ly.replQ },
      forecast,
    },
    total: all, groups, act, trend, service, installation, products,
    running: running ? { items: (running.items || []).map(({ byMonth, ...x }) => ({ ...x, amount: round(x.amount), last: round(x.last) })) } : null,
    recovered,
    shops: shopsOut, towns: roll('town').slice(0, 30), salesmen: roll('salesman'),
    centres: centreList, reasons: reasonList,
    costs: { ratioPct: costRatio, estimatedPieces: all.estQ, fromBook: round(good.filter((l) => l.kind === 'REPL' && l.inPeriod && l.costSource === 'book').reduce((a, l) => a + l.qty, 0)), fromPurchase: round(good.filter((l) => l.kind === 'REPL' && l.inPeriod && l.costSource === 'purchase').reduce((a, l) => a + l.qty, 0)) },
    corrections: { notes: new Set(corr.map((l) => `${l.book}|${l.vid}`)).size, units: corr.reduce((a, l) => a + l.qty, 0), value: round(corr.reduce((a, l) => a + l.amt, 0)) },
    books: [...new Set(lines.map((l) => l.book))],
  };
}

export function buyHistory(books, until, { item = null, shop = null } = {}) {
  const isOwnCompany = ownFirmTest();
  const party = shop ? shop.slice(shop.indexOf('|') + 1) : null;
  const core = party ? shopCore(party) : null;
  if (!item && !core) return null;
  let path = null;
  if (item) for (const wh of books || []) { const f = (wh.items || []).find((x) => x.name === item && x.stockGroupPath); if (f) { path = f.stockGroupPath; break; } }
  const cores = new Map(); const coreOf = (p) => { let c = cores.get(p); if (c == null) cores.set(p, c = shopCore(p)); return c; };
  const lines = []; const seen = new Map(); let since = null;
  for (const wh of books || []) {
    const co = companyOf(wh.name); const last = until?.get?.(wh.name) || '99991231';
    for (const f of wh.items || []) {
      if (f.cls !== 'SALES' || isReplacementType(f.voucherType)) continue;
      const d = ymd(f.date); if (d > last) continue;
      if (!since || d < since) since = d;
      if (item ? f.name !== item && (!path || f.stockGroupPath !== path) : coreOf(f.party || '') !== core) continue;
      if (isOwnCompany(f.party)) continue;
      const k = `${co}|${d}|${f.voucherNo}|${f.party}|${f.name}|${f.mag}`;
      if (seen.has(k) && seen.get(k) !== wh.name) continue; seen.set(k, wh.name);
      lines.push({ company: co, party: f.party || '', core: coreOf(f.party || ''), item: f.name, d, qty: Math.abs(Number(f.qty) || 0), bill: `${wh.name}|${f.voucherId}` });
    }
  }
  return { lines, since, path };
}

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const COST_FROM = { book: 'Price Book', purchase: 'Last purchase' };
export function exportLists(lines, jobs = [], { from, to, townOf = () => '' } = {}) {
  const notes = lines.filter((l) => l.kind === 'REPL' && l.inPeriod && (!to || l.d <= to)).map((l) => ({
    date: l.d, note: l.vno, company: l.company, book: l.book, shop: l.party, town: townOf(l) || '', item: l.item,
    group: l.group || '', sub: l.sub || '', product: l.family || '', spare: !!l.spare, qty: l.qty, value: r2(l.amt),
    unitCost: l.qty ? r2((l.cost || 0) / l.qty) : null, cost: r2(l.cost),
    costFrom: l.estimated ? 'Average of the notes (no cost on record)' : COST_FROM[l.costSource] || l.costSource || '',
    counted: !l.correction,
  })).sort((a, b) => a.date.localeCompare(b.date) || String(a.note).localeCompare(String(b.note)) || a.item.localeCompare(b.item));
  const inP = (c) => c.date >= from && c.date <= to;
  const jobList = jobs.filter(inP).map((c) => {
    const share = Number.isFinite(c.share) ? c.share : 1;
    const cancelled = !c.install && c.outcome === 'Not reached / cancelled';
    const written = !Number.isFinite(c.rate);
    return {
      date: c.date, ref: c.ref || '', kind: c.install ? 'Installation' : cancelled ? 'Cancelled' : 'Repair',
      product: c.product || '', family: c.family || '', units: Math.max(1, Number(c.units) || 1),
      rate: written ? null : c.rate, written: written ? r2(c.fee) : null, fee: r2(c.fee), share: r2(share), counted: cancelled ? 0 : r2((c.fee || 0) * share),
      centre: c.centre || '', town: c.town || '', shop: c.party || c.dealer || '', customer: c.customer || '',
      outcome: c.outcome || '', status: c.status || '', resolved: c.resolved || null, company: c.company || '', source: c.source || '',
    };
  }).sort((a, b) => a.date.localeCompare(b.date) || a.ref.localeCompare(b.ref));
  return { notes, jobs: jobList };
}

export function lineDetail(lines, { item = null, shop = null, from, to, townOf = () => '', history = null } = {}) {
  const mine = lines.filter((l) => !l.correction && l.inPeriod && l.d >= from && l.d <= to && (!item || l.item === item) && (!shop || `${l.company}|${l.party}` === shop));
  const notes = new Map();
  for (const l of mine.filter((x) => x.kind === 'REPL')) {
    const k = `${l.book}|${l.vid}`; let o = notes.get(k);
    if (!o) notes.set(k, o = { date: l.d, note: l.vno, company: l.company, shop: l.party, town: townOf(l), book: l.book, vid: l.vid, items: new Set(), qty: 0, value: 0, cost: 0 });
    o.items.add(l.item); o.qty += l.qty; o.value += l.amt; o.cost += l.cost || 0;
  }
  const by = new Map();
  for (const l of mine) {
    const k = item ? `${l.company}|${l.party}` : l.item; let o = by.get(k);
    if (!o) by.set(k, o = { key: item ? l.party : l.item, company: l.company, ...(item ? { party: l.party, town: townOf(l) } : {}), soldQ: 0, replQ: 0, cost: 0 });
    if (l.kind === 'REPL') { o.replQ += l.qty; o.cost += l.cost || 0; } else o.soldQ += l.qty;
  }
  const H = history?.lines || null;
  const byParty = new Map(); const byCore = new Map();
  const push = (m, k, v) => { const a = m.get(k); if (a) a.push(v); else m.set(k, [v]); };
  if (H) for (const h of H) { push(byParty, `${h.company}|${h.party}`, h); if (h.core) push(byCore, h.core, h); }
  const shopCo = shop ? shop.slice(0, shop.indexOf('|')) : null; const shopParty = shop ? shop.slice(shop.indexOf('|') + 1) : null;
  const sum = (a, f) => a.reduce((s, h) => s + (f(h) ? h.qty : 0), 0);
  const elsewhere = (company, party) => { const core = shopCore(party); return (core ? byCore.get(core) || [] : []).filter((h) => !(h.company === company && h.party === party)); };
  const bought = (company, party, it) => {
    const own = byParty.get(`${company}|${party}`) || []; const other = elsewhere(company, party);
    const last = [...own, ...other].filter((h) => h.item === it).reduce((b, h) => (!b || h.d > b.d ? h : b), null);
    return {
      beforeQ: sum(own, (h) => h.item === it && h.d < from),
      otherQ: sum(other, (h) => h.item === it),
      ...(item ? { groupQ: sum([...own, ...other], (h) => h.item !== it) } : {}),
      lastBought: last ? { date: last.d, company: last.company, party: last.party } : null,
      ...(other.some((h) => h.item === it) ? { otherAs: [...new Set(other.filter((h) => h.item === it).map((h) => `${h.company} · ${h.party}`))].slice(0, 3) } : {}),
    };
  };
  let shopBills = null;
  if (H && shop) {
    const own = byParty.get(shop) || []; const other = elsewhere(shopCo, shopParty);
    const facts = (a) => (a.length ? { bills: new Set(a.map((h) => h.bill)).size, first: a.reduce((m, h) => (h.d < m ? h.d : m), a[0].d), last: a.reduce((m, h) => (h.d > m ? h.d : m), a[0].d) } : { bills: 0 });
    const ledgers = new Map(); for (const h of other) { const k = `${h.company}|${h.party}`; push(ledgers, k, h); }
    shopBills = { ...facts(own), others: [...ledgers.entries()].map(([k, a]) => ({ company: k.slice(0, k.indexOf('|')), party: k.slice(k.indexOf('|') + 1), ...facts(a) })).sort((a, b) => b.bills - a.bills).slice(0, 6) };
  }
  const months = new Map();
  for (const l of mine) { const m = l.d.slice(0, 6); const o = months.get(m) || { month: m, soldQ: 0, replQ: 0 }; if (l.kind === 'REPL') o.replQ += l.qty; else o.soldQ += l.qty; months.set(m, o); }
  return {
    notes: [...notes.values()].map((o) => ({ ...o, items: [...o.items].slice(0, 4), value: round(o.value), cost: round(o.cost) })).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 300),
    rows: [...by.values()].filter((o) => o.replQ > 0).map((o) => ({ ...o, cost: round(o.cost), ...(H ? bought(item ? o.company : shopCo, item ? o.party : shopParty, item || o.key) : {}) })).sort((a, b) => b.cost - a.cost).slice(0, 200),
    months: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)),
    ...(history ? { since: history.since, group: history.path ? history.path.split(' / ').pop() : null } : {}),
    ...(shopBills ? { shopBills } : {}),
  };
}

export function productPrices(lines, repairs, { months, before = 12, recovered = null, running = 0, share = (c) => (Number.isFinite(c.share) ? c.share : 1) } = {}) {
  const blankP = () => ({ soldQ: 0, soldV: 0, baseQ: 0, prevQ: 0, replQ: 0, cost: 0, buyQ: 0, buyV: 0, back: 0, backQ: 0, visits: 0, fees: 0, spareQ: 0 });
  const prods = new Map(); const keyOf = (fam, group) => fam || group || '(no group)';
  const prod = (k, fam) => { let o = prods.get(k); if (!o) prods.set(k, o = { key: k, family: !!fam, ...blankP(), items: new Map(), months: new Map() }); return o; };
  const item = (p, name, spare) => { let o = p.items.get(name); if (!o) p.items.set(name, o = { item: name, spare, ...blankP() }); return o; };
  const mon = (p, m) => { let o = p.months.get(m); if (!o) p.months.set(m, o = { month: m, soldQ: 0, replQ: 0, visits: 0 }); return o; };
  for (const l of lines) {
    const p = prod(keyOf(l.family, l.group), l.family); const i = item(p, l.item, l.spare);
    for (const o of [p, i]) {
      if (l.kind === 'REPL') { if (l.inPeriod) { o.replQ += l.qty; o.cost += l.cost || 0; } continue; }
      if (l.spare) { if (l.inPeriod) o.spareQ += l.qty; continue; }
      o.baseQ += l.qty;
      if (l.inPeriod) { o.soldQ += l.qty; o.soldV += l.amt; if (l.buyUnit != null) { o.buyQ += l.qty; o.buyV += l.buyUnit * l.qty; } } else o.prevQ += l.qty;
    }
    if (l.inPeriod) { const m = mon(p, l.d.slice(0, 6)); if (l.kind === 'REPL') m.replQ += l.qty; else if (!l.spare) m.soldQ += l.qty; }
  }
  for (const [name, x] of Object.entries(recovered?.byItem || {})) {
    const p = [...prods.values()].find((q) => q.items.has(name)) || prods.get(keyOf(x.family, x.group)); if (!p) continue;
    p.back += x.value; p.backQ += x.pieces; const i = p.items.get(name); if (i) { i.back += x.value; i.backQ += x.pieces; }
  }
  const loose = { visits: 0, fees: 0, jobs: 0 };
  for (const c of repairs) {
    const p = c.family ? prods.get(c.family) : null; const n = (c.units || 1) * share(c); const fee = (c.fee || 0) * share(c);
    if (!p || !p.family) { loose.visits += n; loose.fees += fee; loose.jobs += share(c); continue; }
    p.visits += n; p.fees += fee; if (c.date) mon(p, c.date.slice(0, 6)).visits += n;
  }
  const rate = (q, base) => (base >= FEW && q <= base ? per100(q, base, months, before) : null);
  const BUY_HIGH = 1.25; const BUY_LOW = 0.4;
  const perPiece = (v, base) => (base >= FEW && months > 0 ? r1((v / months) / (base / (months + before))) : null);
  const done = (o, extra = {}) => {
    const faultCost = o.cost - o.back + o.fees;
    const avgBuy = o.buyQ > 0 ? o.buyV / o.buyQ : null; const avgSell = o.soldQ > 0 ? o.soldV / o.soldQ : null;
    const older = o.replQ > o.baseQ && o.baseQ > 0;
    const each = older ? null : perPiece(faultCost, o.baseQ);
    const margin = avgBuy != null && avgSell != null ? avgSell - avgBuy : null;
    const doubt = avgBuy != null && avgSell > 0 && (avgBuy > avgSell * BUY_HIGH || avgBuy < avgSell * BUY_LOW);
    return {
      ...extra, soldQ: round(o.soldQ), soldV: round(o.soldV), baseQ: round(o.baseQ), prevQ: round(o.prevQ), replQ: round(o.replQ), spareQ: round(o.spareQ),
      cost: round(o.cost), back: round(o.back), visits: r1(o.visits), fees: round(o.fees), faultCost: round(faultCost),
      replPer100: rate(o.replQ, o.baseQ), visitPer100: rate(o.visits, o.baseQ), ...(older ? { older: true } : {}),
      periodPer100: o.soldQ >= FEW && o.replQ <= o.soldQ ? per100(o.replQ, o.soldQ, months, 0) : null,
      avgBuy: avgBuy == null ? null : round(avgBuy), avgSell: avgSell == null ? null : round(avgSell), buyPieces: round(o.buyQ),
      perPiece: each, raiseBy: each == null ? null : Math.max(0, Math.ceil(each)),
      pctOfBuy: each != null && avgBuy ? r1(each / avgBuy * 100) : null,
      pctOfMargin: each != null && margin > 0 ? r1(each / margin * 100) : null,
      ...(doubt ? { buyDoubt: true } : {}),
    };
  };
  const rows = [...prods.values()].map((p) => {
    const items = [...p.items.values()].map((i) => {
      const part = p.baseQ > 0 && !i.spare ? i.baseQ / p.baseQ : 0;
      return done({ ...i, visits: p.visits * part, fees: p.fees * part }, { item: i.item, spare: i.spare });
    }).filter((i) => i.soldQ > 0 || i.replQ > 0).sort((a, b) => b.faultCost - a.faultCost || b.soldQ - a.soldQ);
    return { ...done(p, { key: p.key, family: p.family }), items, months: [...p.months.values()].sort((a, b) => a.month.localeCompare(b.month)).map((m) => ({ ...m, visits: r1(m.visits) })) };
  }).filter((r) => r.soldQ > 0 || r.replQ > 0).sort((a, b) => b.faultCost - a.faultCost || b.soldV - a.soldV);
  const tot = blankP(); for (const p of prods.values()) for (const k of Object.keys(tot)) tot[k] += p[k];
  tot.visits += loose.visits; tot.fees += loose.fees;
  const all = done(tot);
  return {
    rows, total: all,
    checkBuy: rows.flatMap((r) => r.items.filter((i) => i.buyDoubt && !i.spare).map((i) => ({ product: r.key, item: i.item, avgBuy: i.avgBuy, avgSell: i.avgSell, soldQ: i.soldQ, replQ: i.replQ, cost: i.cost })))
      .sort((a, b) => b.cost - a.cost || b.soldQ - a.soldQ).slice(0, 40),
    loose: { jobs: r1(loose.jobs), visits: r1(loose.visits), fees: round(loose.fees) },
    running: { value: round(running), perPiece: running > 0 ? perPiece(running, tot.baseQ) : null },
  };
}
