import { isShopAccount } from './shopLedger.mjs';
import { isOwnFirmName } from './ownFirm.mjs';
import { normName } from './util.mjs';

export const COMPANY_ROLE = 'Company Salesman';
export const isCompanySalesman = (user) => user?.role === COMPANY_ROLE;

const NOT_BRANDS = new Set(['', 'ungrouped', 'primary']);
export function brandKey(name) {
  const k = String(name ?? '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
  return NOT_BRANDS.has(k) ? '' : k;
}
export const brandKeysOf = (user) => new Set((user?.brandAccess || []).map(brandKey).filter(Boolean));

const OPEN = [
  ['GET', /^\/auth\/me$/], ['POST', /^\/auth\/login$/], ['POST', /^\/auth\/logout$/], ['GET', /^\/auth\/offline-key$/],
  ['POST', /^\/auth\/change-password$/], ['GET', /^\/public\/brand$/],
  ['GET', /^\/me\/preferences$/], ['POST', /^\/me\/preferences$/],
  ['GET', /^\/brand\/(home|shops|shop|bill|statement|stock|orders)$/],
  ['POST', /^\/brand\/(quote|orders)$/],
];
export function brandGate(req, res, next) {
  if (!isCompanySalesman(req.user)) return next();
  const path = String(req.path || '');
  if (OPEN.some(([method, re]) => method === req.method && re.test(path))) return next();
  return res.status(403).json({ error: 'This login shows only its own company\'s items.' });
}

export function brandList(whs) {
  const found = new Map();
  for (const wh of whs || []) for (const m of wh.itemMeta?.values?.() || []) {
    const key = brandKey(m.rootStockGroup);
    if (!key) continue;
    const b = found.get(key) || { key, name: m.rootStockGroup, items: 0 };
    b.items++; found.set(key, b);
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

const COUNTED = new Set(['SALES', 'CREDIT_NOTE']);
const isShopParty = (wh, party) => {
  const l = wh.ledgers?.get(normName(party));
  return !!l && isShopAccount(l) && !isOwnFirmName(l.name || party);
};
const kept = new WeakMap();
export function brandLines(wh, keys) {
  let byBrand = kept.get(wh);
  if (!byBrand) {
    byBrand = new Map();
    const shops = new Map();
    for (const it of wh.items || []) {
      if (!COUNTED.has(it.cls)) continue;
      const key = brandKey(it.rootStockGroup);
      if (!key) continue;
      if (!shops.has(it.party)) shops.set(it.party, isShopParty(wh, it.party));
      if (!shops.get(it.party)) continue;
      if (!byBrand.has(key)) byBrand.set(key, []);
      byBrand.get(key).push(it);
    }
    kept.set(wh, byBrand);
  }
  return [...keys].flatMap((k) => byBrand.get(k) || []);
}
export const isOwnLine = (it, keys) => keys.has(brandKey(it?.rootStockGroup));
export function brandItems(wh, keys) {
  const out = new Map();
  for (const [k, m] of wh.itemMeta || []) if (keys.has(brandKey(m.rootStockGroup))) out.set(k, m);
  return out;
}
