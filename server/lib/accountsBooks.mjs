import { normName, round2 } from './util.mjs';
import { makeTopGroupOf, PRIMARY_ORDER, PL_PRIMARIES, isRevenuePrimary } from './tallyGroups.mjs';
import { figures } from './priceBook/tallyPL.mjs';

const r2 = (n) => round2(Number(n) || 0);
const inRange = (d, range) => !range || ((!range.from || d >= range.from) && (!range.to || d <= range.to));
const ROUNDOFF_RE = /round\s*-?\s*off|r\/off/i;
const fallbackTop = makeTopGroupOf([]);
export const NOT_IN_LIST = 'Ledgers not in the ledger list';
const PL_ORDER = new Map(PL_PRIMARIES.map((g, i) => [g, i]));
const TB_RANK = new Map(PRIMARY_ORDER.map((g, i) => [g, i]));


export function ledgerOf(wh, name) {
  return wh.ledgerByName?.get(normName(name)) || null;
}
export function topGroupOfLedger(wh, name, led = ledgerOf(wh, name)) {
  if (!led) return NOT_IN_LIST;
  if (normName(led.group) === 'primary') return led.name;
  return led.primaryGroup || fallbackTop(led.group) || led.rootLedgerGroup || led.group || NOT_IN_LIST;
}

/** 1 April of the financial year this day is in. */
export const yearStartOf = (d) => (/^[1-9]\d{7}$/.test(String(d || '')) ? `${+d.slice(4, 6) >= 4 ? d.slice(0, 4) : +d.slice(0, 4) - 1}0401` : '');

/** Every ledger's balance. Income and expense ledgers start each year at zero, as in Tally; what they held before is in `before`. */
export function ledgerBalances(wh, range = null) {
  const from = range?.from || '';
  const yearStart = yearStartOf(from);
  const to = range?.to || '';
  const rows = new Map();
  const rowOf = (name, led) => {
    const key = normName(name);
    let row = rows.get(key);
    if (!row) {
      const l = led || ledgerOf(wh, name);
      const stored = l && !l.isRevenue ? Number(l.opening) || 0 : 0;
      row = { name: l?.name || name, key, ledger: l, stored, opening: stored, before: 0, debit: 0, credit: 0, closing: 0 };
      rows.set(key, row);
    }
    return row;
  };
  for (const l of wh.ledgersArr || []) rowOf(l.name, l);
  for (const e of wh.ledgerEntries || []) {
    if (e.postsToLedger === false || !e.ledger) continue;
    if (to && e.date > to) continue;
    const row = rowOf(e.ledger);
    const amount = Number(e.amount) || 0;
    if (yearStart && e.date < yearStart && row.ledger?.isRevenue) { row.before += amount; continue; }
    if (from && e.date < from) { row.opening += amount; continue; }
    if (amount < 0) row.debit -= amount; else row.credit += amount;
  }
  for (const row of rows.values()) row.closing = row.opening - row.debit + row.credit;
  return rows;
}

const side = (closing) => ({ dr: closing < 0 ? r2(-closing) : 0, cr: closing > 0 ? r2(closing) : 0 });
const tiny = (n) => Math.abs(n) < 0.005;
const dayText = (d) => `${d.slice(6, 8)}-${d.slice(4, 6)}-${d.slice(0, 4)}`;


