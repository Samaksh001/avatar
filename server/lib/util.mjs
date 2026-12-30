import { hasOwnBrand, isOwnBrandGroup, mentionsOwnBrand, voucherClassFor } from './companyProfileCore.mjs';
import { periodBefore } from './periodBefore.mjs';
import { latin } from './hindiLatin.mjs';

const NUM_RE = /-?\d[\d,]*\.?\d*/;

export function num(v) {
  if (v === null || v === undefined) return 0;
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const s = String(v);
  const m = s.match(NUM_RE);
  if (!m) return 0;
  const n = parseFloat(m[0].replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
}

export function qty(v) {
  return num(v);
}

export function unitOf(v) {
  if (!v) return '';
  const s = String(v).replace(NUM_RE, '').replace(/[/.]/g, ' ').trim();
  return s.split(/\s+/)[0] || '';
}

export function ymd(v) {
  if (!v) return '';
  const s = String(v).trim();
  return /^\d{8}$/.test(s) ? s : s.replace(/[^0-9]/g, '').slice(0, 8);
}

export function todayIndiaYmd() {
  return indiaDay(new Date().getTime()).replace(/-/g, '');
}

const INDIA_MS = 5.5 * 3600e3;
const FROM_1946 = Date.UTC(1946, 0, 1);
const TO_9999 = Date.UTC(9999, 11, 30);
let oldDates = null;
function indiaDay(ms) {
  if (ms >= FROM_1946 && ms <= TO_9999) return new Date(ms + INDIA_MS).toISOString().slice(0, 10);
  oldDates ||= new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });
  return oldDates.format(ms);
}

export function indiaIsoDate(at = new Date()) {
  if (at === null || at === undefined || at === '') return '';
  const d = at instanceof Date ? at : new Date(at);
  if (Number.isNaN(d.getTime())) return '';
  return indiaDay(d.getTime());
}

export function indiaYmdOf(at = new Date()) {
  return indiaIsoDate(at).replace(/-/g, '');
}

export function toISO(ymdStr) {
  const s = ymd(ymdStr);
  if (s.length !== 8) return null;
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
}

