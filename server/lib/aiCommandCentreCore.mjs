import { normName, round2 } from './util.mjs';
import { periodBooks, resolveWarehouses, todayShop } from './warehouseRuntime.mjs';
import { ownFirmTest } from './ownParties.mjs';
import * as Geo from './geoMarket/engine.mjs';
import * as PI from './productIntelligence.mjs';
import * as FieldForce from './fieldForce.mjs';
import * as ShortageEngine from './shortageEngine.mjs';
import * as SchemeEngine from './scheme.mjs';
import * as SchemeStore from './schemeStore.mjs';
import * as Ads from './advertisement.mjs';
import * as DispatchStore from './dispatchShortageStore.mjs';
import * as Credit from './creditControl.mjs';
import { promiseCounts, promiseOutcome } from './promiseRules.mjs';
import * as OrderMgmt from './orderManagementStore.mjs';
import * as AdvancedAnalytics from './advancedAnalytics.mjs';
import * as PricingEngine from './pricing/engine.mjs';
import { listRetailers, getRetailer } from './retailer360.mjs';
import { detectBrand } from './aiOrderWriter.mjs';
import { groupedReport, stockReport } from './reports.mjs';
import { prevRangeOf } from './marketIntelligence.mjs';
import { getSalesmanDistributionOverview } from './hierarchyBuilder.mjs';
import * as SalesTargets from './salesTargets.mjs';
import { interCompanyTest } from './priceBook/firms.mjs';
import * as BillLifecycle from './billLifecycle.mjs';
import {openMetaDb, ensureSchemaOnce} from './metaDbRuntime.mjs';
import * as Analyst from './aiAnalyst.mjs';
import { OWNER_PATTERNS, nearDays, plain, readHindi, readOwnerQuestion } from './ownerQuestions.mjs';
import { companyNamedIn } from './aiCompanyMention.mjs';
import { profile, sayOwnBrandAs } from './companyProfileCore.mjs';

const NOT_A_PLACE_RE = /^(?:a\s+|an\s+|the\s+)?(?:excel|xlsx?|csv|sheet|spreadsheet|form|format|pdf|report|file|download|data|details?|table|list|total|summary|short|brief|full|hindi|english|words?|figures?|numbers?|rupees?|lakhs?|crores?)(?:\s+(?:form|format|sheet|file|report|table|list))?$/i;
export function extractMarket(question) {
  const q = String(question || '').replace(/\b(?:city|district|town|market|area|shahar|zila)\s+of\s+/gi, '');
  const re = /\b(?:in|at|for)\s+([A-Za-z][A-Za-z\s]{2,25}?)(?:\s+this\s+(?:week|month)|\s+(?:but|and|which|that|than|to|because|so|where|when|if|can|could|would|should|is|are|was|were|has|have|had|do|does|not|be|district|city|wise|with|products?|sold|sell|selling|in|of|date|range|from|between|during|till|until|upto|excel|sheet|form|format|pdf|report|january|february|march|april|may|june|july|august|september|october|november|december)\b|\s+\d|[?.,]|$)/gi;
  for (const m of q.matchAll(re)) {
    const cand = m[1].trim().replace(/^(?:city|district)\s+/i, '').replace(/\s+in$/i, '').replace(/\s+(?:but|and|which|that|can|could|should|is|are|not|be|sold|sell|selling)\b.*$/i, '').trim();
    if (!cand || /^(?:the\s+)?(?:last|this|next|previous|current|past|coming|is|iss|pichh?l[ei]|agl[ei]|aane)\b/i.test(cand) || /^(?:today|yesterday|tomorrow|aaj|kal)\b/i.test(cand)) continue;
    if (NOT_A_PLACE_RE.test(cand)) continue;
    return cand;
  }
  return null;
}

const MONTH_INDEX = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
const MON = String.raw`(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)`;
const monthOf = (word) => MONTH_INDEX[String(word).slice(0, 3).toLowerCase()];
const fullYear = (text) => { if (!text) return null; const n = Number(text); const y = text.length === 2 ? 2000 + n : n; return y >= 2015 && y <= 2040 ? y : null; };
const lastDay = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
const ymd8 = (y, m, d) => `${y}${String(m + 1).padStart(2, '0')}${String(d).padStart(2, '0')}`;
const DATE_FINDERS = [
  { re: new RegExp(String.raw`(?<![\d/.-])(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?![\d/.-])`, 'g'), read: (x) => {
    let d = Number(x[1]), m = Number(x[2]);
    if (m > 12 && d <= 12) [d, m] = [m, d];
    return m >= 1 && m <= 12 && d >= 1 ? { kind: 'day', y: fullYear(x[3]), m: m - 1, d } : null;
  } },
  { re: new RegExp(String.raw`\b(\d{1,2})(?:st|nd|rd|th)?[\s-]*(?:of\s+)?${MON}\b(?:[\s,'-]+(\d{4}|\d{2})\b)?`, 'gi'), read: (x) => (Number(x[1]) >= 1 ? { kind: 'day', y: fullYear(x[3]), m: monthOf(x[2]), d: Number(x[1]) } : null) },
  { re: new RegExp(String.raw`\b${MON}\s+(\d{1,2})(?:(st|nd|rd|th)\b(?:[\s,]+(\d{4})\b)?|[\s,]+(\d{4})\b)`, 'gi'), read: (x) => ({ kind: 'day', y: fullYear(x[4] || x[5]), m: monthOf(x[1]), d: Number(x[2]) }) },
  { re: new RegExp(String.raw`\b${MON}(?:[\s,]+(\d{4})|['-](\d{2}))\b`, 'gi'), read: (x) => { const y = fullYear(x[2] || x[3]); return y ? { kind: 'month', y, m: monthOf(x[1]) } : null; } },
  { re: /\b(?:fy\s*'?(\d{2}|\d{4})(?:\s*[-/]\s*(\d{2}|\d{4}))?|(20\d{2})\s*[-/]\s*(\d{2})(?!\d|[-/.]\d))\b/gi, read: (x) => {
    const first = fullYear(x[1] || x[3]); const second = fullYear(x[2] || x[4]);
    const start = second ? second - 1 : first - 1; 
    return start && (!second || second === start + 1) ? { kind: 'fy', y: start } : null;
  } },
  { re: new RegExp(String.raw`\b(?:in|for|during)\s+(?:the\s+month\s+of\s+)?${MON}\b`, 'gi'), read: (x) => ({ kind: 'month', y: null, m: monthOf(x[1]) }) },
];
function findDates(s) {
  const found = [];
  for (const f of DATE_FINDERS) {
    for (const x of s.matchAll(f.re)) {
      const at = x.index; const end = at + x[0].length;
      if (found.some((o) => at < o.end && end > o.at)) continue; 
      const r = f.read(x);
      if (r && r.m != null && r.m >= 0) found.push({ ...r, at, end });
      else if (r && r.kind === 'fy') found.push({ ...r, at, end });
    }
  }
  return found.sort((a, b) => a.at - b.at);
}
function settleYear(t, todayYmd, fallbackYear) {
  if (t.y != null || t.kind === 'fy') return t;
  const y = Number(todayYmd.slice(0, 4));
  const probe = ymd8(fallbackYear ?? y, t.m, t.kind === 'day' ? Math.min(t.d, lastDay(fallbackYear ?? y, t.m)) : 1);
  return { ...t, y: fallbackYear ?? (probe > todayYmd ? y - 1 : y) };
}
const startOf = (t) => (t.kind === 'fy' ? `${t.y}0401` : ymd8(t.y, t.m, t.kind === 'day' ? Math.min(t.d, lastDay(t.y, t.m)) : 1));
const endOf = (t) => (t.kind === 'fy' ? `${t.y + 1}0331` : ymd8(t.y, t.m, t.kind === 'day' ? Math.min(t.d, lastDay(t.y, t.m)) : lastDay(t.y, t.m)));
const RANGE_JOIN = /^\s*(?:to|till|until|upto|up\s+to|through|thru|and|se|-|–|—)\s*$/i;
export function extractExplicitPeriod(question) {
  const s = String(question || '');
  const dates = findDates(s);
  if (!dates.length) return null;
  const todayYmd = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, '');
  for (let i = 0; i < dates.length - 1; i += 1) {
    const [a, b] = [dates[i], dates[i + 1]];
    const endFirst = /\bfrom\s*$/i.test(s.slice(a.end, b.at)) && /\b(?:till|until|upto|up\s+to)\s*$/i.test(s.slice(0, a.at));
    if (!endFirst && !RANGE_JOIN.test(s.slice(a.end, b.at))) continue;
    // "10 October to 31 March" runs over the year end: the start is the last one that has come, the end is the next one after it.
    const [start, end] = endFirst ? [b, a] : [a, b];
    let first, second;
    if (end.y != null || end.kind === 'fy' || (/^\s*and\s*$/i.test(s.slice(a.end, b.at)) && !/\bbetween\s*$/i.test(s.slice(0, a.at)))) {
      second = settleYear(end, todayYmd);
      first = settleYear(start, todayYmd, second.y);
      if (start.y == null && end.y != null && startOf(first) > endOf(second)) first = { ...first, y: first.y - 1 };
    } else {
      first = settleYear(start, todayYmd);
      second = settleYear(end, todayYmd, first.y);
      if (endOf(second) < startOf(first)) second = { ...second, y: second.y + 1 };
    }
    let from = startOf(first), to = endOf(second);
    if (from > to) [from, to] = [startOf(second), endOf(first)];
    return { from, to, at: a.at };
  }
  const one = settleYear(dates[0], todayYmd);
  return { from: startOf(one), to: endOf(one), at: dates[0].at };
}

export function extractPeriod(question) {
  const s = readHindi(question).toLowerCase();
  const now = new Date();
  const y = now.getUTCFullYear(), mo = now.getUTCMonth();
  const ymdOf = (d) => d.toISOString().slice(0, 10).replace(/-/g, '');
  const span = (fromD, toD) => ({ from: ymdOf(fromD), to: ymdOf(toD) });
  const explicit = extractExplicitPeriod(s);
  const qIdx = Math.floor(mo / 3);
  const LAST = '(?:last|previous|past|pichh?l[ei])';
  const THIS = '(?:this|current|iss?)';
  const MONTH = '(?:month|mah[ei][ne][ae]?|mahina)';
  const YEAR = '(?:year|fy|financial\\s+year|saal)';
  const makers = [
    { re: new RegExp(String.raw`\b${LAST}\s+quarter\b`), mk: () => { const qq = qIdx === 0 ? 3 : qIdx - 1, yy = qIdx === 0 ? y - 1 : y; return span(new Date(Date.UTC(yy, qq * 3, 1)), new Date(Date.UTC(yy, qq * 3 + 3, 0))); } },
    { re: new RegExp(String.raw`\b${THIS}\s+quarter\b`), mk: () => span(new Date(Date.UTC(y, qIdx * 3, 1)), now) },
    { re: new RegExp(String.raw`\b${LAST}\s+${MONTH}\b`), mk: () => span(new Date(Date.UTC(y, mo - 1, 1)), new Date(Date.UTC(y, mo, 0))) },
    { re: new RegExp(String.raw`\b${THIS}\s+${MONTH}\b`), mk: () => span(new Date(Date.UTC(y, mo, 1)), now) },
    { re: new RegExp(String.raw`\b${THIS}\s+${YEAR}\b`), mk: () => span(new Date(Date.UTC(mo >= 3 ? y : y - 1, 3, 1)), now) },
    { re: new RegExp(String.raw`\b${LAST}\s+${YEAR}\b`), mk: () => { const fy = (mo >= 3 ? y : y - 1) - 1; return span(new Date(Date.UTC(fy, 3, 1)), new Date(Date.UTC(fy + 1, 3, 0))); } },
  ];
  let bestIdx = explicit ? explicit.at : Infinity, bestMk = explicit ? () => ({ from: explicit.from, to: explicit.to }) : null;
  for (const { re, mk } of makers) { const m = s.match(re); if (m && m.index < bestIdx) { bestIdx = m.index; bestMk = mk; } }
  return bestMk ? bestMk() : nearDays(question);
}

export const QUERY_STOP = new Set(['sale', 'sales', 'sold', 'sell', 'selling', 'total', 'order', 'orders', 'outstanding', 'balance', 'due', 'dues', 'payment', 'payments', 'business', 'performance', 'purchase', 'purchases', 'buy', 'buys', 'bought', 'kitna', 'kitni', 'kya', 'kaisa', 'kaise', 'ka', 'ki', 'ke', 'ko', 'se', 'me', 'mein', 'aur', 'hai', 'hain', 'ho', 'vs', 'versus', 'compare', 'comparison', 'last', 'this', 'previous', 'current', 'past', 'month', 'quarter', 'year', 'week', 'mahine', 'mahina', 'saal', 'today', 'yesterday']);