export function trialBalance(wh, { range = null } = {}) {
  const balances = ledgerBalances(wh, range);
  const groups = new Map();
  let stored = 0; let closingSum = 0; let before = 0;
  for (const row of balances.values()) {
    stored += row.stored;
    closingSum += row.closing + row.before;
    before += row.before;
    if (tiny(row.opening) && tiny(row.debit) && tiny(row.credit) && tiny(row.closing)) continue;
    const top = topGroupOfLedger(wh, row.name, row.ledger);
    let g = groups.get(top);
    if (!g) { g = { group: top, opening: 0, debit: 0, credit: 0, closing: 0, ledgers: [] }; groups.set(top, g); }
    g.opening += row.opening; g.debit += row.debit; g.credit += row.credit; g.closing += row.closing;
    g.ledgers.push({ name: row.name, group: row.ledger?.group || '', opening: r2(row.opening), debit: r2(row.debit), credit: r2(row.credit), closing: r2(row.closing), ...side(row.closing), tally: row.ledger ? r2(Number(row.ledger.closing) || 0) : null });
  }
  const tallyByGroup = new Map((wh.trialBalance || []).filter((t) => t.ledger).map((t) => [normName(t.ledger), t]));
  const rank = (g) => (TB_RANK.has(g.group) ? TB_RANK.get(g.group) : g.group === NOT_IN_LIST ? 900 : /profit\s*&\s*loss/i.test(g.group) ? 950 : 500);
  const out = [...groups.values()].map((g) => {
    const t = tallyByGroup.get(normName(g.group));
    return {
      group: g.group, opening: r2(g.opening), debit: r2(g.debit), credit: r2(g.credit), closing: r2(g.closing), ...side(g.closing),
      count: g.ledgers.length, tally: t ? r2(t.closing) : null,
      ledgers: g.ledgers.sort((a, b) => Math.abs(b.closing) - Math.abs(a.closing) || a.name.localeCompare(b.name)),
    };
  }).sort((a, b) => rank(a) - rank(b) || a.group.localeCompare(b.group));

  const entriesNet = closingSum - stored;
  const lines = [];
  if (!tiny(before)) lines.push({ group: 'Profit & Loss A/c (years before)', note: `${before > 0 ? 'Profit' : 'Loss'} of the years before ${dayText(yearStartOf(range?.from))}, before stock. Income and expense ledgers start each year at zero.`, closing: r2(before), ...side(before) });
  if (!tiny(stored)) lines.push({ group: 'Difference in opening balances', note: 'Ledger openings in Tally that do not add up to zero (opening stock sits outside the ledgers).', closing: r2(-stored), ...side(-stored) });
  const unbalanced = entriesNet && Math.abs(entriesNet) >= 0.5 ? unbalancedVouchers(wh, range) : [];
  if (Math.abs(entriesNet) >= 0.5) lines.push({ group: 'Vouchers whose two sides do not match', note: `${unbalanced.length} voucher(s); see the list below.`, closing: r2(-entriesNet), ...side(-entriesNet) });

  const totalDr = r2(out.reduce((a, g) => a + g.dr, 0) + lines.reduce((a, l) => a + l.dr, 0));
  const totalCr = r2(out.reduce((a, g) => a + g.cr, 0) + lines.reduce((a, l) => a + l.cr, 0));
  const ss = wh.stockSummary || [];
  return {
    period: { from: range?.from || '', to: range?.to || '' },
    bookFrom: wh.voucherMinDate || '', bookTo: wh.voucherMaxDate || '',
    groups: out, lines,
    totals: { dr: totalDr, cr: totalCr, debit: r2(out.reduce((a, g) => a + g.debit, 0)), credit: r2(out.reduce((a, g) => a + g.credit, 0)) },
    balanced: Math.abs(totalDr - totalCr) < 0.5,
    stock: { opening: r2(ss.reduce((a, s) => a + (Number(s.openingVal) || 0), 0)), closing: r2(ss.reduce((a, s) => a + (Number(s.closingVal) || 0), 0)) },
    tally: { asOf: wh.balancesCoverTo || '', lines: (wh.trialBalance || []).filter((t) => t.ledger).map((t) => ({ group: t.ledger, closing: r2(t.closing), ...side(t.closing) })) },
    unbalanced: unbalanced.slice(0, 200),
  };
}

function unbalancedVouchers(wh, range) {
  const sums = new Map();
  for (const e of wh.ledgerEntries || []) {
    if (e.postsToLedger === false || !e.ledger) continue;
    if (range?.to && e.date > range.to) continue;
    sums.set(e.voucherId, (sums.get(e.voucherId) || 0) + (Number(e.amount) || 0));
  }
  const out = [];
  for (const [id, s] of sums) {
    if (Math.abs(s) < 0.5) continue;
    const v = wh.voucherById?.get(id);
    out.push({ voucherId: id, date: v?.date || '', voucherNo: v?.no || '', voucherType: v?.type || '', party: v?.party || '', narration: v?.narration || '', difference: r2(s) });
  }
  return out.sort((a, b) => Math.abs(b.difference) - Math.abs(a.difference));
}


const MOVES_GOODS = (it) => it.cls !== 'SALES_ORDER' && it.cls !== 'PURCHASE_ORDER' && Math.abs(Number(it.qty) || 0) > 0;
const INCOME_SIDE = new Set(['Sales Accounts', 'Direct Incomes', 'Indirect Incomes']);

