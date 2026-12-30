import { openMetaDb, ensureSchemaOnce } from './metaDbRuntime.mjs';
import { resolveWarehouses } from './warehouseRuntime.mjs';
import { normName, isAvatarItem } from './util.mjs';
import { ownBrandName, profileVersion, sayOwnBrandAs } from './companyProfileCore.mjs';
import { SHOP_WORDS, RETIRED_NAME } from './shopWords.mjs';
import { encodeRetailerId, getRetailer } from './retailer360.mjs';
import { hasHindi } from './orderWords.mjs';
import { unitFamily } from './orderUnits.mjs';
import { SPEC_WORDS, UNIT_WORDS, VARIANT_WORDS, nounOf, specKind, carryOver, plainLine, readItems, readParts, stripQuotedRate, takeApart, parseText, withoutListNumbers, withoutStamp } from './orderText.mjs';
import * as Pricing from './pricing/engine.mjs';

const BRANDS = new Set([
  'avatar', 'avtar', 'bajaj', 'anchor', 'legrand', 'crompton', 'havells', 'luminous',
  'orient', 'polycab', 'finolex', 'kei', 'philips', 'wipro', 'syska', 'goldmedal',
  'rr', 'usha', 'khaitan', 'surya', 'ottomate', 'gwe', 'greatwhite',
]);
const BRAND_COMPACT_ALIASES = [
  ['greatwhite', 'greatwhite'],
  ['gratewhite', 'greatwhite'],
  ['greatwite', 'greatwhite'],
  ['gratewite', 'greatwhite'],
];
const BRAND_TOKEN_ALIASES = new Map([
  ['avtar', 'avatar'], ['avatara', 'avatar'],
]);
export function detectBrand(text) {
  if (!text) return null;
  const lower = sayOwnBrandAs(text).toLowerCase(); // our own brand, whatever its name, is 'avatar' in here
  for (const t of lower.split(/[^a-z0-9]+/)) {
    if (BRAND_TOKEN_ALIASES.has(t)) return BRAND_TOKEN_ALIASES.get(t);
    if (BRANDS.has(t)) return t;
  }
  const compact = lower.replace(/[^a-z0-9]/g, '');
  for (const [form, brand] of BRAND_COMPACT_ALIASES) if (compact.includes(form)) return brand;
  return null;
}
function candBrand(cand) {
  if (cand._brand === undefined) cand._brand = detectBrand(cand.name) || detectBrand(cand.root) || (cand.own ? 'avatar' : null);
  return cand._brand;
}

const ORDER_NUMBER_RE = /^order\s*no\.?\s*[:.]?\s*(\d+)/i;
const NOTE_PATTERNS = [
  /^rate\b/i, /@\w/, /\bconfirm\b/i, /\bdispatch\b/i, /\bbilling\b/i, /\bscheme pending\b/i, /\bbil no\b/i,
  /\bhisab\b/i, /\byaad\b/i, /\bkarna hai\b/i, /\bkarke\b/i, /\bkarwa\b/i, /\bbhej(na|e)?\b.*\bhai\b/i,
  /\bjayega\b/i, /\bnahi gaye\b/i, /\bsath main\b/i, /\bpending\b/i, /\bbana ke\b/i, /\bkal\b.*\b(karo|karna|dena|dispatch)\b/i,
];

