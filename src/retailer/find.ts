import { shopIndex, shopSearch, type ShopIndex } from '../../server/lib/shopSearch.mjs';
import type { CatItem } from './api';

const kept = new WeakMap<CatItem[], ShopIndex<CatItem>>();
const indexFor = (items: CatItem[]) => {
  let ix = kept.get(items);
  if (!ix) { ix = shopIndex(items.filter((i) => i.s)); kept.set(items, ix); }
  return ix;
};
export interface Found { hits: CatItem[]; note: '' | 'read' | 'size' | 'close'; says: string }
const NOTHING: Found = { hits: [], note: '', says: '' };

export function findClosest(items: CatItem[], text: string, drop: string[] = [], limit = 80): Found {
  if (text.trim().length < 2) return NOTHING;
  const r = shopSearch(indexFor(items), text, { limit, drop });
  if (!r.hits.length || r.unknown.length > (r.words.length - r.unknown.length)) return NOTHING;
  const read = Object.values(r.read);
  if (r.kind === 'size') return { hits: r.hits, note: 'size', says: (r.missingSize || []).join(' ') };
  if (r.kind === 'close') return { hits: r.hits, note: 'close', says: '' };
  return { hits: r.hits, note: read.length ? 'read' : '', says: read.join(', ') };
}
