// Where to buy. Two sources, the first that has shops wins:
//   <data>/shops.json   { made, shops: [{ name, town, district, lat, lng, phone, address, ranges: ['Fans', ...] }] }
//   the joined shops that are approved and gave their place, only when the admin switched it on (Rules page).
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { DATA_DIR, settings } from './db.mjs';

const clean = (v, n = 120) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

// { made, from, ranges: [{slug, name}], towns: [{ town, district, lat, lng, shops: [{ name, phone, address, ranges }] }] }
export function townsFrom(d) {
  const by = new Map(), ranges = new Set();
  for (const s of Array.isArray(d?.shops) ? d.shops : []) {
    const lat = Number(s?.lat), lng = Number(s?.lng);
    if (!s?.name || !s.town || !Number.isFinite(lat) || !Number.isFinite(lng) || (!lat && !lng)) continue;
    const key = `${clean(s.town, 60)}|${clean(s.district, 60)}`.toLowerCase();
    if (!by.has(key)) by.set(key, { town: clean(s.town, 60), district: clean(s.district, 60), lat: +lat.toFixed(4), lng: +lng.toFixed(4), shops: [] });
    const own = [...new Set((Array.isArray(s.ranges) ? s.ranges : []).map((r) => clean(r, 40)).filter(Boolean))].slice(0, 12);
    own.forEach((r) => ranges.add(r));
    by.get(key).shops.push({ name: clean(s.name), phone: String(s.phone || '').replace(/[^\d+]/g, '').slice(0, 15), address: clean(s.address, 160), ranges: own });
  }
  const towns = [...by.values()];
  for (const t of towns) t.shops.sort((a, b) => b.ranges.length - a.ranges.length || a.name.localeCompare(b.name));
  return { made: clean(d?.made, 20), ranges: [...ranges].slice(0, 12).map((name) => ({ slug: name, name })), towns, count: towns.reduce((n, t) => n + t.shops.length, 0) };
}

let cache = null;
export function shopList(d) {
  const file = process.env.SCAN_SHOPS_FILE || path.join(DATA_DIR, 'shops.json');
  try {
    const mtime = statSync(file).mtimeMs;
    if (cache?.file !== file || cache.mtime !== mtime) cache = { file, mtime, out: { ...townsFrom(JSON.parse(readFileSync(file, 'utf8'))), from: 'file' } };
    if (cache.out.towns.length) return cache.out;
  } catch { /* no file */ }
  if (Number(settings(d).showJoinedShops) !== 1) return { made: '', from: 'none', count: 0, ranges: [], towns: [] };
  const shops = d.prepare("SELECT shop_name name, town, lat, lng, phone FROM users WHERE role IN ('retailer','partner') AND status='approved' AND deleted_at IS NULL AND shop_name<>'' AND town<>'' AND lat IS NOT NULL").all();
  return { ...townsFrom({ shops: shops.map((s) => ({ ...s, phone: /^\d{10}$/.test(s.phone) ? s.phone : '' })) }), from: 'joined' };
}
