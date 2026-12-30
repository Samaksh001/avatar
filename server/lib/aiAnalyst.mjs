import { periodBooks, resolveWarehouses } from './warehouseRuntime.mjs';
import { ownFirmTest } from './ownParties.mjs';
import { groupedReport } from './reports.mjs';
import { buildResolutionSnapshot, getMarketLedgers } from './geoMarket/engine.mjs';
import { round2, isOwnGoods, OWN_BRAND } from './util.mjs';
import { profile } from './companyProfileCore.mjs';
import { readHindi } from './ownerQuestions.mjs';

const inr = (n) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');
const words = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
const key = (s) => words(s).join(' ');

const FILLER = new Set(('how much many what which who whose where when did does do done is are was were the a an of in at for to from by on with and or '
  + 'sale sales sold sell selling seller sells total amount value worth business revenue turnover figure number '
  + 'collection collections collected receipt receipts received recovery purchase purchases buy buys buying bought returns return credit note notes '
  + 'quantity qty pcs pieces units unit bill bills invoice invoices order orders retailer retailers customer customers party parties shop shops '
  + 'salesman salesmen salesperson brand brands product products item items category categories city district market area '
  + 'this last previous current past month months year years quarter week today yesterday fy financial all time till date so far '
  + 'show tell give me my our us i we you please can could would should much top best highest lowest least most wise breakdown '
  + 'kitna kitni kitne kya kaun kis kisne kiska ka ki ke ko se me mein par aur hai hain tha thi the ho hua huyi bika bikri becha '
  + 'mahina mahine saal is iss us').split(' '));

// Words of the question that say a date, a comparison or a leaving out: they are read by other parts.
const READ_ELSEWHERE = /^(?:jan\w*|feb\w*|mar(?:ch)?|apr\w*|may|june?|july?|aug\w*|sep\w*|oct\w*|nov\w*|dec\w*|\d+(?:st|nd|rd|th)?|days?|weeks?|quarters?|half|between|since|until|before|after|during|compar\w*|versus|vs|than|growth|trend|excluding|except\w*|without|other|besides|apart|leaving|out|minus|alawa|bina|chhod\w*|net|gross|only|just|also|more|less|per|average|avg|share|percent\w*|rupees|rs|inr|report|list|summary|details?|report|wali|wale|wala|abhi|aaj|kal|pichl\w*|bata\w*|dikha\w*|karo|kiya|gaya|gayi|going|doing|now|make|made|there|got|get|his|her|its|their|many|new)$/i;

const SALESMAN_NOISE = new Set(['salesman', 'salesmen', 'sales', 'team', 'ji', 'dec', 'debtors', 'sundry', 'party', 'parties', 'group', 'a', 'c', 'ac']);

function closeEnough(a, b) {
  if (a === b) return true;
  if (a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j += 1) d[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length] <= 1;
}

function locate(qWords, used, nameWords) {
  const at = [];
  for (const w of nameWords) {
    const i = qWords.findIndex((q, index) => !used.has(index) && !at.includes(index) && closeEnough(q, w));
    if (i < 0) return null;
    at.push(i);
  }
  return at;
}

function findOne(qWords, used, candidates) {
  let best = null; const rivals = new Set();
  for (const c of candidates) {
    if (!c.words.length) continue;
    const at = locate(qWords, used, c.words);
    if (!at) continue;
    if (!best || at.length > best.at.length) { best = { ...c, at }; rivals.clear(); continue; }
    if (at.length !== best.at.length || key(c.name) === key(best.name) || !at.some((i) => best.at.includes(i))) continue;
    if (c.alias && !best.alias) continue;
    if (best.alias && !c.alias) { best = { ...c, at }; rivals.clear(); continue; }
    rivals.add(c.name);
  }
  if (!best) return null;
  return rivals.size ? { ambiguous: true, names: [best.name, ...rivals], words: best.words, at: best.at } : best;
}

