import { resolveWarehouses } from './warehouse.mjs';
import { normName } from './util.mjs';
import { placeOf } from './serviceRouting.mjs';

const cache = new Map(); 
const KEEP_MS = 6 * 60 * 60 * 1000;

export function shopTown(firm, ledgerName) {
  const key = `${firm}::${normName(ledgerName)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.city;
  let city = '';
  try {
    const wh = resolveWarehouses(firm || '__combined__').find((w) => w.ledgerByName?.get?.(normName(ledgerName)));
    const led = wh?.ledgerByName.get(normName(ledgerName));
    const p = placeOf({ address: led?.address || '', name: ledgerName });
    city = p.city || p.district || '';
  } catch { city = ''; }
  cache.set(key, { city, at: Date.now() });
  return city;
}

export function withShopTown(rows) {
  return rows.map((r) => ({ ...r, city: shopTown(r.firm, r.retailer_ledger_name) }));
}

export function ymdParam(v) {
  const s = String(v || '').replace(/-/g, '');
  return /^\d{8}$/.test(s) ? s : undefined;
}
