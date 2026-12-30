import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { DATA_ROOT } from '../appPaths.mjs';
import { itemRules, mediaSays, productLinks } from './retailerPhotos.mjs';

export const MEDIA_DIR = path.join(DATA_ROOT, 'product-media');
const LIST = path.join(MEDIA_DIR, 'product-media.json');
const PHOTOS = path.join(MEDIA_DIR, 'product-photos.json');
const NAME = /^[\w-]+(\/[\w-]+)*\.(mp4|jpg|glb|webp)(\?v=\w+)?$/;
const SIMILAR = path.join(MEDIA_DIR, 'product-similar.json');
const MAX_PHOTOS = 12;
const SITE_LOOKS = () => process.env.AVATAR_SITE_LOOKS || '/srv/www/avatar-group/current/look-list.json';
const LOOKS_HOLD = path.join(MEDIA_DIR, 'site-looks-hold.json');
const siteLooks = () => {
  const held = new Set((read(LOOKS_HOLD)?.ids || []).map(String));
  return new Set((read(SITE_LOOKS())?.ids || []).map(String).filter((id) => !held.has(id)));
};

let keptPages = { key: '', has: new Map() };
function pageHas(id) {
  const list = SITE_LOOKS();
  let key = '';
  try { key = `${fs.realpathSync(list)}|${fs.statSync(list).mtimeMs}`; } catch { return []; }
  if (keptPages.key !== key) keptPages = { key, has: new Map() };
  if (!keptPages.has.has(id)) {
    let page = '';
    try { page = fs.readFileSync(path.join(path.dirname(list), 'look', String(id), 'index.html'), 'utf8'); } catch {  }
    keptPages.has.set(id, [page.includes('.mp4') && 'film', page.includes('.glb') && '3D view'].filter(Boolean));
  }
  return keptPages.has.get(id);
}

const keptFiles = new Map();
function read(file) {
  let mtime = 0;
  try { mtime = fs.statSync(file).mtimeMs; } catch { return null; }
  let kept = keptFiles.get(file);
  if (kept?.mtime !== mtime) {
    try { kept = { mtime, list: JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { kept = { mtime, list: null }; }
    keptFiles.set(file, kept);
  }
  return kept.list;
}

const url = (file) => (NAME.test(String(file || '')) ? `/pf/${file}` : null);
function film(f) {
  const src = url(f?.file);
  return src ? { src, poster: url(f.poster), seconds: Number(f.seconds) || 0 } : null;
}

function photosOf(rows) {
  if (!Array.isArray(rows)) return [];
  return rows.filter((p) => /\.webp$/.test(String(p?.file || '')) && p.small === p.file.replace(/\.webp$/, '-s.webp'))
    .map((p) => url(p.file)).filter(Boolean).slice(0, MAX_PHOTOS);
}

export function productMedia() {
  const l = read(LIST);
  const more = read(PHOTOS)?.photos;
  const products = {};
  const codes = {};
  const items = {};
  const similar = {};
  if (l || more) {
    const says = mediaSays();
    const web = siteLooks();
    const has = (id) => {
      if (!products[id]) {
        const f = l?.films?.[id];
        const look = film(f?.look);
        const detail = film(f?.detail);
        const model = url(l?.models?.[id]?.file);
        const photos = photosOf(more?.[id]);
        if (!look && !detail && !model && !photos.length) return false;
        products[id] = { ...(look ? { look } : {}), ...(detail ? { detail } : {}), ...(model ? { model } : {}), ...(says[id] ? { says: says[id] } : {}), ...(photos.length ? { photos } : {}), ...(web.has(id) ? { web: 1, webHas: pageHas(id) } : {}) };
      }
      return true;
    };
    for (const [code, id] of Object.entries(productLinks())) if (has(id)) codes[code] = id;
    for (const [code, rules] of Object.entries(itemRules())) {
      items[code] = rules.map((r) => ({ ...(r.re ? { re: r.re } : {}), ...(r.p && r.m !== 'none' && has(r.p) ? { p: r.p } : {}), ...(r.m ? { m: r.m } : {}) }));
    }
    for (const [code, rules] of Object.entries(read(SIMILAR)?.similar || {})) {
      const kept = Array.isArray(rules) && rules.filter((r) => r?.p && has(r.p)).map((r) => ({ ...(r.re ? { re: r.re } : {}), p: r.p, ...(r.s ? { s: String(r.s) } : {}) }));
      if (kept && (kept.length || !rules.length)) similar[code] = kept;
    }
  }
  return { codes, products, items, similar };
}

export function registerProductMedia(app, { wrap }) {
  app.get('/api/price-book/media', wrap(() => productMedia()));
  app.use('/pf', (_req, res, next) => { res.setHeader('X-Robots-Tag', 'noindex'); next(); },
    express.static(path.join(MEDIA_DIR, 'files'), { maxAge: '30d', fallthrough: false, index: false }));
}