const MEASURES = [
  { id: 'collection', label: 'collection', classes: ['RECEIPT'], re: /\b(collect\w*|receipts?|received|recovery|vasuli)\b/i },
  { id: 'purchase', label: 'purchases', classes: ['PURCHASE'], re: /\b(purchas\w*|bought|kharid\w*)\b/i },
  { id: 'returns', label: 'returns', classes: ['CREDIT_NOTE'], re: /\b(returns?|returned|credit\s*notes?)\b/i },
  { id: 'sales', label: 'net sales', classes: ['SALES', 'CREDIT_NOTE'], re: /./ },
];
const NOT_MINE_RE = /\b(outstanding|balance|dues?|overdue|stock|inventory|targets?|attendance|present|absent|promises?|pending|approv\w*|dispatch\w*|shortage|margin|profit|prices?|rates?|visits?|complaints?|advertis\w*|schemes?|when|kab|last\s+bill|latest|statement|ledger|history|contact|phone|mobile|address)\b/i;
const FIGURE_RE = /\b(how\s+much|how\s+many|kitn[aie]|total|kya\s+sale|figure|amount|value|worth|sales?|sold|bik[aie]|bikri|becha|collect\w*|received|purchas\w*|returns?|top|best|biggest|highest|lowest|which|kaun|kis)\b/i;
const QTY_RE = /\b(qty|quantity|pcs|pieces|units|kitne\s+(?:piece|pcs|nag))\b/i;

const BREAKDOWNS = [
  { field: 'stockItem', label: 'Product', re: /\b(product|item)s?[-\s]?wise\b|\bwhich\s+(?:products?|items?)\b|\bproducts?\b/i },
  { field: 'rootStockGroup', label: 'Brand', re: /\bbrand[-\s]?wise\b|\bwhich\s+brands?\b|\bbrands\b/i },
  { field: 'month', label: 'Month', re: /\bmonth[-\s]?wise\b|\bmonthly\b|\bby\s+month\b|\bmonth\s+by\s+month\b/i },
  { field: 'salesmen', label: 'Salesman', re: /\bsales\s*(?:man|men|person)[-\s]?wise\b|\bwhich\s+salesm[ae]n\b/i },
  { field: 'ledger', label: 'Retailer', re: /\b(retailer|party|customer)[-\s]?wise\b|\b(retailers|parties|customers|shops)\b/i },
];

const CACHE = new WeakMap();
function cached(whs, name, build) {
  if (whs.length !== 1) return build(whs);
  const entry = CACHE.get(whs[0]) || {};
  if (!entry[name]) { entry[name] = build(whs); CACHE.set(whs[0], entry); }
  return entry[name];
}

function catalogue(whs) {
  const salesmen = new Map(); const brands = new Map(); const groups = new Map(); const retailers = [];
  for (const wh of whs) {
    for (const l of wh.isPeriodView ? [] : wh.ledgersArr || []) {
      if (!l.isCustomer) continue;
      retailers.push({ ledgerName: l.name });
      const s = l.salesmen;
      if (s && s !== '(Ungrouped)' && !salesmen.has(key(s))) salesmen.set(key(s), { name: s, words: words(s).filter((w) => !SALESMAN_NOISE.has(w) && !/^\d+$/.test(w) && w.length >= 3) });
    }
    for (const meta of (wh.itemMeta?.values?.() || [])) {
      const brand = meta.rootStockGroup;
      if (brand && brand !== '(Ungrouped)' && !brands.has(key(brand))) brands.set(key(brand), { name: brand, words: words(brand) });
      for (const g of [meta.directStockGroup, meta.parentStockGroup]) {
        if (g && g !== '(Ungrouped)' && g !== brand && !groups.has(key(g))) groups.set(key(g), { name: g, words: words(g) });
      }
    }
  }
  const brandList = [];
  for (const b of brands.values()) {
    brandList.push(b);
    if (b.words.length > 1) for (const w of b.words) if (w.length >= 4 && !FILLER.has(w)) brandList.push({ name: b.name, words: [w], alias: true });
  }
  const groupList = [...groups.values()].filter((g) => g.words.length && g.words.every((w) => w.length >= 3) && !brands.has(key(g.name)));
  return { salesmen: [...salesmen.values()].filter((s) => s.words.length), brands: brandList, groups: groupList, retailers };
}

function markets(whs) {
  const cities = new Map(); const ledgersByMarket = new Map();
  let snapshot;
  try { snapshot = buildResolutionSnapshot(whs); } catch { return { list: [], ledgersByMarket }; }
  for (const rows of snapshot.values()) {
    for (const r of rows) {
      for (const [level, value] of [['city', r.city], ['district', r.district]]) {
        if (!value) continue;
        const k = key(value);
        if (!k || k.length < 4) continue;
        if (!cities.has(k)) cities.set(k, { name: value, level, words: words(value) });
        if (!ledgersByMarket.has(k)) ledgersByMarket.set(k, new Set());
        ledgersByMarket.get(k).add(r.ledgerName);
      }
    }
  }
  return { list: [...cities.values()], ledgersByMarket };
}

