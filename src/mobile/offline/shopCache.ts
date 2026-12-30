
const KEEP_MS = 3 * 60_000;
const MAX_SHOPS = 5;
const MAX_RECENT = 8;

type Kept = { at: number; answer: Promise<unknown> };
const shops = new Map<string, Map<string, Kept>>();

export function shopCall<T>(shop: string, call: string, run: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const calls = shops.get(shop) || new Map<string, Kept>();
  shops.delete(shop);
  shops.set(shop, calls);
  while (shops.size > MAX_SHOPS) shops.delete(shops.keys().next().value as string);
  const kept = calls.get(call);
  if (kept && now - kept.at < KEEP_MS) return kept.answer as Promise<T>;
  const answer = run().catch((e) => { if (calls.get(call)?.answer === answer) calls.delete(call); throw e; });
  calls.set(call, { at: now, answer });
  return answer;
}

export function forgetShop(shop: string): void {
  shops.delete(shop);
}

export interface RecentShop { id: string; ledgerName: string; firm: string }
const recentKey = (userId: number, firm: string) => `avatar-mobile-recent-shops-v1:${userId}:${firm}`;

export function rememberShopOpened(userId: number | undefined, firm: string, shop: RecentShop): void {
  if (!userId || !firm || firm === '__combined__' || !shop?.id || !shop.ledgerName) return;
  try {
    const list = recentShops(userId, firm).filter((s) => s.id !== shop.id);
    list.unshift({ id: shop.id, ledgerName: shop.ledgerName, firm: shop.firm || firm });
    localStorage.setItem(recentKey(userId, firm), JSON.stringify(list.slice(0, MAX_RECENT)));
  } catch {  }
}

export function recentShops(userId: number | undefined, firm: string): RecentShop[] {
  if (!userId || !firm) return [];
  try {
    const list = JSON.parse(localStorage.getItem(recentKey(userId, firm)) || '[]');
    return Array.isArray(list) ? list.filter((s) => s && typeof s.id === 'string' && typeof s.ledgerName === 'string').slice(0, MAX_RECENT) : [];
  } catch { return []; }
}

export function forgetAllShops(): void {
  shops.clear();
}
