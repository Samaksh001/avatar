// The pages in public/, sent with the company's own words and colour in them (lib/brand.mjs).
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brand, brandVersion, boxSvg, fill, iconSvg, logoSvg, recolour } from './brand.mjs';

const PUB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const FILLED = /\.(html|js|css|webmanifest)$/i;
const kept = new Map();

export const finish = (text) => recolour(fill(text));
export function sendPage(res, name) {
  const file = path.join(PUB, name);
  let body;
  try {
    const mtime = statSync(file).mtimeMs, c = kept.get(file);
    brand();
    if (c && c.mtime === mtime && c.v === brandVersion()) body = c.body;
    else { body = finish(readFileSync(file, 'utf8')); kept.set(file, { mtime, v: brandVersion(), body }); }
  } catch { return false; }
  res.type(path.extname(name) === '.webmanifest' ? 'application/manifest+json' : path.extname(name)).set('Cache-Control', 'no-cache').send(body);
  return true;
}
/** Text files get the company's words; everything else is left to express.static. */
export function filledFiles(req, res, next) {
  if (!['GET', 'HEAD'].includes(req.method) || !FILLED.test(req.path) || req.path.startsWith('/js/vendor/')) return next();
  let name; try { name = path.posix.normalize(decodeURIComponent(req.path)); } catch { return next(); }
  if (!/^\/[\w./-]+$/.test(name) || name.includes('..') || !sendPage(res, name.slice(1))) next();
}
const svg = (res, body, maxAge) => res.type('svg').set('Cache-Control', maxAge ? `public, max-age=${maxAge}` : 'no-cache').set('Content-Security-Policy', "default-src 'none'; img-src data:; style-src 'unsafe-inline'").send(body);
export function pictures(app) {
  app.get('/icon.svg', (req, res) => svg(res, iconSvg()));
  app.get('/looks/logo.svg', (req, res) => svg(res, logoSvg()));
  app.get('/looks/logo-white.svg', (req, res) => svg(res, logoSvg(true)));
  app.get('/looks/box.svg', (req, res) => svg(res, boxSvg(String(req.query.n || '').slice(0, 60)), 86400));
}
