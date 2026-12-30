import { mentionsOwnBrand } from './companyProfileCore.mjs';

export const AVATAR_ONLY_SHARE = 0.98;

export function isAvatarOnly({ totalSales, avatarSales } = {}) {
  const total = Number(totalSales) || 0;
  const sam = Number(avatarSales) || 0;
  return sam > 0 && sam >= total * AVATAR_ONLY_SHARE;
}

const wordsOf = (s) => String(s || '').toLowerCase().normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').split(' ').filter(Boolean);

export function otherBrandWords(brands, avatarItems) {
  const ours = new Set();
  for (const i of avatarItems || []) for (const w of wordsOf(`${i.n} ${i.c || ''} ${i.g || ''}`)) ours.add(w);
  const out = new Set();
  for (const b of brands || []) {
    if (mentionsOwnBrand(b)) continue;
    for (const w of wordsOf(b)) if (w.length >= 3 && !/^\d+$/.test(w) && !ours.has(w)) out.add(w);
  }
  return [...out].sort();
}

export function dropBrandWords(words, brandWords) {
  if (!brandWords?.length) return { words, dropped: [] };
  const set = new Set(brandWords);
  const dropped = words.filter((w) => set.has(String(w).toLowerCase()));
  return { words: words.filter((w) => !set.has(String(w).toLowerCase())), dropped };
}
