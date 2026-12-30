import { discoverCompanies, getDb, mtimeOf } from '../db.mjs';
import { loadSettings } from '../../config.mjs';
import { normName, todayIndiaYmd } from '../util.mjs';
import { PRICE_ROWS_SQL, keepFrom, levelsOn, rateOn, slabsOf } from './levelRate.mjs';

const cache = new Map(); 

function text(field) {
  if (field == null) return null;
  if (typeof field === 'string') return field;
  if (typeof field === 'object' && '#text' in field) return field['#text'];
  return null;
}
function parseRate(rateText) {
  if (!rateText) return null;
  const n = Number(String(rateText).split('/')[0].replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}
function asArray(x) { return x == null ? [] : Array.isArray(x) ? x : [x]; }

function build(meta) {
  const db = getDb(meta.dbPath);
  const levelRows = db.prepare('SELECT price_level_name FROM price_levels ORDER BY price_level_name').all();
  const levels = levelRows.map((r) => r.price_level_name).filter(Boolean);

  const today = todayIndiaYmd();
  const byItem = new Map();
  const itemRows = db.prepare(PRICE_ROWS_SQL).all();
  for (const row of itemRows) {
    let parsed;
    try { parsed = JSON.parse(row.raw_json); } catch { continue; }
    const entries = asArray(parsed['FULLPRICELIST.LIST']);
    if (!entries.length) continue;
    const byLevel = new Map();
    for (const entry of entries) {
      const level = text(entry.PRICELEVEL);
      const date = text(entry.DATE);
      const slabs = slabsOf(entry['PRICELEVELLIST.LIST'], text, parseRate);
      if (!level || !date || !slabs.length) continue;
      const key = level.toLowerCase().trim();
      const first = slabs[0];
      const all = byLevel.get(key) || [];
      all.push({ rate: first.rate, listRate: first.listRate, discountPct: first.discountPct, asOfDate: date, level, ...(slabs.length > 1 ? { slabs } : {}) });
      byLevel.set(key, all);
    }
    for (const [key, all] of byLevel) byLevel.set(key, keepFrom(all, today));
    if (byLevel.size) byItem.set(normName(row.item_name), byLevel);
  }
  const used = new Map();
  for (const byLevel of byItem.values()) for (const k of byLevel.keys()) used.set(k, (used.get(k) || 0) + 1);
  const levelOrder = [...used.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k);
  return { levels, byItem, levelOrder };
}

export const REBUILD_EVERY_MS = 10 * 60_000;
export function shouldRebuild(hit, mtime, now) {
  if (!hit) return true;
  if (hit.mtime === mtime) return false;
  return now - hit.builtAt >= REBUILD_EVERY_MS;
}

const LOOK_AGAIN_MS = 1000;
function forCompany(key) {
  const hit = cache.get(key);
  if (hit && Math.abs(Date.now() - hit.lookedAt) < LOOK_AGAIN_MS) return hit.data;
  const { dataPath } = loadSettings();
  const { companies } = discoverCompanies(dataPath);
  const meta = companies.find((c) => c.key === key);
  if (!meta) return { levels: [], byItem: new Map(), levelOrder: [] };
  const mt = mtimeOf(meta.dbPath);
  if (!shouldRebuild(hit, mt, Date.now())) { hit.lookedAt = Date.now(); return hit.data; }
  let data;
  try { data = build(meta); } catch (e) { if (!hit) throw e; hit.lookedAt = Date.now(); return hit.data; }
  cache.set(key, { mtime: mt, builtAt: Date.now(), lookedAt: Date.now(), data });
  return data;
}

export function itemPrices({ firm, itemName }) {
  if (!itemName) return [];
  return itemPricesReader(firm)(itemName);
}
export function itemPricesReader(firm) {
  if (!firm || firm === '__combined__') return () => [];
  const { byItem, levelOrder = [] } = forCompany(firm);
  const today = todayIndiaYmd();
  return (itemName) => orderPrices(levelsOn(byItem.get(normName(itemName)), today), levelOrder);
}
export function orderPrices(levels, levelOrder = []) {
  if (!levels) return [];
  const rank = new Map(levelOrder.map((k, i) => [k, i]));
  return [...levels.entries()]
    .sort((a, b) => (rank.get(a[0]) ?? 999) - (rank.get(b[0]) ?? 999) || a[0].localeCompare(b[0]))
    .map(([, v]) => ({ level: v.level, rate: v.rate, asOfDate: v.asOfDate }));
}

export function listPriceLevels(firm) {
  const { dataPath } = loadSettings();
  const { companies } = discoverCompanies(dataPath);
  const keys = !firm || firm === '__combined__' ? companies.map((c) => c.key) : [firm];
  const rows = [];
  for (const key of keys) {
    const meta = companies.find((c) => c.key === key);
    if (!meta) continue;
    for (const name of forCompany(key).levels) rows.push({ name, firm: meta.name });
  }
  return rows;
}

export function getItemPriceAtLevel({ firm, itemName, priceLevel }) {
  if (!firm || firm === '__combined__' || !itemName || !priceLevel) return null;
  const { byItem } = forCompany(firm);
  const levels = byItem.get(normName(itemName));
  if (!levels) return null;
  return rateOn(levels.get(priceLevel.toLowerCase().trim()), todayIndiaYmd()) || null;
}

export function tallyLevelRate({ firm, itemName, priceLevel }) {
  if (!firm || firm === '__combined__') return undefined;
  return forCompany(firm).byItem.size ? getItemPriceAtLevel({ firm, itemName, priceLevel }) : undefined;
}