export function pickRetailerFromQuestion(q, all) {
  const rawTokens = normName(q).split(/\s+/).filter((t) => t && !QUERY_STOP.has(t));
  const qTokens = new Set(rawTokens);
  for (let i = 0; i < rawTokens.length - 1; i++) qTokens.add(rawTokens[i] + rawTokens[i + 1]);
  const fuzzy = (nt) => qTokens.has(nt) || (nt.length >= 4 && [...qTokens].some((qt) => qt.length >= 4 && (qt.startsWith(nt) || nt.startsWith(qt))));
  const tokensByRetailer = all.map((r) => normName(r.ledgerName).split(/\s+/).filter((t) => t && !(/^\d+$/.test(t) && t.length < 4)));
  const df = new Map();
  for (const toks of tokensByRetailer) for (const t of new Set(toks)) df.set(t, (df.get(t) || 0) + 1);
  const weight = (t) => 1 / Math.log2(2 + (df.get(t) || 1));

  let best = null, second = null;
  all.forEach((r, i) => {
    const toks = tokensByRetailer[i];
    if (!toks.length) return;
    let matchedW = 0, totalW = 0, distinct = 0;
    for (const t of toks) { const w = weight(t); totalW += w; if (fuzzy(t)) { matchedW += w; if (t.length >= 4) distinct++; } }
    const score = totalW ? matchedW / totalW : 0;
    const cand = { r, score, distinct };
    const beats = (a, b) => !b || a.score > b.score + 0.08 || (Math.abs(a.score - b.score) <= 0.08 && a.distinct > b.distinct) || (a.score > b.score && a.distinct >= b.distinct);
    if (beats(cand, best)) { second = best; best = cand; }
    else if (!second || score > second.score) second = cand;
  });
  if (!best || best.distinct < 1) return null;
  if (best.score >= 0.6) return best.r;
  if (best.distinct >= 2 && best.score >= 0.35 && (!second || best.score - second.score >= 0.1 || best.distinct > second.distinct)) return best.r;
  return null;
}

export function pickNameLoose(q, names) {
  const qt = normName(q).split(/\s+/).filter((t) => t.length >= 3);
  if (!qt.length) return null;
  const hits = (names || []).filter((name) => {
    const nt = normName(name).split(/\s+/).filter(Boolean);
    return qt.some((t) => nt.some((n) => n === t || (n.length >= 4 && t.length >= 4 && (n.startsWith(t) || t.startsWith(n)))));
  });
  return hits.length === 1 ? hits[0] : null;
}

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ai_command_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT,
      question TEXT NOT NULL,
      matched_intent TEXT,
      confidence TEXT NOT NULL,
      author TEXT,
      created_at TEXT NOT NULL
    );
  `);
}
let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }

export const periodLabel = (range) => {
  if (!range) return '';
  const f = (v) => `${v.slice(6, 8)}-${v.slice(4, 6)}-${v.slice(0, 4)}`;
  return `${f(range.from)} to ${f(range.to)}`;
};

/** "Who is the prime minister": one word is also in shop names, but the other says it is not about a shop. */
const WHO_IS = /^\s*(?:who|what)(?:\s+(?:is|was|are|were)|['’]s)\b|\bkaun\s+(?:hai|tha)\b/i;
const SHOP_FACTS = /^(?:salesm[ae]n|owner|phone|mobile|number|address|town|city|area|limit|credit|status|name|code|level|price|rate|discount|details?|account|ledger|bills?|visits?|orders?)$/;
function notAboutAShop(q, all) {
  if (!WHO_IS.test(q)) return false;
  const names = new Set(all.flatMap((r) => normName(r.ledgerName).split(/[^\p{L}\p{M}\p{N}]+/u)));
  return normName(q).split(/[^\p{L}\p{M}\p{N}]+/u).some((w) => w.length >= 4 && !QUERY_STOP.has(w) && !DUES_WORDS.has(w) && !TOP_WORDS.has(w) && !SHOP_FACTS.test(w) && !names.has(w) && !names.has(w.replace(/s$/, '')) && !names.has(`${w}s`));
}
function resolveRetailerFromQuestion(q, firm) {
  const all = listRetailers({ firm, limit: 1000000 }).rows || [];
  return notAboutAShop(q, all) ? null : pickRetailerFromQuestion(q, all);
}
export function findAmbiguousToken(q, all) {
  const qt = [...new Set(normName(q).split(/\s+/).filter((t) => t.length >= 4 && !QUERY_STOP.has(t)))];
  if (!qt.length) return null;
  let best = null;
  for (const t of qt) {
    const hits = all.filter((r) => normName(r.ledgerName).split(/\s+/).some((n) => n === t || (n.length >= 4 && t.length >= 4 && (n.startsWith(t) || t.startsWith(n)))));
    if (hits.length >= 2 && hits.length <= 12 && (!best || hits.length < best.hits.length)) best = { token: t, hits };
  }
  return best;
}
function namedRetailerSignal(q, firm) {
  const all = listRetailers({ firm, limit: 1000000 }).rows || [];
  if (notAboutAShop(q, all)) return null;
  if (pickRetailerFromQuestion(q, all)) return 'resolved';
  return findAmbiguousToken(q, all) ? 'ambiguous' : null;
}
function retailerDisambiguate(q, { firm } = {}) {
  const all = listRetailers({ firm, limit: 1000000 }).rows || [];
  if (notAboutAShop(q, all)) return null;
  if (pickRetailerFromQuestion(q, all)) return null; 
  const amb = findAmbiguousToken(q, all);
  if (!amb) return null;
  return {
    insight: `${amb.hits.length} shops match "${amb.token}" — I won't guess. Which one did you mean?`,
    supportingData: amb.hits.slice(0, 12).map((r) => ({ retailer: r.ledgerName, salesman: r.salesman || '—', totalSales: round2(r.totalSales || 0) })),
    suggestedAction: 'Ask again with more of the shop name — the town or the ledger code settles it.',
    noNarrate: true,
    confidence: 'Medium', dataSource: 'Retailer 360 ledger list',
  };
}
const inr = (n) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');


function retailerBrandShare(q, { firm, range } = {}) {
  const r0 = resolveRetailerFromQuestion(q, firm);
  if (!r0) return null; 
  let r = r0;
  const brandAgg = new Map();
  const productRows = [];
  let avatarProductCount = 0, otherProductCount = 0;
  try {
    const detail = getRetailer({ id: r0.id, range: range || undefined, withOldBooks: !!range });
    if (detail && detail.ok) {
      if (range && detail.retailer && Number.isFinite(detail.retailer.totalSales)) r = { ...r0, ...detail.retailer };
      const prods = detail.products || [];
      avatarProductCount = prods.filter((p) => p.classification === 'Avatar' && (p.value || 0) !== 0).length;
      otherProductCount = prods.filter((p) => p.classification !== 'Avatar' && (p.value || 0) !== 0).length;
      for (const p of prods) {
        if (p.classification === 'Avatar') continue;
        const b = detectBrand(p.name);
        const key = b && b !== 'avatar' ? b.toUpperCase() : 'Other / unbranded';
        brandAgg.set(key, (brandAgg.get(key) || 0) + (p.value || 0));
      }
      const topOf = (avatar) => prods
        .filter((p) => (p.classification === 'Avatar') === avatar)
        .sort((a, b) => (b.value || 0) - (a.value || 0)).slice(0, 6);
      for (const p of topOf(true)) productRows.push({ segment: `Avatar product: ${p.name}`, sales: round2(p.value || 0) });
      for (const p of topOf(false)) productRows.push({ segment: `Other-brand product: ${p.name}`, sales: round2(p.value || 0) });
    }
  } catch {  }
  const period = range ? ` in ${periodLabel(range)}` : '';
  if (!(r.totalSales > 0)) {
    return { insight: `${r.ledgerName} has no recorded sales${period || ' in the selected data'}.`, supportingData: [], suggestedAction: 'Try a different period, or open Retailer 360 for this retailer.', confidence: 'Low', dataSource: 'Retailer 360 (real Tally sales)' };
  }
  const avatarPct = range && r.totalSales ? round2(((r.avatarSales || 0) / r.totalSales) * 100) : r.avatarPenetration;
  const otherPct = round2(Math.max(0, 100 - avatarPct));
  const brandRows = [...brandAgg.entries()]
    .map(([brand, value]) => ({ brand, sales: round2(value), sharePct: r.totalSales ? round2((value / r.totalSales) * 100) : 0 }))
    .sort((a, b) => b.sales - a.sales);
  const topOther = brandRows.find((b) => b.brand !== 'Other / unbranded') || brandRows[0];
  const supportingData = [
    { segment: 'TOTAL', sales: r.totalSales, sharePct: 100 },
    { segment: 'Avatar', sales: r.avatarSales, sharePct: avatarPct },
    { segment: 'Other brands', sales: r.wholesaleSales, sharePct: otherPct },
    ...brandRows.slice(0, 8).map((b) => ({ segment: `• ${b.brand}`, sales: b.sales, sharePct: b.sharePct })),
    ...productRows,
  ];
  const countBit = avatarProductCount || otherProductCount ? ` They bought ${avatarProductCount} distinct Avatar product(s) and ${otherProductCount} other-brand product(s)${period ? ' in this period' : ''}.` : '';
  return {
    insight: `${r.ledgerName} has bought ${inr(r.totalSales)} total${period}${r.salesman ? ` (salesman: ${r.salesman})` : ''}. Avatar is ${avatarPct}% (${inr(r.avatarSales)}); other brands ${otherPct}% (${inr(r.wholesaleSales)})${topOther ? `, led by ${topOther.brand} at ${topOther.sharePct}%` : ''}.${countBit}`,
    supportingData,
    suggestedAction: avatarPct < 40
      ? `Avatar share is only ${avatarPct}% here — a clear conversion target${topOther ? `, especially against ${topOther.brand}` : ''}. Open Retailer 360 for the product-level list.`
      : `Avatar share is a healthy ${avatarPct}%. Protect it and cross-sell adjacent Avatar categories.`,
    confidence: 'High',
    dataSource: 'Retailer 360 (real Tally sales — Avatar vs wholesale by product)',
  };
}
function pushInMarket(q, { firm, range } = {}) {
  const market = extractMarket(q);
  if (!market) return null;
  const whs = periodBooks(firm);
  const { rows } = Geo.getGeoSuggestions(whs, { market, range: range || undefined });
  const push = rows.filter((r) => r.action === 'Push' && normName(r.market) === normName(market));
  if (!push.length) return { insight: `No specific Push recommendations found for ${market} in the current data.`, supportingData: [], suggestedAction: 'Check the Geo Distribution Intelligence page for this market directly.', confidence: 'Low', dataSource: 'Geo Market Suggestions engine' };
  return {
    insight: `${push.length} Avatar product(s) are recommended to push in ${market} this period.`,
    supportingData: push.slice(0, 15),
    suggestedAction: push[0].suggestedAction,
    confidence: 'High', dataSource: 'Geo Market Suggestions engine (real sales + Product Intelligence status)',
  };
}

function wholesaleNotAvatar(q, { firm, range } = {}) {
  const whs = periodBooks(firm);
  const wts = Geo.getWholesaleToAvatar(whs, { range: range || undefined });
  const rows = (wts.rows || []).filter((r) => (r.currentAvatarSales || 0) === 0).sort((a, b) => b.wholesaleSales - a.wholesaleSales);
  return {
    insight: `${rows.length} retailer/category combinations buy wholesale brands but have zero Avatar sales in that category.`,
    supportingData: rows.slice(0, 20),
    suggestedAction: rows[0]?.suggestedAction || 'Map a Avatar equivalent category and introduce it to these retailers.',
    confidence: rows.length ? 'High' : 'Low', dataSource: 'Wholesale-to-Avatar comparison engine',
  };
}

function wastingVisits(q, { firm }) {
  const ov = FieldForce.getOverview({ firm });
  const ranked = [...ov.bySalesman].filter((s) => s.visits >= 3).sort((a, b) => (a.productivePct - b.productivePct) || (b.flagged - a.flagged));
  if (!ranked.length) return { insight: 'Not enough visit data yet to judge visit quality.', supportingData: [], suggestedAction: 'Wait for more visits to be logged.', confidence: 'Low', dataSource: 'Field Force visit analytics' };
  const worst = ranked[0];
  return {
    insight: `${worst.salesman} has the lowest productive-visit rate (${worst.productivePct}% of ${worst.visits} visits resulted in an order)${worst.flagged ? `, with ${worst.flagged} flagged visit(s)` : ''}.`,
    supportingData: ranked.slice(0, 10),
    suggestedAction: `Review ${worst.salesman}'s recent visit reasons and flagged visits; consider a joint field visit.`,
    confidence: 'High', dataSource: 'Field Force visit analytics (real check-in/out + order-linkage data)',
  };
}

function shortageRevenueLoss(q, { firm }) {
  const b = ShortageEngine.getShortageBreakdown({ firm, dimension: 'product' });
  const rows = (b.rows || []).filter((r) => r.shortageValue > 0).sort((a, b2) => b2.shortageValue - a.shortageValue);
  if (!rows.length) return { insight: 'No shortage value recorded currently.', supportingData: [], suggestedAction: 'No action needed.', confidence: 'Low', dataSource: 'Shortage breakdown engine' };
  return {
    insight: `"${rows[0].key}" has caused the highest shortage-linked revenue exposure: ₹${Math.round(rows[0].shortageValue).toLocaleString('en-IN')} across ${rows[0].lines} line(s).`,
    supportingData: rows.slice(0, 15),
    suggestedAction: `Prioritize restocking "${rows[0].key}" and follow up its Shortage Pending lines first.`,
    confidence: 'High', dataSource: 'Shortage/Dispatch breakdown engine (real order-fulfillment data)',
  };
}

