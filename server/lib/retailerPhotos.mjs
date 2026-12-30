import fs from 'node:fs';
import path from 'node:path';
import { DATA_ROOT } from '../appPaths.mjs';
import { ruleFor } from './itemPicture.mjs';

export const PHOTO_DIR = path.join(DATA_ROOT, 'retailer-photos');
const PACK = path.join(PHOTO_DIR, 'retailer-photos.json');

let loaded = { mtime: -1, pack: null };
let lookedAt = 0;
const LOOK_EVERY_MS = 5000;
function pack() {
  if (loaded.mtime !== -1 && Date.now() - lookedAt < LOOK_EVERY_MS) return loaded.pack;
  lookedAt = Date.now();
  let mtime = 0;
  try { mtime = fs.statSync(PACK).mtimeMs; } catch { loaded = { mtime: 0, pack: null }; return null; }
  if (mtime !== loaded.mtime) {
    try {
      const p = JSON.parse(fs.readFileSync(PACK, 'utf8'));
      const words = (p.words || []).map((w) => ({ file: w.file, res: w.words.map((x) => new RegExp(`\\b${String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`)) }));
      loaded = { mtime, pack: { codes: p.codes || {}, words, links: p.links || {}, items: p.items || {}, says: p.says || {} } };
    } catch { loaded = { mtime, pack: null }; }
  }
  return loaded.pack;
}

export function productLinks() {
  const out = {};
  for (const [code, l] of Object.entries(pack()?.links || {})) {
    const id = /^(\d{4}w?)(\+|$)/.exec(String(l?.p || ''));
    if (id) out[code] = id[1];
  }
  return out;
}

export const itemRules = () => pack()?.items || {};
export const mediaSays = () => pack()?.says || {};

export function photoFor(name, category = '') {
  const p = pack();
  if (!p) return null;
  const code = (String(name || '').match(/^\s*(\d{5})\b/) || [])[1];
  const rule = code ? ruleFor(p.items[code], name) : null;
  if (rule) return rule.file ? `/rp/${rule.file}` : null;
  if (code && p.codes[code]) return `/rp/${p.codes[code]}`;
  const group = String(category || '').toLowerCase();
  const hit = group && p.words.find((w) => w.res.every((re) => re.test(group)));
  return hit ? `/rp/${hit.file}` : null;
}