const RULES = [
  { cls: 'SALES_ORDER', kw: [/sales order/, /^so\b/, /sale order/] },
  { cls: 'PURCHASE_ORDER', kw: [/purchase order/, /^po\b/] },
  { cls: 'RECEIPT_NOTE', kw: [/receipt note/, /goods received/, /\bgrn\b/] },
  { cls: 'CREDIT_NOTE', kw: [/credit note/, /sales?\s+return/] },
  { cls: 'DEBIT_NOTE', kw: [/debit note/, /purchase\s+return/] },
  { cls: 'SALES', kw: [/sales/, /\bsale\b/] },
  { cls: 'PURCHASE', kw: [/purchase/, /\bpur\b/, /\bpur\//] },
  { cls: 'RECEIPT', kw: [/receipt/] },
  { cls: 'PAYMENT', kw: [/payment/] },
  { cls: 'CONTRA', kw: [/contra/] },
  { cls: 'CREDIT_NOTE', kw: [/credit note/, /replacement/, /\bdis\b/, /discount/, /\bcn\b/, /cn\//] },
  { cls: 'DEBIT_NOTE', kw: [/debit note/, /\bdn\b/] },
  { cls: 'DELIVERY_NOTE', kw: [/delivery/] },
  { cls: 'JOURNAL', kw: [/journal/, /bounse/, /bounce/, /bonse/, /charges/] },
];

// Tally's own voucher types. A type made under one of these is that kind of voucher, whatever its name says.
const TALLY_TYPES = {
  sales: 'SALES', purchase: 'PURCHASE', receipt: 'RECEIPT', payment: 'PAYMENT', contra: 'CONTRA', journal: 'JOURNAL', 'reversing journal': 'JOURNAL',
  'credit note': 'CREDIT_NOTE', 'debit note': 'DEBIT_NOTE', 'delivery note': 'DELIVERY_NOTE', 'receipt note': 'RECEIPT_NOTE',
  'sales order': 'SALES_ORDER', 'purchase order': 'PURCHASE_ORDER',
  // These move goods only. They carry no sale or return, unless the company says so in Company settings.
  'stock journal': 'OTHER', 'manufacturing journal': 'OTHER', 'physical stock': 'OTHER',
};
export const tallyTypeClass = (name) => { const k = normName(name); return Object.hasOwn(TALLY_TYPES, k) ? TALLY_TYPES[k] : ''; };

/** What kind of voucher this is: the owner's own choice first, then Tally's parent type, and the name only when the parent says nothing. */
export const classifyType = (typeName, parentName) => voucherClassFor(typeName) || guessType(typeName, parentName);
/** What the app thinks a voucher is, without the owner's own choice. */
export function guessType(typeName, parentName) {
  const known = tallyTypeClass(parentName) || tallyTypeClass(typeName);
  if (known) return known;
  const probe = `${typeName || ''} ${parentName || ''}`.toLowerCase();
  for (const r of RULES) {
    if (r.kw.some((re) => re.test(probe))) return r.cls;
  }
  return 'OTHER';
}

export function magnitude(cls, signedAmount) {
  const a = num(signedAmount);
  switch (cls) {
    case 'SALES':
    case 'SALES_ORDER':
    case 'CREDIT_NOTE':
      return Math.abs(a);
    default:
      return Math.abs(a);
  }
}

export const NON_ACCOUNTING_CLASSES = new Set([
  'SALES_ORDER', 'PURCHASE_ORDER', 'DELIVERY_NOTE', 'RECEIPT_NOTE',
]);

export function postsToLedger({ cls, isOptional, isCancelled } = {}) {
  if (NON_ACCOUNTING_CLASSES.has(cls)) return false;
  if (isOptional) return false;
  if (isCancelled) return false;
  return true;
}

export const CLASS_LABELS = {
  SALES: 'Sales',
  PURCHASE: 'Purchase',
  RECEIPT: 'Receipt',
  PAYMENT: 'Payment',
  CONTRA: 'Contra',
  JOURNAL: 'Journal',
  CREDIT_NOTE: 'Credit Note',
  DEBIT_NOTE: 'Debit Note',
  DELIVERY_NOTE: 'Delivery Note',
  RECEIPT_NOTE: 'Receipt Note',
  SALES_ORDER: 'Sales Order',
  PURCHASE_ORDER: 'Purchase Order',
  OTHER: 'Other',
};

export function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function normName(s) {
  return (s || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

export function sameGroupName(a, b) {
  return normName(a) === normName(b);
}
export function isAvatarRootGroup(name) {
  return isOwnBrandGroup(name);
}
export function isAvatarItem(it) {
  return isAvatarRootGroup(it?.rootStockGroup) || isAvatarRootGroup(it?.directStockGroup) || mentionsOwnBrand(it?.name);
}

/** Sent in a brand filter to mean "our own brand", whatever the company calls it. A company with no own brand gets all its goods. */
export const OWN_BRAND = '__own__';
export const isOwnGoods = (it) => !hasOwnBrand() || isAvatarItem(it);

/** How many of the items in the books count as our own brand, so a brand that matches nothing can be pointed out. */
export function ownBrandItems(whs) {
  const all = new Map();
  for (const wh of whs || []) for (const it of wh.items || []) if (it?.name) all.set(normName(it.name), all.get(normName(it.name)) || isOwnGoods(it));
  return { items: all.size, own: [...all.values()].filter(Boolean).length };
}

export function cleanItemName(s) {
  return (s || '')
    .replace(/&#\d+;/g, '')
    .replace(/[\t\r\n\x00-\x1F\x7F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function withinEditDistance(a, b, maxDist) {
  if (Math.abs(a.length - b.length) > maxDist) return false;
  const m = a.length, n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > maxDist) return false; 
    prev = cur;
  }
  return prev[n] <= maxDist;
}

export function searchRank(query, candidate) {
  const q = normName(query); const c = normName(candidate);
  if (!q) return 5;
  if (c === q) return 0;
  if (c.startsWith(q)) return 1;
  const words = searchWords(c);
  const qq = searchWords(q).join('');
  if (!qq) return 5;
  if (words.includes(qq)) return 2;
  if (words.some((w) => w.startsWith(qq))) return 3;
  if (c.includes(q) || words.join('').includes(qq)) return 4;
  return 5;
}

/** The letters and digits of a search, in any script. Hindi is read as its English spelling, so both kinds of typing find the same name. */
export function searchWords(text) {
  return latin(normName(text)).split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
}
const HINDI = /[\u0900-\u097F]/;
/** A word by its sound, for Hindi against English spelling: गैलेक्सी and Galaxy are both "glks". */
function soundOf(word) {
  return word.replace(/x/g, 'ks').replace(/sion/g, 'jn').replace(/c(?=[eiy])/g, 's').replace(/ph/g, 'f').replace(/ch/g, '\u0107').replace(/[cq]/g, 'k').replace(/w/g, 'v').replace(/z/g, 'j')
    .replace(/[aeiouyh]/g, '').replace(/(.)\1+/g, '$1');
}

export function fuzzyIncludes(query, candidate) {
  const q = normName(query);
  if (!q) return true;
  const c = normName(candidate);
  if (c === q) return true;
  const qTokens = searchWords(q);
  if (!qTokens.length) return false; // only signs were typed: that is no name, so nothing matches
  if (c.includes(q)) return true;
  const cTokens = searchWords(c);
  if (!cTokens.length) return false;
  const bySound = HINDI.test(q) || HINDI.test(c);
  return qTokens.every((qt) => cTokens.some((ct) => {
    if (ct.length >= 3 && qt.includes(ct)) return true;
    if (qt.length >= 3 && ct.includes(qt)) return true;
    if (bySound && ct === qt) return true;
    if (bySound) { const s = soundOf(qt), t = soundOf(ct); if ((s.length >= 3 && t.startsWith(s)) || (s.length === 2 && t === s)) return true; }
    if (qt.length < 4) return false;
    const tolerance = qt.length <= 5 ? 1 : 2;
    return withinEditDistance(qt, ct, tolerance);
  }));
}

export function pathContainsGroup(path, groupName) {
  if (!path || !groupName) return false;
  const target = normName(groupName);
  return path.split(' / ').some((seg) => normName(seg) === target);
}
export function pathContainsAnyGroup(path, groupNames) {
  return (groupNames || []).some((g) => pathContainsGroup(path, g));
}

export function todayYMD() {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}`;
}
export function subtractDaysYMD(ymdStr, days) {
  const y = +ymdStr.slice(0,4), m = +ymdStr.slice(4,6)-1, d = +ymdStr.slice(6,8);
  const date = new Date(y, m, d);
  date.setDate(date.getDate() - days);
  return `${date.getFullYear()}${String(date.getMonth()+1).padStart(2,'0')}${String(date.getDate()).padStart(2,'0')}`;
}
export function daysSinceYMD(ymdStr) {
  if (!ymdStr || ymdStr.length < 8) return 9999;
  const y = +ymdStr.slice(0,4), m = +ymdStr.slice(4,6)-1, d = +ymdStr.slice(6,8);
  return Math.floor((Date.now() - new Date(y,m,d).getTime()) / 86400000);
}
/** The period to compare with: one rule for the desktop, the phone and the AI answers. */
export const previousPeriod = (range, today = indiaYmdOf()) => periodBefore(range, today);