function schemeBilledNotVerified(q, { firm }) {
  const schemes = SchemeStore.listSchemes({ firm, status: 'Active' });
  let items = [];
  for (const s of schemes) { const r = SchemeEngine.getSchemeReports(s.id); if (r) items = items.concat(r.billedNotVerified.map((i) => ({ ...i, schemeName: s.name }))); }
  return {
    insight: `${items.length} scheme product line(s) are billed but have not yet been verified by the accountant or salesman.`,
    supportingData: items.slice(0, 20),
    suggestedAction: items.length ? 'Ask the assigned accountants to confirm dispatch on these items so salesman verification can follow.' : 'No pending items.',
    confidence: items.length ? 'High' : 'Low', dataSource: 'Scheme dual-verification engine (real billed vouchers)',
  };
}

function advertisementCandidates(q, { firm }) {
  const retailers = listRetailers({ firm, shopsOnly: true, sort: 'totalSales', limit: 500 }).rows || [];
  const existingRequests = new Set(Ads.listRequests({ firm }).map((r) => normName(todayShop(r.firm, r.retailer_ledger_name))));
  const candidates = retailers.filter((r) => r.totalSales > 0 && !existingRequests.has(normName(r.ledgerName))).sort((a, b) => b.totalSales - a.totalSales).slice(0, 15);
  return {
    insight: `${candidates.length} high-sales retailers currently have no advertisement request on file.`,
    supportingData: candidates.map((c) => ({ retailer: c.ledgerName, totalSales: c.totalSales, avatarPenetration: c.avatarPenetration, state: c.state })),
    suggestedAction: candidates.length ? `Consider offering ${candidates[0].ledgerName} (₹${Math.round(candidates[0].totalSales).toLocaleString('en-IN')} sales) display material or a board.` : 'No obvious gaps found.',
    confidence: 'Medium', dataSource: 'Retailer 360 + Advertisement request history (this is a suggestion surfaced from real sales data — the actual approval decision is a human judgment call, not an automated score)',
  };
}

function complaintStillPushed(q, { firm }) {
  const whs = resolveWarehouses(firm);
  const { rows } = Geo.getGeoSuggestions(whs, {});
  const rows2 = rows.filter((r) => r.status === 'Complaint Issue' && r.action === 'Avoid');
  const byProduct = new Map();
  for (const r of rows2) { if (!byProduct.has(r.product)) byProduct.set(r.product, []); byProduct.get(r.product).push(r.market); }
  const list = [...byProduct.entries()].map(([product, markets]) => ({ product, markets: [...new Set(markets)] }));
  return {
    insight: `${list.length} Complaint Issue product(s) are still recording real sales somewhere in the network.`,
    supportingData: list.slice(0, 20),
    suggestedAction: list.length ? `Alert salesmen selling "${list[0].product}" in ${list[0].markets.join(', ')} to stop active push — service existing demand only.` : 'None found — good.',
    confidence: list.length ? 'High' : 'Low', dataSource: 'Product Intelligence status + real geo sales (never recommends aggressive push for Complaint Issue products)',
  };
}

function lowPenetrationDistrict(q, { firm }) {
  const whs = resolveWarehouses(firm);
  const { rows } = Geo.getDistrictIntelligence(whs, {});
  const ranked = rows.filter((r) => r.totalRetailers >= 5 && r.district && !/unknown/i.test(r.district)).sort((a, b) => (a.penetrationPercent ?? 0) - (b.penetrationPercent ?? 0));
  if (!ranked.length) return { insight: 'Not enough district-level data resolved yet.', supportingData: [], suggestedAction: 'Check Geo Market address resolution diagnostics.', confidence: 'Low', dataSource: 'Geo Market district intelligence' };
  const worst = ranked[0];
  if ((worst.penetrationPercent ?? 0) >= 60) {
    return {
      insight: `No weak district: even the lowest, ${worst.district}, has ${worst.penetrationPercent}% of its shops buying Avatar.`,
      supportingData: [], suggestedAction: null, confidence: 'Medium', dataSource: 'Geo Market district intelligence (address-resolved real sales)',
    };
  }
  return {
    insight: `${worst.district} has the lowest Avatar penetration: ${worst.penetrationPercent}% (${worst.retailersBuyingAvatar}/${worst.totalRetailers} retailers).`,
    supportingData: ranked.slice(0, 10).map((r) => ({ district: r.district, penetrationPercent: r.penetrationPercent, totalRetailers: r.totalRetailers, retailersBuyingAvatar: r.retailersBuyingAvatar, classification: r.classification })),
    suggestedAction: worst.recommendation || `Prioritize expansion visits in ${worst.district}.`,
    confidence: 'High', dataSource: 'Geo Market district intelligence (address-resolved real sales)',
  };
}

function wholesaleClearFirst(q, { firm }) {
  const p = PI.piProducts(firm, { statuses: ['Dead Stock'] });
  const rows = (p.rows || p.products || []).sort((a, b) => (b.stockValue || 0) - (a.stockValue || 0));
  return {
    insight: `${rows.length} product(s) are tagged Dead Stock with real closing stock value tied up.`,
    supportingData: rows.slice(0, 15),
    suggestedAction: rows.length ? `Liquidate "${rows[0].name || rows[0].tallyName}" first — highest tied-up stock value.` : 'No Dead Stock products currently tagged.',
    confidence: rows.length ? 'High' : 'Low', dataSource: 'Product Intelligence (Dead Stock status + real closing stock)',
  };
}

function notFollowingUpRestocked(q, { firm }) {
  const statuses = DispatchStore.listShortageStatuses(firm).filter((s) => s.recovery_status === 'Restocked' && s.assigned_to);
  const visits = FieldForce.listVisits({ firm });
  const rows = statuses.map((s) => {
    const followUps = visits.filter((v) => normName(v.salesman || '') === normName(s.assigned_to) && v.visit_date >= s.updated_at.slice(0, 10).replace(/-/g, ''));
    return { orderNumber: s.order_number, item: s.item_name, assignedTo: s.assigned_to, restockedAt: s.updated_at, hasFollowUpVisit: followUps.length > 0 };
  }).filter((r) => !r.hasFollowUpVisit);
  return {
    insight: `${rows.length} restocked shortage line(s) have no follow-up visit logged by the assigned salesman since restocking.`,
    supportingData: rows.slice(0, 20),
    suggestedAction: rows.length ? `Remind ${rows[0].assignedTo} to revisit the retailer for "${rows[0].item}" now that stock is available.` : 'All restocked items have follow-up visits.',
    confidence: rows.length ? 'High' : 'Low', dataSource: 'Shortage status + Field Force visit log cross-reference',
  };
}

function fallingSalesSalesmen(q, { firm }) {
  const view = AdvancedAnalytics.getAnalyticsView({ firm, dimension: 'salesman', mode: 'growth', timeMode: 'thisMonth' });
  if (view.error) return { insight: `Could not compute salesman growth: ${view.error}`, supportingData: [], suggestedAction: null, confidence: 'Low', dataSource: 'Advanced Analytics engine' };
  const rows = (view.rows || []).filter((r) => r.growth != null && r.growth < 0 && r.prev > 0).sort((a, b) => a.growth - b.growth);
  if (!rows.length) return { insight: 'No salesman shows a sales decline vs. the previous period right now.', supportingData: [], suggestedAction: 'No action needed.', confidence: 'Low', dataSource: 'Advanced Analytics engine (this month vs previous period, real Tally sales)' };
  const worst = rows[0];
  return {
    insight: `${worst.name} has the steepest sales decline: ${worst.growth}% vs the previous period (₹${Math.round(worst.prev).toLocaleString('en-IN')} → ₹${Math.round(worst.amount).toLocaleString('en-IN')}).`,
    supportingData: rows.slice(0, 15).map((r) => ({ salesman: r.name, thisPeriod: r.amount, previousPeriod: r.prev, growthPercent: r.growth })),
    suggestedAction: `Review ${worst.name}'s retailer coverage and recent visits — sales dropped ${Math.abs(worst.growth)}%.`,
    confidence: 'High', dataSource: 'Advanced Analytics engine (real Tally sales, this period vs previous period)',
  };
}

function highOutstandingActiveOrders(q, { firm }) {
  const { rows: riskRows } = Credit.getOutstandingRisk({ firm });
  const activeStatuses = ['Approved', 'Partially Approved', 'Sent to Dispatch'];
  const activeOrders = OrderMgmt.listOrders({ firm: firm && firm !== '__combined__' ? firm : undefined }).filter((o) => activeStatuses.includes(o.status));
  const ordersByRetailer = new Map();
  for (const o of activeOrders) {
    const key = normName(todayShop(o.firm, o.retailer_ledger_name));
    if (!ordersByRetailer.has(key)) ordersByRetailer.set(key, []);
    ordersByRetailer.get(key).push(o);
  }
  const rows = riskRows
    .filter((r) => r.outstanding > 0 && ordersByRetailer.has(normName(r.retailer)))
    .map((r) => {
      const orders = ordersByRetailer.get(normName(r.retailer));
      return { retailer: r.retailer, salesman: r.salesman, outstanding: r.outstanding, overdue: r.overdue, activeOrderCount: orders.length, activeOrderValue: round2(orders.reduce((a, o) => a + (o.total_amount || 0), 0)) };
    })
    .sort((a, b) => b.outstanding - a.outstanding);
  if (!rows.length) return { insight: 'No retailer currently has both outstanding dues and an active (Approved/Sent to Dispatch) order.', supportingData: [], suggestedAction: 'No action needed.', confidence: 'Low', dataSource: 'Credit Control + Order Management cross-reference' };
  const worst = rows[0];
  return {
    insight: `${rows.length} retailer(s) have an active order in the pipeline while carrying outstanding dues. ${worst.retailer} is highest risk: ₹${Math.round(worst.outstanding).toLocaleString('en-IN')} outstanding with ${worst.activeOrderCount} active order(s) worth ₹${Math.round(worst.activeOrderValue).toLocaleString('en-IN')}.`,
    supportingData: rows.slice(0, 20),
    suggestedAction: `Consider a payment hold or collection promise on ${worst.retailer} before releasing their active order(s) — see Credit Control.`,
    confidence: 'High', dataSource: 'Credit Control outstanding risk + Order Management active orders (real data, cross-referenced by retailer)',
  };
}

function marginRiskStillPushed(q, { firm }) {
  let rows = [];
  try { rows = PricingEngine.getProfitabilityAll({ firm }).rows || []; } catch { rows = []; }
  const risky = rows
    .filter((r) => r.marginPct != null && r.marginPct < 8 && (r.salesValue || 0) > 0)
    .sort((a, b) => (a.marginPct - b.marginPct));
  if (!risky.length) return { insight: 'No currently-selling product is below the 8% margin risk threshold right now.', supportingData: [], suggestedAction: 'No action needed.', confidence: risky.length ? 'High' : 'Low', dataSource: 'Pricing Workbook profitability engine' };
  const nameOf = (r) => r.matchedTallyName || r.importedName || '(unnamed product)';
  const worst = risky[0];
  return {
    insight: `${risky.length} product(s) are still selling despite thin or negative margin. "${nameOf(worst)}" has the worst margin: ${worst.marginPct}%, with ₹${Math.round(worst.salesValue).toLocaleString('en-IN')} in real sales.`,
    supportingData: risky.slice(0, 20).map((r) => ({ product: nameOf(r), category: r.category, marginPct: r.marginPct, sellingPrice: r.sellingPrice, salesValue: r.salesValue })),
    suggestedAction: `Review "${nameOf(worst)}"'s selling price in the Pricing Workbook — margin is ${worst.marginPct}% against real cost.`,
    confidence: 'High', dataSource: 'Pricing Workbook profitability engine (real Tally purchase cost vs. typed selling price)',
  };
}

export function topOutstanding(q, { firm }) {
  const { rows } = Credit.getOutstandingRisk({ firm });
  const ranked = (rows || []).filter((r) => r.outstanding > 0).sort((a, b) => b.outstanding - a.outstanding);
  if (!ranked.length) return { insight: 'No retailer currently carries an outstanding balance.', supportingData: [], suggestedAction: 'No action needed.', confidence: 'Low', dataSource: 'Credit Control outstanding risk' };
  const worst = ranked[0];
  return {
    insight: `${ranked.length} retailer(s) carry outstanding dues. ${worst.retailer} owes the most: ₹${Math.round(worst.outstanding).toLocaleString('en-IN')}${worst.overdue ? ` (₹${Math.round(worst.overdue).toLocaleString('en-IN')} overdue)` : ''}.`,
    supportingData: ranked.slice(0, 20).map((r) => ({ retailer: r.retailer, salesman: r.salesman, outstanding: r.outstanding, overdue: r.overdue })),
    suggestedAction: `Prioritize collection from ${worst.retailer} — highest outstanding. See Credit Control.`,
    confidence: 'High', dataSource: 'Credit Control outstanding risk (real Tally receivables)',
  };
}