/** The stock groups of a brand by their own word: "Avatar LED" is found by "LED". */
function groupsOfBrand(cat, brand) {
  const said = new Set([brand.name, ...(brand.names || []), ...(brand.own ? profile().brand.words : [])].flatMap(words));
  return [...cat.groups, ...cat.brands.filter((b) => !b.alias)]
    .filter((g) => g.words.some((w) => said.has(w)))
    .map((g) => ({ ...g, words: g.words.filter((w) => !said.has(w)) }))
    .filter((g) => g.words.length);
}

/** The company's own brand, when the question says its name: all the goods of the brand, whatever their stock groups are called. */
function ownBrandIn(qWords, used, whs) {
  const { mode, name } = profile().brand;
  if (mode !== 'match') return null;
  const at = locate(qWords, used, words(name));
  return at?.length && whs.some((wh) => (wh.items || []).some(isOwnGoods)) ? { name, own: true, at } : null;
}

export function readQuestion(question, { firm, pickRetailer } = {}) {
  if (NOT_MINE_RE.test(question)) return { whs: [], found: [], ambiguities: [], measure: MEASURES.at(-1), byQuantity: false, breakdown: null, unread: [], marketLedgers: null };
  const whs = resolveWarehouses(firm);
  const qWords = words(question);
  const used = new Set();
  const found = []; const ambiguities = [];
  const take = (kind, match) => {
    if (!match) return null;
    if (match.ambiguous && kind === 'brand') {
      for (const i of match.at) used.add(i);
      found.push({ kind, name: match.names.join(' / '), values: match.names });
      return match;
    }
    if (match.ambiguous) { ambiguities.push({ kind, words: match.at.map((i) => qWords[i]), names: match.names }); for (const i of match.at) used.add(i); return null; }
    for (const i of match.at) used.add(i);
    found.push({ kind, name: match.name, level: match.level, ...(match.own ? { own: true } : {}) });
    return match;
  };
  const cat = cached(whs, 'catalogue', catalogue);
  take('salesman', findOne(qWords, used, cat.salesmen));
  const named = findOne(qWords, used, cat.brands), own = ownBrandIn(qWords, used, whs);
  const brand = take('brand', own && !(named?.at.length > own.at.length) ? own : named);
  const geo = cached(whs, 'markets', markets);
  const market = take('market', findOne(qWords, used, geo.list));
  // "Avatar LED": the group's own word is enough once the brand is read, and the group is then the answer, not the whole brand.
  const inBrand = brand && findOne(qWords, used, groupsOfBrand(cat, brand));
  if (inBrand && !inBrand.ambiguous) found.splice(found.findIndex((f) => f.kind === 'brand'), 1);
  take('group', inBrand && !inBrand.ambiguous ? inBrand : findOne(qWords, used, cat.groups));
  const rest = qWords.filter((w, i) => !used.has(i) && !FILLER.has(w) && !/^\d{1,2}$/.test(w));
  if (rest.length && typeof pickRetailer === 'function') {
    // "City Electricals": such a word can also be the first word of a shop's name.
    const full = qWords.filter((w, i) => !used.has(i) && (rest.includes(w) || /^(?:city|market|shop)$/.test(w)));
    const retailer = pickRetailer(full.join(' '), cat.retailers) || pickRetailer(rest.join(' '), cat.retailers);
    if (retailer) { found.push({ kind: 'retailer', name: retailer.ledgerName }); rest.length = 0; }
  }
  // What the customers bought is our sale, not our purchase.
  const theyBought = /\b(?:bought|buy(?:s|ing)?)\b/i.test(question) && !/\b(?:we|purchas\w*|suppliers?)\b/i.test(question)
    && (found.some((f) => f.kind === 'retailer') || /\b(?:who|customers?|retailers?|shops?|part(?:y|ies))\b/i.test(question));
  const measure = theyBought ? MEASURES.at(-1) : MEASURES.find((m) => m.re.test(question));
  const breakdown = BREAKDOWNS.find((b) => b.re.test(question)) || null;
  return {
    whs, found, ambiguities, measure, byQuantity: QTY_RE.test(question), breakdown, unread: rest.filter((w) => { const r = readHindi(w); return !READ_ELSEWHERE.test(r) && !FILLER.has(r); }),
    marketLedgers: market ? marketParties(periodBooks(firm), geo, market) : null,
  };
}

