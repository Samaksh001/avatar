import { normName, withinEditDistance } from './util.mjs';
import { SHOP_WORDS, RETIRED_NAME } from './shopWords.mjs';

const SAME_AS = [
  [/\bceiling fans?\b/, 'c fan'], [/\bexhaust fans?\b/, 'ex fan'], [/\btable fans?\b/, 't fan'],
  [/\bpedestal fans?\b/, 'p fan'], [/\bpedestal\b/, 'pedistal'], [/\bwall fans?\b/, 'w fan'],
  [/\bgeyser\b/, 'water heater'], [/\bwater ?heaters?\b/, 'geyser'], [/\bwater ?heaters\b|\bwaterheater\b/, 'water heater'],
  [/\bdouble pole\b/, 'd p'], [/\bsingle pole\b/, 's p'],
];

const clean = (s) => normName(s).replace(/(?<!\d)\.|\.(?!\d)/g, ' ');
const words = (s) => clean(s).split(/[^a-z0-9.]+/).filter(Boolean);
const compact = (s) => normName(s).replace(/[^a-z0-9]/g, '');

function wordScore(t, nameWords, otherWords) {
  if (nameWords.some((w) => startsSize(w, t))) return 3;
  if (nameWords.some((w) => w.startsWith(t))) return 2.5;
  if (nameWords.some((w) => w.includes(t)) && t.length >= 2) return 2;
  if (otherWords.some((w) => w.startsWith(t) || (t.length >= 3 && w.includes(t)))) return 1.5;
  if (/\d/.test(t) || t.length < 4) return 0;
  const tolerance = t.length <= 5 ? 1 : 2;
  const near = (w) => withinEditDistance(t, w.slice(0, t.length + 1), tolerance) || withinEditDistance(t, w, tolerance);
  if (nameWords.some(near)) return 1.2;
  if (otherWords.some(near)) return 0.6;
  return 0;
}

const startsSize = (w, t) => w.startsWith(t) && !(/\d$/.test(t) && /^\d/.test(w.slice(t.length)));

function scoreOf(item, q) {
  const n = clean(item.name);
  const nWords = words(n);
  if (n.startsWith(q.text)) return 100;
  if (nWords.some((w) => w.startsWith(q.text))) return 90;
  if (q.words.length > 1 && q.words.every((t) => nWords.some((w) => startsSize(w, t)))) return 85;
  if (n.includes(q.text)) return 75;
  if (q.compact.length >= 3 && compact(n).includes(q.compact)) return 70;
  const a = normName(item.alias);
  if (a && (a.includes(q.text) || (q.compact.length >= 3 && compact(a).includes(q.compact)))) return 60;
  const otherWords = words(`${item.group || ''} ${item.path || ''} ${item.alias || ''}`);
  let total = 0;
  for (const t of q.words) {
    const s = wordScore(t, nWords, otherWords);
    if (!s) return 0;
    total += s;
  }
  return 20 + Math.round((25 * total) / (3 * q.words.length));
}

function variantsOf(query) {
  const text = clean(query).replace(/\s+/g, ' ').trim();
  const out = [text];
  const said = text.split(' ').map((w) => SHOP_WORDS.get(w) || w).join(' '); 
  if (said !== text) out.push(said);
  for (const t of [...out]) for (const [pattern, name] of SAME_AS) if (pattern.test(t)) out.push(t.replace(pattern, name));
  return out.map((v) => ({ text: v, words: words(v), compact: compact(v) })).filter((v) => v.words.length);
}

export function rankStockSearch(rows, query, { metaOf = () => null, limit = 50, keepUnmatched = false } = {}) {
  if (!normName(query)) return rows.slice(0, limit);
  const variants = variantsOf(query);
  if (!variants.length) return [];
  const geyser = variants.some((v) => v.words.includes('geyser'));
  const own = (row) => (geyser && /\bavatar\b(?!.*\bparts?\b)/i.test(row.name) ? 1 : 0);
  const hits = [];
  rows.forEach((row, index) => {
    const meta = metaOf(row) || {};
    const item = { name: row.name, group: row.group, alias: meta.aliases || '', path: meta.stockGroupPath || '' };
    let score = 0;
    for (const v of variants) score = Math.max(score, scoreOf(item, v));
    if (geyser && score >= 85) score = 90;
    if (score > 0 || keepUnmatched) hits.push({ score, row, index });
  });
  const inStock = (row) => (Number(row.closingQty) > 0 ? 1 : 0);
  const closed = (row) => (RETIRED_NAME.test(row.name) ? 1 : 0);
  hits.sort((x, y) => y.score - x.score || (!x.score && x.index - y.index) || closed(x.row) - closed(y.row) || own(y.row) - own(x.row)
    || (x.score === 100 && String(x.row.name).localeCompare(String(y.row.name), 'en', { numeric: true })) || inStock(y.row) - inStock(x.row)
    || String(x.row.name).length - String(y.row.name).length || String(x.row.name).localeCompare(String(y.row.name)));
  return hits.slice(0, limit).map((hit) => hit.row);
}

export function mergeStockSearchResults(results, query) {
  const byName = new Map();
  for (const result of results) {
    for (const row of result?.rows || []) {
      const key = normName(row.name);
      const seen = byName.get(key);
      if (seen) {
        seen.closingQty = Math.round(((Number(seen.closingQty) || 0) + (Number(row.closingQty) || 0)) * 100) / 100;
        if (row.godowns) {
          const g = { ...(seen.godowns || {}) };
          for (const [name, q] of Object.entries(row.godowns)) g[name] = Math.round(((Number(g[name]) || 0) + (Number(q) || 0)) * 100) / 100;
          seen.godowns = g;
        }
      } else byName.set(key, { ...row, ...(row.godowns ? { godowns: { ...row.godowns } } : {}) });
    }
  }
  return { rows: rankStockSearch([...byName.values()], query, { keepUnmatched: true }) };
}