export function profitAndLoss(wh, { range = null, isOwn = () => false } = {}) {
  const balances = ledgerBalances(wh, range);
  const groups = new Map(PL_PRIMARIES.map((g) => [g, { group: g, amount: 0, ledgers: [] }]));
  for (const row of balances.values()) {
    const top = topGroupOfLedger(wh, row.name, row.ledger);
    const g = groups.get(top);
    if (!g || (tiny(row.debit) && tiny(row.credit))) continue;
    const move = row.credit - row.debit;
    const amount = INCOME_SIDE.has(top) ? move : -move;
    g.amount += amount;
    g.ledgers.push({ name: row.name, group: row.ledger?.group || '', debit: r2(row.debit), credit: r2(row.credit), amount: r2(amount) });
  }
  let interFirm = 0; let interFirmBuys = 0;
  for (const e of wh.ledgerEntries || []) {
    if (e.postsToLedger === false || !inRange(e.date, range)) continue;
    const top = topGroupOfLedger(wh, e.ledger);
    if (top !== 'Sales Accounts' && top !== 'Purchase Accounts') continue;
    if (!isOwn(wh.voucherById?.get(e.voucherId)?.party || '')) continue;
    if (top === 'Sales Accounts') interFirm += Number(e.amount) || 0; else interFirmBuys -= Number(e.amount) || 0;
  }
  const amt = (g) => r2(groups.get(g).amount);
  const ss = wh.stockSummary || [];
  const bookFrom = wh.voucherMinDate || '';
  const bookTo = wh.voucherMaxDate || '';
  // Tally gives the stock value at the book's start and at the last sync. It still holds on a later or earlier day when no goods moved in between.
  const goodsDays = (wh.items || []).filter((it) => MOVES_GOODS(it) && it.date).map((it) => it.date);
  const openingKnown = ss.length > 0 && (!range?.from || !bookFrom || range.from <= bookFrom || !goodsDays.some((d) => d < range.from));
  const closingKnown = ss.length > 0 && (!range?.to || !bookTo || range.to >= bookTo || !goodsDays.some((d) => d > range.to));
  const openingStock = r2(ss.reduce((a, s) => a + (Number(s.openingVal) || 0), 0));
  const closingStock = r2(ss.reduce((a, s) => a + (Number(s.closingVal) || 0), 0));
  const stockKnown = openingKnown && closingKnown;
  const p = {
    sales: amt('Sales Accounts'), directIncomes: amt('Direct Incomes'), purchases: amt('Purchase Accounts'),
    directExpenses: amt('Direct Expenses'), indirectExpenses: amt('Indirect Expenses'), indirectIncomes: amt('Indirect Incomes'),
    openingStock: stockKnown ? openingStock : 0, closingStock: stockKnown ? closingStock : 0, interFirmSales: r2(interFirm),
  };
  return {
    period: { from: range?.from || '', to: range?.to || '' }, bookFrom, bookTo,
    ...figures(p),
    interFirmPurchases: r2(interFirmBuys),
    stockKnown,
    stockAtBookStart: ss.length ? openingStock : null,
    stockAtLastSync: ss.length ? closingStock : null,
    groups: [...groups.values()].sort((a, b) => PL_ORDER.get(a.group) - PL_ORDER.get(b.group)).map((g) => ({
      group: g.group, side: INCOME_SIDE.has(g.group) ? 'income' : 'expense', amount: r2(g.amount), count: g.ledgers.length,
      ledgers: g.ledgers.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount) || a.name.localeCompare(b.name)),
    })),
  };
}

/** Every company side by side and all of them together. Bills between our own firms are taken out of the total's sales and purchases. */
export function profitAndLossAll(whs, opts = {}) {
  const companies = whs.map((wh) => {
    const p = profitAndLoss(wh, opts);
    return {
      key: wh.key, firm: wh.name, sales: p.sales, purchases: p.purchases, openingStock: p.openingStock, closingStock: p.closingStock, costOfGoods: p.costOfGoods,
      gross: p.gross, indirectExpenses: p.indirectExpenses, indirectIncomes: p.indirectIncomes, net: p.net, grossPct: p.grossPct, netPct: p.netPct,
      interFirmSales: p.interFirmSales, interFirmPurchases: p.interFirmPurchases, stockKnown: p.stockKnown,
    };
  });
  const sum = (k) => r2(companies.reduce((a, c) => a + (c[k] || 0), 0));
  const total = Object.fromEntries(['purchases', 'openingStock', 'closingStock', 'costOfGoods', 'gross', 'indirectExpenses', 'indirectIncomes', 'net', 'interFirmSales', 'interFirmPurchases', 'sales'].map((k) => [k, sum(k)]));
  total.sales = r2(total.sales - total.interFirmSales);
  total.purchases = r2(total.purchases - total.interFirmPurchases);
  total.costOfGoods = r2(total.costOfGoods - total.interFirmPurchases);
  total.grossPct = total.sales ? r2((total.gross / total.sales) * 100) : null;
  total.netPct = total.sales ? r2((total.net / total.sales) * 100) : null;
  // Profit with stock and profit without stock are two different figures, so they are never added together.
  const mixed = companies.some((c) => c.stockKnown) && companies.some((c) => !c.stockKnown);
  total.stockMixed = mixed;
  if (mixed) for (const k of ['openingStock', 'closingStock', 'costOfGoods', 'gross', 'net', 'grossPct', 'netPct']) total[k] = null;
  return { companies, total };
}