function marketSummary(q, { firm, range } = {}) {
  const market = extractMarket(q);
  if (!market) return null;
  const whs = periodBooks(firm);
  let s = Geo.getMarketSummary(whs, { market, level: 'city', range: range || undefined });
  if ((s.totalRetailers || 0) === 0) s = Geo.getMarketSummary(whs, { market, level: 'district', range: range || undefined });
  if ((s.totalRetailers || 0) === 0) return { insight: `No resolved sales data found for "${market}". It may be spelled differently in ledger addresses, or not yet address-resolved.`, supportingData: [], suggestedAction: 'Check Geo Distribution address resolution for this market.', confidence: 'Low', dataSource: 'Geo Market summary' };
  const total = s.avatarSales + s.wholesaleSales;
  const share = total > 0 ? Math.round((s.avatarSales / total) * 100) : 0;
  return {
    insight: `In ${market}: ₹${Math.round(s.avatarSales).toLocaleString('en-IN')} Avatar sales across ${s.retailersBuyingAvatar}/${s.totalRetailers} retailers (${share}% of category spend is Avatar; ${s.retailersNotBuyingAvatar} retailer(s) buy only wholesale).`,
    supportingData: s.topRetailers.map((r) => ({ retailer: r.name, avatarSales: r.value })),
    suggestedAction: s.retailersNotBuyingAvatar > 0 ? `Target the ${s.retailersNotBuyingAvatar} wholesale-only retailer(s) in ${market} to convert to Avatar.` : `Deepen range with existing Avatar buyers in ${market}.`,
    confidence: 'High', dataSource: 'Geo Market summary (address-resolved real sales)',
  };
}

function topProductInMarket(q, { firm, range } = {}) {
  const market = extractMarket(q);
  if (!market) return null;
  if (/\b(least|lowest|under[-\s]?sold|under[-\s]?perform|weak|poor|opportunit|can be sold|not selling|should (we )?(push|sell)|room to grow)\b/i.test(q)) return null;
  const whs = periodBooks(firm);
  const n = normName(market);
  const findRow = (rows) => rows.find((r) => normName(r.market) === n) || rows.find((r) => normName(r.market).includes(n) || n.includes(normName(r.market)));
  let row = findRow(Geo.getCityIntelligence(whs, { range: range || undefined }).rows);
  if (!row) row = findRow(Geo.getDistrictIntelligence(whs, { range: range || undefined }).rows);
  if (!row || !row.topAvatarProduct) {
    return { insight: `No Avatar product sales found for "${market}" in the current data. It may be spelled differently in ledger addresses, or not yet address-resolved.`, supportingData: [], suggestedAction: 'Check Geo Distribution address resolution for this market.', confidence: 'Low', dataSource: 'Geo Market/District intelligence' };
  }
  return {
    insight: `In ${row.market}, "${row.topAvatarProduct}" is the top-selling Avatar product (by real sales value). The market as a whole did ₹${Math.round(row.avatarSales).toLocaleString('en-IN')} in Avatar sales across ${row.retailersBuyingAvatar}/${row.totalRetailers} retailers.`,
    supportingData: [{ market: row.market, topAvatarProduct: row.topAvatarProduct, topWholesaleProduct: row.topWholesaleProduct, marketAvatarSales: row.avatarSales, retailersBuyingAvatar: row.retailersBuyingAvatar, totalRetailers: row.totalRetailers }],
    suggestedAction: `Keep "${row.topAvatarProduct}" well-stocked for ${row.market} — it's the market's biggest mover; consider it as a reference for what else to push there.`,
    confidence: 'High', dataSource: 'Geo Market/District intelligence (address-resolved real sales)',
  };
}

function opportunityProductInMarket(q, { firm, range } = {}) {
  const rawMarket = extractMarket(q);
  if (!rawMarket) return null;
  const whs = periodBooks(firm);
  const n = normName(rawMarket);
  const cityRows = Geo.getCityIntelligence(whs, { range: range || undefined }).rows;
  const cityRow = cityRows.find((r) => normName(r.market) === n) || cityRows.find((r) => normName(r.market).includes(n) || n.includes(normName(r.market)));
  const market = cityRow ? cityRow.market : rawMarket;
  const wholesale = Geo.getMarketWholesaleProducts(whs, { market, level: 'city', range: range || undefined });
  const avatar = Geo.getMarketAvatarProducts(whs, { market, level: 'city', range: range || undefined });
  if (!wholesale.rows.length && !avatar.rows.length) {
    return { insight: `No address-resolved sales found for "${market}" yet — it may be spelled differently in ledger addresses, or not resolved to a city. Try the district name, or check Geo Distribution.`, supportingData: [], suggestedAction: 'Check Geo Distribution address resolution for this market.', confidence: 'Low', dataSource: 'Geo Market intelligence' };
  }
  const inr2 = (n) => '₹' + Math.round(n).toLocaleString('en-IN');
  const gaps = wholesale.rows.filter((r) => !r.avatarPresentInCategory && r.sales > 0).slice(0, 5);
  const under = avatar.rows.filter((r) => r.pushAllowed !== false && r.sales >= 500 && r.retailerCount >= 1);
  const weakest = under.slice(-3).reverse();
  const top = gaps[0];
  let insight;
  if (top) {
    insight = `In ${market}, the biggest "can be sold but isn't" gap is ${top.category}: ${top.retailerCount} retailer(s) there already buy ${inr2(top.sales)} of the wholesale version, yet no Avatar equivalent is selling. `;
    if (weakest[0]) insight += `Among Avatar products that DO sell there, the weakest with room to grow is "${weakest[0].product}" (only ${inr2(weakest[0].sales)} across ${weakest[0].retailerCount} retailer(s)).`;
  } else if (weakest[0]) {
    insight = `In ${market}, Avatar already covers the categories the market buys. The weakest real Avatar seller with room to grow is "${weakest[0].product}" (${inr2(weakest[0].sales)} across ${weakest[0].retailerCount} retailer(s)).`;
  } else {
    insight = `In ${market}, no clear under-sold Avatar opportunity stands out — Avatar is already present across the categories this market buys.`;
  }
  const supportingData = [
    ...gaps.map((r) => ({ opportunity: 'Wholesale demand, no Avatar here', category: r.category, wholesaleSales: r.sales, retailersBuying: r.retailerCount, topRetailers: (r.topRetailers || []).join(', ') })),
    ...weakest.map((r) => ({ opportunity: 'Avatar selling but weak', product: r.product, avatarSales: r.sales, retailers: r.retailerCount, note: r.pushWarning || '' })),
  ];
  return {
    insight,
    supportingData,
    suggestedAction: top ? `Introduce a Avatar option in "${top.category}" for ${market} — demand is already proven by ${top.retailerCount} retailer(s) buying the wholesale version.` : (weakest[0] ? `Push "${weakest[0].product}" in ${market} — it already sells but is under-exploited.` : `Review ${market} in Geo Distribution for finer opportunities.`),
    confidence: 'High', dataSource: 'Geo Market intelligence (address-resolved real wholesale + Avatar sales)',
  };
}


const pickNameFromQuestion = (q, names) => {
  const row = pickRetailerFromQuestion(q, (names || []).filter(Boolean).map((n) => ({ ledgerName: n })));
  return row ? row.ledgerName : null;
};

export function firmPerformance(q, { firm, range } = {}) {
  if (extractMarket(q)) return null;
  if (namedRetailerSignal(q, firm)) return null;
  const whs = periodBooks(firm);
  const cur = groupedReport(whs, { classes: ['SALES', 'CREDIT_NOTE'], groupBy: 'salesmen', range: range || undefined, compareWith: 'prev_period', skipParty: ownFirmTest() });
  const total = cur.total?.amount || 0;
  const prevRange = range ? prevRangeOf(range) : null;
  const prevTotal = prevRange ? (groupedReport(whs, { classes: ['SALES', 'CREDIT_NOTE'], groupBy: 'salesmen', range: prevRange, skipParty: ownFirmTest() }).total?.amount || 0) : null;
  const growth = prevTotal ? round2(((total - prevTotal) / prevTotal) * 100) : null;
  const period = range ? ` in ${periodLabel(range)}` : '';
  const rows = (cur.rows || []).slice(0, 10).map((r) => ({ salesman: r.name, sales: round2(r.amount), previousPeriod: r.prev ?? null, growthPercent: r.growth ?? null }));
  return {
    insight: `Net sales${period}: ${inr(total)}${growth != null ? ` (${growth >= 0 ? '+' : ''}${growth}% vs the previous period, ${inr(prevTotal)})` : ''} across ${cur.rows?.length || 0} salesman group(s).`,
    supportingData: rows,
    suggestedAction: rows.length ? `Top: ${rows[0].salesman} at ${inr(rows[0].sales)}. See Advanced Analytics for the full drill-down.` : 'No sales in this period.',
    confidence: 'High', dataSource: 'Grouped sales report (net of credit notes, real Tally vouchers)',
  };
}

export function topRetailersFirm(q, { firm, range } = {}) {
  if (extractMarket(q)) return null;
  const { rows } = listRetailers({ firm, range: range || undefined, withOldBooks: true, sort: 'totalSales', limit: 15 });
  const top = (rows || []).filter((r) => r.totalSales > 0);
  if (!top.length) return { insight: 'No retailer sales found in this period.', supportingData: [], suggestedAction: 'Try a wider period.', confidence: 'Low', dataSource: 'Retailer 360' };
  const period = range ? ` in ${periodLabel(range)}` : '';
  return {
    insight: `Top retailer${period}: ${top[0].ledgerName} at ${inr(top[0].totalSales)} (Avatar ${top[0].avatarPenetration}%).`,
    supportingData: top.map((r) => ({ retailer: r.ledgerName, sales: round2(r.totalSales), avatarPct: r.avatarPenetration, salesman: r.salesman })),
    suggestedAction: `Protect the top accounts — open Retailer 360 for ${top[0].ledgerName}.`,
    confidence: 'High', dataSource: 'Retailer 360 (real Tally sales)',
  };
}

export function topProductsFirm(q, { firm, range } = {}) {
  if (extractMarket(q)) return null;
  if (namedRetailerSignal(q, firm)) return null; 

  const rep = groupedReport(periodBooks(firm), { classes: ['SALES', 'CREDIT_NOTE'], groupBy: 'stockItem', range: range || undefined, skipParty: ownFirmTest() });
  const rows = (rep.rows || []).slice(0, 15);
  if (!(rows[0]?.amount > 0)) return { insight: 'No product sales found in this period.', supportingData: [], suggestedAction: 'Try a wider period.', confidence: 'Low', dataSource: 'Grouped sales report' };
  const period = range ? ` in ${periodLabel(range)}` : '';
  return {
    insight: `Top product${period}: "${rows[0].name}" at ${inr(rows[0].amount)} (${round2(rows[0].qty)} units).`,
    supportingData: rows.map((r) => ({ product: r.name, sales: round2(r.amount), qty: round2(r.qty), bills: r.voucherCount })),
    suggestedAction: `Keep "${rows[0].name}" stocked — it's the biggest mover of the period.`,
    confidence: 'High', dataSource: 'Grouped sales report (net of credit notes, real Tally vouchers)',
  };
}

export function collectionSummary(q, { firm, range } = {}) {
  if (namedRetailerSignal(q, firm)) return null;
  const rep = groupedReport(periodBooks(firm), { classes: ['RECEIPT'], groupBy: 'ledger', range: range || undefined, skipParty: ownFirmTest() });
  const total = rep.total?.amount || 0;
  const rows = (rep.rows || []).slice(0, 12);
  const period = range ? ` in ${periodLabel(range)}` : '';
  if (!total) return { insight: `No receipts recorded${period || ' in the selected data'}.`, supportingData: [], suggestedAction: 'Check the period, or see the Receipts report.', confidence: 'Low', dataSource: 'Receipts report' };
  return {
    insight: `Collected ${inr(total)}${period} across ${rep.rows?.length || 0} payer(s). Biggest payer: ${rows[0].name} (${inr(rows[0].amount)}).`,
    supportingData: rows.map((r) => ({ payer: r.name, received: round2(r.amount), receipts: r.voucherCount })),
    suggestedAction: 'Cross-check against Credit Control outstanding to see who still owes.',
    confidence: 'High', dataSource: 'Receipts report (real Tally receipt vouchers)',
  };
}

const topCountOf = (q) => {
  const m = String(q).match(/\btop\s*(\d{1,2})\b|\b(\d{1,2})\s*(?:log|logo|shops?|dukan\w*|parties|party|naam|names?|retailers?|customers?)\b/i);
  const n = Number(m?.[1] || m?.[2]);
  return n >= 1 && n <= 50 ? n : 10;
};
export function topPayers(q, { firm, range } = {}) {
  if (/\b(owe[sd]?|due|dues|pending|outstanding|baa?ki|udh?aa?r|bakaya|dena hai)\b/i.test(q)) return null;
  if (namedRetailerSignal(q, firm)) return null;
  const whs = resolveWarehouses(firm);
  const isOwnFirm = interCompanyTest();
  const customer = new Set();
  for (const wh of whs) for (const l of wh.ledgersArr || []) if (l.isCustomer && !wh.isCashBank?.(l.name)) customer.add(l.name);
  const rep = groupedReport(whs, { classes: ['RECEIPT'], groupBy: 'ledger', range: range || undefined, compareWith: 'none', skipParty: isOwnFirm });
  const shops = (rep.rows || []).filter((r) => r.amount > 0 && customer.has(r.name));
  const others = (rep.rows || []).filter((r) => r.amount > 0 && !customer.has(r.name)).reduce((a, r) => a + r.amount, 0) + Math.max(0, rep.ownFirms?.amount || 0);
  const n = topCountOf(q);
  const period = range ? periodLabel(range) : 'the selected period';
  const note = others > 0.5 ? ` Left out: ${inr(others)} between our own firms or our own cash/bank (see the Receipts report).` : '';
  if (!shops.length) {
    let latest = '';
    for (const wh of whs) for (const v of wh.vouchers || []) if (v.cls === 'RECEIPT' && String(v.date || '') > latest) latest = String(v.date);
    const latestLabel = latest.length === 8 ? `${+latest.slice(6, 8)} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+latest.slice(4, 6) - 1]} ${latest.slice(0, 4)}` : '';
    return {
      insight: `No shop paid us in ${period} as far as these books show.${latestLabel ? ` The latest receipt in the books is dated ${latestLabel}.` : ''}`,
      supportingData: [], suggestedAction: latestLabel ? 'Bring the books in from Tally, or ask about an earlier month (e.g. "September mein kisne sabse zyada payment diya").' : 'Check the period, or see the Receipts report.',
      confidence: 'Low', dataSource: 'Receipts report (real Tally receipt vouchers)',
    };
  }
  const top = shops.slice(0, n);
  return {
    insight: `Top ${top.length} shop${top.length === 1 ? '' : 's'} by payment received in ${period}. Most: ${top[0].name}, ${inr(top[0].amount)}.${note}`,
    supportingData: top.map((r) => ({ shop: r.name, amount: round2(r.amount), receipts: r.voucherCount })),
    suggestedAction: 'Thank the top payers; check Credit Control for who still owes.',
    confidence: 'High', dataSource: 'Receipts report (real Tally receipts, shops only)',
  };
}

