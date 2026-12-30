import { readMeta, readSaved } from './apiCache';
import type { PickRate } from '../pickCart';

interface ShopRates { level: string | null; own: Record<string, number> }
interface LevelRates { level: string | null; rates: Record<string, number>; any: Record<string, { rate: number; src: string }> }
const path = (kind: 'shop' | 'level', firm: string, retailer: string) => `/api/offline/${kind}-rates?${new URLSearchParams({ firm, retailer })}`;

export function rateFrom(name: string, shop: ShopRates, level: LevelRates | null, listRate: number): PickRate | null {
  const onLevel = level && shop.level && level.level === shop.level ? level.rates[name] : 0;
  if (onLevel && onLevel > 0) return { rate: onLevel, level: shop.level, src: 'tally_price_level' };
  if (shop.level && level?.level !== shop.level) return null;
  if (shop.own[name] > 0) return { rate: shop.own[name], level: null, src: 'last_billed_rate' };
  if (listRate > 0) return { rate: listRate, level: null, src: shop.level ? 'default_price_list_no_level_rate' : 'default_price_list' };
  const any = level?.any[name];
  return any ? { rate: any.rate, level: null, src: any.src } : null;
}

interface Kept { shop: ShopRates; level: LevelRates | null; list: Map<string, number> }
let last: { key: string; at: number; answer: Promise<Kept | null> } | null = null;
function ratesOf(firm: string, retailer: string) {
  const key = `${firm}|${retailer}`;
  if (last?.key === key && Date.now() - last.at < 60_000) return last.answer;
  const answer = (async (): Promise<Kept | null> => {
    const shop = (await readSaved<ShopRates>(path('shop', firm, retailer)))?.data;
    if (!shop) return null;
    const via = (await readMeta<Record<string, string>>(`levels:${firm}`))?.[shop.level || ''];
    const rows = (await readSaved<{ rows?: { name: string; rate?: number }[] }>(`/api/orders/pick-catalogue?${new URLSearchParams({ firm })}`))?.data.rows || [];
    return { shop, list: new Map(rows.map((r) => [r.name, Number(r.rate) || 0])), level: via ? (await readSaved<LevelRates>(path('level', firm, via)))?.data || null : null };
  })().catch(() => null);
  last = { key, at: Date.now(), answer };
  return answer;
}

export async function savedShopRates(firm: string, retailer: string, names: string[]): Promise<Record<string, PickRate>> {
  const got = await ratesOf(firm, retailer);
  const out: Record<string, PickRate> = {};
  if (got) for (const n of names) { const r = rateFrom(n, got.shop, got.level, got.list.get(n) || 0); if (r) out[n] = r; }
  return out;
}
