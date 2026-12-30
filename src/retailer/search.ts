import type { CatItem } from './api';

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isNumber = (w: string) => /^\d+(?:\.\d+)?$/.test(w);
const wordRe = (w: string) => (isNumber(w) ? new RegExp(`(^|[^0-9.])${esc(w)}(?![0-9])`) : new RegExp(`(^|[^a-z0-9])${esc(w)}`));

export function rankItems<T extends Pick<CatItem, 'n'>>(items: T[], words: string[]): T[] {
  if (!words.length || items.length < 2) return items;
  const res = words.map((w) => ({ w, re: wordRe(w), num: isNumber(w) }));
  const scored = items.map((item, at) => {
    const name = item.n.toLowerCase().replace(/(\d)\s*(mm|w|watt|a|amp)\b/g, '$1$2');
    let score = 0;
    for (const { w, re, num } of res) {
      if (re.test(name)) score += num ? 4 : 3;
      else if (name.includes(w)) score += num ? 0 : 1;
      else if (num) score -= 2; 
    }
    return { item, at, score };
  });
  scored.sort((a, b) => b.score - a.score || a.at - b.at);
  return scored.map((x) => x.item);
}