export function targetProgress(q, { firm } = {}) {
  const { rows } = SalesTargets.listWithProgress({ firm });
  if (!rows.length) return { insight: 'No sales targets are set yet.', supportingData: [], suggestedAction: 'Set targets from the Sales Targets page (salesman-wise or city-wise).', confidence: 'Low', dataSource: 'Sales Targets module' };
  const atRisk = rows.filter((r) => r.status === 'At Risk' || r.status === 'Behind');
  const achieved = rows.filter((r) => r.status === 'Achieved');
  return {
    insight: `${rows.length} target(s): ${achieved.length} achieved, ${rows.filter((r) => r.status === 'On Track').length} on track, ${atRisk.length} behind/at-risk.${atRisk[0] ? ` Most at risk: ${atRisk[0].scopeValue} (${atRisk[0].metric.replace('_', ' ')}) at ${atRisk[0].pct}%.` : ''}`,
    supportingData: rows.map((r) => ({ scope: `${r.scopeType}: ${r.scopeValue}`, metric: r.metric, target: r.targetAmount, actual: r.actual, pct: r.pct, status: r.status })),
    suggestedAction: atRisk.length ? `Follow up ${atRisk[0].scopeValue} — ${inr(atRisk[0].remaining)} still to go by ${atRisk[0].periodEnd}.` : 'All targets healthy.',
    confidence: 'High', dataSource: 'Sales Targets (live progress from real Tally data)',
  };
}

function promiseStatus(q, { firm } = {}) {
  const rows = Credit.getPromises({ firm }).rows.filter((r) => promiseOutcome(r));
  if (!rows.length) return { insight: 'No collection promises are recorded yet.', supportingData: [], suggestedAction: 'Record promises from Credit Control when retailers commit to a payment date.', confidence: 'Low', dataSource: 'Credit Control promises' };
  const said = promiseCounts(rows);
  const broken = rows.filter((r) => promiseOutcome(r) === 'broken');
  const dueToday = rows.filter((r) => r.liveStatus === 'Due Today');
  return {
    insight: `${rows.length} promise(s): ${said.broken} broken, ${said.late ? `${said.late} past their day, ` : ''}${dueToday.length} due today, ${said.open - dueToday.length} open${said.part ? `, ${said.part} paid in part` : ''}, ${said.kept} kept.${broken[0] ? ` Broken: ${broken[0].retailer_ledger_name} (${inr(broken[0].promise_amount || 0)}).` : ''}`,
    supportingData: rows.slice(0, 20).map((r) => ({ retailer: r.retailer_ledger_name, amount: r.promise_amount, promisedDate: r.promise_date, status: r.promise_status, live: r.liveStatus })),
    suggestedAction: dueToday.length ? `Call ${dueToday[0].retailer_ledger_name} today — their payment is due.` : (broken.length ? 'Follow up the broken promises first.' : 'No action needed.'),
    confidence: 'High', dataSource: 'Credit Control collection promises',
  };
}

function attendanceToday(q) {
  const iso = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10); // the day in India
  let rows = [];
  try { rows = FieldForce.listAttendance({ date: iso }) || []; } catch { rows = []; }
  if (!rows.length) { try { rows = FieldForce.listAttendance({ date: iso.replace(/-/g, '') }) || []; } catch {  } }
  if (!rows.length) return { insight: `No attendance has been marked today (${iso}).`, supportingData: [], suggestedAction: 'Salesmen check in from the Attendance & Visits page (mobile).', confidence: 'Low', dataSource: 'Field Force attendance' };
  const present = rows.filter((r) => r.check_in_time);
  return {
    insight: `${present.length} salesman(-men) present today (checked in, or visited a shop).`,
    supportingData: rows.map((r) => ({ salesman: r.salesman || r.user_name, checkIn: r.check_in_time || null, checkOut: r.check_out_time || null })),
    suggestedAction: 'See Attendance & Visits for locations and visit logs.',
    confidence: 'High', dataSource: 'Field Force attendance (check-ins and shop visits)',
  };
}

function pendingApprovals(q, { firm } = {}) {
  const orders = OrderMgmt.listOrders({ firm: firm && firm !== '__combined__' ? firm : undefined });
  const buckets = { Submitted: [], 'Payment Hold': [], 'Shortage Pending': [] };
  for (const o of orders) if (buckets[o.status]) buckets[o.status].push(o);
  const waiting = buckets.Submitted.length + buckets['Payment Hold'].length + buckets['Shortage Pending'].length;
  if (!waiting) return { insight: 'No orders are waiting in the pipeline (approval / payment hold / shortage).', supportingData: [], suggestedAction: 'No action needed.', confidence: 'Low', dataSource: 'Order Management' };
  const val = (a) => round2(a.reduce((s, o) => s + (o.total_amount || 0), 0));
  return {
    insight: `${waiting} order(s) waiting: ${buckets.Submitted.length} for approval (${inr(val(buckets.Submitted))}), ${buckets['Payment Hold'].length} on payment hold, ${buckets['Shortage Pending'].length} shortage-pending.`,
    supportingData: [...buckets.Submitted, ...buckets['Payment Hold'], ...buckets['Shortage Pending']].slice(0, 20).map((o) => ({ order: o.order_number, retailer: o.retailer_ledger_name, amount: o.total_amount, status: o.status, date: o.order_date })),
    suggestedAction: buckets.Submitted.length ? 'Clear the approval queue first — see Sales Orders.' : 'Review the holds in Credit Control / Sales Orders.',
    confidence: 'High', dataSource: 'Order Management pipeline',
  };
}

function pendingConfirmations(q, { firm } = {}) {
  const rows = BillLifecycle.listPendingBills(firm) || []; 
  if (!rows.length) return { insight: 'No optional bills are pending confirmation right now.', supportingData: [], suggestedAction: 'No action needed.', confidence: 'Low', dataSource: 'Dispatch & Shortage bill lifecycle' };
  return {
    insight: `${rows.length} optional bill(s) are still awaiting confirmation (confirm = dispatch).${rows.filter((b) => b.holdStatus === 'Held').length ? ` ${rows.filter((b) => b.holdStatus === 'Held').length} of them are on hold.` : ''}`,
    supportingData: rows.slice(0, 20).map((b) => ({ firm: b.firm, bill: b.voucherNumber, retailer: b.retailer, salesman: b.salesman, amount: b.amount, billDate: b.voucherDate, hold: b.holdStatus })),
    suggestedAction: 'Review them in Dispatch & Shortage → Pending Confirmation.',
    confidence: 'High', dataSource: 'Bill lifecycle journal (real Tally optional bills)',
  };
}

function inactiveRetailers(q, { firm } = {}) {
  const res = listRetailers({ firm, activity: 'inactive', shopsOnly: true, sort: 'totalSales', limit: 15 });
  const rows = (res.rows || []).filter((r) => r.totalSales > 0);
  if (!rows.length) return { insight: 'No inactive retailers with past purchases found.', supportingData: [], suggestedAction: 'No action needed.', confidence: 'Low', dataSource: 'Retailer 360 activity' };
  return {
    insight: `${res.total} retailer(s) have gone inactive. Biggest lost account: ${rows[0].ledgerName} (${inr(rows[0].totalSales)} lifetime, ${rows[0].inactiveDays ?? '—'} days silent).`,
    supportingData: rows.map((r) => ({ retailer: r.ledgerName, lifetimeSales: round2(r.totalSales), daysSinceLastPurchase: r.inactiveDays, salesman: r.salesman })),
    suggestedAction: `Send ${rows[0].salesman || 'a salesman'} to win back ${rows[0].ledgerName} — that is real lost volume.`,
    confidence: 'High', dataSource: 'Retailer 360 (real last-purchase dates)',
  };
}

function salesmanSummary(q, { firm, range } = {}) {
  const names = SalesTargets.listSalesmen(firm);
  const name = pickNameFromQuestion(q, names) || pickNameLoose(q, names);
  if (!name) return null;
  const { salesmen } = getSalesmanDistributionOverview(periodBooks(firm), { classes: ['SALES', 'CREDIT_NOTE'], range: range || undefined });
  const row = (salesmen || []).find((s) => normName(s.name) === normName(name));
  const period = range ? ` in ${periodLabel(range)}` : '';
  if (!row || !(row.totalSales > 0)) return { insight: `${name} has no recorded sales${period || ' in the selected data'}.`, supportingData: [], suggestedAction: 'Try a different period.', confidence: 'Low', dataSource: 'Salesman Distribution' };
  return {
    insight: `${name}${period}: ${inr(row.totalSales)} total — Avatar ${row.avatarPct}% (${inr(row.avatarSales)}) across ${row.retailerCount} retailer(s) and ${row.productCount} product(s).`,
    supportingData: [
      { metric: 'Total sales', value: round2(row.totalSales) }, { metric: 'Avatar sales', value: round2(row.avatarSales) },
      { metric: 'Avatar %', value: row.avatarPct }, { metric: 'Retailers billed', value: row.retailerCount },
      { metric: 'Distinct products', value: row.productCount }, { metric: 'Bills', value: row.voucherCount },
      ...(row.topProducts || []).slice(0, 5).map((p) => ({ metric: `Top product: ${p.name || p}`, value: p.value != null ? round2(p.value) : '' })),
    ],
    suggestedAction: `Open Salesman Distribution for ${name}'s full drill-down.`,
    confidence: 'High', dataSource: 'Salesman Distribution (real Tally sales)',
  };
}

function productPerformance(q, { firm, range } = {}) {
  const whs = periodBooks(firm);
  const all = groupedReport(whs, { classes: ['SALES', 'CREDIT_NOTE'], groupBy: 'stockItem', skipParty: ownFirmTest() });
  const rows = all.rows || [];
  let group = [];
  for (const code of String(q).match(/\b\d{4,}\b/g) || []) {
    const hits = rows.filter((r) => normName(r.name).startsWith(code + ' ') || normName(r.name) === code);
    if (hits.length) { group = hits; break; }
  }
  if (!group.length) {
    const name = pickNameFromQuestion(q, rows.map((r) => r.name));
    if (!name) return null;
    group = rows.filter((r) => r.name === name);
  }
  const names = new Set(group.map((r) => r.name));
  const label = group.length > 1 ? `${group[0].name.split(/\s+/)[0]} (${group.length} variants)` : group[0].name;
  let scopedRows = group;
  if (range) {
    const scoped = groupedReport(whs, { classes: ['SALES', 'CREDIT_NOTE'], groupBy: 'stockItem', range, skipParty: ownFirmTest() });
    scopedRows = (scoped.rows || []).filter((r) => names.has(r.name));
  }
  const sum = (arr, f) => round2(arr.reduce((a, r) => a + (f(r) || 0), 0));
  const soldVal = sum(scopedRows, (r) => r.amount), soldQty = sum(scopedRows, (r) => r.qty), bills = scopedRows.reduce((a, r) => a + (r.voucherCount || 0), 0);
  let stockQty = null, stockVal = null;
  try {
    const st = (stockReport(whs, { search: group.length > 1 ? group[0].name.split(/\s+/)[0] : group[0].name }).rows || []).filter((r) => names.has(r.name));
    if (st.length) { stockQty = sum(st, (r) => r.closingQty); stockVal = sum(st, (r) => r.closingVal); }
  } catch {  }
  const period = range ? ` in ${periodLabel(range)}` : '';
  return {
    insight: `"${label}"${period}: ${soldVal ? `${inr(soldVal)} sold (${round2(soldQty)} units, ${bills} bill(s))` : 'no sales'}.${stockQty != null ? ` Current stock: ${round2(stockQty)} (worth ${inr(stockVal)}).` : ''}`,
    supportingData: [
      ...group.map((r) => ({ variant: r.name, soldValue: round2((scopedRows.find((s) => s.name === r.name) || {}).amount || 0), soldQty: round2((scopedRows.find((s) => s.name === r.name) || {}).qty || 0) })),
      { variant: 'TOTAL', soldValue: soldVal, soldQty: soldQty },
      ...(stockQty != null ? [{ variant: 'CURRENT STOCK', soldValue: stockVal, soldQty: stockQty }] : []),
    ],
    suggestedAction: 'Open Item Movement for the full in/out history.',
    confidence: 'High', dataSource: 'Grouped sales report + stock summary (real Tally)',
  };
}

