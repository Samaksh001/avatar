import { SHOP_WORDS } from '../../server/lib/shopWords.mjs';

export interface Searchable { id: number; name: string; code?: string; sheet?: string; section?: string; alias?: string }
export interface Hit<T> { item: T; score: number; phrase?: number }

const SAME: Record<string, string> = {
  rd: 'round', rnd: 'round', sq: 'square', sqr: 'square',
  watt: 'w', watts: 'w', wat: 'w',
  colour: 'color', colours: 'color', colors: 'color', clr: 'color', tricolour: 'tricolor', tricolor: 'tricolor',
  mtr: 'm', mtrs: 'm', meter: 'm', meters: 'm', metre: 'm', metres: 'm',
  blk: 'black', bk: 'black', wht: 'white', wh: 'white',
  pcs: 'pc', pc: 'pc', nos: 'pc', no: 'pc',
  amp: 'a', amps: 'a', ampere: 'a',
  ft: 'feet', foot: 'feet', feets: 'feet',
  ltr: 'l', litre: 'l', liter: 'l', litres: 'l', liters: 'l',
  sqmm: 'mm', 'sq.mm': 'mm',
  tube: 'tubelight', tubelite: 'tubelight',
  downlite: 'downlight', downlites: 'downlight', downlights: 'downlight',
  geysers: 'geyser', heaters: 'heater',
  concealed: 'conceal', concield: 'conceal', cocnealed: 'conceal',
  acessories: 'accessories', accesories: 'accessories', acessory: 'accessories',
};
for (const [said, word] of SHOP_WORDS) SAME[said] = SAME[word] || word;
const UNITS = new Set(['w', 'a', 'm', 'mm', 'l', 'k', 'v', 'pc', 'feet', 'way', 'core', 'module', 'm2']);

export function tokens(text: string): string[] {
  let s = String(text || '').toLowerCase()
    .replace(/(\d)\s*k\b/g, '$1k')                        
    .replace(/\btri\s+colou?r\b/g, 'tricolor')
    .replace(/\b3\s*in\s*1\b/g, 'tricolor')
    .replace(/[^a-z0-9.+/]+/g, ' ')
    .replace(/(\d)\.(?!\d)/g, '$1 ')
    .replace(/\//g, ' ');
  s = s.replace(/(\d)([a-z])/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2').replace(/\+/g, ' ');
  const split = s.split(/\s+/).filter(Boolean);
  const unglued: string[] = [];
  for (let i = 0; i < split.length; i++) {
    const t = split[i];
    const m = i > 0 && /^\d{1,4}(\.\d+)?$/.test(split[i - 1]) && !/^(water|wire|way|white|wall|warm|with)/.test(t) && !SAME[t] && !UNITS.has(t) ? /^(mm|w)([a-z]{3,})$/.exec(t) : null;
    if (m && !/^att/.test(m[2])) unglued.push(m[1], m[2]); else unglued.push(t);
  }
  const raw = unglued.map((t) => SAME[t] ?? t);
  const out: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const t = raw[i], next = raw[i + 1];
    if (/^\d+(\.\d+)?$/.test(t) && next && UNITS.has(next)) { out.push(t + next); i++; continue; }
    out.push(t);
  }
  return out;
}

export function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2: number[] = [], prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur.push(v);
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
    prev2 = prev; prev = cur;
  }
  return prev[b.length];
}

const HEATER = /\bwater heater\b/;
const bothNames = (t: string[]) => {
  const s = t.join(' ');
  return HEATER.test(s) ? s.replace(HEATER, 'water heater geyser').split(' ') : s.split(' ').includes('geyser') ? s.replace('geyser', 'geyser water heater').split(' ') : t;
};
const asTyped = (t: string[]) => (HEATER.test(t.join(' ')) ? t.join(' ').replace(HEATER, 'geyser').split(' ') : t);

const isNum = (t: string) => /^\d/.test(t);

function fit(q: string, w: string): number {
  if (q === w) return 10;
  if (w.startsWith(q)) return q.length >= 2 || isNum(q) ? 8 : 4;
  if (isNum(q) || isNum(w)) return 0;
  if (q.length >= 3 && w.includes(q)) return 6;
  if (q.length >= 4 && w.length >= 3) {
    const max = q.length >= 7 ? 2 : 1;
    const d = Math.min(distance(q, w, max), w.length > q.length ? distance(q, w.slice(0, q.length), max) : max + 1);
    if (d <= max) return d === 2 ? 3 : 5;
  }
  if (q.length >= 3 && q.replace(/(.)\1+/g, '$1') === w.replace(/(.)\1+/g, '$1')) return 7;
  return 0;
}

interface Indexed<T> { item: T; words: string[]; code: string; order: number; name: string; alias: string }

function phraseOf<T>(x: Indexed<T>, q: string): number {
  if (x.name === q || x.code && x.code === q) return 3;
  if (x.name.startsWith(q) || x.code && x.code.startsWith(q)) return 2;
  return (' ' + x.name).includes(' ' + q) || (' ' + x.alias).includes(' ' + q) ? 1 : 0;
}

export function buildIndex<T extends Searchable>(items: T[]): Indexed<T>[] {
  return items.map((item, order) => ({
    item, order,
    code: String(item.code || '').toLowerCase(),
    name: bothNames(tokens(item.name)).join(' '),
    alias: tokens(item.alias || '').join(' '),
    words: [...bothNames(tokens(item.name)), ...bothNames(tokens(item.section || '')), ...bothNames(tokens(item.sheet || '')), ...tokens(item.alias || '')],
  }));
}

export function search<T extends Searchable>(index: Indexed<T>[], query: string, limit = 200): { hits: Hit<T>[]; close: boolean } {
  const q = asTyped(tokens(query));
  if (!q.length) return { hits: index.slice(0, limit).map((x) => ({ item: x.item, score: 0 })), close: false };
  const typed = q.join(' ');
  const full: Hit<T>[] = [], partial: (Hit<T> & { found: number })[] = [];
  for (const x of index) {
    let score = 0, found = 0, lastAt = -1, inOrder = true;
    for (const t of q) {
      if (/^\d{3,}$/.test(t) && x.code.startsWith(t)) { score += t.length === x.code.length ? 14 : 9; found++; continue; }
      let best = 0, at = -1;
      for (let i = 0; i < x.words.length; i++) {
        const f = fit(t, x.words[i]);
        if (f > best) { best = f; at = i; if (f === 10) break; }
      }
      if (best) { score += best; found++; if (at < lastAt) inOrder = false; lastAt = at; }
    }
    if (!found) continue;
    if (inOrder) score += 2;
    if (x.words[0] && fit(q[0], x.words[0]) >= 8) score += 3; 
    if (found === q.length) {
      const phrase = phraseOf(x, typed);
      const own = phrase && q.includes('geyser') && x.words.includes('avatar') && !x.words.includes('parts');
      full.push({ item: x.item, score, phrase: own ? 3 : phrase });
    }
    else partial.push({ item: x.item, score, found });
  }
  const byScore = (a: Hit<T>, b: Hit<T>) => (b.phrase || 0) - (a.phrase || 0) || b.score - a.score;
  if (full.length) return { hits: full.sort(byScore).slice(0, limit), close: false };
  return { hits: partial.sort((a, b) => b.found - a.found || b.score - a.score).slice(0, limit), close: true };
}
