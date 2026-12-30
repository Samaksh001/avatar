import fs from 'node:fs';
import { normName, isAvatarItem } from './util.mjs';
import { booksInUse } from './priceBook/engine.mjs';
import { firmCore, firmLabel } from './priceBook/firms.mjs';
import * as PriceBook from './priceBook/store.mjs';

const codeOf = (name) => { const m = /^\s*([A-Z]{2,5}-?\d{2,6}|\d{5})\b/i.exec(String(name || '')); return m ? m[1].toUpperCase() : ''; };

export function sourcesFromFiles({ seriesJson, photosJson, studio }) {
  const variants = [];
  for (const [family, list] of Object.entries(seriesJson || {})) for (const s of list) for (const v of s.variants || []) variants.push({ family, series: s.slug, seriesName: s.name, code: v.code ? String(v.code).toUpperCase() : null, name: v.name });
  const sets = (photosJson?.sets || []).map((s) => ({ slug: s.slug, name: s.name, family: s.family, series: s.series, studioIds: [...new Set((s.images || []).map((i) => (/^(\d{3,5})-/.exec(i.f) || [])[1]).filter(Boolean))].map(Number) }));
  return { website: { variants, sets }, studio: (studio || []).map((p) => ({ id: Number(p.id), name: p.name, sku: p.sku || null, status: p.status || null })), at: new Date().toISOString() };
}

const LOCAL = { series: process.env.AVATAR_PRODUCT_SERIES || '', photos: process.env.AVATAR_PRODUCT_PHOTOS || '', studioDb: process.env.AVATAR_STUDIO_DB || '' };
async function localSources() {
  if (!fs.existsSync(LOCAL.series) || !fs.existsSync(LOCAL.photos)) return null;
  let studio = [];
  try {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(LOCAL.studioDb, { readOnly: true });
    studio = db.prepare('SELECT id, name, sku, status FROM products WHERE deleted_at IS NULL').all();
    db.close();
  } catch { studio = []; }
  return sourcesFromFiles({ seriesJson: JSON.parse(fs.readFileSync(LOCAL.series, 'utf8')), photosJson: JSON.parse(fs.readFileSync(LOCAL.photos, 'utf8')), studio });
}

export function saveSources(snapshot) {
  if (!snapshot?.website?.variants || !Array.isArray(snapshot?.studio)) throw new Error('Send { website: { variants, sets }, studio: [...] } (scripts/export-product-sources.mjs makes it).');
  PriceBook.setSetting('productSources', { ...snapshot, at: snapshot.at || new Date().toISOString() });
  return { ok: true, variants: snapshot.website.variants.length, sets: snapshot.website.sets?.length || 0, studio: snapshot.studio.length };
}
export async function sources() {
  return PriceBook.getSetting('productSources', null) || (await localSources());
}

const ymdDaysAgo = (d) => new Date(Date.now() - d * 864e5).toISOString().slice(0, 10).replace(/-/g, '');

export async function buildLinks() {
  const src = await sources();
  const { used } = booksInUse();
  const since = ymdDaysAgo(365);
  const records = new Map(); 
  const rec = (code) => {
    if (!records.has(code)) records.set(code, { code, tally: [], book: [], website: [], studio: [], sold12m: 0 });
    return records.get(code);
  };
  const sold = new Map();
  for (const wh of used) for (const it of wh.items) if (it.cls === 'SALES' && it.date >= since) { const k = `${wh.name}\u001f${it.name}`; sold.set(k, (sold.get(k) || 0) + it.mag); }
  for (const wh of used) for (const meta of wh.itemMeta.values()) {
    const code = codeOf(meta.name);
    if (!code || !isAvatarItem(meta)) continue;
    const value = Math.round(sold.get(`${wh.name}\u001f${meta.name}`) || 0);
    const r = rec(code);
    r.tally.push({ firm: firmLabel(firmCore(wh.name)), company: wh.name, name: meta.name, sold12m: value });
    r.sold12m += value;
  }
  for (const p of PriceBook.listProducts()) if (p.code) rec(p.code.toUpperCase()).book.push({ id: p.id, sheet: p.sheet, section: p.section, name: p.name, rlp: p.rlp });
  const studioById = new Map((src?.studio || []).map((s) => [s.id, s]));
  const studioBySeries = new Map();
  for (const s of src?.website?.sets || []) {
    const k = `${s.family}\u001f${s.series || ''}`;
    if (!studioBySeries.has(k)) studioBySeries.set(k, new Set());
    for (const id of s.studioIds) studioBySeries.get(k).add(id);
  }
  const studioUsed = new Set();
  for (const v of src?.website?.variants || []) {
    if (!v.code) continue;
    const r = rec(v.code);
    r.website.push({ family: v.family, series: v.series, name: v.name, url: `/products/${v.family}` });
    for (const id of studioBySeries.get(`${v.family}\u001f${v.series}`) || []) {
      studioUsed.add(id);
      if (!r.studio.some((x) => x.id === id)) r.studio.push({ id, name: studioById.get(id)?.name || null });
    }
  }
  const all = [...records.values()].sort((a, b) => b.sold12m - a.sold12m || a.code.localeCompare(b.code));
  const slim = (r) => ({ code: r.code, name: r.book[0]?.name || r.tally[0]?.name || r.website[0]?.name || '', sold12m: r.sold12m, inTally: r.tally.length > 0, inBook: r.book.length > 0, onWebsite: r.website.length > 0, inStudio: r.studio.length > 0 });
  const gaps = {
    soldNoWebsite: all.filter((r) => r.sold12m > 0 && !r.website.length).map(slim),
    soldNoStudio: all.filter((r) => r.sold12m > 0 && !r.studio.length).map(slim),
    tallyNoBook: all.filter((r) => r.tally.length && !r.book.length).map(slim),
    websiteNoTally: all.filter((r) => r.website.length && !r.tally.length).map(slim),
    bookNoTally: all.filter((r) => r.book.length && !r.tally.length).map(slim),
    studioNotOnWebsite: (src?.studio || []).filter((s) => !studioUsed.has(s.id) && !/test|verification|backup/i.test(s.name)).map((s) => ({ id: s.id, name: s.name, status: s.status })),
  };
  return {
    sources: src ? { at: src.at, websiteVariants: src.website.variants.length, websiteSets: src.website.sets.length, studioProducts: src.studio.length } : null,
    counts: { codes: all.length, inTally: all.filter((r) => r.tally.length).length, inBook: all.filter((r) => r.book.length).length, onWebsite: all.filter((r) => r.website.length).length, inStudio: all.filter((r) => r.studio.length).length, ...Object.fromEntries(Object.entries(gaps).map(([k, v]) => [k, v.length])) },
    records: all,
    gaps,
  };
}
