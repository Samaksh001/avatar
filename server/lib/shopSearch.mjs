import { SHOP_WORDS } from './shopWords.mjs';
import { latin } from './hindiLatin.mjs';

export function needAs(text) {
  const t = String(text || '').toLowerCase();
  if (/\b(kaise|kese|how|kyu|kyun|kyon|why|kharab|nahi|nahin|der|band)\b/.test(t)) return '';
  if (!/\b(chahiye|chaiye|chahie|cheez|chiz|machine|wal[aei]|saman|dikha\w*|bata\w*|hai kya|milega|want|need|something)\b/.test(t)) return '';
  if (/\b(pa+ni|water)\b.{0,12}\bgara?m|\bhot water\b|\bheat water\b/.test(t)) return /\b(bath ?room|nahane|shower|deewar|wall)\b/.test(t) ? 'geyser' : 'immersion rod';
  if (/\b(hawa|thand[ai] hawa|air)\b/.test(t)) return 'fan';
  if (/\b(roshni|ujala)\b/.test(t)) return 'bulb';
  return '';
}
const BOOK_NAMES = [
  [/\bimm(?:er)?\.?\s*(?=rod|heater)/g, 'immersion '], [/\bi\s*\.?\s*rod\b/g, 'immersion rod'],
  [/\bc\s*\.?\s*f(?:an)?\b(?!l)/g, 'ceiling fan'], [/\bv\s*\.?\s*air\b/g, 'ventilation exhaust fan'], [/\bfresh\s*air\b/g, 'fresh air exhaust'],
  [/\bb\s*\/\s*holder\b/g, 'bulb holder'], [/\bp\s*\/\s*holder\b/g, 'pendant holder'], [/\bm\s*\/\s*plug\b/g, 'multiplug'],
  [/\bex\s*\.?\s*-?\s*cord\b/g, 'extension cord board'], [/\bpower\s*strip\b/g, 'power strip extension board'],
  [/\bmg\b/g, 'mixer grinder'], [/\bwater\s*heater\b/g, 'geyser water heater'], [/\bd\s*\/\s*d\b/g, 'double door'],
  [/\b(?:kapd[ea]|cloth(?:es)?)\s+(?:ki |ka |ke )?(?:press|pres|prees)\b|\bpress\s+(?:machine|wali|iron)\b/g, 'iron'],
  [/\bflo?u?o?a?d\s*li(?:gh|g)?t/g, 'flood light'], [/\btrack\s*light/g, 'track light'], [/\bfoot\s*light/g, 'foot light'], [/\bdown\s*light/g, 'downlight'], [/\btube\s*(?:light|lite)\b/g, 'tubelight batten'],
  [/\btri\s*-?\s*colou?r\b|\b3\s*in\s*-?\s*1\b/g, 'tricolor'],
];
const SAME = new Map(Object.entries({
  rd: 'round', rnd: 'round', gol: 'round', sq: 'square', sqr: 'square', chokor: 'square', chaukor: 'square', chakor: 'square',
  blk: 'black', kala: 'black', kali: 'black', wht: 'white', wh: 'white', safed: 'white', lal: 'red', neela: 'blue', nila: 'blue', hara: 'green', peela: 'yellow', pila: 'yellow',
  colour: 'color', clr: 'color', tricolour: 'tricolor', br: 'brown', bb: 'blackbody', wb: 'whitebody', rg: 'rosegold',
  downlite: 'downlight', downlites: 'downlight', tube: 'batten', tubelight: 'batten', baton: 'batten',
  istri: 'iron', istari: 'iron', istry: 'iron', press: 'iron', ketli: 'kettle', mixi: 'mixer', mixie: 'mixer', mixy: 'mixer', juicer: 'mixer', chulha: 'induction', chula: 'induction',
  ghanti: 'bell', doorbell: 'bell', jhalar: 'rope', ladi: 'rope', latu: 'bulb', lattu: 'bulb', balab: 'bulb', bulp: 'bulb', blub: 'bulb',
  button: 'switch', buton: 'switch', dabba: 'box', dibba: 'box', dibbi: 'box', adapter: 'choke', adaptor: 'choke', adopter: 'choke', driver: 'choke',
  mathani: 'madhani', mathni: 'madhani', madani: 'madhani', farata: 'farrata', farrate: 'farrata', motar: 'pump', rad: 'rod', raad: 'rod', rord: 'rod', gijar: 'geyser', gijer: 'geyser', gizar: 'geyser', geaser: 'geyser', giser: 'geyser', geysar: 'geyser',
  pixel: 'pixcel', pixal: 'pixcel', pixle: 'pixcel', pixcle: 'pixcel', summersable: 'submersible', sumbersibale: 'submersible', summersible: 'submersible',
  coil: 'coil', cooking: 'cooking', waterproof: 'waterproof', wp: 'waterproof', socet: 'socket', jointer: 'connector', cable: 'wire', cables: 'wire', kebal: 'wire', cabel: 'wire',
  jugnoo: 'jugnu', stick: 'stick', bakheem: 'bheem', concealed: 'conceal', emmersion: 'immersion', imersion: 'immersion', emersion: 'immersion', immerson: 'immersion', immersuin: 'immersion',
  warm: '3k', cool: '6k', nebulla: 'nebula', nubella: 'nebula', pannel: 'panel', panle: 'panel', panal: 'panel', penal: 'panel',
}));
for (const [said, word] of SHOP_WORDS) if (!SAME.has(said)) SAME.set(said, SAME.get(word) || word);
const LOOSE = new Set(['light', 'led', 'avatar', 'electric', 'item', 'product', 'size', 'watt', 'color', 'heavy', 'big', 'small', 'new', 'old', 'series',
  'black', 'white', 'red', 'blue', 'green', 'yellow', 'brown', 'silver', 'golden', 'round', 'square', 'tricolor', 'blackbody', 'whitebody', 'rosegold', 'pro', 'eco', 'max', 'mini', 'fancy', 'waterproof', 'wala', 'good', 'best', 'cheap']);