export { stripQuotedRate };

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ai_order_parse_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      retailer_ledger_name TEXT,
      salesman TEXT,
      raw_line TEXT NOT NULL,
      parsed_item_text TEXT,
      parsed_qty REAL,
      parsed_unit TEXT,
      matched_item_name TEXT,
      confidence TEXT NOT NULL,
      method TEXT,
      score REAL,
      candidates_json TEXT,
      corrected_to TEXT,
      corrected_at TEXT,
      author TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ai_log_firm ON ai_order_parse_log(firm);
    CREATE INDEX IF NOT EXISTS idx_ai_log_conf ON ai_order_parse_log(confidence);
  `);
}
let _db = null;
export function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }
const now = () => new Date().toISOString();

const NOT_READ = { focQty: 0, focNote: null, checks: [] };
const itemsOf = (parts, opts) => readItems(parts, opts).map((s) => ({ ...NOT_READ, ...s }));

export function parseOrderLine(typedLine, opts = {}) {
  const said = String(typedLine || '').trim();
  const [{ body, checks }] = withoutListNumbers([said], opts);
  return itemsOf(readParts(body), opts).map((seg) => ({ ...seg, raw: said, checks: [...checks, ...seg.checks] }));
}
export function parseOrderText(text) {
  return typedLines(text).flatMap((l) => parseOrderLine(l));
}
const typedLines = (text) => String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
/** Shops that write " -10 pcs" on line after line use the dash as a comma, not as a minus. */
const dashIsMinus = (lines) => lines.filter((l) => /\s[-–]\s?\d+/.test(l)).length < 3;

/** Every typed line ends as an item, a heading or a note. What was taken out of an item (a rate, a return word) is in its checks. */
export function parseOrderTextWithPrefix(text, opts = {}) {
  const typed = typedLines(text);
  const rawLines = withoutListNumbers(typed, opts);
  const minus = dashIsMinus(typed);
  const out = [];
  let pendingPrefix = null;
  let headerBrand = null;
  let pendingIsBrand = false;
  let rangeHeading = null;
  let headingChecks = [];
  const notes = [];
  const headings = [];
  for (const who of new Set(typed.map((l) => withoutStamp(l).sender).filter(Boolean))) notes.push(`From ${who}`);
  const note = (raw) => notes.push(raw.replace(/^\s*note\s*[_:\-.]*\s*/i, '').trim() || raw);
  for (const { body, checks: lineChecks } of rawLines) {
    if (!body) continue;
    const plain = plainLine(body, { endNumbers: true });
    if (ORDER_NUMBER_RE.test(plain) || GREETING.test(plain)) { notes.push(body); continue; }
    if (/^\s*(note|remark|scheme|discount|discunt)\b/i.test(plain) || TOTAL_LINE.test(plain)) { note(plain); continue; }
    const parts = readParts(body, { dashIsMinus: minus });
    const several = parts.length > 1;
    const kept = [];
    for (const part of parts) {
      if (!part.text) { notes.push(part.raw); continue; }
      const c = classifyLine(part.text, opts);
      if (c.type === 'note') { note(several ? part.raw : part.plain); continue; }
      if (c.type === 'headerLike' && !part.isReturn && (!several || (!kept.length && isSoleBrandLine(part.text)))) {
        const clean = part.text;
        pendingIsBrand = isSoleBrandLine(clean);
        if (!pendingIsBrand) headings.push({ at: out.length, raw: body, text: clean });
        const hb = detectBrand(clean);
        if (hb) headerBrand = hb;
        rangeHeading = clean;
        pendingPrefix = clean;
        headingChecks = part.checks.map((k) => ({ ...k, text: `${k.text} above` }));
        continue;
      }
      if (part.when.length) notes.push(part.raw);
      kept.push(part);
    }
    for (const seg of itemsOf(kept, opts)) {
      const usePrefix = pendingPrefix && (pendingIsBrand ? isShortRow(seg.itemText) : isContinuationVariant(seg.itemText)) && !detectBrand(seg.itemText) && orderCodes(seg.itemText).length === 0;
      out.push({ ...seg, checks: [...lineChecks, ...headingChecks, ...seg.checks], prefix: usePrefix ? pendingPrefix : null, brandContext: headerBrand, rangeHeading });
      if (!usePrefix && isContextAnchor(seg.itemText)) { pendingPrefix = reusableContext(seg.itemText); pendingIsBrand = false; }
    }
  }
  if (!out.length) {
    for (const h of headings) out.push({ ...unreadLine(h.text), raw: h.raw, prefix: null, brandContext: headerBrand, rangeHeading: null });
    headings.length = 0;
  }
  out.notes = notes;
  out.headings = headings;
  out.typed = typed.length;
  return out;
}

const GREETING = /^(hi+|hello|hey|namaste|namaskar|ram ram|good (morning|afternoon|evening)|thanks?( you)?|thank you|dhanyawad|ok|please|pls)?[\s!.,]*(sir|ji|bhai|bhaiya|bhai ji)?[\s!.,]*$/i;
/** "Total 12 pcs", "grand total 5500": a sum under the order, never one more item. */
const TOTAL_LINE = /^\s*(?:grand\s*)?(?:total|kul|टोटल|कुल)(?!\p{L})[\s:=-]*(?:qty|items?|rs\.?|₹|amount)?[\s:=.-]*\d[\d.,]*\s*(?:\/-|rs\.?|rupees?|items?|lines?|nos|p\w{1,2}s?|pieces?|box|coils?)?\s*$/iu;
const unreadLine = (text) => ({ raw: text, itemText: text, qty: null, unit: null, ...NOT_READ });
/** Was this heading needed to read the lines under it? If not, it must be shown as a line of its own. */
function headingUsed(h, nextAt, matched) {
  const rows = matched.slice(h.at, nextAt);
  if (!rows.length) return false;
  if (rows.some((r) => r.usedPrefix && (r.prefix === h.text || r.rangeHeading === h.text))) return true;
  if (/([:\-_]|\b(series|range))\s*$/i.test(h.raw)) return true;
  return !!detectBrand(h.text) && !/\d/.test(h.text) && ![...tokenSet(h.text)].some((t) => PRODUCT_WORDS.has(t));
}

function isShortRow(itemText) {
  const tokens = String(itemText || '').trim().split(/\s+/).filter(Boolean);
  return tokens.length > 0 && tokens.length <= 3;
}
function isContinuationVariant(itemText) {
  const tokens = String(itemText || '').trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0 || tokens.length > 3) return false;
  const words = String(itemText).toLowerCase().split(/[^a-z0-9.]+/).filter(Boolean);
  return words.every((w) => /\d/.test(w) || w.length === 1 || VARIANT_WORDS.has(w) || SPEC_WORDS.has(w));
}

function isContextAnchor(itemText) {
  return String(itemText || '').trim().split(/\s+/).filter(Boolean).length >= 3;
}

function reusableContext(itemText) {
  const cleaned = String(itemText || '').trim()
    .replace(/\b\d+(?:\.\d+)?\s*(?:hole|way|pin)\b/ig, ' ')
    .replace(/\s+/g, ' ').trim();
  return cleaned || null;
}

function classifyLine(line, opts = {}) {
  const t = line.trim();
  if (!t) return { type: 'blank' };
  const orderNo = t.match(ORDER_NUMBER_RE);
  if (orderNo) return { type: 'orderNumber', value: orderNo[1] };
  const wordCount = t.split(/\s+/).filter(Boolean).length;
  const parsed = parseText(t, opts);
  const clearOrder = parsed.some((s) => s.qty != null && (s.unit || s.itemText.split(/\s+/).some(nounOf)) && (orderCodes(s.itemText).length || s.itemText.split(/\s+/).some(nounOf)));
  if (!clearOrder && NOTE_PATTERNS.some((re) => re.test(t))) return { type: 'note' };
  const hasQty = parsed.some((s) => s.qty != null || s.unit != null);
  if (!hasQty && wordCount <= 6) return { type: 'headerLike' };
  if (!hasQty) return { type: 'note' };
  return { type: 'product' };
}

function isSoleBrandLine(text) {
  const t = String(text || '').trim();
  if (!t) return false;
  return t.split(/\s+/).filter(Boolean).length === 1 && !!detectBrand(t);
}
/** shopOf(line) returns 'sure', 'maybe' or '' ; isItem(line) says the line reads like a product or range name. */
export function splitIntoOrderBlocks(text, { shopOf = () => '', isItem = () => false, ...opts } = {}) {
  // In a copied chat the sender can be the shop itself: then the name stands above his lines like a typed one.
  const senders = new Set();
  let lastSender = '';
  const lines = String(text || '').split('\n').flatMap((raw) => {
    const { sender } = withoutStamp(raw);
    const isNew = sender && sender !== lastSender;
    if (sender) { lastSender = sender; senders.add(sender); }
    return isNew && shopOf(sender) === 'sure' ? [sender, raw.trim()] : [raw.trim()];
  });
  const minus = dashIsMinus(lines);
  const classified = withoutListNumbers(lines, opts).map(({ body, checks }) => {
    const plain = plainLine(body, { endNumbers: true });
    const whole = takeApart(plain, { dashIsMinus: minus });
    const only = classifyLine(plain, opts);
    // Words of courtesy, a rate or a return word on their own are a note, never a shop.
    const type = TOTAL_LINE.test(plain) ? { type: 'note' } : only.type === 'blank' || only.type === 'orderNumber' ? only : whole.text ? classifyLine(whole.text, opts) : { type: 'note' };
    return { raw: body, plain, text: whole.text, checks, when: whole.when, ...type, value: only.value };
  });

  const blocks = [];
  let cur = null;
  let expectingNewRetailer = true; 
  let pendingPrefix = null;
  let afterBlank = false;
  const startBlock = (nameGuess) => { cur = { retailerNameGuess: nameGuess, orderNumberGuess: null, items: [], notes: [], headings: [] }; blocks.push(cur); pendingPrefix = null; };
  const startsShop = (line) => {
    if (isSoleBrandLine(line)) return false;
    if (expectingNewRetailer || !cur) return true;
    const shop = shopOf(line);
    if (!cur.items.length) return afterBlank && shop === 'sure';
    if (shop === 'sure') return true;
    return afterBlank && (shop === 'maybe' || !isItem(line));
  };

  for (let i = 0; i < classified.length; i++) {
    const c = classified[i];
    if (c.type === 'blank') { afterBlank = true; continue; }
    if (c.type === 'orderNumber') { afterBlank = false; if (cur) cur.orderNumberGuess = c.value; expectingNewRetailer = true; continue; }
    if (c.type === 'note') { afterBlank = false; if (cur) cur.notes.push(c.raw); expectingNewRetailer = true; continue; }
    if (c.type === 'headerLike') {
      if (!c.checks.length && startsShop(c.plain)) { startBlock(c.raw); expectingNewRetailer = false; afterBlank = false; continue; }
      if (!cur) startBlock('(unknown retailer)');
      // A line straight under the shop name that is not a product is its address.
      if (!cur.items.length && !isSoleBrandLine(c.plain) && !isItem(c.plain)) cur.notes.push(c.raw);
      if (!isSoleBrandLine(c.plain)) cur.headings.push({ at: cur.items.length, raw: c.raw, text: c.plain });
      expectingNewRetailer = false;
      afterBlank = false;
      pendingPrefix = c.plain;
      continue;
    }
    if (!cur) startBlock('(unknown retailer)');
    expectingNewRetailer = false;
    afterBlank = false;
    const parts = readParts(c.raw, { dashIsMinus: minus });
    if (c.when.length) cur.notes.push(c.raw);
    else for (const p of parts) if (!p.text) cur.notes.push(p.raw);
    const segs = itemsOf(parts, opts);
    for (const seg of segs.length ? segs : [{ ...unreadLine(c.plain), raw: c.raw }]) cur.items.push({ ...seg, checks: [...c.checks, ...seg.checks], prefix: orderCodes(seg.itemText).length ? null : pendingPrefix });
  }
  if (cur) for (const who of senders) if (!blocks.some((b) => b.retailerNameGuess === who)) blocks[0].notes.push(`From ${who}`);
  const full = blocks.filter((b) => b.items.length > 0);
  full.notRead = blocks.filter((b) => !b.items.length).flatMap((b) => [b.retailerNameGuess, ...b.notes, ...b.headings.map((h) => h.raw)]).filter((l, i, a) => a.indexOf(l) === i);
  return full;
}

function tokenSet(s) {
  const said = sayOwnBrandAs(s);
  const text = normName(hasHindi(said) ? plainLine(said) : said)
    .replace(/(\d)\s*(?:wt|wts|watt|watts|wat|wats)\b/g, '$1w')
    .replace(/(\d)\s*(?:ltrs?|litres?|liters?|lts?|l)\b/g, '$1l')
    .replace(/(\d)\.0+(?![0-9])/g, '$1')
    .replace(/(\d)\s+(mm|sqmm|mtr|mtrs|w|watt|a|amp|v|k)\b/g, '$1$2')
    .replace(/([a-z]{3,})(\d)/g, '$1 $2')
    .replace(/\bc\s*[./]\s*(?:fan|f)\b(?!\s*[./]\s*l\b)/g, ' fan ');
  const out = new Set();
  for (const raw of text.split(/[^\p{L}\p{M}\p{N}.+]+/u)) {
    const t = raw.replace(/(?<!\d)[.+]|[.+](?!\d)/g, '');
    if (t) out.add(BRAND_TOKEN_ALIASES.get(t) || SHOP_WORDS.get(t) || t);
  }
  if (out.has('fan')) for (const t of [...out]) if (FAN_SWEEPS.has(t)) { out.delete(t); out.add(`${t}mm`); }
  return out;
}
const FAN_SWEEPS = new Set(['600', '900', '1050', '1200', '1400']);

function leadingCode(name) {
  const m = String(name || '').trim().match(/^0*(\d{4,6})(?!\s*(?:mm|cm|m|mtrs?|w|wt|watts?|ml|ltrs?|l|k|va|v)(?![a-z]))(?=[A-Za-z\s]|$)/i);
  return m ? m[1] : null;
}
const FAN_KINDS = new Set(['fan', 'ceiling', 'table', 'wall', 'pedestal', 'exhaust', 'ex', 'white', 'brown', 'mm', 'inch']);
function namesOnlyAFan(itemText) {
  const t = [...tokenSet(itemText)];
  return t.includes('fan') && t.every((w) => FAN_KINDS.has(w) || BRANDS.has(w) || /^\d+(mm|inch)?$/.test(w));
}
function isSizeOnly(itemText) {
  const tokens = [...tokenSet(itemText)];
  return tokens.length > 0 && tokens.every((t) => /^\d/.test(t) || SPEC_WORDS.has(t) || ['mm', 'sqmm', 'mtr', 'm'].includes(t));
}
function orderCodes(itemText) {
  return [...new Set(String(itemText || '').split(/[^0-9A-Za-z]+/).filter((t) => /^\d{4,6}$/.test(t) && !FAN_SWEEPS.has(t)).map((t) => t.replace(/^0+(?=\d{4})/, '')))];
}
function oneSlipApart(a, b) {
  if (a === b) return true;
  const la = a.length, lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  if (la === lb) {
    let i = 0; while (i < la && a[i] === b[i]) i++;
    if (i === la) return true;
    if (a.slice(i + 1) === b.slice(i + 1)) return true; 
    return i + 1 < la && a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2); 
  }
  const [s, l] = la < lb ? [a, b] : [b, a];
  let i = 0; while (i < s.length && s[i] === l[i]) i++;
  return s.slice(i) === l.slice(i + 1); 
}
function consonants(w) {
  const t = w.replace(/ck/g, 'k').replace(/[cx]*x[cx]*/g, 'x').replace(/ph/g, 'f').replace(/gh/g, 'g').replace(/kh/g, 'k');
  return (t[0] + t.slice(1).replace(/[aeiouy]/g, '')).replace(/(.)\1+/g, '$1');
}
const SPELLING_WORD = /^[a-z]{5,}$/;
function wordCredit(t, B, Blist) {
  if (B.has(t)) return 1;
  if (t.length < 4 || !/^[a-z]/.test(t)) return 0;
  for (const b of B) if (b.length >= 4 && /^[a-z]/.test(b) && (t.startsWith(b) || b.startsWith(t))) return 1;
  if (!SPELLING_WORD.test(t)) return 0;
  let credit = 0;
  const shape = consonants(t);
  const tryWord = (b) => {
    if (!SPELLING_WORD.test(b)) return;
    if (oneSlipApart(t, b)) credit = Math.max(credit, 0.85);
    else if (credit < 0.8 && shape.length >= 3 && b[0] === t[0] && consonants(b) === shape) credit = 0.8;
  };
  for (const b of B) { tryWord(b); if (credit >= 0.85) return credit; }
  for (let i = 0; i + 1 < Blist.length; i++) { tryWord(Blist[i] + Blist[i + 1]); if (credit >= 0.85) return credit; }
  return credit;
}
function similarity(query, cand) {
  const A = tokenSet(query), B = tokenSet(cand);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  const Blist = [...B];
  for (const t of A) inter += wordCredit(t, B, Blist);
  const jac = inter / (A.size + B.size - inter);
  const containment = inter / A.size;
  return Math.max(jac, containment * 0.85);
}
function candTokens(c) {
  if (!c._tokens) {
    const t = new Set();
    for (const s of [c.name, ...(c.aliases || []), c.group, c.category]) if (s) for (const w of tokenSet(s)) t.add(w);
    c._tokens = t;
  }
  return c._tokens;
}
const vocabByIndex = new WeakMap();
function catalogueVocab(candidates) {
  let vocab = vocabByIndex.get(candidates);
  if (!vocab) {
    vocab = new Map();
    for (const c of candidates) for (const w of candTokens(c)) vocab.set(w, (vocab.get(w) || 0) + 1);
    vocabByIndex.set(candidates, vocab);
  }
  return vocab;
}
export function salesmanSpelling(text) {
  return String(text || '')
    .replace(/(\d+)\s*(?:amps?|amp\.)(?=\s|$)/gi, '$1a')
    .replace(/\b(\d+)\s*modu?lar\b/gi, '$1m')
    .replace(/\bsoc?kits?\b/gi, 'socket').replace(/\bsoc?kets?\b/gi, 'socket')
    .replace(/\bcrome\b/gi, 'chrome')
    .replace(/\bsheets?\b/gi, 'plate');
}
function rangeScope(heading, candidates) {
  if (!heading || !candidates?.length) return null;
  const vocab = catalogueVocab(candidates);
  const words = [...tokenSet(heading)].filter((t) => /^[a-z]{3,}$/.test(t) && !HEADING_FILLER.has(t) && !PRODUCT_WORDS.has(t) && vocab.get(t) && vocab.get(t) <= candidates.length * 0.2);
  if (!words.length) return null;
  const pool = candidates.filter((c) => { const tk = candTokens(c); return words.some((w) => tk.has(w)); });
  return pool.length ? { anchor: words.join(' '), pool, words } : null;
}
const PRODUCT_WORDS = new Set(['plate', 'plates', 'chrome', 'switch', 'switches', 'socket', 'sockets', 'regulator', 'indicator', 'fan', 'fans', 'rod', 'heater', 'light', 'lights', 'led', 'bulb', 'batten', 'panel', 'wire', 'cable', 'box', 'mcb', 'black', 'white', 'silver', 'gold', 'grey', 'wooden', 'round', 'square', 'heavy', 'immersion', 'waterproof', 'geyser', 'iron', 'mixer', 'grinder', 'tape', 'pipe', 'clip', 'holder', 'downlight', 'strip', 'cover', 'frame', 'sheet']);
const HEADING_FILLER = new Set([
  'series', 'range', 'model', 'models', 'type', 'types', 'item', 'items', 'product', 'products', 'variety', 'list',
  'wala', 'wali', 'wale', 'maal', 'saman', 'samaan', 'sab', 'all', 'new', 'and', 'the', 'for', 'with', 'order', 'size', 'sizes',
]);
function headingScope(prefix, candidates) {
  if (!prefix || !candidates?.length) return null;
  const vocab = catalogueVocab(candidates);
  const words = [...tokenSet(prefix)].filter((t) => /^[a-z]{3,}$/.test(t) && !HEADING_FILLER.has(t) && vocab.get(t));
  if (!words.length) return null;
  words.sort((a, b) => vocab.get(a) - vocab.get(b));
  const anchor = words[0];
  if (vocab.get(anchor) > candidates.length * 0.2) return null;
  const pool = candidates.filter((c) => candTokens(c).has(anchor));
  return pool.length ? { anchor, pool, words } : null;
}
function specTokens(s) {
  const w = new Set(); const k = [];
  for (const t of tokenSet(s)) {
    if (/^\d+(\.\d+)?w$/.test(t)) w.add(t);
    else if (/^\d+(\.\d+)?k$/.test(t)) { const v = Number(t.slice(0, -1)); k.push(v >= 1000 ? v / 1000 : v); }
  }
  return { w, k };
}
function specConflict(query, name) {
  const q = specTokens(query);
  if (!q.w.size && !q.k.length) return false;
  const c = specTokens(name);
  if (q.w.size && c.w.size && ![...q.w].some((t) => c.w.has(t))) return true;
  if (q.k.length && c.k.length && !q.k.some((a) => c.k.some((b) => Math.abs(a - b) <= 0.5))) return true;
  return false;
}
const nounCache = new WeakMap();
/** What the product is ("socket", "fan"): from its name and aliases, or from its group when the name does not say. */
function nounsOfItem(c) {
  let n = nounCache.get(c);
  if (!n) {
    const of = (list) => new Set(list.filter(Boolean).flatMap((x) => [...tokenSet(x)]).map(nounOf).filter(Boolean));
    n = of([c.name, ...(c.aliases || [])]);
    if (!n.size) n = of([c.group, c.category]);
    if (c.isFan) n.add('fan');
    nounCache.set(c, n);
  }
  return n;
}
const askedNouns = (text) => [...tokenSet(text)].map(nounOf).filter(Boolean);
const wrongKind = (asked, cand) => { const has = nounsOfItem(cand); return has.size > 0 && asked.some((n) => !has.has(n)); };

/** Every number in a text with what it measures: "16A" is { n: 16, kind: 'a' }, a lone 9 is 'bare'. */
function sizesIn(text) {
  const out = [];
  const t = salesmanSpelling(plainLine(String(text || ''))).toLowerCase().replace(/([a-z]{3,})(\d)/g, '$1 $2');
  for (const m of t.matchAll(/(?<![a-z\d.])(\d+(?:\.\d+)?)(?:\s*(sq\.?\s*mm|[a-z]+))?/g)) {
    const unit = (m[2] || '').replace(/[\s.]/g, '');
    const spec = SPEC_WORDS.has(unit) || /^(m|kw|mtrs?|meters?|metres?|ma|ml)$/.test(unit);
    let n = Number(m[1]); let kind = !spec ? 'bare' : /^m(e?t(er|re)?|tr)s?$/.test(unit) ? 'mtr' : specKind(unit);
    if (kind === 'kw') { kind = 'w'; n *= 1000; }
    if (kind === 'k' && n >= 1000) n /= 1000;
    if (kind === 'sqmm') kind = 'mm';
    out.push({ n, kind, said: tidyWords(spec ? m[0] : m[1]) });
  }
  return out;
}
const tidyWords = (t) => t.replace(/\s+/g, ' ').trim();
const sizeCache = new WeakMap();
function sizesOfItem(c) {
  if (!sizeCache.has(c)) { const code = leadingCode(c.name); sizeCache.set(c, sizesIn([c.name, ...(c.aliases || [])].join(' ; ')).filter((x) => !(x.kind === 'bare' && String(x.n) === code))); }
  return sizeCache.get(c);
}
const near = (a, b, kind) => (kind === 'k' ? Math.abs(a - b) <= 0.5 : a === b);
const hasSize = (cand, q) => sizesOfItem(cand).some((x) => near(x.n, q.n, q.kind) && (q.kind === 'bare' || x.kind === 'bare' || x.kind === q.kind || (q.kind === 'module' && x.kind === 'mtr') || (q.kind === 'mtr' && x.kind === 'module')));

/** What he wrote that this product does not have: { words, sizes }. Nothing left means the product fits all he wrote. */
function notInProduct(text, cand) {
  const have = new Set(candTokens(cand));
  if (cand.isFan) have.add('fan');
  const list = [...have];
  const code = leadingCode(cand.name);
  const nouns = nounsOfItem(cand);
  const words = [...tokenSet(salesmanSpelling(text))].filter((t) => {
    if (/^\d/.test(t) || (t.length < 2 && !/^[b-mo-wyz]$/.test(t)) || HEADING_FILLER.has(t) || SPEC_WORDS.has(t) || UNIT_WORDS.has(t)) return false;
    if (t === 'avatar') return candBrand(cand) !== 'avatar';
    const noun = nounOf(t);
    if (noun && nouns.size) return !nouns.has(noun);
    return wordCredit(t, have, list) < 0.8;
  });
  const sizes = sizesIn(text).filter((q) => !(String(q.n) === code || (q.kind === 'bare' && have.has(String(q.n)))) && !hasSize(cand, q)).map((q) => q.said);
  return { words, sizes, none: !words.length && !sizes.length };
}
const optsByIndex = new WeakMap();
/** What the line reader may ask of the books: is this a code, and does such a product come in this size. */
export function readerOpts(candidates) {
  let o = optsByIndex.get(candidates);
  if (!o) {
    const codes = new Set();
    const units = new Set(); const sizes = new Set();
    const one = (w) => String(w).toLowerCase().replace(/(?<=\p{L}{2})s$/u, '');
    for (const c of candidates) {
      if (/^\p{L}{2,}$/u.test(c.unit || '')) units.add(one(c.unit));
      for (const m of [c.name, ...(c.aliases || [])].join(' ; ').matchAll(/(?<![\p{L}\d.])(\d{1,4}(?:\.\d+)?)\s*(\p{L}{2,})/gu)) if (!nounOf(m[2]) && unitFamily(m[2]) !== 'pcs') sizes.add(`${Number(m[1])} ${one(m[2])}`);
      const lead = leadingCode(c.name); if (lead) codes.add(lead);
      const first = String(c.name || '').trim().split(/\s+/)[0].toLowerCase();
      if (/\d/.test(first) && first.length >= 3 && !/^\d+(\.\d+)?[a-z]{1,4}$/.test(first)) codes.add(first);
      const two = /^([a-z]{1,6})[\s.-]*(\d{2,6})\b(?!\s*(?:w|mm|a|v)\b)/i.exec(String(c.name || '').trim()); if (two) codes.add(`${two[1]}-${two[2]}`.toLowerCase());
    }
    const seen = new Map();
    o = {
      isBookUnit: (t) => units.has(one(t)),
      isBookSize: (n, w) => sizes.has(`${Number(n)} ${one(w)}`),
      isBookCode: (t) => { const k = String(t).toLowerCase(); return codes.has(k) || codes.has(k.replace(/^0+(?=\d{4})/, '')); },
      sizeOf: (nouns, n) => {
        if (!nouns.length) return false;
        const key = `${nouns.join(' ')}|${n}`;
        if (!seen.has(key)) seen.set(key, candidates.some((c) => { const has = nounsOfItem(c); return nouns.every((w) => has.has(w)) && sizesOfItem(c).some((x) => x.n === Number(n)); }));
        return seen.get(key);
      },
    };
    optsByIndex.set(candidates, o);
  }
  return o;
}
function containsAll(query, cand) {
  const have = candTokens(cand);
  for (const t of tokenSet(query)) {
    if (have.has(t)) continue;
    if (t.length < 4 || !/^[a-z]/.test(t)) return false;
    let found = false;
    for (const b of have) if (b.length >= 4 && /^[a-z]/.test(b) && (t.startsWith(b) || b.startsWith(t))) { found = true; break; }
    if (!found) return false;
  }
  return true;
}

function tierOf(method, score, margin, brandConflict) {
  if (brandConflict && (method === 'alias_exact' || method === 'retailer_history')) {
    if (score >= 0.7) return 'Medium';
    if (score >= 0.5) return 'Low';
    return 'None';
  }
  if (method === 'exact' || method === 'alias_exact' || method === 'retailer_history') return 'High';
  if (score >= 0.8 && margin >= 0.25) return 'High';
  if (score >= 0.7) return 'Medium'; 
  if (score >= 0.5) return 'Low';    
  return 'None';
}

const CANDIDATE_CACHE_MS = 60_000;
const candidateCache = new Map();
let candidatesFor = null;
export function invalidateCandidateIndex(firm) {
  if (firm) { candidateCache.delete(firm); candidateCache.delete('__combined__'); }
  else candidateCache.clear();
}

export function buildCandidateIndex(firm) {
  const cacheKey = firm || '__combined__';
  if (candidatesFor !== profileVersion()) { candidateCache.clear(); candidatesFor = profileVersion(); }
  const cached = candidateCache.get(cacheKey);
  if (cached && Date.now() - cached.builtAt < CANDIDATE_CACHE_MS) return cached.items;
  const items = buildCandidateIndexUncached(firm);
  candidateCache.set(cacheKey, { items, builtAt: Date.now() });
  return items;
}

function buildCandidateIndexUncached(firm) {
  const whs = resolveWarehouses(firm);
  const items = [];
  const firms = whs.map((wh) => wh.firm);
  const aliasRows = firms.length
    ? db().prepare(`SELECT item_key, alias FROM product_aliases WHERE firm IN (${firms.map(() => '?').join(',')})`).all(...firms)
    : [];
  const aliasByKey = new Map();
  for (const r of aliasRows) { if (!aliasByKey.has(r.item_key)) aliasByKey.set(r.item_key, []); aliasByKey.get(r.item_key).push(r.alias); }
  for (const wh of whs) {
    for (const s of wh.stockSummary) {
      const meta = wh.itemMeta.get(normName(s.name));
      const key = `${wh.firm.toLowerCase().trim()}::${(s.name || '').toLowerCase().trim()}`;
      const tallyAliases = meta?.aliases ? meta.aliases.split(/[|,]/).map((a) => a.trim()).filter(Boolean) : [];
      const piAliases = (aliasByKey.get(key) || []).flatMap((a) => (hasHindi(a) ? [a, plainLine(a)] : [a]));
      items.push({
        name: s.name, firm: wh.firm, group: s.group, category: s.category, unit: meta?.unit || '',
        closingQty: s.closingQty, aliases: [...tallyAliases, ...piAliases],
        root: meta?.rootStockGroup || '', own: !!meta && isAvatarItem(meta), isFan: /\bfans?\b/i.test(meta?.stockGroupPath || ''),
      });
    }
  }
  return items;
}

let fanAsked = { text: null, yes: false };
function asksForFan(itemText) {
  if (fanAsked.text !== itemText) fanAsked = { text: itemText, yes: tokenSet(itemText).has('fan') };
  return fanAsked.yes;
}

const withoutOwnBrand = (text) => sayOwnBrandAs(text).replace(/\bavatar\b/gi, ' ').replace(/\s+/g, ' ').trim();

function scoreCandidate(itemText, unit, cand, historySet, brandHint, brandCarry = null) {
  const norm = normName(itemText);
  if (brandHint === 'avatar' && candBrand(cand) === 'avatar' && !tokenSet(cand.name).has('avatar')) itemText = withoutOwnBrand(itemText) || itemText;
  if (normName(cand.name) === norm) return { method: 'exact', score: 1 };
  let best = 0;
  let isAliasExact = false;
  if (cand.aliases.some((a) => normName(a) === norm)) { best = 0.98; isAliasExact = true; }
  else {
    for (const a of [cand.name, ...cand.aliases]) { const j = similarity(itemText, a); if (j > best) best = j; }
    if (cand.isFan && asksForFan(itemText)) best = Math.max(best, similarity(itemText, `${cand.name} fan`));
    if (unit && cand.unit && normName(unit).startsWith(normName(cand.unit).slice(0, 2))) best = Math.min(1, best + 0.05);
  }
  if (!isAliasExact && specConflict(itemText, cand.name)) best *= 0.7;
  if (!isAliasExact && best > 0.3 && wrongKind(askedNouns(itemText), cand)) best *= 0.65;
  let brandConflict = false;
  if (brandHint) {
    const cb = candBrand(cand);
    if (cb && cb !== brandHint) { best *= 0.6; brandConflict = true; }
    else if (cb === brandHint) best = Math.min(1, best + 0.06);
  } else if (brandCarry) {
    const cb = candBrand(cand);
    if (cb === brandCarry) best = Math.min(1, best + 0.05);
    else if (cb) best *= 0.95;
  }
  if (isAliasExact) return { method: 'alias_exact', score: best, brandConflict };
  if (historySet && historySet.has(normName(cand.name)) && best >= 0.4) return { method: 'retailer_history', score: Math.min(1, best + 0.15), brandConflict };
  if (best >= 0.75) return { method: 'fuzzy_high', score: best, brandConflict };
  if (best >= 0.55) return { method: 'fuzzy_low', score: best, brandConflict };
  return { method: 'none', score: best, brandConflict };
}

const level = (s) => Math.round(s * 100);
function tieBreak(a, b, brand) {
  const ra = RETIRED_NAME.test(a.item.name) ? 1 : 0, rb = RETIRED_NAME.test(b.item.name) ? 1 : 0;
  if (ra !== rb) return ra - rb;
  if (!brand) {
    const ha = candBrand(a.item) === 'avatar' ? 1 : 0, hb = candBrand(b.item) === 'avatar' ? 1 : 0;
    if (ha !== hb) return hb - ha;
  }
  const sa = Number(a.item.closingQty) > 0 ? 1 : 0, sb = Number(b.item.closingQty) > 0 ? 1 : 0;
  return sb - sa;
}

export function matchItem({ firm, itemText, unit, retailerLedgerName, candidates: candidatesIn, historySet: historySetIn, brandHint: brandHintIn, brandCarry = null, checkText = itemText }) {
  if (!itemText) return { matched: null, confidence: 'None', method: 'empty', candidates: [] };
  const candidates = candidatesIn || buildCandidateIndex(firm);
  const brandHint = brandHintIn !== undefined ? brandHintIn : detectBrand(itemText);
  let historySet = historySetIn;
  if (historySet === undefined && retailerLedgerName) {
    try {
      const detail = getRetailer({ id: encodeRetailerId(firm, retailerLedgerName) });
      historySet = detail.ok ? new Set(detail.products.map((p) => normName(p.name))) : null;
    } catch { historySet = null; }
  }
  const codes = orderCodes(itemText);
  const words = [...tokenSet(itemText)].filter((t) => !codes.includes(t.replace(/^0+(?=\d{4})/, '')));
  const vocab = words.length && codes.length ? catalogueVocab(candidates) : null;
  const strange = vocab && !words.some((t) => vocab.has(t) || PRODUCT_WORDS.has(t)); // words that no product has cannot speak against the code
  const codeHits = codes.length
    ? candidates.filter((c) => {
      if (!codes.includes(leadingCode(c.name))) return false;
      if (!words.length || strange || codes.some((k) => k.length >= 5 && k === leadingCode(c.name))) return true;
      const cand = tokenSet(c.name);
      return words.some((t) => cand.has(t));
    })
    : [];
  const scored = codeHits.length
    ? codeHits.map((c) => {
      const byWords = scoreCandidate(itemText, unit, c, historySet, null).score;
      return { item: c, method: 'code_exact', score: Math.round((0.9 + 0.1 * Math.min(1, byWords)) * 1000) / 1000, wordScore: byWords, brandConflict: false };
    }).sort((a, b) => b.score - a.score)
    : candidates.map((c) => ({ item: c, ...scoreCandidate(itemText, unit, c, historySet, brandHint, brandHint ? null : brandCarry) }))
      .filter((r) => r.score > 0.3)
      .sort((a, b) => level(b.score) - level(a.score) || tieBreak(a, b, brandHint || brandCarry) || b.score - a.score);
  if (!scored.length) return { matched: null, confidence: 'None', method: 'unmatched', candidates: [], margin: 0 };
  if (RETIRED_NAME.test(scored[0].item.name)) {
    const live = scored.findIndex((r) => !RETIRED_NAME.test(r.item.name) && r.score >= scored[0].score - 0.1);
    if (live > 0) scored.unshift(scored.splice(live, 1)[0]);
  }
  let top = scored[0];
  const topRetired = RETIRED_NAME.test(top.item.name);
  const runnerUp = scored.find((r) => normName(r.item.name) !== normName(top.item.name) && (topRetired || !RETIRED_NAME.test(r.item.name)));
  const margin = top.score - (runnerUp ? runnerUp.score : 0);
  let confidence = top.method === 'code_exact'
    ? (!runnerUp || (top.wordScore - runnerUp.wordScore) >= 0.15 ? 'High' : 'Medium')
    : tierOf(top.method, top.score, margin, top.brandConflict);
  if (confidence !== 'High' && top.method !== 'code_exact' && !top.brandConflict && tokenSet(itemText).size >= 3) {
    const full = scored.filter((r) => r.score >= 0.5 && containsAll(itemText, r.item));
    if (full.length && new Set(full.map((r) => normName(r.item.name))).size === 1 && normName(full[0].item.name) === normName(top.item.name)) confidence = 'High';
  }
  // Sure only when all he wrote fits this product, and no other product fits it as well.
  const sameAs = scored.filter((r) => (r.method === 'exact' || r.method === 'alias_exact') && !RETIRED_NAME.test(r.item.name));
  const named = sameAs.length > 0;
  let left = named ? { words: [], sizes: [], none: true } : notInProduct(checkText, top.item);
  let fitting = named ? sameAs.filter((r) => r.method === sameAs[0].method) : top.method === 'code_exact' ? [] : scored.filter((r) => !r.brandConflict && !RETIRED_NAME.test(r.item.name) && notInProduct(checkText, r.item).none);
  const names = new Set(fitting.map((r) => normName(r.item.name)));
  if (names.size > 1 && !named) {
    // The name written out in full is that product, even when longer names contain it.
    const asked = tokenSet(salesmanSpelling(checkText)).size;
    const whole = fitting.filter((r) => [...tokenSet(r.item.name)].filter((t) => t !== leadingCode(r.item.name)).length <= asked);
    if (new Set(whole.map((r) => normName(r.item.name))).size === 1) { fitting = whole; names.clear(); names.add(normName(whole[0].item.name)); }
  }
  let whichOne = names.size > 1 ? names.size : 0;
  if (whichOne) {
    const first = new Set(fitting);
    scored.sort((a, b) => (first.has(b) ? 1 : 0) - (first.has(a) ? 1 : 0));
    if (!topRetired && confidence === 'High') confidence = 'Medium';
  } else if (names.size === 1 && !topRetired && /\p{L}{2}/u.test(checkText)) {
    if (fitting[0] !== top) { scored.splice(scored.indexOf(fitting[0]), 1); scored.unshift(fitting[0]); top = fitting[0]; left = { words: [], sizes: [], none: true }; }
    confidence = 'High';
  } else if (!left.none && confidence === 'High' && (top.method === 'retailer_history' || left.sizes.length || left.words.some(nounOf))) confidence = 'Medium';
  if (topRetired) confidence = 'Low';
  if (confidence === 'Medium' && margin < 0.1 && top.method.startsWith('fuzzy') && namesOnlyAFan(itemText)) confidence = 'Low';
  const matchQuality = confidence;
  let priceMissing = false;
  if (confidence === 'High') {
    let sellingPrice = null;
    try { sellingPrice = Pricing.getPriceForItem({ firm, itemName: top.item.name })?.sellingPrice ?? null; } catch { sellingPrice = null; }
    if (!(sellingPrice > 0)) { confidence = 'Medium'; priceMissing = true; }
  }
  const candidateList = scored.filter((r) => !RETIRED_NAME.test(r.item.name)).slice(0, 5).map((r) => ({ name: r.item.name, group: r.item.group, unit: r.item.unit, closingQty: r.item.closingQty, score: Math.round(r.score * 100) / 100, method: r.method, brand: candBrand(r.item) || null }));
  return {
    matched: confidence === 'High' ? candidateList[0] : null,
    confidence, matchQuality, priceMissing, brandHint: brandHint || null,
    closedMatch: topRetired ? top.item.name : null,
    whichOne, notUsed: whichOne ? [] : [...left.words, ...left.sizes],
    method: top.method, score: Math.round(top.score * 100) / 100, margin: Math.round(margin * 100) / 100,
    candidates: confidence === 'High' ? candidateList : candidateList.slice(0, 5),
  };
}

export function matchItemWithPrefix({ firm, itemText, prefix, unit, retailerLedgerName, candidates, historySet, brandHint: brandHintIn, brandCarry = null, rangeHeading = null }) {
  itemText = salesmanSpelling(itemText);
  if (prefix) prefix = salesmanSpelling(prefix);
  if (rangeHeading && !detectBrand(itemText) && !orderCodes(itemText).length) {
    const heading = salesmanSpelling(`${brandHintIn && !detectBrand(rangeHeading) ? `${brandHintIn} ` : ''}${rangeHeading}`);
    const scope = rangeScope(heading, candidates || buildCandidateIndex(firm));
    if (scope) {
      const hint = detectBrand(heading) || brandHintIn || null;
      const rowText = prefix ? carryOver(prefix, itemText) : itemText;
      const scoped = matchItem({ firm, itemText: `${heading} ${rowText}`.trim(), unit, retailerLedgerName, candidates: scope.pool, historySet, brandHint: hint, brandCarry, checkText: rowText });
      return { ...scoped, usedPrefix: true, combinedText: `${rangeHeading} › ${rowText}`, rangeScoped: scope.anchor };
    }
  }
  const brandHint = detectBrand(itemText) || detectBrand(prefix) || brandHintIn || null;
  const combined = prefix ? carryOver(prefix, itemText) : itemText;
  const scope = prefix ? headingScope(prefix, candidates || buildCandidateIndex(firm)) : null;
  let scoped = null;
  const withPrefix = prefix ? matchItem({ firm, itemText: combined, unit, retailerLedgerName, candidates, historySet, brandHint, brandCarry }) : null;
  if (withPrefix?.method === 'alias_exact' && withPrefix.matchQuality === 'High') return { ...withPrefix, usedPrefix: true, combinedText: combined };
  if (scope) {
    scoped = matchItem({ firm, itemText: `${scope.anchor} ${itemText}`.trim(), unit, retailerLedgerName, candidates: scope.pool, historySet, brandHint, brandCarry, checkText: combined });
    if (scoped.confidence !== 'None' && isShortRow(itemText)) return { ...scoped, usedPrefix: true, combinedText: combined };
  }
  if (prefix && isSizeOnly(itemText)) return { ...withPrefix, usedPrefix: true, combinedText: combined };
  const plain = matchItem({ firm, itemText, unit, retailerLedgerName, candidates, historySet, brandHint, brandCarry });
  if (!prefix) return { ...plain, usedPrefix: false, combinedText: itemText };
  const rank = { High: 3, Medium: 2, Low: 1, None: 0 };
  const beats = (a, b) => rank[a.confidence] > rank[b.confidence] || (rank[a.confidence] === rank[b.confidence] && (a.score || 0) > (b.score || 0));
  let best = { ...plain, usedPrefix: false, combinedText: itemText };
  if (beats(withPrefix, best)) best = { ...withPrefix, usedPrefix: true, combinedText: combined };
  if (scoped && beats(scoped, best)) best = { ...scoped, usedPrefix: true, combinedText: combined };
  return best;
}

export function matchRetailerName(firm, nameGuess) {
  if (!nameGuess) return null;
  const whs = resolveWarehouses(firm);
  let best = null, bestScore = 0;
  for (const wh of whs) {
    if (wh.isPeriodView) continue; 
    for (const l of wh.ledgersArr) {
      const s = similarity(nameGuess, l.name);
      if (s > bestScore) { bestScore = s; best = { name: l.name, firm: wh.firm, score: Math.round(s * 100) / 100 }; }
    }
  }
  if (bestScore < 0.4) return null;
  const confidence = bestScore >= 0.75 ? 'High' : bestScore >= 0.55 ? 'Medium' : 'Low';
  return { ...best, confidence };
}

/** What the office must look at on this line, in words. A line with any of these is never "sure". */
function withChecks(line, m, { sizeOf }) {
  const checks = [...(line.checks || [])];
  if (m.whichOne) checks.push({ kind: 'product', text: `which one? ${m.whichOne} products fit` });
  else if (m.notUsed?.length && m.candidates?.length) checks.push({ kind: 'product', text: `he wrote ${m.notUsed.map((w) => `"${w}"`).join(', ')}, the product does not say it` });
  const product = m.matched || (m.matchQuality === 'High' ? m.candidates?.[0] : null);
  const nameHasQty = product && new RegExp(`(?<![\\d.])${line.qty}(?:\\.0)?(?![\\d.])`).test(product.name);
  if (line.bare && line.qty != null && !/\d/.test(line.itemText || '') && (nameHasQty || sizeOf(askedNouns(line.itemText), line.qty))) checks.push({ kind: 'qty', text: `is ${line.qty} the size or the quantity?` });
  if (line.isReturn && m.confidence !== 'None') Object.assign(m, { matched: null, confidence: 'Low', matchQuality: 'Low', priceMissing: false });
  return { ...m, checks, isReturn: !!line.isReturn };
}

export function parseWhatsAppChat({ firm, text, author }) {
  const candidates = buildCandidateIndex(firm);
  const vocab = catalogueVocab(candidates);
  const isItem = (line) => { const words = [...tokenSet(line)].filter((t) => /^[a-z]{3,}$/.test(t) && !HEADING_FILLER.has(t)); return words.length > 0 && words.filter((t) => vocab.has(t) || PRODUCT_WORDS.has(t)).length >= words.length / 2; };
  const shopOf = (line) => { const s = matchRetailerName(firm, line)?.confidence; return s === 'High' && !isItem(line) ? 'sure' : s === 'High' || s === 'Medium' ? 'maybe' : ''; };
  const opts = readerOpts(candidates);
  const blocks = splitIntoOrderBlocks(text, { shopOf, isItem, ...opts });
  const results = blocks.map((b) => {
    const retailerMatch = matchRetailerName(firm, b.retailerNameGuess);
    let historySet = null;
    if (retailerMatch) {
      try {
        const detail = getRetailer({ id: encodeRetailerId(firm, retailerMatch.name) });
        historySet = detail.ok ? new Set(detail.products.map((p) => normName(p.name))) : null;
      } catch { historySet = null; }
    }
    let lastBrand = null;
    let carriedBrand = null;
    const readItem = (it) => {
      const variant = isContinuationVariant(it.itemText);
      const m = matchItemWithPrefix({ firm, itemText: it.itemText, prefix: it.prefix, unit: it.unit, candidates, historySet, brandHint: variant ? lastBrand : null, brandCarry: carriedBrand });
      const seenBrand = detectBrand(it.itemText) || (it.prefix ? detectBrand(it.prefix) : null);
      if (seenBrand) { lastBrand = seenBrand; carriedBrand = seenBrand; }
      else if (!variant) lastBrand = null;
      const id = db().prepare(`INSERT INTO ai_order_parse_log (firm, retailer_ledger_name, salesman, raw_line, parsed_item_text, parsed_qty, parsed_unit,
        matched_item_name, confidence, method, score, candidates_json, author, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(firm, retailerMatch?.name || b.retailerNameGuess || null, null, it.raw, m.combinedText, it.qty, it.unit,
          m.matched?.name || null, m.confidence, m.method, m.score || null, JSON.stringify(m.candidates), author || null, now()).lastInsertRowid;
      return withChecks(it, { logId: id, raw: it.raw, qty: it.qty, unit: it.unit, focQty: it.focQty || 0, focNote: it.focNote || null, itemText: it.itemText, prefix: it.prefix || null, ...m }, opts);
    };
    const read = b.items.map(readItem);
    const items = [];
    const heads = b.headings || [];
    const unused = heads.filter((h, i) => !b.notes.includes(h.raw) && !headingUsed(h, heads.slice(i + 1).find((n) => n.at > h.at)?.at ?? read.length, read));
    for (let i = 0; i <= read.length; i++) {
      for (const h of unused) if (h.at === i) items.push(readItem({ ...unreadLine(h.text), raw: h.raw, prefix: null }));
      if (read[i]) items.push(read[i]);
    }
    return { retailerNameGuess: b.retailerNameGuess, retailerMatch, orderNumberGuess: b.orderNumberGuess, notes: b.notes, items };
  });
  return { ok: true, blocks: results, notRead: blocks.notRead || [] };
}

