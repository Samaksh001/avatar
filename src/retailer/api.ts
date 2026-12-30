import type { AgentAction, AgentReply } from '../components/AgentChat';
import { indiaYmd } from '../utils/indiaDate';

const KEY = 'avatar.retailer.token';

export const getToken = (): string | null => { try { return localStorage.getItem(KEY); } catch { return null; } };
export const setToken = (t: string | null) => { try { if (t) localStorage.setItem(KEY, t); else localStorage.removeItem(KEY); } catch {  } };

export class SignedOut extends Error {}

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const token = getToken();
  const res = await fetch(`/api/retailer${path}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data: any = null;
  try { data = await res.json(); } catch { data = null; }
  if (res.status === 401 && path !== '/login') { setToken(null); throw new SignedOut('Please sign in again.'); }
  if (!res.ok || data?.ok === false) throw Object.assign(new Error((!data?.error || /^internal server error$/i.test(data.error)) && res.status >= 500 ? 'Avatar is not answering just now. Try again in a minute.' : data?.error || `Something went wrong (${res.status}).`), { data });
  return data as T;
}

async function upload<T>(path: string, file: Blob): Promise<T> {
  const token = getToken();
  const res = await fetch(`/api/retailer${path}`, { method: 'POST', headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/octet-stream' }, body: file });
  let data: any = null;
  try { data = await res.json(); } catch { data = null; }
  if (res.status === 401) { setToken(null); throw new SignedOut('Please sign in again.'); }
  if (!res.ok || data?.ok === false) throw new Error(data?.error || (res.status === 413 ? 'The file is too big.' : `Something went wrong (${res.status}).`));
  return data as T;
}

export interface BalanceAnswer { id: number; status: string; balance: number; asOf: string; at: string; by: string; number: string; said: number | null }
export interface BalanceConfirm { balance: number; today: string; last: BalanceAnswer | null; rows: BalanceAnswer[]; done: boolean; capacities: string[]; terms: { id: number; title: string; text: string; reviewed: boolean } | null }
export interface Account {
  shop: string; company: string; firm: string; address: string; gstin: string; mobile: string;
  balance: number; creditLimit: number | null; availableCredit: number | null; /** sent orders not on a bill yet, already taken off the credit left */ notBilled?: { count: number; value: number }; lastBillDate: string;
  billedThisYear: number; avatarThisYear: number; categoriesBought: number; avatarCategoriesBought: number; asOf: string;
  orderWhatsApp?: string;
}
export interface OrderItem { name: string; ordered: number; approved: number; unit: string; rate: number; amount: number; status: string; /** pieces the office confirmed, when that is less than asked on this order */ confirmed?: number; sent?: number; short?: number }
export interface ShopDispatch {
  status: string; stage: string; statusLine: string; toCome: string; orderedQty: number; sentQty: number; leftQty: number;
  transporterName: string; lrNumber: string; vehicleNumber: string; expectedDeliveryDate: string; dispatchedAt: string; deliveredAt: string;
}
export interface Order { id: number; number: string; date: string; status: string; stage: string; orderStage?: string; progress?: OrderProgress | null; dispatch?: ShopDispatch | null; total: number; qty: number; plusGst?: boolean; partConfirmed?: { got: number; asked: number }; items: OrderItem[]; hold?: OrderHoldNote; placedBy?: string; reason?: string }
export interface OrderHoldNote { reason: string; amount: number; since: string | null; kind: 'order' | 'shop' }
export interface OrderProgress { key: string; text: string; billNo: string; billDate: string; sure: string; transporter: string; lr: string }
export interface ShortLine { bill: string; billKey: string; date: string; item: string; ordered: number; sent: number; short: number; value: number; status: string }
export interface Bill { id: number; no: string; type: string; date: string; amount: number; due?: number; dispatch?: 'sent' | 'to_send' | 'not_sent'; transporter?: string; lr?: string; vehicle?: string; heldFor?: string }
export interface Scheme { id: number; name: string; on: string; onType: string; target: number; gift: string; from: string; to: string }
export interface CatItem { n: string; b: string; c: string; k?: string; u: string; s: 0 | 1; /** 1 = our own brand */ o?: 0 | 1; a?: 0 | 1; p?: string; f?: string; g?: string; w?: string }
export interface LearnAnswer { t: string; q: string; a: string; hi: string; k: string; fams: string[]; std: string }
export interface LearnFamily { slug: string; division: string; name: string; line: string; body: string; uses: string[]; keywords: string[]; image: string | null; gallery: string[] }
export interface Learn { topics: { slug: string; name: string; hindi: string; blurb: string; group: string }[]; answers: LearnAnswer[]; families: LearnFamily[]; divisions: { slug: string; name: string; short: string; tagline: string }[] }
export interface Promo { id: number; kind: 'product' | 'offer' | 'news'; title: string; body: string | null; family: string | null; item: string | null; image: string | null; link: string | null }
export interface VoucherDetail { voucher: { no: string; type: string; cls: string; date: string; amount: number; mag?: number; ref?: string }; items: { name: string; qty: number; unit: string; rate: number; amount: number }[]; rows?: { name: string; amount: number }[] }
export type Paper = 'invoice' | 'credit' | 'debit';
export interface SupportRequest {
  reference: string; kind: 'complaint' | 'warranty'; product: string; problem: string; billNo: string; stage: string; date: string; updated: string;
  happyCode?: string;
  centre?: string; centrePhone?: string; centreCity?: string; centreContact?: string; technician?: string;
  visitOn?: string; dueBy?: string; closedOn?: string; closingNote?: string; steps?: { on: string; text: string }[];
}
export interface BillInvoice { lines: { name: string; qty: number; unit: string; rate: number; disc: number; amount: number }[]; itemsTotal: number; charges: { name: string; amount: number }[]; total: number }
export interface PayInfo {
  amount: number; balance: number; company: string;
  upiMax?: number; capped?: number; asOf?: string;
  upi: { id: string; payee: string; link: string; qr: string } | null;
  bank: { payee: string; bankName: string; account: string; ifsc: string } | null;
  contact: { phone: string; mobile: string; email: string; whatsapp: string };
}
export interface OnlinePayment { id: number; ref: string; test: boolean; amount: number; status: 'unknown' | 'open' | 'paid' | 'expired' | 'cancelled' | 'failed'; url: string; by: string; at: string; expiresAt: string; paidAt: string; method: string; paymentId: string; entered: boolean; receiptNo: string }
export interface OnlinePay { on: boolean; test?: boolean; max?: number; rows: OnlinePayment[] }
export interface ShopPromise { id: number; amount: number; date: string; status: string; paid: number; madeBy: string; made: string; note: string }
export interface ShopMessage { id: number; side: 'shop' | 'staff'; author: string; body: string; adRequestId: number | null; at: string }
export interface AdRequest { id: number; itemType: string; note: string; status: string; answer: string; at: string; issuedOn: string }
export interface RetailerNotice { id: number; title: string; body: string; link: string | null; created_at: string }
export type BetterKind = 'price' | 'quality';
export interface BetterReport {
  id: number; reference: string; kind: BetterKind; status: string; stage: string;
  competitorBrand: string; competitorProduct: string; ourItem: string; competitorRate: number | null; ourRate: number | null;
  whereSeen: string; note: string; message: string; matchedRate: number | null; matchedUntil: string | null; outcome: string; productSentAt: string | null;
  media: { id: number; kind: 'bill' | 'photo' | 'video'; bytes: number }[];
  steps: { stage: string; message: string; at: string }[]; created: string; updated: string;
}
export interface Catalogue { shop: string; company: string; items: CatItem[]; usual: { n: string; q: number; p: number }[]; brands: string[]; asOf: string; avatarOnly?: boolean; otherBrandWords?: string[] }

export interface RetailerUpdate { kind: 'order' | 'billed' | 'dispatched' | 'payment' | 'replacement' | 'complaint' | 'note'; date: string; title: string; body?: string | null; ref?: string | null; lr?: string | null; transporter?: string | null; expected?: string | null; posted?: boolean }

export const api = {
  login: (login: string, password: string) => call<{ token: string; expiresAt: string }>('POST', '/login', { login, password }),
  logout: () => call<{ ok: true }>('POST', '/logout', {}),
  me: () => call<{ login: string; account: Account; language?: string }>('GET', '/me'),
  scanSso: () => call<{ url: string }>('GET', '/scan-sso'),
  home: () => call<{ account: Account; openOrders: Order[]; shortages: { count: number; value: number }; recentBills: Bill[]; schemes: Scheme[] }>('GET', '/home'),
  catalogue: () => call<Catalogue>('GET', '/catalogue'),
  prices: (names: string[]) => call<{ prices: Record<string, number>; gst?: Record<string, number>; matched?: Record<string, { until: string; reference: string }> }>('POST', '/prices', { names }),
  placeOrder: (requestId: string, items: { name: string; qty: number }[], note: string, confirm = false) => call<{ orderNumber: string; repeated: boolean }>('POST', '/orders', { requestId, items, note, ...(confirm ? { confirm: true } : {}) }),
  orders: () => call<{ rows: Order[] }>('GET', '/orders'),
  orderProgress: (ids: number[]) => call<{ rows: { id: number; status: string; stage: string; progress: OrderProgress | null }[] }>('GET', `/orders/progress?ids=${ids.map(Number).filter(Number.isFinite).join(',')}`),
  shortages: () => call<{ rows: ShortLine[] }>('GET', '/shortages'),
  bills: (from: string, to: string) => call<{ rows: Bill[]; range: { from: string; to: string } }>('GET', `/bills?from=${from}&to=${to}`),
  bill: (id: number) => call<{ bill: VoucherDetail; invoice?: BillInvoice | null; paper?: Paper | null }>('GET', `/bills/${id}`),
  billPdf: async (id: number): Promise<Uint8Array> => {
    const token = getToken();
    const res = await fetch(`/api/retailer/bills/${id}/invoice.pdf`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (res.status === 401) { setToken(null); throw new SignedOut('Please sign in again.'); }
    if (!res.ok) { const data = await res.json().catch(() => null); throw new Error(data?.error || 'Could not make the bill PDF.'); }
    return new Uint8Array(await res.arrayBuffer());
  },
  learn: () => call<Learn>('GET', '/learn'),
  promos: () => call<{ rows: Promo[] }>('GET', '/promos'),
  profile: () => call<{ profile: Record<string, any>; consentAt: string | null; complete: number }>('GET', '/profile'),
  saveProfile: (profile: Record<string, any>, consent: boolean) => call<{ profile: Record<string, any>; consentAt: string | null; complete: number }>('POST', '/profile', { profile, consent }),
  logSearch: (query: string, results: number, from: string) => call<{ ok: true }>('POST', '/search-log', { query, results, from }),
  statement: (from: string, to: string) => call<{ statement: any; shop: string; company: string; range: { from: string; to: string } }>('GET', `/statement?from=${from}&to=${to}`),
  promise: (amount: number, date: string, note: string, extra?: { confirmOver?: boolean; overReason?: string }) => call<{ ok: true }>('POST', '/promise', { amount, date, note, ...(extra || {}) }),
  pay: (amount?: number) => call<PayInfo>('GET', `/pay${amount && amount > 0 ? `?amount=${amount}` : ''}`),
  payOnline: () => call<OnlinePay>('GET', '/pay-online'),
  startPayOnline: (amount: string, seen: number[]) => call<{ payment: OnlinePayment; alreadyPaid?: boolean }>('POST', '/pay-online', { amount, seen }),
  checkPayOnline: (id: number) => call<{ payment: OnlinePayment }>('POST', `/pay-online/${id}/check`, {}),
  balanceConfirm: () => call<BalanceConfirm>('GET', '/balance-confirm'),
  answerBalance: (body: { answer: 'yes' | 'no'; seen: number; name: string; capacity: string; accepted: boolean; note: string; amount: number | null }) => call<{ state: BalanceConfirm }>('POST', '/balance-confirm', body),
  promises: () => call<{ rows: ShopPromise[] }>('GET', '/promises'),
  updates: () => call<{ rows: RetailerUpdate[] }>('GET', '/updates'),
  notifications: (after = 0) => call<{ rows: RetailerNotice[] }>('GET', `/notifications?after=${after}`),
  support: () => call<{ rows: SupportRequest[] }>('GET', '/support'),
  sendSupport: (body: { kind: 'complaint' | 'warranty'; product: string; problem: string; billNo: string; photos: { mime: string; base64: string }[] }) => call<{ reference: string; photos: number }>('POST', '/support', body),
  messages: () => call<{ rows: ShopMessage[] }>('GET', '/messages'),
  sendMessage: (body: string) => call<{ message: ShopMessage }>('POST', '/messages', { body }),
  adRequests: () => call<{ rows: AdRequest[]; types: string[] }>('GET', '/ad-requests'),
  askForAd: (itemType: string, note: string) => call<{ request: AdRequest }>('POST', '/ad-requests', { itemType, note }),
  assistant: (messages: { role: 'user' | 'assistant'; content: string; products?: string[] }[]) => call<AgentReply>('POST', '/assistant', { messages }),
  assistantConfirm: (action: AgentAction) => call<{ ok: boolean; error?: string; needConfirm?: string }>('POST', '/assistant/confirm', { action }),
  better: () => call<{ rows: BetterReport[] }>('GET', '/better'),
  startBetter: (body: { kind: BetterKind; competitorBrand: string; competitorProduct: string; ourItem: string; competitorRate: number | null; whereSeen: string; note: string }) => call<{ id: number; reference: string }>('POST', '/better', body),
  addBetterFile: (id: number, kind: 'bill' | 'photo' | 'video', file: Blob) => upload<{ mediaId: number }>(`/better/${id}/media?kind=${kind}`, file),
  sendBetter: (id: number) => call<{ reference: string }>('POST', `/better/${id}/send`, {}),
  betterProductSent: (id: number, note: string) => call<{ ok: true }>('POST', `/better/${id}/product-sent`, { note }),
  withdrawBetter: (id: number) => call<{ ok: true }>('POST', `/better/${id}/withdraw`, {}),
  avatar: () => call<{ range: { categories: { category: string; items: number; buys: boolean; value: number }[]; buying: number; total: number }; schemes: Scheme[]; items: CatItem[] }>('GET', '/avatar'),
};

export function fyToDate(): { from: string; to: string } {
  const to = indiaYmd();
  const y = Number(to.slice(0, 4)); const m = Number(to.slice(4, 6));
  return { from: `${m >= 4 ? y : y - 1}0401`, to };
}
export function monthsBack(n: number): { from: string; to: string } {
  const to = indiaYmd();
  const back = Number(to.slice(0, 4)) * 12 + Number(to.slice(4, 6)) - 1 - (n - 1);
  return { from: `${Math.floor(back / 12)}${String((back % 12) + 1).padStart(2, '0')}01`, to };
}