const SPARE_WORDS = new Set(['machine', 'light', 'led', 'electric', 'item', 'product', 'size', 'series', 'good', 'best', 'cheap', 'new', 'wala', 'watt', 'color']);
const OTHER_THINGS = new Set(['cooler', 'fridge', 'inverter', 'battery', 'stabilizer', 'mobile', 'charger', 'washing', 'speaker', 'camera']);
const WITH_IT = /\b(box|clamp|sheet|ring|capacitor|condens\w+|coupling|frame|collar|coller|blade|canopy|cover|stand|jointer|connector)\b/i;
const PART = /\b(parts?|spares?|stator|blade set|hot plate lead|empty box|packing)\b/i;
const OLD = /\bold\b|\(o\)|-o\b/i;

const isSize = (w) => /^\d/.test(w);

export function shopTokens(text) {
  let s = ` ${latin(text).toLowerCase()} `;
  s = s.replace(/(\d)\s*(?:inch(?:es)?|")/g, '$1in ').replace(/(\d)\s*["']/g, '$1 ');
  for (const [re, to] of BOOK_NAMES) s = s.replace(re, to);
  s = s.replace(/(\d)\s*(?:watts?|wat|w)(?![a-z])/g, '$1w ').replace(/(\d)\s*(?:watts?|w)(?=[a-z])/g, '$1w ')
    .replace(/(\d)\s*(?:sq\s*\.?\s*)?mm/g, '$1mm ').replace(/(\d)\s*(?:ltrs?|litres?|liters?|lt)\b/g, '$1l ').replace(/(\d)\s*(?:mtrs?|meters?|metres?)\b/g, '$1m ')
    .replace(/(\d)\s*(?:amps?|ampere|a)\b/g, '$1a ').replace(/(\d)\s*k\b/g, '$1k ')
    .replace(/\b(\d)(?:000|500)k\b/g, '$1k').replace(/\d*\.\d+/g, (n) => String(Number(n)))
    .replace(/[^a-z0-9.]+/g, ' ').replace(/\.(?!\d)/g, ' ');
  const out = [];
  for (const w of s.split(' ')) {
    if (!w) continue;
    let x = SAME.get(w) || w;
    if (!isSize(x) && x.length > 3 && x.endsWith('s') && !/(ss|us|is)$/.test(x)) x = SAME.get(x.slice(0, -1)) || x.slice(0, -1);
    for (const y of x.split(' ')) out.push(y);
  }
  return out;
}

export function slips(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before = []; let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let low = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, before[j - 2] + 1);
      cur.push(v); if (v < low) low = v;
    }
    if (low > max) return max + 1;
    before = prev; prev = cur;
  }
  return prev[b.length];
}
const sound = (w) => w.replace(/ph/g, 'f').replace(/sh|sion|tion/g, (x) => (x === 'sh' ? 's' : 'sn')).replace(/ck|q|x|c/g, 'k').replace(/z/g, 'j').replace(/w/g, 'v')
  .replace(/(?!^)[aeiouyh]/g, '').replace(/(.)\1+/g, '$1');

