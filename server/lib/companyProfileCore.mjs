// Everything one company can change about Avatar, in one place. No file or database access here,
// so the server, the screens and the tests all read the same rules.

export const DEFAULT_PROFILE = Object.freeze({
  app: { name: 'Avatar', tagline: 'BUSINESS', accent: '', logo: '' },
  company: { legalName: '', address: '', phone: '', whatsapp: '', email: '', website: '', state: '', trade: '' },
  // Own brand: 'match' = items whose stock group or name matches, 'all' = every item, 'none' = no own brand.
  brand: { mode: 'none', name: '', words: [], groups: [], otherWords: [], shopsSeeOnlyOwn: false },
  firms: {},           // { [firm key]: { short, order, hidden } }
  voucherClasses: {},  // { [Tally voucher type, lower case]: class }
  tallyOrder: { voucherType: 'Sales Order', salesLedger: '', godown: '', narration: '' },
  money: { creditDays: 0, inactiveDays: 90, minBillValue: 0 },
  service: { visitEveryDays: 60, safetyDays: 15, slaHours: 72, lateDays: 7, feeTown: 250, feeOutside: 350 },
  field: { mapLat: null, mapLng: null, mapZoom: null, visitRadiusMetres: 300, townShorts: {} }, // townShorts: { KTA: 'Kota' }, short town names used on fare sheets
  modulesOff: [],      // menu paths switched off for everybody
  words: {},           // { retailer: 'Dealer', ... } used in menus and page titles
  roleNames: {},       // { Salesman: 'Field rep', ... } shown names only
});

const SHORT_MAX = 20;
export const WORD_KEYS = ['Retailer', 'Salesman', 'Godown', 'Electrician', 'Service Centre', 'Beat'];
export const ROLE_KEYS = ['Admin', 'Salesman', 'Senior Salesman', 'Accountant', 'Dispatcher'];
export const VOUCHER_CLASSES = ['SALES', 'PURCHASE', 'RECEIPT', 'PAYMENT', 'CONTRA', 'JOURNAL', 'CREDIT_NOTE', 'DEBIT_NOTE', 'DELIVERY_NOTE', 'RECEIPT_NOTE', 'SALES_ORDER', 'PURCHASE_ORDER', 'OTHER'];
// Pages nobody may switch off, or the owner could not get back in to switch them on.
export const ALWAYS_ON = ['/', '/company-settings', '/settings', '/team', '/setup', '/system', '/health'];

const text = (v, max = 120) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const lower = (v) => text(v).toLowerCase();
const list = (v, max = 40) => [...new Set((Array.isArray(v) ? v : String(v ?? '').split(/[,\n]/)).map(lower).filter(Boolean))].slice(0, max);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const safeKey = (k) => !['__proto__', 'constructor', 'prototype'].includes(k);

function number(v, { min, max, whole = true, name, canClear }, errors, fallback) {
  if (v === undefined) return fallback;
  if (canClear && (v === null || v === '')) return null;
  if (v === null || v === '') return fallback;
  const n = Number(v);
  if (typeof v === 'boolean' || !Number.isFinite(n) || n < min || n > max || (whole && !Number.isInteger(n))) {
    errors.push(`${name} must be ${whole ? 'a whole number' : 'a number'} from ${min} to ${max}.`);
    return fallback;
  }
  return n;
}