function marketParties(whs, geo, market) {
  return cached(whs, `parties:${key(market.name)}:${market.level || 'city'}`, () => {
    const parties = new Set(geo.ledgersByMarket.get(key(market.name)) || []);
    try { for (const r of getMarketLedgers(whs, { market: market.name, level: market.level || 'city' }).rows) parties.add(r.retailer); }
    catch {  }
    return [...parties];
  });
}

function filtersFor(found, marketLedgers, { without } = {}) {
  const filters = [];
  for (const f of found) {
    if (f.kind === without) continue;
    if (f.kind === 'salesman') filters.push({ field: 'salesmen', values: [f.name] });
    if (f.own) filters.push({ field: 'rootStockGroup', values: [OWN_BRAND] });
    else if (f.kind === 'brand') filters.push({ field: 'stockGroupAny', values: f.values || [f.name] });
    if (f.kind === 'group') filters.push({ field: 'stockGroupAny', values: [f.name] });
    if (f.kind === 'retailer') filters.push({ field: 'ledger', values: [f.name] });
    if (f.kind === 'market') filters.push({ field: 'ledger', values: marketLedgers || [] });
  }
  return filters;
}

function describe(found) {
  const pick = (kind) => found.find((f) => f.kind === kind)?.name;
  const who = pick('retailer') || pick('salesman');
  const parts = [];
  if (pick('brand')) parts.push(`of ${pick('brand')}`);
  if (pick('group')) parts.push(`in ${pick('group')}`);
  if (pick('market')) parts.push(`in ${pick('market')}`);
  return { who, what: parts.join(' ') };
}