function fit(q, w) {
  if (q === w) return 10;
  if (isSize(q) || isSize(w)) {
    if (/^\d+(?:\.\d+)?$/.test(q) && /^\d+(?:\.\d+)?[a-z]+$/.test(w) && parseFloat(q) === parseFloat(w)) return 9;
    return /^\d{3,5}$/.test(q) && /^\d{5}$/.test(w) && w.startsWith(q) ? 8 : 0;
  }
  if (q.length >= 3 && w.startsWith(q)) return 8;
  if (q.length >= 4 && w.length > q.length && w.includes(q)) return 6;
  if (OTHER_THINGS.has(q)) return 0;
  if (q.length >= 4 && w.length >= 4 && q[0] === w[0]) {
    const max = Math.min(q.length, w.length) >= 7 ? 2 : 1;
    const d = slips(q, w, max);
    if (d <= max && !(q.length === 4 && w.length === 4)) return d === 1 ? 5 : 4;
  }
  if (q.length >= 4 && w.length >= 4 && q[0] === w[0]) { const s = sound(q); if (s.length >= 3 && s === sound(w)) return 4; }
  if (w.length >= 3 && q.length >= w.length + 3 && q.startsWith(w) && !LOOSE.has(w)) return 3;
  return 0;
}

export function shopIndex(items, extra = null) {
  const vocab = new Map(); 
  const rows = (items || []).map((item, at) => {
    const name = shopTokens(item.n);
    const all = new Set([...name, ...shopTokens(`${item.k || ''} ${item.g || ''} ${item.c || ''} ${extra ? extra(item) || '' : ''}`)]);
    for (const w of all) { let s = vocab.get(w); if (!s) vocab.set(w, s = new Set()); s.add(at); }
    return { item, name: new Set(name), part: PART.test(item.n), withIt: WITH_IT.test(item.n), old: OLD.test(item.n) };
  });
  const cache = new Map();
  const read = (q) => {
    if (cache.has(q)) return cache.get(q);
    let found = [];
    for (const w of vocab.keys()) { const f = fit(q, w); if (f) found.push([w, f]); }
    const top = found.reduce((m, x) => Math.max(m, x[1]), 0);
    found = found.filter((x) => (top >= 8 ? x[1] >= 8 : x[1] === top));
    if (cache.size > 2000) cache.clear();
    cache.set(q, found);
    return found;
  };
  return { rows, vocab, read };
}