/** Trial balance totals of every company, side by side. Each company balances on its own, so they are not added group by group. */
export function trialBalanceAll(whs, opts = {}) {
  return { companies: whs.map((wh) => { const t = trialBalance(wh, opts); return { key: wh.key, firm: wh.name, dr: t.totals.dr, cr: t.totals.cr, balanced: t.balanced, stockClosing: t.stock.closing }; }) };
}

const SLABS = [0, 0.1, 0.25, 1, 1.5, 3, 5, 6, 7.5, 12, 18, 28, 40];
const HEADS = ['cgst', 'sgst', 'igst', 'cess'];
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const isGstin = (s) => GSTIN_RE.test(String(s || '').trim().toUpperCase());

export const KIND_LABELS = {
  sales: 'Sales bills',
  credit: 'Credit notes (returns, replacements, discounts)',
  otherOut: 'Other vouchers that charge GST (journals)',
  purchase: 'Purchase bills',
  debit: 'Debit notes (purchase returns)',
  otherIn: 'Other vouchers that pay GST (expenses, journals)',
};
const OUT_KINDS = ['sales', 'credit', 'otherOut'];
const IN_KINDS = ['purchase', 'debit', 'otherIn'];

export function gstHeadOfName(name) {
  const m = String(name || '').match(/\b(cgst|sgst|utgst|igst)\b/i);
  if (m) return m[1].toLowerCase() === 'utgst' ? 'sgst' : m[1].toLowerCase();
  return /\bcess\b/i.test(String(name || '')) ? 'cess' : null;
}
function taxHeadOf(wh, name, memo) {
  if (memo.has(name)) return memo.get(name);
  let head = gstHeadOfName(name);
  if (head) {
    const led = ledgerOf(wh, name);
    if (led && (led.isCustomer || led.isSupplier || isRevenuePrimary(topGroupOfLedger(wh, name, led)))) head = null;
  }
  memo.set(name, head);
  return head;
}
function rateInName(name) {
  const m = String(name || '').match(/(\d{1,2}(?:\.\d{1,2})?)\s*%/);
  if (!m) return null;
  const r = Number(m[1]);
  return SLABS.includes(r) ? r : null;
}
const fits = (gst, base, rate) => Math.abs(gst - (rate / 100) * base) <= Math.max(1, Math.abs(gst) * 0.01);
function matchSlab(gst, base) {
  let best = null; let gap = Infinity;
  for (const s of SLABS) {
    if (!fits(gst, base, s)) continue;
    const d = Math.abs(gst - (s / 100) * base);
    if (d < gap) { gap = d; best = s; }
  }
  return best;
}

function splitRates(wh, lines, base, gst) {
  if (tiny(base)) return tiny(gst) ? [] : [{ rate: null, base: 0, share: 1 }];
  if (tiny(gst)) return [{ rate: 0, base, share: 0 }];
  const sign = Math.sign(base);
  const rated = new Map();
  for (const e of lines) {
    const amount = Number(e.amount) || 0;
    if (Math.sign(amount) !== sign) continue;
    if (!isRevenuePrimary(topGroupOfLedger(wh, e.ledger))) continue;
    const r = rateInName(e.ledger);
    if (r === null) continue;
    rated.set(r, (rated.get(r) || 0) + amount);
  }
  if (rated.size) {
    const ratedSum = [...rated.values()].reduce((a, b) => a + b, 0);
    const k = ratedSum ? base / ratedSum : 0;
    const parts = [...rated].map(([rate, b]) => ({ rate, base: b * k }));
    const expected = parts.reduce((a, p) => a + (p.rate / 100) * p.base, 0);
    const weight = parts.reduce((a, p) => a + p.rate * p.base, 0);
    if (weight && Math.abs(expected - gst) <= Math.max(1, Math.abs(gst) * 0.01)) {
      return parts.map((p) => ({ ...p, share: (p.rate * p.base) / weight }));
    }
  }
  const slab = matchSlab(gst, base);
  return [{ rate: slab, base, share: 1 }];
}

