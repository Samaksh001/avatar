
const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
const wordsOf = (s: string) => norm(s).split(/[^a-z0-9ऀ-ॿ]+/).filter(Boolean);
const squash = (s: string) => norm(s).replace(/[^a-z0-9ऀ-ॿ]+/g, '');

export function editDistance(a: string, b: string, limit = 2): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > limit) return limit + 1;
    prev = cur;
  }
  return prev[b.length];
}

function inOrder(needle: string, word: string) {
  let i = 0;
  for (const ch of word) if (ch === needle[i]) i++;
  return i === needle.length;
}

function wordFound(w: string, hayWords: string[], hay: string) {
  if (hay.includes(w)) return true;
  if (/\d/.test(w)) return false;
  if (w.length >= 4 && hayWords.some((h) => editDistance(w, h, 1) <= 1 || (h.length > w.length && editDistance(w, h.slice(0, w.length), 1) <= 1))) return true;
  if (w.length >= 3 && hayWords.some((h) => h[0] === w[0] && h.length >= w.length && inOrder(w, h))) return true;
  return false;
}

export function fuzzyMatch(query: string, ...texts: (string | number | null | undefined)[]): boolean {
  const qWords = wordsOf(query);
  if (!qWords.length) return true;
  const joined = texts.filter((t) => t != null && t !== '').join(' ');
  const hayWords = wordsOf(joined);
  const hay = squash(joined);
  return qWords.every((w) => wordFound(w, hayWords, hay));
}

export function fuzzyRank<T>(list: T[], query: string, text: (item: T) => (string | number | null | undefined)[]): T[] {
  const words = wordsOf(query);
  if (!words.length) return list;
  const exact: T[] = []; const near: T[] = [];
  for (const item of list) {
    const texts = text(item);
    if (!fuzzyMatch(query, ...texts)) continue;
    const hay = squash(texts.filter((t) => t != null).join(' '));
    (words.every((w) => hay.includes(w)) ? exact : near).push(item);
  }
  return [...exact, ...near];
}

export const fuzzyFilter = <T>(list: T[], query: string, text: (item: T) => (string | number | null | undefined)[]) =>
  wordsOf(query).length ? list.filter((item) => fuzzyMatch(query, ...text(item))) : list;