function splitComparison(q) {
  let m = String(q).split(/\bvs\.?\b|\bversus\b|\bmuqabla\b/i);
  if (m.length === 2) return [m[0], m[1]];
  m = String(q).match(/\b(?:compare|comparison of|tulna)\s+(.+?)\s+(?:and|aur|with|se)\s+(.+)$/i);
  if (m) return [m[1], m[2]];
  return null;
}
const TRAILING_NOISE = /\b(?:sales?|performance|business|this|last|month|quarter|year|week|ka|ki|ke|kaisa|kaise|hai|compare|comparison)\b/gi;
function compareEntities(q, { firm, range } = {}) {
  const parts = splitComparison(q);
  if (!parts) return null;
  const [rawA, rawB] = parts.map((p) => p.replace(TRAILING_NOISE, ' ').replace(/[?.,]/g, ' ').trim());
  if (!rawA || !rawB) return null;
  const whs = periodBooks(firm);
  const period = range ? ` in ${periodLabel(range)}` : '';

  const cityRows = Geo.getCityIntelligence(whs, { range: range || undefined }).rows || [];
  const findCity = (s) => { const n = normName(s); return cityRows.find((r) => normName(r.market) === n) || cityRows.find((r) => normName(r.market).includes(n) && n.length >= 4); };
  const cA = findCity(rawA), cB = findCity(rawB);
  if (cA && cB && cA.market !== cB.market) {
    const row = (label, f) => ({ metric: label, [cA.market]: f(cA), [cB.market]: f(cB) });
    const lead = cA.avatarSales >= cB.avatarSales ? cA : cB;
    return {
      insight: `${cA.market} vs ${cB.market}${period}: Avatar sales ${inr(cA.avatarSales)} vs ${inr(cB.avatarSales)} — ${lead.market} leads. Penetration ${cA.penetrationPercent}% vs ${cB.penetrationPercent}%; retailers buying Avatar ${cA.retailersBuyingAvatar}/${cA.totalRetailers} vs ${cB.retailersBuyingAvatar}/${cB.totalRetailers}.`,
      supportingData: [
        row('Avatar sales', (r) => round2(r.avatarSales)), row('Wholesale sales', (r) => round2(r.wholesaleSales)),
        row('Total retailers', (r) => r.totalRetailers), row('Buying Avatar', (r) => r.retailersBuyingAvatar),
        row('Penetration %', (r) => r.penetrationPercent), row('Avg depth', (r) => r.avgDepth),
        row('Opportunity score', (r) => r.opportunityScore), row('Risk score', (r) => r.riskScore),
      ],
      suggestedAction: `${lead.market === cA.market ? cB.market : cA.market} is the weaker of the two — see Geo Distribution for its gaps.`,
      confidence: 'High', dataSource: 'Geo Market city intelligence (address-resolved real sales)',
    };
  }

  const { salesmen } = getSalesmanDistributionOverview(whs, { classes: ['SALES', 'CREDIT_NOTE'], range: range || undefined });
  const findSm = (s) => pickNameLoose(s, (salesmen || []).map((x) => x.name));
  const smAName = findSm(rawA), smBName = findSm(rawB);
  if (smAName && smBName && smAName !== smBName) {
    const smA = salesmen.find((x) => x.name === smAName), smB = salesmen.find((x) => x.name === smBName);
    const row = (label, f) => ({ metric: label, [smA.name]: f(smA), [smB.name]: f(smB) });
    const lead = smA.totalSales >= smB.totalSales ? smA : smB;
    return {
      insight: `${smA.name} vs ${smB.name}${period}: total sales ${inr(smA.totalSales)} vs ${inr(smB.totalSales)} — ${lead.name} leads. Avatar share ${smA.avatarPct}% vs ${smB.avatarPct}%; retailers billed ${smA.retailerCount} vs ${smB.retailerCount}.`,
      supportingData: [
        row('Total sales', (r) => round2(r.totalSales)), row('Avatar sales', (r) => round2(r.avatarSales)),
        row('Avatar %', (r) => r.avatarPct), row('Retailers billed', (r) => r.retailerCount),
        row('Distinct products', (r) => r.productCount), row('Bills', (r) => r.voucherCount),
      ],
      suggestedAction: `Review ${lead.name === smA.name ? smB.name : smA.name}'s coverage — see Salesman Distribution.`,
      confidence: 'High', dataSource: 'Salesman Distribution (real Tally sales)',
    };
  }

  const all = listRetailers({ firm, range: range || undefined, withOldBooks: true, shopsOnly: false, limit: 1000000 }).rows || [];
  const rA = pickRetailerFromQuestion(rawA, all), rB = pickRetailerFromQuestion(rawB, all);
  if (rA && rB && rA.ledgerName !== rB.ledgerName) {
    const row = (label, f) => ({ metric: label, [rA.ledgerName]: f(rA), [rB.ledgerName]: f(rB) });
    const lead = rA.totalSales >= rB.totalSales ? rA : rB;
    return {
      insight: `${rA.ledgerName} vs ${rB.ledgerName}${period}: total ${inr(rA.totalSales)} vs ${inr(rB.totalSales)} — ${lead.ledgerName} buys more. Avatar share ${rA.avatarPenetration}% vs ${rB.avatarPenetration}%.`,
      supportingData: [
        row('Total sales', (r) => round2(r.totalSales)), row('Avatar sales', (r) => round2(r.avatarSales)),
        row('Avatar %', (r) => r.avatarPenetration), row('Outstanding', (r) => round2(r.outstanding || 0)),
        row('Salesman', (r) => r.salesman || '—'),
      ],
      suggestedAction: `Open Retailer 360 for the weaker account (${lead.ledgerName === rA.ledgerName ? rB.ledgerName : rA.ledgerName}).`,
      confidence: 'High', dataSource: 'Retailer 360 (real Tally sales)',
    };
  }
  return null; 
}

export const SHADOWABLE_INTENTS = new Set(['firm_performance', 'top_retailers_firm', 'top_products_firm', 'collection_summary']);

const CONTINUATION_LEAD = /^\s*(?:aur|uska|uski|unka|unki|iska|iski|wahi|usi|usme|isme|and|also|what about|how about|and what about)\b/i;
export function isContinuationQuestion(q) { return CONTINUATION_LEAD.test(String(q || '')); }

export function mergeCandidates({ q, priorQuestions, bareMatchedId }) {
  const worthTrying = bareMatchedId === null || (SHADOWABLE_INTENTS.has(bareMatchedId) && isContinuationQuestion(q));
  if (!worthTrying) return [];
  const seen = new Set([String(q || '').trim().toLowerCase()]);
  const out = [];
  for (const raw of priorQuestions || []) {
    const p = String(raw || '').trim();
    const key = p.toLowerCase();
    if (!p || seen.has(key)) continue;
    seen.add(key);
    out.push(p);
    if (out.length >= 4) break; 
  }
  return out;
}

export const PATTERNS = [
  { id: 'compare_entities', category: 'Compare', label: 'Compare two cities / salesmen / retailers — "X vs Y"', re: /\bvs\.?\b|\bversus\b|\bcompare\b|\bcomparison\b|\bmuqabla\b|\btulna\b/i, handler: compareEntities, signals: { top: 1 } },
  { id: 'retailer_brand_share', category: 'Retailer', label: 'How much has <retailer> bought, and their Avatar vs other-brand share?', re: /\b(vs\.?\s*other|versus other|other brand|brand[-\s]?(mix|share|split|wise)|share (in|of)\s+avatar|avatar\s+(vs|versus)|current sale|(his|her|their)\s+(sale|share|purchase|buy|buying)|how much.*(buy|bought|purchas|sale)|penetration of)\b/i, handler: retailerBrandShare, signals: { retailer: 3, avatar: 1 } },
  { id: 'push_in_market', category: 'Sales Push', label: 'Which Avatar products should we push in <city> this week?', re: /\bpush\b.*\b(in|at)\b/i, handler: pushInMarket, signals: { push: 3, market: 3 }, needsMarket: true },
  { id: 'market_summary', category: 'Sales Push', label: 'How are we doing in <city>?', re: /how are we doing (in|at)|how.*(sales|performance).*\b(in|at)\b|performance (in|at)/i, handler: marketSummary, signals: { performance: 2, market: 3 }, needsMarket: true },
  { id: 'opportunity_product_in_market', category: 'Sales Push', label: 'Which Avatar product is under-sold in <city> but could be sold?', re: /\b(least|lowest|under[-\s]?sold|under[-\s]?perform|opportunit|can be sold|not selling|should (we )?(push|sell)|room to grow)\b/i, handler: opportunityProductInMarket, signals: { product: 3, low: 3, market: 2 }, needsMarket: true },
  { id: 'top_product_in_market', category: 'Sales Push', label: 'Which Avatar product sells best in <city>?', re: /\b(top|best|highest)[-\s](selling\s+)?(product|item|stock)\b|which\s+(product|item|stock)\b.*\btop\b|(product|item|stock).*\btop\s+sale/i, handler: topProductInMarket, signals: { product: 3, top: 2, market: 3 }, needsMarket: true },
  { id: 'wholesale_not_avatar', category: 'Sales Push', label: 'Which retailers buy wholesale brands but not Avatar?', re: /wholesale.*(but not|not).*avatar|buy(ing)? wholesale.*avatar|\bwholesale\b.*\bbut not\b/i, handler: wholesaleNotAvatar, signals: { wholesale: 3, avatar: 2, negation: 1, retailer: 1 } },
  { id: 'complaint_still_pushed', category: 'Sales Push', label: 'Which Complaint Issue products are still being pushed?', re: /complaint issue.*(still|push)/i, handler: complaintStillPushed, signals: { complaint: 3, push: 1 } },
  { id: 'wholesale_clear_first', category: 'Sales Push', label: 'Which wholesale/dead stock should be cleared first?', re: /wholesale stock.*clear|clear.*(wholesale )?stock|dead stock/i, handler: wholesaleClearFirst, signals: { deadstock: 3, clear: 2 } },
  { id: 'low_penetration_district', category: 'Market Gaps', label: 'Which district has low Avatar penetration?', re: /district.*(low|penetration)|low.*penetration/i, handler: lowPenetrationDistrict, signals: { penetration: 3, low: 1, district: 1 } },
  { id: 'falling_sales_salesmen', category: 'Salesman Performance', label: 'Which salesmen have falling sales this month?', re: /falling sales|sales.*(falling|declin|drop)|declin.*sales/i, handler: fallingSalesSalesmen, signals: { falling: 3, salesman: 2, sales: 1 } },
  { id: 'wasting_visits', category: 'Salesman Performance', label: 'Which salesman is wasting visits?', re: /wasting visits|salesman.*(wasting|unproductive|low.*visit)/i, handler: wastingVisits, signals: { unproductive: 3, visit: 2, salesman: 1 } },
  { id: 'not_following_up_restocked', category: 'Salesman Performance', label: 'Which salesmen are not following up restocked shortages?', re: /not follow.*restock|restock.*(not follow|no follow)/i, handler: notFollowingUpRestocked, signals: { restock: 2, followup: 3, negation: 1 } },
  { id: 'high_outstanding_active_orders', category: 'Credit Risk', label: 'Which retailers have high outstanding and an active order?', re: /(high )?outstanding.*(active|open|current).*order|active order.*outstanding/i, handler: highOutstandingActiveOrders, signals: { outstanding: 2, active: 3, order: 2 } },
  { id: 'top_outstanding', category: 'Credit Risk', label: 'Which retailers owe us the most?', re: /who owes|owes? (us|the) most|top outstanding|highest outstanding|most outstanding|risky.*(dues|outstanding|payment)|(sabse\s+(zyada|jyada|jada)|kis(ka|ke|ki|pe|par)|kaun).{0,30}\b(baa?ki|udh?aa?r|bakaya|outstanding|dena\s+hai)\b|\b(baa?ki|udh?aa?r|bakaya)\b.{0,30}(sabse\s+(zyada|jyada|jada)|kis(ka|ke|ki|pe|par)|kaun)/i, handler: topOutstanding, signals: { outstanding: 3, top: 1, risk: 1, retailer: 1 } },
  { id: 'shortage_revenue_loss', category: 'Operations', label: 'Which shortage products caused the highest revenue loss?', re: /shortage.*(revenue|loss)|highest.*(loss|revenue).*shortage/i, handler: shortageRevenueLoss, signals: { shortage: 3, revenueloss: 2 } },
  { id: 'scheme_billed_not_verified', category: 'Operations', label: 'Which scheme products were billed but not verified?', re: /scheme.*billed.*(not verified|pending)|billed but not verified/i, handler: schemeBilledNotVerified, signals: { scheme: 2, billed: 2, verified: 2, negation: 1 } },
  { id: 'advertisement_support', category: 'Operations', label: 'Which retailers should receive advertisement support?', re: /advertisement support|which retailers.*(advertisement|ad\b)/i, handler: advertisementCandidates, signals: { advertisement: 3, retailer: 1 } },
  { id: 'margin_risk_still_pushed', category: 'Pricing Risk', label: 'Which margin-risk products are still being pushed?', re: /margin.*(risk).*(push|sell)|low margin.*(push|sell)/i, handler: marginRiskStillPushed, signals: { margin: 2, risk: 1, push: 1 } },
  { id: 'firm_performance', category: 'Sales', label: 'How are we doing overall this month?', re: /\b(how are we doing|overall|total (net )?sales|company performance|firm performance|kitni sale|total sale)\b/i, handler: firmPerformance, signals: { performance: 3, sales: 2 } },
  { id: 'top_payers', category: 'Credit Risk', label: 'Which shops paid us the most this month?', re: /\b(who|kisne|kis ne|kaun|kaunse|konse)\b.{0,40}\b(paid|pay|payment|paisa|paise|jama|diya|diye|bhugtan)\b.{0,30}\b(most|sabse|zyada|jyada|jada|highest|max)\b|\b(who|kisne|kis ne|kaun)\b.{0,30}\b(most|sabse\s+(zyada|jyada|jada)|highest)\b.{0,30}\b(paid|payment|paisa|paise|jama|bhugtan)|\b(top|biggest|highest)\s+(\d+\s+)?(payers?|paying\s+(shops?|retailers?|customers?|parties))\b|\b(most|sabse\s+(zyada|jyada|jada))\s+(payment|paisa|paise)\b/i, handler: topPayers, signals: { collection: 3, top: 2 } },
  { id: 'top_retailers_firm', category: 'Sales', label: 'Who are our top retailers this month?', re: /\b(top|best|biggest|largest)\s+(\d+\s+)?(retailers?|customers?|parties|buyers?|accounts?)\b|\b(kisne|kis ne|kaun)\b.{0,30}\b(sabse\s+(zyada|jyada|jada)|most)\b.{0,30}\b(kharid|khareed|maal\s+(liya|uthaya|mangaya)|bought|purchas)|\b(sabse\s+(zyada|jyada|jada))\b.{0,20}\b(kharid|khareed|maal)\w*\b.{0,20}\b(kisne|kis ne|kaun)\b/i, handler: topRetailersFirm, signals: { top: 2, retailer: 3 } },
  { id: 'top_products_firm', category: 'Sales', label: 'What are our top-selling products this month?', re: /\b(top|best|highest)[-\s](selling\s+)?(products?|items?)\b/i, handler: topProductsFirm, signals: { top: 2, product: 3 } },
  { id: 'collection_summary', category: 'Credit Risk', label: 'How much did we collect this month?', re: /\b(collect(ions?|ed)?|receipts?|recovery|vasooli|payment(s)?\s+(received|aa(ye|ya)))\b/i, handler: collectionSummary, signals: { collection: 3, sales: 1 } },
  { id: 'target_progress', category: 'Sales', label: 'How are the sales targets going?', re: /\btargets?\b/i, handler: targetProgress, signals: { target: 3 } },
  { id: 'promise_status', category: 'Credit Risk', label: 'Which payment promises are broken or due?', re: /\bpromises?\b|\bwada\b/i, handler: promiseStatus, signals: { promise: 3 } },
  { id: 'attendance_today', category: 'Salesman Performance', label: 'Who has checked in today?', re: /\b(attendance|absent|present today|checked?\s?-?in|kaun aaya)\b/i, handler: attendanceToday, signals: { attendance: 3 } },
  { id: 'pending_approvals', category: 'Operations', label: 'Which orders are waiting for approval?', re: /\b(pending|waiting|queue).{0,20}\b(approval|orders?)\b|\bapproval queue\b|\borders?\s+(pending|waiting)\b/i, handler: pendingApprovals, signals: { order: 2, pending: 2 } },
  { id: 'pending_confirmations', category: 'Operations', label: 'Which bills are pending confirmation (dispatch)?', re: /\b(pending|awaiting|optional).{0,20}\b(confirmation|bills?)\b|\bbills?\s+(pending|awaiting)\b/i, handler: pendingConfirmations, signals: { bill: 2, pending: 1 } },
  { id: 'inactive_retailers', category: 'Sales', label: 'Which retailers stopped buying (win-back list)?', re: /\b(inactive|dormant|stopped (buying|purchasing)|win[-\s]?back|not (bought|buying|purchased))\b/i, handler: inactiveRetailers, signals: { inactive: 3, retailer: 1 } },
  { id: 'salesman_summary', category: 'Salesman Performance', label: "One salesman's full picture — type their name", re: /\bsales\s?(man|person|men)\b/i, handler: salesmanSummary, signals: { salesman: 3 } },
  { id: 'retailer_lookup', category: 'Retailer', label: 'Type just a retailer name to see what they buy', re: /[a-z]{3,}/i, handler: retailerBrandShare, signals: { retailer: 3 } },
  { id: 'retailer_disambiguate', category: 'Retailer', label: 'Named a shop that matches several? I list them and ask', re: /[a-z]{4,}/i, handler: retailerDisambiguate, signals: { retailer: 1 } },
  { id: 'product_lookup', category: 'Products', label: 'Type a product name/code to see its sales + current stock', re: /[a-z0-9]{3,}/i, handler: productPerformance, signals: { product: 3, stock: 2 } },
  ...OWNER_PATTERNS, // tried first in routeQuestion, whatever their place here
];