const cache = new WeakMap();
function bookIndex(wh) {
  let hit = cache.get(wh);
  if (hit) return hit;
  const entries = new Map();
  for (const e of wh.ledgerEntries || []) {
    if (e.postsToLedger === false || !e.ledger) continue;
    let list = entries.get(e.voucherId);
    if (!list) { list = []; entries.set(e.voucherId, list); }
    list.push(e);
  }
  const items = new Map();
  for (const it of wh.items || []) {
    let list = items.get(it.voucherId);
    if (!list) { list = []; items.set(it.voucherId, list); }
    list.push(it);
  }
  hit = { entries, items, facts: null };
  cache.set(wh, hit);
  return hit;
}

export function gstFacts(wh) {
  const idx = bookIndex(wh);
  if (idx.facts) return idx.facts;
  const memo = new Map();
  const facts = [];
  for (const v of wh.vouchers || []) {
    const entries = idx.entries.get(v.id);
    if (!entries?.length) continue;
    const main = v.cls === 'SALES' || v.cls === 'CREDIT_NOTE' ? 'out' : v.cls === 'PURCHASE' || v.cls === 'DEBIT_NOTE' ? 'in' : null;
    const tax = []; const round = []; const rest = [];
    for (const e of entries) {
      const head = taxHeadOf(wh, e.ledger, memo);
      if (head) tax.push({ e, head });
      else if (ROUNDOFF_RE.test(e.ledger)) round.push(e);
      else rest.push(e);
    }
    if (!tax.length && !main) continue;
    if (main) { facts.push(makeFact(wh, v, main, tax, round, rest, 'main')); continue; }
    const dr = tax.filter((t) => Number(t.e.amount) < 0);
    const cr = tax.filter((t) => Number(t.e.amount) > 0);
    if (dr.length && cr.length) {
      facts.push(makeFact(wh, v, 'in', dr, [], [], 'setoff'));
      facts.push(makeFact(wh, v, 'out', cr, [], [], 'setoff'));
    } else if (dr.length || cr.length) {
      facts.push(makeFact(wh, v, dr.length ? 'in' : 'out', tax, round, rest, 'other'));
    }
  }
  idx.facts = facts;
  return facts;
}

function makeFact(wh, v, sideName, tax, round, rest, mode) {
  const s = sideName === 'out' ? 1 : -1;
  const heads = { cgst: 0, sgst: 0, igst: 0, cess: 0 };
  for (const t of tax) heads[t.head] += Number(t.e.amount) || 0;
  const taxSigned = heads.cgst + heads.sgst + heads.igst + heads.cess;
  const roundSigned = round.reduce((a, e) => a + (Number(e.amount) || 0), 0);
  const sum = (list) => list.reduce((a, e) => a + (Number(e.amount) || 0), 0);
  let lines = [];
  if (mode === 'main') {
    lines = rest.filter((e) => normName(e.ledger) !== v.partyNorm);
    if (!tiny(taxSigned) && Math.sign(sum(lines)) !== Math.sign(taxSigned)) lines = rest.filter((e) => Math.sign(Number(e.amount) || 0) === Math.sign(taxSigned));
  } else if (mode === 'other') {
    lines = rest.filter((e) => Math.sign(Number(e.amount) || 0) === Math.sign(taxSigned));
  }
  const base = sum(lines);
  const kind = sideName === 'out'
    ? (mode === 'main' ? (v.cls === 'CREDIT_NOTE' ? 'credit' : 'sales') : 'otherOut')
    : (mode === 'main' ? (v.cls === 'DEBIT_NOTE' ? 'debit' : 'purchase') : 'otherIn');
  const rates = mode === 'setoff' ? [{ rate: null, base: 0, share: 1 }] : splitRates(wh, lines, base, heads.cgst + heads.sgst + heads.igst);
  return {
    id: v.id, date: v.date, no: v.no, type: v.type, cls: v.cls, party: v.party, partyNorm: v.partyNorm,
    side: sideName, kind, setoff: mode === 'setoff',
    taxable: s * base, cgst: s * heads.cgst, sgst: s * heads.sgst, igst: s * heads.igst, cess: s * heads.cess, tax: s * taxSigned,
    value: s * (mode === 'setoff' ? taxSigned : base + taxSigned + roundSigned),
    rates: rates.map((r) => ({ rate: r.rate, taxable: s * r.base, cgst: s * heads.cgst * r.share, sgst: s * heads.sgst * r.share, igst: s * heads.igst * r.share, cess: s * heads.cess * r.share })),
  };
}

