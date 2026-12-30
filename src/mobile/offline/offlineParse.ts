import type { AiParsedLine, AiCandidate } from '../../types/aiOrderWriter';
import type { CachedProduct } from './productCache';
// The same reader as the office, so the phone never takes a rate, a size or a list number for a count.
import { readItems, readParts, withoutListNumbers } from '../../../server/lib/orderText.mjs';

function scoreCandidate(query: string, name: string): number {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 0;
  const n = name.toLowerCase();
  const hits = words.filter((w) => n.includes(w)).length;
  const coverage = hits / words.length;
  const substringBonus = n.includes(query.toLowerCase().trim()) ? 0.15 : 0;
  return Math.min(1, coverage * 0.85 + substringBonus);
}

function offlineLine(raw: string, qty: number | null, unit: string | null, itemText: string, catalog: CachedProduct[]): AiParsedLine {
  const candidates: AiCandidate[] = catalog
    .map((p) => ({ p, score: scoreCandidate(itemText, p.name) }))
    .filter((x) => x.score > 0.2)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map(({ p, score }) => ({ name: p.name, group: p.group, unit: unit || 'pc', closingQty: p.closingQty, rate: 0, score, method: 'offline-fallback' }));
  return {
    logId: 0, 
    raw, qty, unit, itemText,
    matched: null,
    confidence: candidates.length > 0 ? 'Low' : 'None',
    method: 'offline-fallback',
    score: candidates[0]?.score ?? 0,
    candidates,
    matchQuality: candidates.length > 0 ? 'Low' : 'None',
    priceMissing: true, 
  };
}

export function offlineParse(text: string, catalog: CachedProduct[]): AiParsedLine[] {
  const codes = new Set(catalog.map((p) => p.name.trim().split(/\s+/)[0].toLowerCase()).filter((c) => c.length >= 3 && /\d/.test(c)));
  const opts = { isBookCode: (t: string) => codes.has(String(t).toLowerCase()) };
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  return withoutListNumbers(lines, opts).flatMap((l) => readItems(readParts(l.body), opts))
    .map((item) => offlineLine(item.raw, item.qty, item.unit, item.itemText, catalog));
}