export function analyse(question, { firm, range, pickRetailer, periodLabel } = {}) {
  const read = readQuestion(question, { firm, pickRetailer });
  const { found, measure, byQuantity } = read;
  // "All but X", "X against Y", "where is X weak": the plain figure of X would answer another question.
  if (!found.length || read.unread.some((w) => NOT_WORD.test(w)) || (read.unread.length && OTHER_ASK_RE.test(question))) return null;
  const whs = periodBooks(firm);
  const isOwnFirm = ownFirmTest();
  const asksOwnFirm = found.some((f) => f.kind === 'retailer' && isOwnFirm(f.name));
  const skipParty = !asksOwnFirm && measure.id !== 'purchase' ? isOwnFirm : null;
  const filters = filtersFor(found, read.marketLedgers);
  if (read.marketLedgers && !read.marketLedgers.length) return null;
  const period = range ? ` ${periodLabel ? periodLabel(range) : `${range.from}–${range.to}`}` : ' in the synced books';
  const hasRetailer = found.some((f) => f.kind === 'retailer');
  const hasBrand = found.some((f) => f.kind === 'brand' || f.kind === 'group');
  const breakdown = read.breakdown
    || (hasRetailer ? (hasBrand ? { field: 'stockItem', label: 'Product' } : { field: 'rootStockGroup', label: 'Brand' }) : { field: 'ledger', label: 'Retailer' });

  const main = groupedReport(whs, { skipParty, classes: measure.classes, groupBy: breakdown.field, range: range || undefined, filters, compareWith: range ? 'prev_period' : 'none' });
  const amount = round2(main.total?.amount || 0);
  const qty = round2(main.total?.qty || 0);
  const prev = range ? round2((main.rows || []).reduce((sum, r) => sum + (Number(r.prev) || 0), 0)) : null;
  const byRetailer = breakdown.field === 'ledger' ? main : groupedReport(whs, { skipParty, classes: measure.classes, groupBy: 'ledger', range: range || undefined, filters, compareWith: 'none' });
  const bills = byRetailer.total?.voucherCount || 0;
  const retailerCount = (byRetailer.rows || []).filter((r) => Math.abs(r.amount) > 0).length;

  let share = null;
  if (hasBrand && found.length > 1 && measure.id === 'sales') {
    const wider = groupedReport(whs, { skipParty, classes: measure.classes, groupBy: 'firm', range: range || undefined, filters: filtersFor(found, read.marketLedgers, { without: found.find((f) => f.kind === 'brand') ? 'brand' : 'group' }), compareWith: 'none' });
    const whole = round2(wider.total?.amount || 0);
    if (whole > 0) share = { whole, pct: round2((amount / whole) * 100) };
  }

  const { who, what } = describe(found);
  const verb = { sales: hasRetailer ? 'bought' : 'sold', collection: 'collected', purchase: 'purchased', returns: 'returned' }[measure.id];
  const subject = who ? `${who} ${verb}` : `${measure.label[0].toUpperCase()}${measure.label.slice(1)}`;
  const figure = byQuantity && qty ? `${qty.toLocaleString('en-IN')} units (${inr(amount)})` : inr(amount);
  const growth = prev ? round2(((amount - prev) / Math.abs(prev)) * 100) : null;
  const lines = [
    who ? `${subject} ${figure}${what ? ` ${what}` : ''}${period}, across ${bills.toLocaleString('en-IN')} bill(s) to ${retailerCount} retailer(s).`
      : `${subject}${what ? ` ${what}` : ''}: ${figure}${period}, across ${bills.toLocaleString('en-IN')} bill(s) to ${retailerCount} retailer(s).`,
  ];
  if (prev != null && prev !== 0) lines.push(`The period before: ${inr(prev)} (${growth >= 0 ? '+' : ''}${growth}%).`);
  if (share) lines.push(`That is ${share.pct}% of ${who ? `${who}'s` : 'the'} total ${inr(share.whole)}${found.some((f) => f.kind === 'market') ? ` in ${found.find((f) => f.kind === 'market').name}` : ''}.`);
  if (read.unread.length && hasBrand) lines.push(`I could not tell which "${read.unread.join(' ')}" is meant, so this is for all of ${what.replace(/^(?:of|in) /, '')}.`);
  if (!amount) lines.splice(0, lines.length, `No ${measure.label} found${who ? ` for ${who}` : ''}${what ? ` ${what}` : ''}${period}.`);

  const rows = (main.rows || []).filter((r) => r.amount).slice(0, 12).map((r) => ({
    [breakdown.label.toLowerCase()]: r.name, amount: round2(r.amount), ...(byQuantity ? { qty: round2(r.qty) } : {}),
    bills: r.vset ? r.vset.size : (r.voucherCount || 0),
  }));
  const named = found.map((f) => `${f.kind === 'market' ? (f.level || 'city') : f.kind} "${f.name}"`).join(', ');
  const workings = [
    `Read the question: ${named}; measuring ${measure.label}${byQuantity ? ' (quantity)' : ''}${range ? `,${period}` : ', all synced months'}.`,
    ...(read.marketLedgers ? [`${found.find((f) => f.kind === 'market').name} has ${read.marketLedgers.length} part${read.marketLedgers.length === 1 ? 'y' : 'ies'} by their Tally address or sales.`] : []),
    `Kept only the bills matching all of that: ${bills.toLocaleString('en-IN')} bill(s), ${retailerCount} retailer(s).`,
    `Added them up${share ? ', then worked out the share of the wider total' : ''}${prev != null ? ', and compared with the period before' : ''}.`,
  ];
  if (read.ambiguities.length) workings.push(`Left out ${read.ambiguities.map((a) => `"${a.words.join(' ')}" (could be ${a.names.slice(0, 4).join(', ')})`).join('; ')}: name it fully to include it.`);
  return {
    insight: lines.join(' '),
    supportingData: rows,
    workings,
    suggestedAction: rows.length ? `Biggest ${breakdown.label.toLowerCase()}: ${rows[0][breakdown.label.toLowerCase()]} at ${inr(rows[0].amount)}.` : null,
    confidence: read.unread.length ? 'Low' : 'High',
    dataSource: `Worked out from the real Tally bills -- ${workings.slice(0, 2).join(' ')}`,
    analysis: { filters: found, measure: measure.id, range: range || null, total: amount, previous: prev, bills, retailers: retailerCount, share },
  };
}

const OTHER_ASK_RE = /\b(?:vs\.?|versus|against|compare\w*|push|penetration|weak\w*|low|under\W?sold|opportunit\w*|why|should|forecast|next)\b/i;
const NOT_WORD = /^(?:not|non|but|no|never|nahi+n?|nahin|नहीं)$/;
const LEFT_OUT_RE = /\b(?:excluding|excludes?|except(?:ing)?|without|not (?:including|counting|of|from)|other than|besides|apart from|leaving out|minus|non|(?:all|everything|anything|brands?|goods|products?|items?) but(?! not)|ke alawa|ke siwa+y?|ke bina|chh?od ?(?:kar|ke|kr))\b|बिना|अलावा|सिवा|छोड़|छोड़/i;
const LEFT_OUT_WORD = /^(?:not|non|but|including|counting|siwa+y?|chod\w*|kr|बिना|अलावा|सिवाय?|छोड़.*|छोड़.*)$/;
/** Does the question leave something out ("sales excluding X")? */
export const leavesOut = (question) => LEFT_OUT_RE.test(String(question || ''));
/** "Sales excluding X": everything less that brand. Null when the question leaves out anything else, so nobody is given the opposite figure. */
export function analyseLeftOut(question, { firm, range, pickRetailer, periodLabel } = {}) {
  const { found, ambiguities, measure, unread } = readQuestion(question, { firm, pickRetailer });
  if (found.length !== 1 || ambiguities.length || unread.some((w) => !LEFT_OUT_WORD.test(w)) || !['brand', 'group'].includes(found[0].kind) || !['sales', 'purchase', 'returns'].includes(measure.id)) return null;
  if (BREAKDOWNS.some((b) => b.re.test(question))) return null;
  const whs = periodBooks(firm);
  const skipParty = measure.id !== 'purchase' ? ownFirmTest() : null;
  const total = (filters) => round2(groupedReport(whs, { skipParty, classes: measure.classes, groupBy: 'rootStockGroup', range: range || undefined, filters, compareWith: 'none' }).total?.amount || 0);
  const all = total([]), out = total(filtersFor(found, null)), rest = round2(all - out);
  const period = range ? ` ${periodLabel ? periodLabel(range) : `${range.from}–${range.to}`}` : ' in the synced books';
  const label = `${measure.label[0].toUpperCase()}${measure.label.slice(1)}`;
  return {
    insight: `${label} without ${found[0].name}: ${inr(rest)}${period}. That is ${inr(all)} in all, less ${inr(out)} of ${found[0].name}.`,
    supportingData: [{ name: `All ${measure.label}`, amount: all }, { name: found[0].name, amount: out }, { name: `Without ${found[0].name}`, amount: rest }],
    suggestedAction: null, confidence: 'High', noNarrate: true, dataSource: 'Worked out from the real Tally bills',
  };
}

export function namedBrandAndMarket(question, { firm } = {}) {
  const whs = resolveWarehouses(firm);
  const qWords = words(question);
  const used = new Set();
  const cat = cached(whs, 'catalogue', catalogue);
  const salesman = findOne(qWords, used, cat.salesmen);
  if (salesman && !salesman.ambiguous) for (const i of salesman.at) used.add(i);
  const brandHit = findOne(qWords, used, cat.brands) || findOne(qWords, used, cat.groups);
  if (brandHit) for (const i of brandHit.at) used.add(i);
  const marketHit = findOne(qWords, used, cached(whs, 'markets', markets).list);
  const taken = [...(brandHit?.at || []), ...(marketHit && !marketHit.ambiguous ? marketHit.at : [])].map((i) => qWords[i]);
  return {
    brand: brandHit ? { names: brandHit.ambiguous ? brandHit.names : [brandHit.name] } : null,
    market: marketHit && !marketHit.ambiguous ? { name: marketHit.name, level: marketHit.level } : null,
    words: taken,
  };
}

/** Does the question say this name in full? */
export const saysName = (question, name) => !!locate(words(question), new Set(), words(name))?.length;

export function namedKinds(question, { firm, pickRetailer } = {}) {
  try {
    const { found } = readQuestion(question, { firm, pickRetailer });
    return new Set(found.map((f) => f.kind)).size;
  } catch { return 0; }
}
export function answersFirst(question, ctx = {}) {
  const kinds = namedKinds(question, ctx);
  return kinds >= 2 || (kinds === 1 && (FIGURE_RE.test(question) || BREAKDOWNS.some((b) => b.re.test(question))));
}