const zero = () => ({ count: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, cess: 0, tax: 0, value: 0 });
function add(acc, f) {
  acc.count += 1;
  for (const k of ['taxable', ...HEADS, 'tax', 'value']) acc[k] += Number(f[k]) || 0;
  return acc;
}
const round = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' && k !== 'count' && k !== 'rate' ? r2(v) : v]));
const rateLabel = (rate) => (rate === null || rate === undefined ? 'Rate not clear' : `${rate}%`);

export function gstSummary(wh, { range = null, isOwn = () => false } = {}) {
  const facts = gstFacts(wh).filter((f) => inRange(f.date, range));
  const kinds = Object.fromEntries(Object.keys(KIND_LABELS).map((k) => [k, zero()]));
  const byRate = { out: new Map(), in: new Map() };
  const months = new Map();
  let notClear = 0; let setoffs = 0;
  const interFirm = zero();
  for (const f of facts) {
    add(kinds[f.kind], f);
    if (f.setoff) setoffs += 1;
    if (f.side === 'out' && f.kind !== 'otherOut' && isOwn(f.party)) add(interFirm, f);
    for (const r of f.setoff ? [] : f.rates) {
      if (r.rate === null) notClear += 1;
      const key = r.rate === null ? 'x' : String(r.rate);
      let acc = byRate[f.side].get(key);
      if (!acc) { acc = { rate: r.rate, label: rateLabel(r.rate), taxable: 0, cgst: 0, sgst: 0, igst: 0, cess: 0, tax: 0 }; byRate[f.side].set(key, acc); }
      acc.taxable += r.taxable; for (const h of HEADS) { acc[h] += r[h]; acc.tax += r[h]; }
    }
    const m = f.date.slice(0, 6);
    let mo = months.get(m);
    if (!mo) { mo = { month: m, outTaxable: 0, inTaxable: 0, out: { cgst: 0, sgst: 0, igst: 0, cess: 0 }, in: { cgst: 0, sgst: 0, igst: 0, cess: 0 } }; months.set(m, mo); }
    if (f.side === 'out') mo.outTaxable += f.taxable; else mo.inTaxable += f.taxable;
    for (const h of HEADS) mo[f.side][h] += f[h];
  }
  const total = (list) => list.reduce((acc, k) => { for (const key of ['count', 'taxable', ...HEADS, 'tax', 'value']) acc[key] += kinds[k][key]; return acc; }, zero());
  const output = total(OUT_KINDS); const input = total(IN_KINDS);
  const net = Object.fromEntries([...HEADS, 'tax'].map((h) => [h, r2(output[h] - input[h])]));
  const rateRows = (m) => [...m.values()].sort((a, b) => (a.rate === null) - (b.rate === null) || (a.rate ?? 0) - (b.rate ?? 0)).map(round);
  return {
    period: { from: range?.from || '', to: range?.to || '' },
    rows: Object.keys(KIND_LABELS).map((k) => ({ kind: k, label: KIND_LABELS[k], side: OUT_KINDS.includes(k) ? 'out' : 'in', ...round(kinds[k]) })),
    output: round(output), input: round(input), net,
    byRate: { out: rateRows(byRate.out), in: rateRows(byRate.in) },
    months: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)).map((mo) => {
      const outTax = HEADS.reduce((a, h) => a + mo.out[h], 0); const inTax = HEADS.reduce((a, h) => a + mo.in[h], 0);
      return {
        month: mo.month, outTaxable: r2(mo.outTaxable), inTaxable: r2(mo.inTaxable),
        outCgst: r2(mo.out.cgst), outSgst: r2(mo.out.sgst), outIgst: r2(mo.out.igst), outCess: r2(mo.out.cess), outTax: r2(outTax),
        inCgst: r2(mo.in.cgst), inSgst: r2(mo.in.sgst), inIgst: r2(mo.in.igst), inCess: r2(mo.in.cess), inTax: r2(inTax),
        net: r2(outTax - inTax),
      };
    }),
    interFirm: round(interFirm),
    notClear, setoffs,
  };
}

