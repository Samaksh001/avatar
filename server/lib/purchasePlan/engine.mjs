import { mentionsOwnBrand, firmTag } from '../companyProfileCore.mjs';
import { normName, round2, isAvatarRootGroup } from '../util.mjs';

export const WINDOW_DAYS = 91; 
export const WEEKS = 13;
export const DEFAULTS = Object.freeze({ leadDays: 7, ownFirmLeadDays: 2, cycleDays: 14, minCycle: 7, maxCycle: 30, z: 1.65, minWeeksSold: 3, excessTimes: 3 });

const DAY = 86400000;
export const ymdToMs = (s) => Date.UTC(+String(s).slice(0, 4), +String(s).slice(4, 6) - 1, +String(s).slice(6, 8));
export const msToYmd = (ms) => new Date(ms).toISOString().slice(0, 10).replace(/-/g, '');
export const addDays = (ymd, n) => msToYmd(ymdToMs(ymd) + n * DAY);
export const daysBetween = (a, b) => Math.round((ymdToMs(b) - ymdToMs(a)) / DAY);
export const itemKey = (name) => normName(String(name || ''));
export { firmTag };
export function supplierFamily(name) {
  const words = normName(String(name || '').replace(/\([^()]*\)/g, ' ').normalize('NFC').replace(/[^\p{L}\p{M}\p{N} ]+/gu, ' '))
    .split(' ').filter((w) => w && !/^\d+$/.test(w));
  return words[0] || '';
}
export const isRealPurchase = (it) => it.cls === 'PURCHASE' && !/\bcn\b|cn\/|credit|debit|return/i.test(it.voucherType || '') && Math.abs(Number(it.qty) || 0) > 0;

const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const ceil = (v) => Math.max(0, Math.ceil(v - 1e-9));

const NOT_FOR_SALE = /pop material|advertis|packing|spare|unused/i;
export function isAvatarBrand({ brand, group, name }) {
  if (isAvatarRootGroup(brand) || isAvatarRootGroup(group)) return true;
  return mentionsOwnBrand(name) && !NOT_FOR_SALE.test(String(group || '')) && !NOT_FOR_SALE.test(String(brand || ''));
}

export function readBook(wh, { asOf, buyParty = () => true, only = null } = {}) {
  const end = asOf || wh.voucherMaxDate || '';
  const start = addDays(end, -(WINDOW_DAYS - 1));
  const items = new Map(); 
  const supplierDays = new Map(); 
  const get = (it) => {
    const k = itemKey(it.name);
    let r = items.get(k);
    if (!r) { r = { key: k, name: it.name, unit: it.unit || '', brand: it.rootStockGroup || '', group: it.group || '', weeks: new Array(WEEKS).fill(0), sold: 0, sold30: 0, buys: [] }; items.set(k, r); }
    return r;
  };
  for (const it of wh.items || []) {
    if (!it.date) continue;
    if (it.cls === 'SALES') {
      if (it.date < start || it.date > end) continue;
      const q = Number(it.qty) || 0; 
      if (!q) continue;
      const r = get(it);
      const back = daysBetween(it.date, end);
      const w = Math.min(WEEKS - 1, Math.floor(back / 7));
      r.weeks[w] += q; r.sold += q;
      if (back < 30) r.sold30 += q;
    } else if (isRealPurchase(it) && it.date <= end && buyParty(it.party)) {
      const r = get(it);
      const qty = Math.abs(Number(it.qty) || 0);
      const rate = Math.abs(Number(it.rate) || 0) || (qty ? Math.abs(Number(it.signed) || 0) / qty : 0);
      r.buys.push({ date: it.date, party: it.party || '', qty, rate: round2(rate), voucherNo: it.voucherNo || '', ref: it.externalKey || `${it.voucherNo}|${it.date}|${r.buys.length}` });
      let s = supplierDays.get(it.party); if (!s) { s = new Set(); supplierDays.set(it.party, s); } s.add(it.date);
    }
  }
  const stock = new Map();
  for (const s of wh.stockSummary || []) { const k = itemKey(s.name); stock.set(k, (stock.get(k) || 0) + (Number(s.closingQty) || 0)); if (!items.has(k) && s.name) items.set(k, { key: k, name: s.name, unit: '', brand: '', group: s.group || '', weeks: new Array(WEEKS).fill(0), sold: 0, sold30: 0, buys: [] }); }
  for (const [k, m] of wh.itemMeta || []) { const r = items.get(k); if (r) { r.unit = r.unit || m.unit || ''; r.brand = r.brand || m.rootStockGroup || ''; r.group = r.group && r.group !== '(Ungrouped)' ? r.group : (m.group || r.group); } }
  if (only) for (const [k, r] of items) if (!only(r)) { items.delete(k); stock.delete(k); }
  const gapFrom = addDays(end, -179);
  const supplierGap = new Map();
  for (const [party, set] of supplierDays) {
    const days = [...set].filter((d) => d >= gapFrom).sort();
    const gaps = []; for (let i = 1; i < days.length; i++) gaps.push(daysBetween(days[i - 1], days[i]));
    supplierGap.set(party, { bills: days.length, lastBill: days[days.length - 1] || null, gap: gaps.length >= 2 ? median(gaps) : null });
  }
  return { firm: wh.name, tag: firmTag(wh.name), asOf: end, start, items, stock, supplierGap };
}