const OWNER_FIRST = [...OWNER_PATTERNS, ...PATTERNS.filter((p) => !OWNER_PATTERNS.includes(p))];
export const SUPPORTED_QUESTIONS = OWNER_FIRST.map((p) => p.label);
export function intentIdsMatching(q) { return PATTERNS.filter((p) => p.re.test(String(q || ''))).map((p) => p.id); }
export const GUIDED_QUERIES = OWNER_FIRST.map((p) => ({ id: p.id, category: p.category, label: p.label }));
export function getIntentHandlers() { return PATTERNS.map((p) => ({ id: p.id, category: p.category, label: p.label, handler: p.handler })); }

const CONCEPTS = {
  outstanding: ['outstanding', 'dues', 'due', 'owe', 'owes', 'owed', 'receivable', 'receivables', 'unpaid', 'baaki', 'bakaya', 'udhaar', 'udhar', 'balance pending', 'pending payment', 'money'],
  overdue: ['overdue', 'aging', 'ageing', 'late payment'],
  collection: ['collect', 'collection', 'recover', 'recovery'],
  risk: ['risk', 'risky', 'defaulter', 'dangerous'],
  order: ['order', 'orders'],
  active: ['active', 'open order', 'current order', 'pipeline', 'ongoing', 'in progress'],
  push: ['push', 'sell', 'promote', 'recommend', 'focus on'],
  market: ['market', 'city', 'town', 'region', 'area'],
  wholesale: ['wholesale', 'other brand', 'other brands', 'competitor', 'competitors', 'non avatar'],
  avatar: ['avatar'],
  complaint: ['complaint', 'defective', 'faulty', 'problem product'],
  deadstock: ['dead stock', 'deadstock', 'slow moving', 'non moving', 'nonmoving', 'unsold', 'stuck stock'],
  clear: ['clear', 'liquidate', 'clearance', 'get rid'],
  penetration: ['penetration', 'coverage', 'reach', 'adoption'],
  district: ['district', 'districts'],
  low: ['low', 'lowest', 'weak', 'poor', 'least'],
  salesman: ['salesman', 'salesmen', 'sales person', 'salesperson', 'staff', 'employee', 'rep', 'field staff'],
  falling: ['falling', 'declining', 'dropping', 'decreasing', 'fell', 'decline', 'drop', 'going down', 'down'],
  sales: ['sales', 'revenue', 'selling'],
  visit: ['visit', 'visits', 'beat', 'field visit'],
  unproductive: ['wasting', 'unproductive', 'useless', 'idle', 'not productive'],
  shortage: ['shortage', 'short supply', 'stockout', 'stock out', 'out of stock', 'not available'],
  revenueloss: ['revenue loss', 'lost sales', 'lost revenue', 'loss'],
  scheme: ['scheme', 'schemes', 'offer', 'promotion'],
  verified: ['verified', 'verification', 'confirm', 'confirmed'],
  billed: ['billed', 'invoiced', 'billing'],
  advertisement: ['advertisement', 'advertising', ' ad ', ' ads ', 'display', 'board', 'banner', 'hoarding', 'marketing material'],
  margin: ['margin', 'profitability', 'loss making', 'low margin'],
  restock: ['restock', 'restocked', 'refilled', 'back in stock'],
  followup: ['follow up', 'followup', 'follow-up', 'following up'],
  performance: ['how are we doing', 'how is', 'performance', 'doing', 'overview', 'summary', 'status'],
  top: ['top', 'highest', 'most', 'biggest', 'largest', 'maximum'],
  product: ['product', 'products', 'item', 'items', 'stock item', 'sku', 'goods'],
  retailer: ['retailer', 'retailers', 'customer', 'customers', 'party', 'parties', 'shop', 'shops', 'dealer', 'dealers'],
  negation: ['not', "n't", 'never', 'without', 'zero', 'no '],
  target: ['target', 'targets', 'goal', 'goals', 'lakshya'],
  promise: ['promise', 'promises', 'wada', 'committed'],
  attendance: ['attendance', 'absent', 'present', 'check in', 'check-in', 'checked in', 'kaun aaya'],
  pending: ['pending', 'waiting', 'queue', 'awaiting'],
  bill: ['bill', 'bills', 'confirmation', 'optional bill', 'invoice', 'invoices'],
  inactive: ['inactive', 'dormant', 'stopped buying', 'not buying', 'win back', 'winback', 'chhod diya'],
  stock: ['stock', 'inventory', 'godown', 'closing stock', 'kitna stock', 'available'],
};

function extractConcepts(q) {
  const s = ` ${String(q || '').toLowerCase()} `;
  const found = new Set();
  for (const [concept, triggers] of Object.entries(CONCEPTS)) {
    for (const t of triggers) {
      const needle = t.includes(' ') ? t : ` ${t} `;
      if (s.includes(t.startsWith(' ') || t.includes(' ') ? t : needle)) { found.add(concept); break; }
    }
  }
  return found;
}

export function conceptMatch(q, firm, retailerResolver = resolveRetailerFromQuestion) {
  const concepts = extractConcepts(q);
  const hasMarket = !!extractMarket(q);
  if (hasMarket) concepts.add('market');
  if (!concepts.size) return null;
  let namedRetailer = null;
  try { namedRetailer = retailerResolver(q, firm); } catch { namedRetailer = null; }
  const scored = PATTERNS.map((p) => {
    let score = 0;
    for (const [c, w] of Object.entries(p.signals || {})) if (concepts.has(c)) score += w;
    if (p.needsMarket && !hasMarket) score -= 3; 
    if (namedRetailer && p.category === 'Retailer') score += 4; 
    return { p, score };
  }).sort((a, b) => b.score - a.score);
  const top = scored[0];
  if (top.score < 3) return null;
  if (scored[1] && top.score - scored[1].score < 1) return null; 
  return top.p;
}

const ALL_TIME_RE = /\b(?:all\s*time|till\s*date|ever|since\s+(?:the\s+)?(?:start|beginning)|ab\s+tak)\b/i;
function analystContext(q, firm, range) {
  const now = new Date(Date.now() + 5.5 * 3600 * 1000);
  const fyStart = now.getUTCMonth() >= 3 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  const today = now.toISOString().slice(0, 10).replaceAll('-', '');
  const thisFy = { from: `${fyStart}0401`, to: today };
  return { firm, range: range || (ALL_TIME_RE.test(q) ? null : thisFy), pickRetailer: pickRetailerFromQuestion, periodLabel: (r) => (r === thisFy ? 'this financial year' : `from ${periodLabel(r)}`) };
}
function runAnalyst(q, actx) {
  try {
    const r = Analyst.analyse(q, actx);
    return r ? { matched: 'analyst', result: r, failure: null } : null;
  } catch (e) {
    return { matched: 'analyst', result: null, failure: { intent: 'analyst', label: 'Work it out from the bills', error: String((e && e.message) || e) } };
  }
}

export function withoutOwnCompanyName(q, firm) {
  if (!firm || firm === '__combined__') return q;
  let names;
  try { names = resolveWarehouses(firm).map((wh) => ({ id: wh.name, name: wh.name })); } catch { return q; }
  const named = companyNamedIn(q, names);
  return named?.company && named.stripped ? named.stripped : q;
}

const WANTS_FILE_RE = /\b(?:excel|xlsx|spreadsheet|csv|download)\b|(?<!balance\s)\bsheet\b/i;
export function withExcelHint(q, result) {
  if (!result || result.failed || !WANTS_FILE_RE.test(q)) return result;
  const hint = 'For an Excel file of this, press "⬇ Excel Report" beside the question box.';
  return { ...result, suggestedAction: result.suggestedAction ? `${result.suggestedAction} ${hint}` : hint };
}

export function routeDeterministic(q, firm, patterns = PATTERNS, conceptMatcher = conceptMatch) {
  const out = routeQuestion(q, firm, patterns, conceptMatcher);
  return out.result && patterns === PATTERNS ? { ...out, result: withExcelHint(q, out.result) } : out;
}

const FILLED_IN = new Map();
/** Is q this ready-made question with its <blank> filled in? Then it goes to its own answer, and no word in it can pull it elsewhere. */
function isFilledIn(p, q) {
  if (!/<[^>]+>|Avatar/.test(p.label)) return false;
  if (!FILLED_IN.has(p.id)) {
    const parts = p.label.replace(/[?.\s]+$/, '').split(/<[^>]+>/).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    FILLED_IN.set(p.id, new RegExp(`^\\s*${parts.join('[^<>]+')}[?.\\s]*$`, 'i'));
  }
  return FILLED_IN.get(p.id).test(q);
}

