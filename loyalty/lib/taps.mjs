import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { brand } from './brand.mjs';

const KINDS = new Set(['wa', 'call']);
const KEEP_DAYS = 400, MAX_PAGES = 400;
const BOT = /bot|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit/i;
// Only the company's own website may count its taps here.
const ownSite = (origin) => { try { const w = new URL(brand().website), o = new URL(String(origin || '')); const host = (u) => u.hostname.replace(/^www\./, ''); return o.protocol === w.protocol && host(o) === host(w); } catch { return false; } };
export const istDay = (now = Date.now()) => new Date(now + 330 * 60e3).toISOString().slice(0, 10);
const read = (file) => { try { const j = JSON.parse(readFileSync(file, 'utf8')); return j && typeof j.days === 'object' && j.days ? j : null; } catch { return null; } };

/** The body as the page sends it: "wa /products/x". Null when it is anything else. */
export function parseTap(body) {
  const m = /^(wa|call) (\/[a-z0-9\-/_.]{0,120})$/i.exec(String(body || '').trim());
  return m && KINDS.has(m[1].toLowerCase()) ? { kind: m[1].toLowerCase(), page: m[2].toLowerCase().replace(/\/+$/, '') || '/' } : null;
}
export function addTap(file, tap, now = Date.now()) {
  // a damaged file is set aside, never written over
  if (existsSync(file) && !read(file)) renameSync(file, `${file}.damaged-${now}`);
  const j = read(file) || { since: istDay(now), days: {} };
  const d = (j.days[istDay(now)] ||= { wa: 0, call: 0, pages: {} });
  d[tap.kind] = (d[tap.kind] || 0) + 1;
  const page = d.pages[tap.page] || Object.keys(d.pages).length < MAX_PAGES ? tap.page : '(other)';
  (d.pages[page] ||= { wa: 0, call: 0 })[tap.kind] += 1;
  for (const day of Object.keys(j.days).sort().slice(0, -KEEP_DAYS)) delete j.days[day];
  j.updatedAt = new Date(now).toISOString();
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(`${file}.tmp`, JSON.stringify(j)); renameSync(`${file}.tmp`, file);
  return d;
}
/** POST /t/tap. Always answers 204, so it tells a stranger nothing and never disturbs the page. */
export function tapRoute(file, limit) {
  return (req, res) => {
    try {
      const tap = parseTap(typeof req.body === 'string' ? req.body : '');
      if (tap && ownSite(req.headers.origin) && !BOT.test(String(req.headers['user-agent'] || ''))) {
        limit(`tap:${req.ip}`, 20, 3600e3); limit('tap:all', 3000, 3600e3);
        addTap(file, tap);
      }
    } catch (e) { if (!e.status) console.error('[tap]', e.message); }
    res.status(204).end();
  };
}