export function supplierRates(buys) {
  const by = new Map();
  for (const b of buys) { const p = by.get(b.party); if (!p || b.date > p.date || (b.date === p.date && b.rate > 0)) by.set(b.party, { ...b, bills: (p?.bills || 0) + 1 }); else p.bills++; }
  return [...by.values()].sort((a, b) => (a.rate || Infinity) - (b.rate || Infinity) || b.date.localeCompare(a.date));
}

export function levels({ weeks, sold, sold30 = null, leadDays, cycleDays, z = DEFAULTS.z, minWeeksSold = DEFAULTS.minWeeksSold, minOverride = null }) {
  const perDay = Math.max(0, sold30 == null ? sold / WINDOW_DAYS : (sold / WINDOW_DAYS + sold30 / 30) / 2);
  const weeksSold = weeks.filter((q) => q > 0).length;
  const mean = weeks.reduce((a, b) => a + b, 0) / WEEKS;
  const sdWeek = Math.sqrt(weeks.reduce((a, q) => a + (q - mean) ** 2, 0) / Math.max(1, WEEKS - 1));
  const leadUse = perDay * leadDays;
  const occasional = weeksSold < minWeeksSold;
  let cushion = occasional ? 0 : Math.min(z * sdWeek * Math.sqrt(leadDays / 7), 2 * leadUse);
  let min = occasional ? 0 : ceil(leadUse + cushion);
  let upTo = occasional ? 0 : ceil(leadUse + cushion + perDay * cycleDays);
  const manual = minOverride != null && Number.isFinite(+minOverride) && +minOverride >= 0;
  if (manual) { min = ceil(+minOverride); upTo = Math.max(min, ceil(min + perDay * cycleDays)); cushion = Math.max(0, min - leadUse); }
  return { perDay: round2(perDay), perDay91: round2(Math.max(0, sold) / WINDOW_DAYS), perDay30: sold30 == null ? null : round2(Math.max(0, sold30) / 30), weeksSold, sdWeek: round2(sdWeek), leadUse: round2(leadUse), cushion: ceil(cushion), min, upTo, occasional: occasional && !manual, manual };
}