/** The first letters of the file say what it is; the name of the kind can be anything. */
function isPicture(dataUrl) {
  const [, kind, data] = /^data:image\/(\w+);base64,(.*)$/.exec(dataUrl) || [];
  return { png: /^iVBORw0KGgo/, jpeg: /^\/9j\//, webp: /^UklGR.{6}XRUJQ/ }[kind]?.test(data) === true;
}

/** Checks a full or partial profile and fills the rest from `base`. Never throws. */
export function cleanProfile(input, base = DEFAULT_PROFILE) {
  const errors = [];
  const i = isObj(input) ? input : {};
  const part = (k) => (isObj(i[k]) ? i[k] : {});
  // A name is text. An object or a list would be saved as "[object Object]".
  const plain = (v, what) => { if (v != null && !['string', 'number'].includes(typeof v)) { errors.push(`${what} must be text.`); return ''; } return v; };
  const words = (k, fields, max) => Object.fromEntries(fields.map((f) => [f, f in part(k) ? text(plain(part(k)[f], `"${f}"`), max) : base[k][f]]));
  const out = {};

  out.app = { ...words('app', ['name', 'tagline'], 40), accent: base.app.accent, logo: base.app.logo };
  if ('name' in part('app') && !out.app.name) errors.push('The app needs a name.');
  if ('accent' in part('app')) {
    const c = lower(part('app').accent);
    if (c && !/^#[0-9a-f]{6}$/.test(c)) errors.push('The colour must look like #7a4788.'); else out.app.accent = c;
  }
  if ('logo' in part('app')) {
    const l = String(part('app').logo || '');
    if (l && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(l)) errors.push('The logo must be a PNG, JPG or WebP picture.');
    else if (l && !isPicture(l)) errors.push('This file is not a picture. The logo must be a PNG, JPG or WebP picture.');
    else if (l.length > 400_000) errors.push('The logo is too big. Use a picture under 300 KB.');
    else out.app.logo = l;
  }

  out.company = { ...words('company', ['legalName', 'state', 'trade', 'phone', 'whatsapp', 'email'], 120), ...words('company', ['address', 'website'], 300) };
  for (const f of ['phone', 'whatsapp']) if (out.company[f] && !/^\+?[\d\s()-]{8,20}$/.test(out.company[f])) errors.push(`The ${f} number looks wrong.`);
  if (out.company.email && !/^[^\s@<>"'(),:;\\[\]]+@[\p{L}\p{M}\p{N}-]+(\.[\p{L}\p{M}\p{N}-]+)+$/u.test(out.company.email)) errors.push('The email looks wrong.');
  if (out.company.website && !/^https?:\/\/[^\s"'<>]+$/i.test(out.company.website)) errors.push('The website must start with https://.');

  const b = part('brand');
  out.brand = {
    mode: 'mode' in b ? b.mode : base.brand.mode,
    name: 'name' in b ? text(plain(b.name, 'The brand name'), 40) : base.brand.name,
    words: 'words' in b ? list(b.words) : base.brand.words,
    groups: 'groups' in b ? list(b.groups) : base.brand.groups,
    otherWords: 'otherWords' in b ? list(b.otherWords) : base.brand.otherWords,
    shopsSeeOnlyOwn: 'shopsSeeOnlyOwn' in b ? b.shopsSeeOnlyOwn === true : base.brand.shopsSeeOnlyOwn,
  };
  if (!['match', 'all', 'none'].includes(out.brand.mode)) errors.push('Own brand must be match, all or none.');
  if (out.brand.mode === 'match' && !out.brand.words.length && !out.brand.groups.length) errors.push('Give at least one word or stock group for your own brand, or choose "every item" or "no own brand".');

  out.firms = {};
  const firms = 'firms' in i ? part('firms') : base.firms;
  for (const [k, f] of Object.entries(firms)) {
    if (!isObj(f) || !safeKey(k)) continue;
    out.firms[text(k)] = { short: text(plain(f.short, `Short name of ${k}`), SHORT_MAX), order: number(f.order, { min: 0, max: 999, name: `Order of ${k}` }, errors, 0), hidden: f.hidden === true };
  }
  const shorts = Object.values(out.firms).map((f) => f.short.toLowerCase()).filter(Boolean);
  if (new Set(shorts).size !== shorts.length) errors.push('Two companies have the same short name.');

  out.voucherClasses = {};
  for (const [k, c] of Object.entries('voucherClasses' in i ? part('voucherClasses') : base.voucherClasses)) {
    if (!safeKey(k) || !lower(k)) continue;
    if (!VOUCHER_CLASSES.includes(c)) errors.push(`"${c}" is not a kind of voucher.`); else out.voucherClasses[lower(k)] = c;
  }

  out.tallyOrder = words('tallyOrder', ['voucherType', 'salesLedger', 'godown', 'narration'], 120);
  if (!out.tallyOrder.voucherType) errors.push('The Tally order voucher type cannot be empty.');

  const nums = (k, spec) => { out[k] = Object.fromEntries(Object.entries(spec).map(([f, s]) => [f, number(part(k)[f], s, errors, base[k][f])])); };
  nums('money', { creditDays: { min: 0, max: 365, name: 'Credit days' }, inactiveDays: { min: 7, max: 730, name: 'Inactive after' }, minBillValue: { min: 0, max: 1e7, name: 'Smallest bill' } });
  nums('service', {
    visitEveryDays: { min: 1, max: 365, name: 'Centre visit gap' }, safetyDays: { min: 0, max: 180, name: 'Spare safety days' }, slaHours: { min: 1, max: 720, name: 'Complaint time limit' },
    lateDays: { min: 1, max: 90, name: 'Late after' }, feeTown: { min: 0, max: 100000, name: 'Visit fee in town' }, feeOutside: { min: 0, max: 100000, name: 'Visit fee outside town' },
  });
  nums('field', { mapLat: { min: -90, max: 90, whole: false, canClear: true, name: 'Map latitude' }, mapLng: { min: -180, max: 180, whole: false, canClear: true, name: 'Map longitude' }, mapZoom: { min: 2, max: 18, canClear: true, name: 'Map zoom' }, visitRadiusMetres: { min: 20, max: 20000, name: 'Visit distance' } });
  if ('townShorts' in part('field') && !isObj(part('field').townShorts)) errors.push('Write each short town name as SHORT = Town.');
  out.field.townShorts = {};
  for (const [k, v] of Object.entries(isObj(part('field').townShorts) ? part('field').townShorts : base.field.townShorts || {}).slice(0, 300)) {
    const short = text(k, 30), town = text(plain(v, `The town of ${text(k, 30)}`), 60);
    if (!safeKey(k) || (!short && !town)) continue;
    if (!short || !town) errors.push('Write each short town name as SHORT = Town.'); else out.field.townShorts[short] = town;
  }

  out.modulesOff = ('modulesOff' in i ? (Array.isArray(i.modulesOff) ? i.modulesOff : []) : base.modulesOff)
    .map((p) => text(p)).filter((p, n, a) => /^\/[a-z0-9/_?=&-]*$/i.test(p) && !ALWAYS_ON.includes(p) && a.indexOf(p) === n).slice(0, 200);
  const named = (k, keys) => Object.fromEntries(keys.map((w) => [w, text(plain((k in i ? part(k) : base[k])[w], `"${w}"`), 30)]).filter(([, v]) => v));
  out.words = named('words', WORD_KEYS);
  out.roleNames = named('roleNames', ROLE_KEYS);
  return errors.length ? { ok: false, error: errors[0], errors } : { ok: true, profile: out };
}

let current = DEFAULT_PROFILE;
let firmNames = [];
let version = 0;
export const profile = () => current;
export const profileVersion = () => version;
export function useProfile(p) { const r = cleanProfile(p); if (r.ok) { current = r.profile; version += 1; } return r; }
export function resetProfile() { current = DEFAULT_PROFILE; firmNames = []; version += 1; }

/* ---- Firms: any number, any names ---- */

const TESTING = /\btesting\b/i;
// The two made-up demo firms keep the short keys their saved rows already use.
const DEMO_KEYS = { 'alpha electricals': 'Alpha', 'beta pipes': 'BETA' };

// Only the two years of a book at the end are cut ("2026-27", "26-27"). A lone number is part of the name: "Depot 11" and "Depot 12" are two companies.
const YEARS = '((?:(?:19|20)\\d|[0-4])\\d)\\s*-\\s*((?:(?:19|20)\\d|[0-5])\\d)';
const BOOK_YEAR = new RegExp(`[\\s-]+${YEARS}$`);
// Also in brackets: "Quasar Traders (2025-26)".
const BRACKET_YEAR = new RegExp(`[\\s-]*\\(\\s*${YEARS}\\s*\\)$`);
// Tally's own name for a split book: "Quasar Traders - (from 1-Apr-25)".
const BRACKET_FROM = /[\s-]*\(\s*from\s+\d[^)]*\)$/i;
const cutYears = (hit, a, b) => ((Number(a.slice(-2)) + 1) % 100 === Number(b.slice(-2)) ? '' : hit); // the second year follows the first
/** A company's name without the year of its books. */
export const withoutBookYear = (name) => String(name || '').replace(/[\s-]+$/, '').replace(BRACKET_FROM, '').replace(BRACKET_YEAR, cutYears).replace(BOOK_YEAR, cutYears).replace(/[\s-]+$/, '');

/** The lasting key of a firm. Same for its test copy and for its books of other years. */
export function firmTag(name) {
  const raw = String(name || '').trim();
  if (!raw || raw === '__combined__') return '';
  if (raw === 'Alpha' || raw === 'BETA') return raw;
  const open = raw.replace(/\btesting\b/ig, ' ').replace(/\s+from\s+(?:\d|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s'-]*\d).*$/i, '');
  const base = withoutBookYear(open).replace(/\s+/g, ' ').trim();
  return DEMO_KEYS[base.toLowerCase()] || base || raw;
}

/** Tell this module which companies exist, so short names can be told apart. */
export function setFirmNames(names) { firmNames = [...new Set((names || []).map((n) => String(n || '').trim()).filter((n) => n && n !== '__combined__'))]; }

/** What people see on buttons and chips. */
export function firmShort(nameOrTag, p = current) {
  const tag = firmTag(nameOrTag);
  if (!tag) return '';
  const set = p.firms[tag]?.short;
  if (set) return set;
  const first = tag === 'BETA' ? 'Beta' : tag.split(' ')[0];
  const clash = firmNames.some((n) => { const t = firmTag(n); return t !== tag && t.split(' ')[0].toLowerCase() === first.toLowerCase(); });
  return clash || first.length < 3 ? tag : first;
}
/** Two companies must never carry the same name on a button, also when one of the names is the automatic one. */
export function sameShortNames(p) {
  const seen = new Set();
  for (const key of new Set(firmNames.map(firmTag).filter(Boolean))) {
    const short = firmShort(key, p).toLowerCase();
    if (seen.has(short)) return true;
    seen.add(short);
    // The full name of another company is not a short name for this one, whatever that company is called on its own button.
    if (firmNames.some((n) => firmTag(n) !== key && text(n, SHORT_MAX).toLowerCase() === text(short, SHORT_MAX))) return true;
  }
  return false;
}

/** One row per business: { key, name, short, hidden, testOnly }. Test copies fold into the real firm. */
export function firmList(names = firmNames) {
  const rows = new Map();
  for (const name of names) {
    const key = firmTag(name);
    if (!key) continue;
    const row = rows.get(key) || { key, name, short: firmShort(key), order: current.firms[key]?.order || 0, hidden: !!current.firms[key]?.hidden, testOnly: true };
    if (!TESTING.test(name)) { if (row.testOnly) row.name = name; row.testOnly = false; }
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}
export const firmKeys = (names) => firmList(names).filter((f) => !f.hidden).map((f) => f.key);
/** The firm key for what a page asked for: '' means all firms. An unknown firm is refused, never read as "all" or as zero. */
export function firmChoice(value) {
  const asked = String(value ?? '').trim();
  if (!asked || ['all', 'both', 'combined', '__combined__'].includes(asked.toLowerCase())) return '';
  const row = firmList().find((f) => f.key === asked) || firmList().find((f) => f.key === firmTag(asked) || f.key.toLowerCase() === asked.toLowerCase());
  if (!row && !firmNames.length) return firmTag(asked); // no books found yet, so nothing to check against
  if (!row) throw Object.assign(new Error(`"${asked.slice(0, 60)}" is not one of your companies.`), { status: 400 });
  return row.key;
}

/* ---- Own brand ---- */

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const cache = {};
function wordTest(kind, words) {
  if (cache[kind]?.version !== version) cache[kind] = { version, re: words.length ? new RegExp(`(?<![a-z0-9\\p{L}\\p{M}])(?:${words.map(esc).join('|')})(?![a-z0-9\\p{L}\\p{M}])`, 'iu') : null };
  return cache[kind].re;
}
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Is this stock group one of our own-brand groups? Until groups are ticked, a group that carries our brand word is ours. */
export function isOwnBrandGroup(group) {
  const b = current.brand;
  if (b.mode === 'all') return !!norm(group);
  return b.mode === 'match' && (b.groups.length ? b.groups.includes(norm(group)) : mentionsOwnBrand(group));
}
/** Does this text (an item, brand or group name) mention our own brand? */
export function mentionsOwnBrand(value) {
  const b = current.brand;
  if (b.mode === 'all') return !!norm(value);
  return b.mode === 'match' && !!wordTest('own', b.words)?.test(String(value || ''));
}
export function mentionsOtherBrand(value) { return !!wordTest('other', current.brand.otherWords)?.test(String(value || '')); }
export const hasOwnBrand = () => current.brand.mode !== 'none';
const COMMON_FIRST = new Set('black white blue green yellow brown silver golden gold grey pink orange light lights lamp switch cable wire fan fans power electric electrical electro super smart royal great grand metro star india indian bharat shree good best home classic premium ultra plus prime new'.split(' '));
/** The same text with our own brand's name written as "avatar", however long the name is: "quasar gold fan" and "quasar fan" -> "avatar fan". */
export function sayOwnBrandAs(text, word = 'avatar') {
  const t = String(text || '');
  if (!t || !hasOwnBrand()) return t;
  if (cache.said?.version !== version) {
    const name = norm(current.brand.name);
    const names = name ? [name, name.replace(/ /g, '')] : [];
    const first = name.split(' ')[0];
    if (name.includes(' ') && first.length >= 4 && !COMMON_FIRST.has(first)) names.push(first);
    cache.said = { version, re: names.length && name !== 'avatar' ? new RegExp('(?<![\\p{L}\\p{M}\\p{N}])(?:' + names.map((n) => esc(n).replace(/ /g, '\\s+')).join('|') + ')(?![\\p{L}\\p{M}\\p{N}])', 'giu') : null };
  }
  return cache.said.re ? t.replace(cache.said.re, word) : t;
}
export const ownBrandName = () => current.brand.name || current.app.name;

/* ---- Vouchers ---- */
export const voucherClassFor = (typeName) => current.voucherClasses[lower(typeName)] || '';

/** What a page may show before anybody signs in. */
export const publicProfile = (p = current) => ({ app: p.app, company: { ...p.company }, brand: { mode: p.brand.mode, name: p.brand.name }, words: p.words });

/** True when the firm sells electrical goods, or has not said what it sells. Shows the electrical help and samples. */
export const sellsElectrical = (p = current) => !p.company.trade || /electr|light|lamp|\bled\b|\bfans?\b|\bwires?\b|switch|cable/i.test(p.company.trade);

/* ---- Menus, words and role names ---- */
/** The company's own word in a menu or a page title: "Retailers" gives "Dealers". */
export function wordText(label, p = current) {
  let out = String(label ?? '');
  if (!Object.keys(p.words).length) return out;
  const kept = [];
  if (wordNamesRe) out = out.replace(wordNamesRe, (hit) => `\u0005${kept.push(hit) - 1}\u0006`); // a shop called "Beat Electronics" keeps its name
  for (const [from, to] of Object.entries(p.words)) {
    if (to.toLowerCase().includes(from.toLowerCase()) && out.toLowerCase().includes(to.toLowerCase())) continue; // already said in their word
    const plural = from === 'Salesman' ? 'Salesmen' : `${from}s`;
    out = out.replace(new RegExp(`\\b(?:(${plural})|${from})\\b`, 'gi'), (hit, many) => { const w = many ? `${to}${/[a-rt-z]$/i.test(to) ? 's' : ''}` : to; return hit[0] === hit[0].toLowerCase() ? w.toLowerCase() : w; });
  }
  return kept.length ? out.replace(/\u0005(\d+)\u0006/g, (_, i) => kept[i]) : out;
}
/** The name people see for a role. Rights always go by the real role. */
const LABEL_ONLY = /^\s*(?:\d[\d,]*\s+)?(?:(?:total|at-risk|risky|cost per|give to|set for all|for all|open a|find a|all|my|our|top|new|active|inactive|no|by|per|which|cancelled by|confirm new|(?:pick|choose|select|add)(?: an?| the)?|search|edit|this|every|each|from|to)\s+)?(?:retailers?|salesm[ae]n|godowns?|electricians?|service centres?|beats?)(?:[\s-]+(?:360|meets?|came|covered|points|prestige|reconciliation|name|names|wise|list|app|type|visits?|tours?|desk|budget|performance|map|sales|details|group|city|town|code|mobile|phone))?(?:\s*\(\d[\d,]*\))?[:?.…\s]*$/i;
/** A fixed label that is only about the business word itself ("All Retailers", "Salesman name"), so never a shop's or a person's name. */
export const labelText = (s, p = current) => (Object.keys(p.words).length ? s.split(' · ').map((x) => (LABEL_ONLY.test(x) && !/^\s+(?:retailer|salesman|godown|electrician|service centre|beat)$/i.test(x) ? wordText(x, p) : x)).join(' · ') : s);
export const roleText = (role, p = current) => p.roleNames[role] || String(role ?? '');

// Phone screens and the menu page each belongs to.
const PHONE_PAGE = {
  '/m/retailers': '/retailer-360', '/m/retailer': '/retailer-360', '/m/order': '/order-management', '/m/orders': '/order-management', '/m/order-desk': '/order-management', '/m/approvals': '/order-management',
  '/m/credit': '/credit-control', '/m/bills': '/dispatch-shortage', '/m/dispatch': '/dispatch-shortage', '/m/packing': '/dispatch-shortage', '/m/transport': '/dispatch-shortage', '/m/shortage': '/dispatch-shortage?tab=shortage',
  '/m/purchases': '/transport-expenses/purchase', '/m/buying': '/purchase-plan', '/m/stock': '/stock', '/m/prices': '/price-book', '/m/visits': '/field-force', '/m/attendance': '/field-force',
  '/m/tasks': '/tasks', '/m/task-machine': '/task-machine', '/m/meet': '/meet/register', '/m/schemes': '/schemes', '/m/advertisement': '/advertisement', '/m/chat': '/chat',
  '/m/ai': '/ai-command-centre', '/m/assistant': '/ai-agent',
};
/** Is this page switched off for everybody in Company settings? Works for menu, phone and typed addresses. */
export function pageOff(to, p = current) {
  // Electrician meets are for the electrical trade, or for a firm that has renamed "Electrician" to its own kind of worker.
  if (/^(?:\/m)?(?:\/workspace)?\/meet(?:[/?#]|$)/.test(String(to || '')) && !sellsElectrical(p) && !p.words.Electrician) return true;
  if (!p.modulesOff.length) return false;
  let [path, query = ''] = String(to || '').split('#')[0].split('?');
  path = path.replace(/\/+$/, '') || '/';
  if (ALWAYS_ON.includes(path)) return false;
  const phone = Object.keys(PHONE_PAGE).find((k) => path === k || path.startsWith(`${k}/`));
  if (phone) [path, query = ''] = PHONE_PAGE[phone].split('?');
  // A menu line can be one tab of a page ("/dispatch-shortage?tab=shortage"): then only that tab is closed, not the page.
  return p.modulesOff.some((off) => {
    const [o, tab] = off.split('?');
    if (path !== o && !path.startsWith(`${o}/`)) return false;
    return !tab || tab.split('&').every((part) => query.split('&').includes(part));
  });
}

/* ---- Fixed texts ----
 * The screens and messages were written for a company called "Avatar". brandText puts this
 * company's own names in. "Avatar" can mean the app, the firm or the product brand, so the words
 * around it decide. Never use it on something that is saved, compared or sent to Tally. */
const APP = '\u0001', FIRM = '\u0002', KEEP = '\u0003', BRAND = '\u0004', SELLER = '\u0007';
const RULES = [
  [/Avatar(?=[ -]Sync\b| source order:| correlation id| order id \()/g, KEEP],
  [/(X-)Avatar\b/g, `$1${KEEP}`],
  [/Avatar Electrical(?:s| Products)\b/g, FIRM],
  [/Avatar (?:BI|Business Intelligence|Sales OS)\b/g, APP],
  [/Avatar(?= (?:AI|Retailer|Service|Scan|Replacement|Cloud|Meta|Customer Operations|Account|Room|app|apps|server|office|team|staff|accountant|admin|agent|assistant|analyst|business|contact|login|data|books|account|service|customer operations|existing)\b)/g, APP],
  [/Avatar(?=['’]s (?:office|books|accounts|own|existing|other|transport|team|accountant)\b)/g, APP],
  [/Avatar(?= (?:will|did|cancelled(?! this order)|has (?:cancelled|received|not|sent)|is (?:working|busy|not|checking)|reviews(?! every order)|pays|collects|sends|checks|cannot|can|holds|online|on WhatsApp|le jayega|se)\b)/g, APP],
  [/((?:^|[\s"(])(?:ask|tell|pay|call|contact|message|messaging|reach|reached|reaches|by|chat with|(?:messages?|reply|credit|charge|news|call) from|(?:payment|welcome|sent|send(?: it| this)?|goes|go) to|details with|account with|connect to|log ?in to|sign in to|open)) Avatar(?![A-Za-z0-9])/gi, `$1 ${APP}`],
  [/^Avatar(?=:)/g, APP],
  // Who owes, sells or confirms is the firm, not the product brand.
  [/Avatar(?= (?:has (?:to pay|your)|salesman|cancelled this order|has confirmed|reviews every order)\b)/g, SELLER],
  [/((?:Note for|is with)) Avatar(?=[ .:]|$)(?! products)/g, `$1 ${SELLER}`],
  [/अवतार(?= (?:को मुझे देना|को मिल गई|के पास पहुँच|के लिए नोट|सेल्समैन|हर ऑर्डर देखता|ने यह ऑर्डर रद्द|ने पक्का कर|ने इतना ही पक्का))/g, SELLER],
  [/Avatar(?= for Retailers\b)/g, APP],
  [/(Search) Avatar(?=[ .:]|$)(?! products)/g, `$1 ${APP}`],
  [/((?:^|[.!?\s])[-—] ?)Avatar\.?$/g, `$1${APP}`],
  [/Avatar(?![A-Za-z0-9])/g, BRAND],
];
const HINDI_PRODUCT = /अवतार(?=\s*(?:का|के|की)?\s*(?:सामान|माल|प्रोडक्ट|उत्पाद|बल्ब|पंखे?|स्विच|ब्रांड))/g;
// Names from the books and people's names are facts: a ledger "Avatar Traders" stays "Avatar Traders".
const HAS_WORD = /Avatar|अवतार/;
// A book name that is also one of our own labels says nothing by itself, so it does not protect that label.
const LABEL = /^Avatar (?:Sales|Sale|Brand|Items?|Products?|Stock|Share|Team|Office|App|Service|Purchases?|Returns?|Shops?|Dealers?|AI|BI|Electricals?)$/;
const PERSON = /Avatar (?:Singh|Kaur|Kumar|Lal|Das|Ram|Chand|Prasad|Sharma|Verma|Gupta|Meena|Yadav|Jain|Khan)\b/g;
let bookNames = new Set(), bookRe = null, wordNamesRe = null;
const BUSINESS_WORD = /\b(?:retailers?|salesm[ae]n|godowns?|electricians?|service centres?|beats?)\b/i;
const longestFirst = (names) => (names.length ? new RegExp(names.sort((a, b) => b.length - a.length).map(esc).join('|'), 'g') : null);
/** Tell this module which ledgers, items, groups and people carry the word "Avatar" in their real name. */
export function setBookNames(names) {
  wordNamesRe = longestFirst([...new Set((names || []).map((n) => String(n || '').trim()).filter((n) => BUSINESS_WORD.test(n) && !LABEL_ONLY.test(n)))]);
  const next = [...new Set((names || []).map((n) => String(n || '').trim()).filter((n) => HAS_WORD.test(n) && !/^(?:Avatar|अवतार)$/.test(n) && !LABEL.test(n)))];
  if (next.length === bookNames.size && next.every((n) => bookNames.has(n))) return;
  bookNames = new Set(next);
  bookRe = longestFirst(next);
}
export const addBookNames = (names) => setBookNames([...bookNames, ...(names || [])]);
export const bookNamesWithWord = (names) => (names || []).filter((n) => typeof n === 'string' && (HAS_WORD.test(n) || (Object.keys(current.words).length > 0 && BUSINESS_WORD.test(n))));

export function brandText(value, p = current) {
  if (typeof value !== 'string' || !HAS_WORD.test(value)) return value;
  const app = p.app.name, own = p.brand.mode === 'none' ? '' : p.brand.name, firm = p.company.legalName;
  let out = value;
  if (app !== 'Avatar' || own !== 'Avatar' || firm) {
    const kept = [];
    const keep = (hit) => `\u0005${kept.push(hit) - 1}\u0006`;
    if (bookRe) out = out.replace(bookRe, keep);
    out = out.replace(PERSON, keep);
    // The app's or the firm's own name, already put in, must not be changed a second time.
    for (const own2 of [app, firm]) if (own2 && own2 !== 'Avatar' && own2.includes('Avatar') && !LABEL.test(own2)) out = out.split(own2).join(keep(own2));
    for (const [from, to] of RULES) out = out.replace(from, to);
    // An unnamed brand still has to read well: "Own brand sales", "sell own brand items".
    out = out.replace(/\u0004/g, (_, at) => own || (at === 0 || /[.!?:]\s*$/.test(out.slice(0, at)) ? 'Own brand' : 'own brand'))
      .replace(/\u0001/g, () => app).replace(/\u0002/g, () => firm || (app === 'Avatar' ? 'Avatar Electricals' : app)).replace(/\u0003/g, () => 'Avatar').replace(/\u0007/g, () => firm || (app === 'Avatar' && /[\u0900-\u097F]/.test(value) ? 'अवतार' : app));
    out = out.replace(HINDI_PRODUCT, () => own || 'अपने ब्रांड').replace(/अवतार/g, () => (app === 'Avatar' ? 'अवतार' : app));
    if (kept.length) out = out.replace(/\u0005(\d+)\u0006/g, (_, i) => kept[i]);
  }
  const names = [app, own || 'own brand', firm, 'Avatar'].filter(Boolean).map(esc).join('|');
  return out.replace(new RegExp(`\\b([Aa])n? (?=(${names})(?![A-Za-z0-9]))`, 'g'), (_, a, name) => `${a}${/^[aeiou]/i.test(name) ? 'n' : ''} `);
}