function homeStateCode(wh) {
  const count = new Map();
  for (const f of gstFacts(wh)) {
    if (f.side !== 'out' || f.kind !== 'sales' || tiny(f.cgst + f.sgst) || !tiny(f.igst)) continue;
    const g = String(ledgerOf(wh, f.party)?.gstin || '').trim().toUpperCase();
    if (!isGstin(g)) continue;
    count.set(g.slice(0, 2), (count.get(g.slice(0, 2)) || 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}

export function gstParties(wh, { range = null, isOwn = () => false } = {}) {
  const home = homeStateCode(wh);
  const parties = new Map();
  for (const f of gstFacts(wh)) {
    if (!inRange(f.date, range) || (f.kind !== 'sales' && f.kind !== 'credit')) continue;
    let p = parties.get(f.partyNorm);
    if (!p) {
      const led = ledgerOf(wh, f.party);
      const gstin = String(led?.gstin || '').trim().toUpperCase();
      p = { party: f.party, gstin, state: led?.state || '', bills: 0, notes: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, cess: 0, tax: 0, value: 0, interFirm: isOwn(f.party) };
      parties.set(f.partyNorm, p);
    }
    if (f.kind === 'sales') p.bills += 1; else p.notes += 1;
    for (const k of ['taxable', ...HEADS, 'tax', 'value']) p[k] += f[k];
  }
  const rows = [...parties.values()].map((p) => {
    const checks = [];
    const valid = isGstin(p.gstin);
    if (p.gstin && !valid) checks.push('GSTIN does not look right');
    if (valid && home && p.gstin.slice(0, 2) !== home && !tiny(p.cgst + p.sgst)) checks.push('Other state: should be IGST, not CGST + SGST');
    if (valid && home && p.gstin.slice(0, 2) === home && !tiny(p.igst)) checks.push('Same state: should be CGST + SGST, not IGST');
    if (p.interFirm) checks.push('Bill to our other firm');
    return { ...round(p), stateCode: valid ? p.gstin.slice(0, 2) : '', checks };
  }).sort((a, b) => b.taxable - a.taxable);
  const b2b = rows.filter((r) => r.gstin);
  const b2c = rows.filter((r) => !r.gstin);
  const sum = (list) => round(list.reduce((acc, r) => { for (const k of ['taxable', ...HEADS, 'tax', 'value']) acc[k] += r[k]; acc.count += 1; return acc; }, zero()));
  return { period: { from: range?.from || '', to: range?.to || '' }, homeStateCode: home, b2b, b2c, totals: { b2b: sum(b2b), b2c: sum(b2c) }, problems: rows.filter((r) => r.checks.some((c) => c !== 'Bill to our other firm')).length };
}

export function gstBills(wh, { range = null, side: wanted = 'out', party = '' } = {}) {
  const want = normName(party);
  const rows = [];
  for (const f of gstFacts(wh)) {
    if (f.side !== wanted || !inRange(f.date, range)) continue;
    if (want && f.partyNorm !== want) continue;
    const led = ledgerOf(wh, f.party);
    rows.push({
      voucherId: f.id, date: f.date, voucherNo: f.no, voucherType: f.type, kind: KIND_LABELS[f.kind], party: f.party, narration: wh.voucherById?.get(f.id)?.narration || '',
      gstin: String(led?.gstin || '').trim().toUpperCase(),
      rate: f.rates.length === 1 ? rateLabel(f.rates[0].rate) : f.rates.map((r) => rateLabel(r.rate)).join(' + ') || '—',
      ...round({ taxable: f.taxable, cgst: f.cgst, sgst: f.sgst, igst: f.igst, cess: f.cess, tax: f.tax, value: f.value }),
    });
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || String(a.voucherNo).localeCompare(String(b.voucherNo)));
  return { period: { from: range?.from || '', to: range?.to || '' }, side: wanted, rows };
}

function itemMetaOf(wh, name) {
  return wh.itemMeta?.get(normName(name)) || null;
}
export function hsnLookups(wh, { range = null, side: wanted = 'out', known = new Map() } = {}) {
  const idx = bookIndex(wh);
  const need = new Map();
  for (const f of gstFacts(wh)) {
    if (f.side !== wanted || f.kind === 'otherOut' || f.kind === 'otherIn' || !inRange(f.date, range)) continue;
    for (const it of idx.items.get(f.id) || []) {
      const key = normName(it.name);
      if (!key || known.has(key) || itemMetaOf(wh, it.name)?.hsnCode) continue;
      const prev = need.get(key);
      if (!prev || it.date > prev.date) need.set(key, { date: it.date, externalKey: it.externalKey });
    }
  }
  return need;
}

export function hsnSummary(wh, { range = null, side: wanted = 'out', fromBills = new Map() } = {}) {
  const idx = bookIndex(wh);
  const rows = new Map();
  const rowOf = (key, init) => { let r = rows.get(key); if (!r) { r = { ...init, items: new Set(), units: new Map(), rates: new Set(), taxable: 0, cgst: 0, sgst: 0, igst: 0, cess: 0, tax: 0, bills: new Set() }; rows.set(key, r); } return r; };
  for (const f of gstFacts(wh)) {
    if (f.side !== wanted || f.kind === 'otherOut' || f.kind === 'otherIn' || !inRange(f.date, range)) continue;
    const items = (idx.items.get(f.id) || []).filter((it) => (Number(it.mag) || 0) > 0);
    const itemSum = items.reduce((a, it) => a + (Number(it.mag) || 0), 0);
    const rate = f.rates.length === 1 ? f.rates[0].rate : 'mixed';
    if (!items.length || itemSum <= 0) {
      const r = rowOf('none:lines', { hsn: '', description: 'Bills with no item lines', source: 'none' });
      r.taxable += f.taxable; for (const h of HEADS) { r[h] += f[h]; r.tax += f[h]; }
      r.rates.add(rate); r.bills.add(f.id);
      continue;
    }
    const scale = f.taxable / itemSum;
    const dir = Math.sign(scale) || 1;
    for (const it of items) {
      const share = (Number(it.mag) || 0) / itemSum;
      const meta = itemMetaOf(wh, it.name);
      const billHsn = fromBills.get(normName(it.name));
      const hsn = String(meta?.hsnCode || billHsn?.hsn || '').trim();
      const group = meta?.group || it.group || '(Ungrouped)';
      const key = hsn ? `hsn:${hsn}` : `none:${normName(group)}`;
      const r = rowOf(key, hsn
        ? { hsn, description: billHsn?.description || '', source: meta?.hsnCode ? 'master' : 'bills' }
        : { hsn: '', description: `HSN not found (stock group ${group})`, source: 'none' });
      if (hsn && !r.description && billHsn?.description) r.description = billHsn.description;
      if (hsn && r.source === 'bills' && meta?.hsnCode) r.source = 'master';
      r.taxable += (Number(it.mag) || 0) * scale;
      for (const h of HEADS) { r[h] += f[h] * share; r.tax += f[h] * share; }
      const unit = String(it.unit || meta?.unit || '').trim() || 'nos';
      r.units.set(unit, (r.units.get(unit) || 0) + Math.abs(Number(it.qty) || 0) * dir);
      r.items.add(it.name); r.rates.add(rate); r.bills.add(f.id);
      if (!r.description) r.description = group;
    }
  }
  const out = [...rows.values()].map((r) => {
    const rateList = [...r.rates];
    return {
      hsn: r.hsn, description: r.description, source: r.source,
      quantity: [...r.units].map(([u, q]) => `${Math.round(q * 100) / 100} ${u}`).join('; '),
      rate: rateList.length === 1 ? (rateList[0] === 'mixed' ? 'Mixed' : rateLabel(rateList[0])) : 'Mixed',
      items: r.items.size, bills: r.bills.size,
      taxable: r2(r.taxable), cgst: r2(r.cgst), sgst: r2(r.sgst), igst: r2(r.igst), cess: r2(r.cess), tax: r2(r.tax), value: r2(r.taxable + r.tax),
    };
  }).sort((a, b) => (a.source === 'none') - (b.source === 'none') || b.taxable - a.taxable);
  const withHsn = out.filter((r) => r.hsn);
  return {
    period: { from: range?.from || '', to: range?.to || '' }, side: wanted, rows: out,
    total: round(out.reduce((acc, r) => { for (const k of ['taxable', ...HEADS, 'tax', 'value']) acc[k] += r[k]; acc.count += 1; return acc; }, zero())),
    withHsnTaxable: r2(withHsn.reduce((a, r) => a + r.taxable, 0)),
  };
}