export function planRows(book, { suppliers = new Map(), items: rules = new Map(), measuredLead = new Map(), onOrder = new Map(), otherStock = new Map(), isOwn = () => false } = {}) {
  const rows = [];
  for (const r of book.items.values()) {
    const rule = rules.get(`${book.tag}|${r.key}`) || {};
    const pending = onOrder.get(`${book.tag}|${r.key}`) || 0;
    if (r.sold <= 0 && !pending && rule.minQty == null) continue; 
    const rates = supplierRates(r.buys);
    const last = r.buys.reduce((a, b) => (!a || b.date >= a.date ? b : a), null);
    const supplier = rule.supplier || last?.party || '';
    const own = !!supplier && isOwn(supplier);
    const saved = suppliers.get(`${book.tag}|${supplier}`) || {};
    const measured = measuredLead.get(`${book.tag}|${supplierFamily(supplier)}`);
    const leadDays = saved.leadDays ?? measured?.days ?? (own ? DEFAULTS.ownFirmLeadDays : DEFAULTS.leadDays);
    const leadFrom = saved.leadDays != null ? 'set' : measured ? 'measured' : 'default';
    const gap = book.supplierGap.get(supplier)?.gap;
    const cycleDays = saved.cycleDays ?? (gap != null ? Math.min(DEFAULTS.maxCycle, Math.max(DEFAULTS.minCycle, gap)) : DEFAULTS.cycleDays);
    const lv = levels({ weeks: r.weeks, sold: r.sold, sold30: r.sold30, leadDays, cycleDays, minOverride: rule.minQty });
    const stock = round2(book.stock.get(r.key) || 0);
    const have = Math.max(0, stock) + pending;
    let status;
    if (rule.skip) status = 'skip';
    else if (lv.occasional) status = stock <= 0 && lv.perDay > 0 ? 'occasional-out' : 'occasional';
    else if (stock <= 0) status = pending > 0 ? 'ordered' : 'out';
    else if (stock < lv.min) status = have >= lv.min ? 'ordered' : 'below';
    else if (lv.upTo > 0 && stock > lv.upTo * DEFAULTS.excessTimes) status = 'excess';
    else status = 'ok';
    const buy = (status === 'out' || status === 'below') ? ceil(lv.upTo - have) : 0;
    const stockDoubt = stock < 0 ? (lv.perDay > 0 && -stock > lv.perDay * 7 ? 'big' : 'small') : null;
    const rate = (rates.find((x) => x.party === supplier) || rates[0])?.rate || 0;
    const usual = median(r.buys.slice(-6).map((b) => b.qty));
    rows.push({
      firm: book.firm, tag: book.tag, key: r.key, name: r.name, unit: r.unit, brand: r.brand, group: r.group,
      stock, onOrder: round2(pending), sold91: round2(r.sold), sold30: round2(r.sold30), ...lv,
      daysLeft: lv.perDay > 0 ? Math.floor(Math.max(0, stock) / lv.perDay) : null,
      supplier, buyFrom: rule.supplier || '', ownFirmSupplier: own, leadDays, leadFrom, cycleDays,
      status, buy, rate, buyValue: Math.round(buy * rate), usualBuyQty: usual, stockDoubt,
      buyOutside: own ? 0 : Math.round(buy * rate),
      lastBuy: last ? { date: last.date, party: last.party, qty: last.qty, rate: last.rate } : null,
      rates: rates.slice(0, 5).map((x) => ({ party: x.party, rate: x.rate, date: x.date, own: isOwn(x.party) })),
      otherFirmStock: (otherStock.get(r.key) || []).filter((o) => o.firm !== book.firm && o.qty > 0),
    });
  }
  const order = { out: 0, below: 1, 'occasional-out': 2, ordered: 3, excess: 4, ok: 5, occasional: 6, skip: 7 };
  rows.sort((a, b) => order[a.status] - order[b.status] || (a.daysLeft ?? 1e9) - (b.daysLeft ?? 1e9) || b.perDay - a.perDay);
  return rows;
}

export function receiveOrders(orders, books) {
  const byTag = new Map(books.map((b) => [b.tag, b]));
  const used = new Map(); 
  const out = [];
  for (const o of [...orders].sort((a, b) => a.orderDate.localeCompare(b.orderDate) || a.id - b.id)) {
    const book = byTag.get(o.tag);
    const fam = supplierFamily(o.supplier);
    const lines = o.lines.map((l) => {
      let got = 0; let firstDate = null; const bills = [];
      const buys = (book?.items.get(l.key)?.buys || []).filter((b) => b.date >= o.orderDate && supplierFamily(b.party) === fam).sort((a, b) => a.date.localeCompare(b.date));
      if (o.status !== 'cancelled') for (const b of buys) {
        if (got >= l.qty) break;
        const id = `${o.tag}|${b.ref}`;
        const free = b.qty - (used.get(id) || 0);
        if (free <= 0) continue;
        const take = Math.min(free, l.qty - got);
        used.set(id, (used.get(id) || 0) + take);
        got += take; firstDate = firstDate || b.date; bills.push({ voucherNo: b.voucherNo, date: b.date, qty: take, rate: b.rate });
      }
      return { ...l, received: round2(got), pending: round2(o.status === 'open' ? Math.max(0, l.qty - got) : 0), firstReceived: firstDate, bills };
    });
    const allIn = lines.every((l) => l.received >= l.qty);
    const anyIn = lines.some((l) => l.received > 0);
    const state = o.status === 'cancelled' ? 'cancelled' : allIn ? 'received' : o.status === 'closed' ? 'closed' : anyIn ? 'part' : 'pending';
    out.push({ ...o, lines, state, value: Math.round(lines.reduce((a, l) => a + l.qty * (l.rate || 0), 0)), pendingValue: Math.round(lines.reduce((a, l) => a + l.pending * (l.rate || 0), 0)) });
  }
  return out;
}

export function measuredLeads(received) {
  const by = new Map();
  for (const o of received) {
    const firsts = o.lines.map((l) => l.firstReceived).filter(Boolean).sort();
    if (!firsts.length) continue;
    const k = `${o.tag}|${supplierFamily(o.supplier)}`;
    const a = by.get(k) || []; a.push(daysBetween(o.orderDate, firsts[0])); by.set(k, a);
  }
  const out = new Map();
  for (const [k, a] of by) if (a.length >= 2) out.set(k, { days: Math.max(1, Math.round(median(a))), orders: a.length });
  return out;
}

export function onOrderMap(received) {
  const m = new Map();
  for (const o of received) for (const l of o.lines) if (l.pending > 0) { const k = `${o.tag}|${l.key}`; m.set(k, (m.get(k) || 0) + l.pending); }
  return m;
}