const WORST_RE = /\b(?:worst|bottom|lowest|least|poorest|slowest|sabse\s+kam)\b/i;
/** Taxes, what we paid suppliers, and "the worst" of something have no answer here. */
function notKnownHere(q) {
  if (/\b(?:gst|igst|cgst|sgst|tds|tcs|tax(?:es)?)\b/i.test(q)) return true;
  if (/\bbut not\b/i.test(q) && !PATTERNS.some((p) => p.re.test(q))) return true;
  if (/\b(?:suppliers?|vendors?|creditors?)\b/i.test(q) || readOwnerQuestion(q)?.id === 'payables') return true; // what we owe them was answered before this
  return WORST_RE.test(q) && !/\b(?:margin|penetration|districts?|outstanding|overdue|dues?|owes?|stock)\b/i.test(q) && !extractMarket(q);
}
const DUES_RE = /\b(?:owe|owes|owed|dues?|overdue|outstanding|balance|baa?ki|baaqi|bakaya|udhaa?r|pending\s+payment)\b/i;
const DUES_WORDS = new Set('owe owes owed due dues overdue outstanding balance baki baaki baaqi bakaya udhar udhaar pending payment how much many does do did is are the total amount to us from of for shop retailer customer party what whats tell show give me kitna kitni kitne hai hain h ka ki ke ko se right now today aaj abhi and bill bills have has it they we our money paisa paise'.split(' '));
const TOP_WORDS = new Set('who which whom most more top highest biggest largest maximum max risky risk riskiest list customers retailers shops parties people dealers sabse sab zyada jyada zyaada jyaada bada badi bade kaun kaunsa kaunse kis kiska kiske kiski kisko in with by over than days old oldest high long lakh lakhs month year since'.split(' '));
const duesWordsLeft = (q) => String(q).toLowerCase().replace(/['’]s\b/g, '').split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w && !DUES_WORDS.has(w));
/** "Pearl Electricals ka kitna baaki" with no such shop: the list of who owes most does not answer it. */
const namesSomebody = (q) => duesWordsLeft(readHindi(q)).some((w) => !TOP_WORDS.has(w) && !/^\d+$/.test(w) && !QUERY_STOP.has(w));
/** What one shop owes, or how much is overdue in all, by the same count as Credit Control. */
export function shopDues(q, { firm } = {}) {
  if (!DUES_RE.test(q) || extractMarket(q)) return null;
  const rest = duesWordsLeft(q);
  const source = 'Credit Control (real Tally balances and bill dates)';
  if (!rest.length) {
    if (!/\boverdue\b/i.test(q)) return null;
    const { rows } = Credit.getOutstandingRisk({ firm });
    const late = (rows || []).filter((r) => r.overdue > 0).sort((a, b) => b.overdue - a.overdue);
    return {
      insight: `${inr(late.reduce((a, r) => a + r.overdue, 0))} is overdue from ${late.length} customer(s) today.${late.length ? ` The most is from ${late[0].retailer}: ${inr(late[0].overdue)}.` : ''}`,
      supportingData: late.slice(0, 20).map((r) => ({ retailer: r.retailer, outstanding: r.outstanding, overdue: r.overdue })),
      suggestedAction: 'Open Outstanding for the bills.', confidence: 'High', noNarrate: true, dataSource: source,
    };
  }
  const all = listRetailers({ firm, limit: 1000000 }).rows || [];
  const shop = pickRetailerFromQuestion(rest.join(' '), all);
  if (!shop) {
    const wordsOf = (name) => normName(name).split(/[^\p{L}\p{M}\p{N}]+/u);
    const like = all.filter((r) => { const w = wordsOf(r.ledgerName); return rest.every((x) => w.includes(x)); });
    if (like.length < 2) return null;
    const names = new Set(like.map((r) => normName(r.ledgerName)));
    const dues = (Credit.getOutstandingRisk({ firm }).rows || []).filter((r) => names.has(normName(r.retailer)));
    return {
      insight: `${names.size} shops match "${rest.join(' ')}". Which one do you mean?`,
      supportingData: dues.slice(0, 20).map((r) => ({ retailer: r.retailer, outstanding: r.outstanding, overdue: r.overdue })),
      suggestedAction: 'Ask again with the town or the shop number.', confidence: 'Medium', noNarrate: true, dataSource: source,
    };
  }
  const want = normName(shop.ledgerName);
  const rows = (Credit.getOutstandingRisk({ firm }).rows || []).filter((r) => normName(r.retailer) === want);
  const owed = rows.reduce((a, r) => a + r.outstanding, 0), overdue = rows.reduce((a, r) => a + r.overdue, 0);
  return {
    insight: owed > 0 ? `${shop.ledgerName} owes us ${inr(owed)} now${overdue > 0 ? `, of which ${inr(overdue)} is overdue` : '. Nothing of it is overdue'}.` : `${shop.ledgerName} owes us nothing now.`,
    supportingData: rows.map((r) => ({ retailer: r.retailer, ...(rows.length > 1 ? { company: r.firm } : {}), outstanding: r.outstanding, overdue: r.overdue, 'oldest bill': r.oldestBillDate })),
    suggestedAction: 'Open the shop for its bills and ledger.', confidence: 'High', noNarrate: true, dataSource: source,
  };
}

/** Does this short question only add a date or a name to the one before it ("and last month?", "Jaipur?")? */
const TOPICS = [/\b(?:sales?|sold|sell|bikri|bika)\b/, /\b(?:purchas\w*|kharid\w*)\b/, /\b(?:overdue|late)\b/, /\b(?:outstanding|dues?|owe[sd]?|baa?ki|bakaya|udhaa?r|receivables?|payables?)\b/, /\b(?:stock|inventory|godown)\b/, /\b(?:gst|tax\w*|tds)\b/,
  /\b(?:profits?|margins?|munafa|loss)\b/, /\b(?:expenses?|kharch\w*)\b/, /\b(?:cash|bank)\b/, /\b(?:collect\w*|receipts?|vasooli|recovery)\b/, /\b(?:paid|pay|payments?)\b/, /\btargets?\b/, /\borders?\b/, /\bvisits?\b/, /\bcomplaints?\b/, /\breturns?\b/, /\b(?:attendance|absent|present)\b/, /\bschemes?\b/, /\bpromises?\b/, /\b(?:price|rate)s?\b/];
const topicsOf = (q) => { const s = plain(q); return TOPICS.flatMap((re, i) => (re.test(s) ? [i] : [])); };
const DATE_ONLY = /\b(?:for|in|on|of|the|to|from|till|until|and|aur|what|about|how|this|last|previous|current|past|is|iss|pichh?l[eia]|today|yesterday|aaj|kal|days?|weeks?|months?|quarters?|years?|fy|mah[ei]n[aei]|saal|sal|haft[ae]|din|ka|ki|ke|ko|mein|me|jan\w*|feb\w*|mar(?:ch)?|apr\w*|may|jun\w*|jul\w*|aug\w*|sep\w*|oct\w*|nov\w*|dec\w*)\b|[\d\s?.,!/-]/g;
export function isFollowUp(q, prior, { firm } = {}) {
  const before = topicsOf(prior);
  if (topicsOf(q).some((t) => !before.includes(t))) return false; // it has its own subject
  if (isContinuationQuestion(q)) return true;
  if (!plain(q).replace(DATE_ONLY, '')) return true;
  return Analyst.namedKinds(q, { firm, pickRetailer: pickRetailerFromQuestion }) > 0;
}

/** The question names a brand or a town and the ready answer says nothing about it: then it is the answer to another question. */
function leavesNameUnanswered(q, firm, result) {
  let named;
  try { named = Analyst.namedBrandAndMarket(q, { firm }); } catch { return false; }
  const said = JSON.stringify([result.insight, result.supportingData, result.suggestedAction]).toLowerCase();
  const { mode, name } = profile().brand;
  const own = mode === 'match' && name && Analyst.saysName(q, name);
  if (own) return !said.includes('avatar') && !said.includes(name.toLowerCase());
  return !!named.brand && !named.brand.names.some((n) => said.includes(String(n).toLowerCase()));
}

function routeQuestion(q, firm, patterns, conceptMatcher) {
  const useAnalyst = patterns === PATTERNS;
  if (useAnalyst) {
    // The page shows these questions with the company's own brand name in place of "Avatar".
    const asWritten = sayOwnBrandAs(q, 'Avatar').replace(/\b(?:our )?own brand\b/gi, 'Avatar');
    const own = PATTERNS.find((p) => isFilledIn(p, asWritten));
    const r = own && own.handler(q, { firm, range: extractPeriod(q) });
    if (r) return { matched: own.id, result: r, failure: null };
  }
  if (useAnalyst) q = withoutOwnCompanyName(q, firm);
  const ctx = { firm, range: extractPeriod(q) };
  const actx = useAnalyst ? analystContext(q, firm, ctx.range) : null;
  if (useAnalyst) {
    for (const p of OWNER_PATTERNS) {
      try {
        const r = p.handler(q, ctx);
        if (r) return { matched: p.id, result: r, failure: null };
      } catch (e) {
        return { matched: p.id, result: null, failure: { intent: p.id, label: p.label, error: String((e && e.message) || e) } };
      }
    }
  }
  if (useAnalyst) {
    // Asked, but not something these answers know: say so, never the answer to another question.
    try {
      if (Analyst.leavesOut(q)) {
        const r = Analyst.analyseLeftOut(q, actx);
        if (r) return { matched: 'analyst', result: r, failure: null };
        if (Analyst.namedKinds(q, actx)) return { matched: null, result: null, failure: null, unknown: true };
      }
      if (notKnownHere(q)) return { matched: null, result: null, failure: null, unknown: true };
      const dues = shopDues(q, ctx);
      if (dues) return { matched: 'shop_dues', result: dues, failure: null };
      if (/\b(?:does|did|do)\s+(?!(?:all|the|our|we|they|customers?|retailers?|shops?|part(?:y|ies))\b).+\bowe\b/i.test(q)) return { matched: null, result: null, failure: null, unknown: true };
    } catch (e) {
      return { matched: 'shop_dues', result: null, failure: { intent: 'shop_dues', label: 'What a shop owes us', error: String((e && e.message) || e) } };
    }
  }
  if (useAnalyst && !/\bbut not\b/i.test(q) && Analyst.answersFirst(q, actx)) {
    const worked = runAnalyst(q, actx);
    if (worked) return worked;
  }
  for (const p of patterns) {
    if (!p.re.test(q)) continue;
    let r;
    try {
      r = p.handler(q, ctx);
    } catch (e) {
      return { matched: p.id, result: null, failure: { intent: p.id, label: p.label, error: String((e && e.message) || e) } };
    }
    if (r && useAnalyst && (leavesNameUnanswered(q, firm, r) || (p.id === 'top_outstanding' && namesSomebody(q)))) return { matched: null, result: null, failure: null, unknown: true };
    if (r) return { matched: p.id, result: r, failure: null };
  }
  const cp = conceptMatcher(q, firm);
  if (cp) {
    let r;
    try {
      r = cp.handler(q, ctx);
    } catch (e) {
      return { matched: cp.id, result: null, failure: { intent: cp.id, label: cp.label, error: String((e && e.message) || e) } };
    }
    if (r && useAnalyst && (leavesNameUnanswered(q, firm, r) || (cp.id === 'top_outstanding' && namesSomebody(q)))) return { matched: null, result: null, failure: null, unknown: true };
    if (r) return { matched: cp.id, result: r, failure: null };
  }
  if (useAnalyst) {
    const worked = runAnalyst(q, actx);
    if (worked) return worked;
  }
  return { matched: null, result: null, failure: null };
}

export function reportFailure(f) {
  return {
    ok: true, matchedIntent: f.intent, confidence: 'None', failed: true,
    insight: `I understood this as "${f.label}", but that report failed to run, so I have no answer for it. `
      + `This is a bug in the report, not something you did — nothing has been answered from other data. `
      + `Details for whoever fixes it: ${f.error}`,
    supportingData: [], suggestedAction: null, dataSource: null,
  };
}
export function logAsk(firm, q, matched, confidence, author) {
  db().prepare('INSERT INTO ai_command_log (firm, question, matched_intent, confidence, author, created_at) VALUES (?,?,?,?,?,?)')
    .run(firm || null, q, matched, confidence || 'None', author || null, new Date().toISOString());
}
export function notSure() {
  return {
    ok: true, matchedIntent: null, confidence: 'None',
    insight: "I am not sure how to answer that from real data. I can only answer specific, data-backed questions — try one of these:",
    supportingData: SUPPORTED_QUESTIONS, suggestedAction: null, dataSource: null,
  };
}

export function ask({ firm, question, author } = {}) {
  const q = (question || '').trim();
  if (!q) return { ok: false, error: 'question required' };
  const { matched, result, failure } = routeDeterministic(q, firm);
  if (failure) {
    console.error(`[ai-command-centre] intent "${failure.intent}" failed for question ${JSON.stringify(q)}: ${failure.error}`);
    logAsk(firm, q, matched, 'Error', author);
    return reportFailure(failure);
  }
  logAsk(firm, q, matched, result?.confidence || 'None', author);
  return result ? { ok: true, matchedIntent: matched, ...result } : notSure();
}

export function shouldNarrate(result) {
  return !!(result && result.insight && !result.failed && !result.noNarrate);
}

export function listLog(limit = 200) { return db().prepare('SELECT * FROM ai_command_log ORDER BY created_at DESC LIMIT ?').all(limit); }