export function shopSearch(index, text, opts = {}) {
  const r = searchOnce(index, text, opts);
  const inch = r.kind !== 'all' && r.words.includes('fan') ? r.words.find((w) => INCH_FAN[w]) : null;
  if (inch) for (const mm of INCH_FAN[inch]) {
    const again = searchOnce(index, r.words.map((w) => (w === inch ? mm : w)), opts);
    if (again.kind === 'all') return again;
  }
  return r;
}
const INCH_FAN = { '6in': ['150mm'], '8in': ['200mm'], '9in': ['230mm', '225mm'], '10in': ['250mm'], '12in': ['300mm'], '15in': ['380mm'], '16in': ['400mm'], '18in': ['450mm'], '20in': ['500mm'], '24in': ['600mm'], '36in': ['900mm'], '48in': ['1200mm'], '56in': ['1400mm'] };
function searchOnce(index, text, { limit = 60, drop = [] } = {}) {
  const gone = new Set(drop.flatMap((w) => [String(w).toLowerCase(), ...shopTokens(w)]));
  const asked = [...new Set(typeof text === 'string' ? shopTokens(text) : text)].filter((w) => (w.length > 1 || isSize(w)) && !gone.has(w) && w !== 'avatar');
  const none = { hits: [], kind: 'none', read: {}, unknown: asked, words: asked };
  if (!asked.length) return none;
  const readAs = {}; const unknown = []; const words = [];
  for (const q of asked) {
    const found = index.read(q);
    if (!found.length) { (isSize(q) ? words : unknown).push(isSize(q) ? { q, size: true, rows: new Map() } : q); continue; }
    const rows = new Map(); 
    for (const [w, f] of found) for (const r of index.vocab.get(w)) if ((rows.get(r) || 0) < f) rows.set(r, f);
    if (found[0][1] < 6) readAs[q] = [...found].sort((a, b) => index.vocab.get(b[0]).size - index.vocab.get(a[0]).size)[0][0];
    words.push({ q, size: isSize(q), rows, found: new Set(found.map((x) => x[0])), loose: LOOSE.has(q) });
  }
  const nouns = words.filter((w) => !w.size && !w.loose);
  const sizes = words.filter((w) => w.size);
  if (!words.some((w) => w.rows.size)) return none;
  const wantsPart = /\b(part|spare|stator|blade|motor|packing)/i.test(asked.join(' '));
  const wantsIt = WITH_IT.test(asked.join(' '));
  const score = (r, at, used) => {
    let s = 0;
    for (const w of used) {
      const f = w.rows.get(at) || 0; if (!f) continue;
      const inName = [...w.found].some((x) => r.name.has(x));
      s += f * (w.loose ? 0.5 : 1) + (inName ? 6 : 0);
    }
    return s - (r.part && !wantsPart ? 25 : 0) - (r.withIt && !wantsIt ? 12 : 0) - (r.old ? 8 : 0) - (r.item.a === 0 ? 5 : 0);
  };
  const rank = (ats, used, near = null) => ats.map((at) => ({ at, s: score(index.rows[at], at, used), d: near ? near(index.rows[at]) : 0 }))
    .sort((a, b) => a.d - b.d || b.s - a.s || a.at - b.at).slice(0, limit).map((x) => index.rows[x.at].item);
  const having = (ws) => (ws.length ? [...ws[0].rows.keys()].filter((at) => ws.every((w) => w.rows.has(at))) : []);
  const out = (ats, kind, used, near) => ({ hits: rank(ats, used, near), total: ats.length, kind, read: readAs, unknown, words: asked });

  const all = having(words);
  if (all.length) return out(all, unknown.length && nouns.length === 0 ? 'close' : 'all', words);
  const needed = words.filter((w) => !SPARE_WORDS.has(w.q));
  if (needed.length && needed.length < words.length) { const few = having(needed); if (few.length) return out(few, 'all', needed); }
  const known = (needed.some((w) => !w.size) ? needed : words).filter((w) => !w.size);
  if (sizes.length && nouns.length) {
    const ats = having(known);
    if (ats.length) {
      let best = ats; const kept = [...known];
      for (const z of sizes) { const t = best.filter((at) => z.rows.has(at)); if (t.length) { best = t; kept.push(z); } }
      const miss = sizes.filter((z) => !kept.includes(z));
      const m = /^(\d+(?:\.\d+)?)([a-z]*)$/.exec(miss[0]?.q || '');
      const near = m ? (r) => Math.min(...[...r.name].map((w) => { const x = /^(\d+(?:\.\d+)?)([a-z]+)$/.exec(w); return x && (!m[2] || x[2] === m[2]) ? Math.abs(x[1] - m[1]) : 1e6; })) : null;
      return { ...out(best, 'size', kept, near), missingSize: miss.map((z) => z.q) };
    }
  }
  if (nouns.length) {
    const tally = new Map();
    for (const w of words) for (const at of w.rows.keys()) tally.set(at, (tally.get(at) || 0) + (w.loose ? 0.4 : w.size ? 0.8 : 1 + 1 / (1 + Math.log(1 + w.rows.size))));
    const ats = [...tally.keys()].filter((at) => nouns.some((w) => w.rows.has(at)));
    const top = ats.reduce((m, at) => Math.max(m, tally.get(at)), 0);
    if (top) return out(ats.filter((at) => tally.get(at) >= top - 0.01), 'close', words);
  }
  return none;
}
