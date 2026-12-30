// More photos and a 3D model for a product: put them in <data>/media/<item code>/ (jpg, png, webp, glb).
// Pictures show in the order of their file names. No folder: the product's own photo is enough.
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './db.mjs';

const SAFE = /^[a-z0-9][a-z0-9 ._-]{0,100}$/i;
const root = () => path.join(DATA_DIR, 'media');
const ok = (v) => SAFE.test(v || '') && !String(v).includes('..');

export function mediaFor(p) {
  const out = { photos: [], models: [] }, code = String(p?.item_code ?? '').trim();
  if (!ok(code)) return out;
  let files = []; try { files = readdirSync(path.join(root(), code)).filter(ok).sort(); } catch { return out; }
  const url = (f) => `/media/${encodeURIComponent(code)}/${encodeURIComponent(f)}`;
  for (const f of files) {
    if (/\.(jpe?g|png|webp)$/i.test(f)) out.photos.push({ src: url(f), big: url(f) });
    else if (/\.glb$/i.test(f)) out.models.push({ id: f, name: f.replace(/\.glb$/i, ''), src: url(f) });
  }
  return out;
}

export function mediaFile(code, name) {
  if (!ok(code) || !ok(name) || !/\.(jpe?g|png|webp|glb)$/i.test(name)) return null;
  const f = path.join(root(), code, name);
  try { return statSync(f).isFile() ? f : null; } catch { return null; }
}