export function parseAndMatchOrder({ firm, text, retailerLedgerName, salesman, author, log = true, candidates = buildCandidateIndex(firm) }) {
  const opts = readerOpts(candidates);
  const lines = parseOrderTextWithPrefix(text, opts);
  let historySet = null;
  if (retailerLedgerName) {
    try {
      const detail = getRetailer({ id: encodeRetailerId(firm, retailerLedgerName) });
      historySet = detail.ok ? new Set(detail.products.map((p) => normName(p.name))) : null;
    } catch { historySet = null; }
  }
  let lastBrand = null;
  let section = null;
  let carriedBrand = null;
  const matchLine = (line) => {
    if ((line.brandContext || null) !== section) { section = line.brandContext || null; lastBrand = null; }
    const variant = isContinuationVariant(line.itemText);
    const m = matchItemWithPrefix({ firm, itemText: line.itemText, prefix: line.prefix, unit: line.unit, candidates, historySet, brandHint: (variant ? lastBrand : null) || section, brandCarry: carriedBrand, rangeHeading: line.rangeHeading || null });
    const seenBrand = detectBrand(line.itemText) || (line.prefix ? detectBrand(line.prefix) : null);
    if (seenBrand) { lastBrand = seenBrand; carriedBrand = seenBrand; }
    else if (!variant) lastBrand = null;
    const id = !log ? 0 : db().prepare(`INSERT INTO ai_order_parse_log (firm, retailer_ledger_name, salesman, raw_line, parsed_item_text, parsed_qty, parsed_unit,
      matched_item_name, confidence, method, score, candidates_json, author, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(firm, retailerLedgerName || null, salesman || null, line.raw, m.combinedText, line.qty, line.unit,
        m.matched?.name || null, m.confidence, m.method, m.score || null, JSON.stringify(m.candidates), author || null, now()).lastInsertRowid;
    return withChecks(line, { logId: id, raw: line.raw, qty: line.qty, unit: line.unit, focQty: line.focQty || 0, focNote: line.focNote || null, itemText: line.itemText, prefix: line.prefix || null, rangeHeading: line.rangeHeading || null, ...m }, opts);
  };
  const read = lines.map(matchLine);
  const headings = lines.headings || [];
  const unused = headings.filter((h, i) => !headingUsed(h, headings.slice(i + 1).find((n) => n.at > h.at)?.at ?? read.length, read));
  const results = [];
  for (let i = 0; i <= read.length; i++) {
    for (const h of unused) if (h.at === i) results.push(matchLine({ ...unreadLine(h.text), raw: h.raw, prefix: null, brandContext: null, rangeHeading: null }));
    if (read[i]) results.push(read[i]);
  }
  return { ok: true, lines: results, notes: lines.notes || [], typed: lines.typed || 0 };
}

function resolveItemFirm(requestFirm, itemName) {
  const target = normName(itemName);
  for (const wh of resolveWarehouses(requestFirm)) {
    if (wh.stockSummary.some((s) => normName(s.name) === target)) return wh.firm;
  }
  return requestFirm;
}

export function logCorrection(logId, { chosenItemName, author, remember = true } = {}) {
  const row = db().prepare('SELECT * FROM ai_order_parse_log WHERE id = ?').get(logId);
  if (!row) return { ok: false, error: 'log entry not found' };
  db().prepare('UPDATE ai_order_parse_log SET corrected_to = ?, corrected_at = ? WHERE id = ?').run(chosenItemName, now(), logId);

  const aliasText = (row.parsed_item_text || '').trim();
  let learned = false;
  if (remember !== false && aliasText && chosenItemName && !RETIRED_NAME.test(chosenItemName) && normName(aliasText) !== normName(chosenItemName)) {
    try {
      const realFirm = resolveItemFirm(row.firm || '__combined__', chosenItemName);
      const itemKey = `${realFirm.toLowerCase().trim()}::${chosenItemName.toLowerCase().trim()}`;
      db().prepare('INSERT OR IGNORE INTO product_aliases (item_key, firm, alias) VALUES (?,?,?)').run(itemKey, realFirm, aliasText);
      invalidateCandidateIndex(realFirm);
      learned = true;
    } catch {  }
  }
  return { ok: true, learned };
}

export function lineMatchText(said) {
  const text = String(said || '').trim();
  const cut = text.indexOf(' › ');
  const heading = cut >= 0 ? text.slice(0, cut).trim() : '';
  const row = cut >= 0 ? text.slice(cut + 3).trim() : text;
  const item = (parseOrderLine(row)[0]?.itemText || '').trim();
  if (!item) return null;
  return heading ? `${heading} ${item}` : item;
}

export function rememberOrderLine({ firm, said, itemName }) {
  const aliasText = lineMatchText(said);
  if (!aliasText || !itemName || RETIRED_NAME.test(itemName) || normName(aliasText) === normName(itemName)) return { ok: true, learned: false };
  try {
    ensureTrainingSchema();
    const realFirm = resolveItemFirm(firm || '__combined__', itemName);
    const itemKey = `${realFirm.toLowerCase().trim()}::${String(itemName).toLowerCase().trim()}`;
    db().prepare('INSERT OR IGNORE INTO product_aliases (item_key, firm, alias) VALUES (?,?,?)').run(itemKey, realFirm, aliasText);
    invalidateCandidateIndex(realFirm);
    return { ok: true, learned: true, aliasText };
  } catch (e) {
    return { ok: false, learned: false, error: String(e?.message || e) };
  }
}

export function getReports({ firm } = {}) {
  let rows = db().prepare('SELECT * FROM ai_order_parse_log ORDER BY created_at DESC').all();
  if (firm && firm !== '__combined__') rows = rows.filter((r) => r.firm === firm);
  const matched = rows.filter((r) => r.matched_item_name);
  const lowConfidence = rows.filter((r) => r.confidence === 'Low' || r.confidence === 'None');
  const corrected = rows.filter((r) => r.corrected_to);
  const correctionPatterns = new Map();
  for (const r of corrected) {
    const k = `${normName(r.parsed_item_text)}=>${r.corrected_to}`;
    correctionPatterns.set(k, (correctionPatterns.get(k) || 0) + 1);
  }
  const aliasImprovement = [...correctionPatterns.entries()].filter(([, n]) => n >= 2)
    .map(([k, count]) => { const [typed, real] = k.split('=>'); return { typedAs: typed, shouldMatchTo: real, occurrences: count }; })
    .sort((a, b) => b.occurrences - a.occurrences);
  const failedSearch = rows.filter((r) => r.confidence === 'None');
  const searchCounts = new Map();
  for (const r of rows) { const k = normName(r.parsed_item_text); searchCounts.set(k, (searchCounts.get(k) || 0) + 1); }
  const mostSearched = [...searchCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([text, count]) => ({ text, count }));
  return {
    cards: { totalParsed: rows.length, matched: matched.length, lowConfidence: lowConfidence.length, corrections: corrected.length, failedSearch: failedSearch.length },
    aiMatchedOrderReport: matched.slice(0, 300),
    lowConfidenceItemReport: lowConfidence.slice(0, 300),
    manualCorrectionReport: corrected.slice(0, 300),
    aliasImprovementReport: aliasImprovement,
    failedProductSearchReport: failedSearch.slice(0, 300),
    mostSearchedProductReport: mostSearched,
  };
}

function ensureTrainingSchema() {
  db().exec(`
    CREATE TABLE IF NOT EXISTS product_aliases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_key TEXT NOT NULL,
      firm TEXT NOT NULL,
      alias TEXT NOT NULL,
      UNIQUE(item_key, firm, alias)
    );
    CREATE TABLE IF NOT EXISTS ai_training_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      scope TEXT NOT NULL,
      instruction TEXT NOT NULL,
      created_by TEXT,
      created_at TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1
    );
    CREATE INDEX IF NOT EXISTS idx_ai_training_notes ON ai_training_notes(firm, scope, active, created_at);
    -- A point lookup of one shorthand went from 4.4ms to 0.003ms at 100,000
    -- aliases once this existed. The UNIQUE(item_key, firm, alias) constraint
    -- indexes the triple in that order, which cannot answer 'what does ind
    -- mean' without reading every row.
    CREATE INDEX IF NOT EXISTS idx_product_aliases_alias ON product_aliases(alias COLLATE NOCASE);
    CREATE INDEX IF NOT EXISTS idx_product_aliases_firm ON product_aliases(firm);
  `);
  if (!aliasAuthorColumns) {
    const have = new Set(db().prepare('PRAGMA table_info(product_aliases)').all().map((c) => c.name));
    if (!have.has('created_by')) db().exec('ALTER TABLE product_aliases ADD COLUMN created_by TEXT');
    if (!have.has('created_at')) db().exec('ALTER TABLE product_aliases ADD COLUMN created_at TEXT');
    aliasAuthorColumns = true;
  }
}
let aliasAuthorColumns = false;

export function getManualTrainingContext({ firm, scope = 'order_parsing' } = {}) {
  ensureTrainingSchema();
  const rows = db().prepare(`SELECT instruction FROM ai_training_notes
    WHERE active=1 AND scope=? AND (firm=? OR firm='__combined__')
    ORDER BY created_at DESC LIMIT 12`).all(scope, firm || '__combined__');
  return rows.map((r) => String(r.instruction || '').trim()).filter(Boolean).join('\n').slice(0, 1600);
}

export function listManualTraining({ firm, query = '' } = {}) {
  ensureTrainingSchema();
  const scopedFirm = firm && firm !== '__combined__' ? firm : '';
  const q = `%${String(query || '').trim()}%`;
  const aliases = db().prepare(`SELECT id, firm, alias, item_key FROM product_aliases
    WHERE (?='' OR firm=?) AND (alias LIKE ? OR item_key LIKE ?)
    ORDER BY alias COLLATE NOCASE LIMIT 250`).all(scopedFirm, scopedFirm, q, q)
    .map((r) => ({ ...r, itemName: String(r.item_key).split('::').slice(1).join('::') }));
  const notes = db().prepare(`SELECT id, firm, scope, instruction, created_by, created_at, active FROM ai_training_notes
    WHERE (?='' OR firm=?) ORDER BY created_at DESC LIMIT 100`).all(scopedFirm, scopedFirm);
  return { ok: true, aliases, notes };
}

export function listTrainingProductCandidates({ firm, query = '' } = {}) {
  if (!firm || firm === '__combined__') return { ok: true, rows: [] };
  const needle = normName(query);
  const wh = resolveWarehouses(firm).find((row) => row.firm === firm);
  const rows = (wh?.stockSummary || []).filter((stock) => !needle || normName(stock.name).includes(needle)).slice(0, 120)
    .map((stock) => ({ name: stock.name, code: stock.code || stock.itemCode || '', group: stock.group || stock.stockGroup || '' }));
  return { ok: true, rows };
}
export function addManualAlias({ firm, alias, itemName, author, orderLine = false } = {}) {
  ensureTrainingSchema();
  const cleanAlias = (orderLine ? lineMatchText(alias) : String(alias || '')).trim();
  const cleanItem = String(itemName || '').trim();
  if (!firm || firm === '__combined__') return { ok: false, error: 'Choose one firm before teaching a product alias.' };
  if (cleanAlias.length < 2 || cleanAlias.length > 160) return { ok: false, error: 'Alias must be between 2 and 160 characters.' };
  const whs = resolveWarehouses(firm);
  const wh = whs.find((w) => w.firm === firm || w.name === firm) || (whs.length === 1 ? whs[0] : null);
  const item = wh?.stockSummary?.find((stock) => normName(stock.name) === normName(cleanItem));
  if (!item) return { ok: false, error: 'Choose the exact product name from this firm’s synced Tally catalogue.' };
  const ownFirm = wh.firm || firm;
  const key = `${ownFirm.toLowerCase().trim()}::${item.name.toLowerCase().trim()}`;
  db().prepare('INSERT OR IGNORE INTO product_aliases (item_key, firm, alias, created_by, created_at) VALUES (?,?,?,?,?)').run(key, ownFirm, cleanAlias, author || null, new Date().toISOString());
  invalidateCandidateIndex(ownFirm);
  if (ownFirm !== firm) invalidateCandidateIndex(firm);
  const row = db().prepare('SELECT id FROM product_aliases WHERE item_key=? AND firm=? AND alias=?').get(key, ownFirm, cleanAlias);
  return { ok: true, id: row?.id ?? null, alias: cleanAlias, itemName: item.name, author: author || null };
}

export function addManualTrainingNote({ firm, scope = 'order_parsing', instruction, author } = {}) {
  ensureTrainingSchema();
  const value = String(instruction || '').trim();
  if (!firm) return { ok: false, error: 'Choose a firm before saving a training rule.' };
  if (!value || value.length > 800) return { ok: false, error: 'Training guidance must be between 1 and 800 characters.' };
  if (scope !== 'order_parsing') return { ok: false, error: 'Unsupported training scope.' };
  const result = db().prepare('INSERT INTO ai_training_notes (firm, scope, instruction, created_by, created_at, active) VALUES (?,?,?,?,?,1)')
    .run(firm, scope, value, author || null, now());
  return { ok: true, id: Number(result.lastInsertRowid) };
}

export function deleteManualTraining({ type, id } = {}) {
  ensureTrainingSchema();
  const table = type === 'alias' ? 'product_aliases' : type === 'note' ? 'ai_training_notes' : null;
  if (!table || !Number(id)) return { ok: false, error: 'Unknown training item.' };
  db().prepare(`DELETE FROM ${table} WHERE id=?`).run(Number(id));
  invalidateCandidateIndex();
  return { ok: true };
}

export function reviewOrderLine(said, productName) {
  const reasons = [];
  if (!said || !productName) return reasons;
  const wrote = detectBrand(said);
  const shown = (b) => (b === 'avatar' ? ownBrandName() : b);
  const got = detectBrand(productName);
  if (wrote && got && wrote !== got) reasons.push(`he wrote ${shown(wrote)}, the product is ${shown(got)}`);
  if (wrote && !got && wrote !== 'avatar' && !new RegExp(`\\b${wrote}\\b`, 'i').test(productName)) reasons.push(`he wrote ${wrote}, the product does not say ${wrote}`);
  const norm = (s) => salesmanSpelling(String(s).toLowerCase()).replace(/\s+(w|watt|watts|a|ltr|ltrs|l|litre|mm|m|mtr|k|kg)\b/g, '$1').replace(/watts?\b/g, 'w').replace(/ltrs?\b|litres?\b/g, 'l');
  const specs = (s) => new Set((norm(s).match(/\b\d+(?:\.\d+)?(?:w|a|l|mm|mtr|kg|k)\b/g) || []));
  const inName = specs(productName);
  const missing = [...specs(said)].filter((t) => !inName.has(t) && inName.size);
  if (missing.length) reasons.push(`he wrote ${missing.join(', ')}; the product says ${[...inName].join(', ')}`);
  return reasons;
}
