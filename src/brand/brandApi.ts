import { getToken } from '../data/repositories/iamRepo';

export interface BrandLine { name: string; qty: number; unit: string; rate: number; amount: number }
export interface BrandSum { name: string; unit?: string; qty: number; amount: number; firm?: string }
export interface BrandBill { book: string; id: number; no: string; date: string; kind: 'Bill' | 'Return'; total: number; own: number }
export interface BrandHome { name: string; brands: string[]; companies: string[]; today: number; month: number; lastMonth: number; topItems: BrandSum[]; topShops: (BrandSum & { firm: string })[] }
export interface BrandShop { firm: string; name: string; amount: number; month: number; last: string }
export interface BrandShopDetail { firm: string; name: string; items: BrandSum[]; bills: BrandBill[]; locked: number }
export interface BrandBillDetail extends BrandBill { firm: string; shop: string; items: BrandLine[]; locked: number }
export interface BrandStatement { firm: string; name: string; brands: string[]; from: string; to: string; rows: (BrandBill & { items: BrandLine[] })[]; own: number; total: number }
export interface BrandStockRow { firm: string; name: string; group: string; unit: string; qty: number }
export interface BrandOrder { id: number; no: string; firm: string; shop: string; date: string; status: string; items: BrandLine[]; locked: number }

async function call<T>(path: string, params: Record<string, string> = {}, body?: unknown): Promise<T> {
  const token = getToken();
  const qs = new URLSearchParams(params).toString();
  const res = await fetch(`/api/brand/${path}${qs ? `?${qs}` : ''}`, {
    method: body ? 'POST' : 'GET', cache: 'no-store',
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) throw Object.assign(new Error(data.error || `Could not load (${res.status})`), { status: res.status });
  return data as T;
}
export interface OrderBody { company: string; shop: string; items: { name: string; qty: number }[]; note?: string; requestId?: string }
export const brandApi = {
  home: () => call<BrandHome>('home'),
  shops: () => call<{ rows: BrandShop[] }>('shops'),
  shop: (company: string, shop: string) => call<BrandShopDetail>('shop', { company, shop }),
  bill: (book: string, id: number) => call<BrandBillDetail>('bill', { book, id: String(id) }),
  statement: (company: string, shop: string, from: string, to: string) => call<BrandStatement>('statement', { company, shop, from, to }),
  stock: () => call<{ rows: BrandStockRow[] }>('stock'),
  orders: () => call<{ rows: BrandOrder[] }>('orders'),
  quote: (body: OrderBody) => call<{ items: BrandLine[] }>('quote', {}, body),
  place: (body: OrderBody) => call<{ orderNumber: string }>('orders', {}, body),
};
