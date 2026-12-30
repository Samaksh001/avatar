import type {
  OrdersListResponse, OrderDetailResponse, OrderOverview, StockItemSearchResponse, PriceLookupResponse,
  PriceLookupBatchResponse, ProductStatusLookupResponse, CreateOrderPayload, CreateOrderResponse, OrderActionResponse,
  PartialApproveItemInput, OrderAuditResponse, OrderAsk, OrderPaymentCheck, OrderSeen, TallyOrderDetailResponse, PickCatalogueResponse,
} from '../../types/orderManagement';
import { getToken } from './iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';

const BASE = '/api/orders';

async function get<T>(path: string, params?: Record<string, any>, signal?: AbortSignal): Promise<T> {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  const qs = sp.toString();
  const token = getToken();
  const res = await fetch(`${BASE}${path}${qs ? '?' + qs : ''}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, signal });
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw Object.assign(new Error(b.error || `${res.status}`), { status: res.status }); }
  return res.json();
}
async function post<T>(path: string, body: any): Promise<T> {
  const token = getToken();
  const res = await fetch(`${BASE}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() }, body: JSON.stringify(body) });
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw Object.assign(new Error(b.error || `${res.status}`), { status: res.status }); }
  return res.json();
}

export type AskUser = (ask: OrderAsk) => Promise<boolean>;
const askInBrowser: AskUser = async (a) => typeof window !== 'undefined' && window.confirm([a.title, a.body, a.lines.slice(0, 12).map((l) => `• ${l}`).join('\n'), `${a.yes}?`].join('\n\n'));
/** Posts, puts each question of the server to the user, and posts again with the answers. */
async function postAsking(path: string, body: any, ask: AskUser = askInBrowser): Promise<any> {
  const confirmed: string[] = [];
  for (;;) {
    const r = await post<OrderActionResponse>(path, { ...body, confirmed });
    const open = (r?.asks || []).filter((a) => !confirmed.includes(a.kind));
    if (!r?.needsConfirm || !open.length) return r;
    for (const a of open) {
      if (!(await ask(a))) return { ok: false, error: `Nothing was changed: ${a.title}.`, cancelled: true };
      confirmed.push(a.kind);
    }
  }
}

export const orderManagementRepo = {
  overview: (firm: string) => get<OrderOverview>('/overview', { firm }),
  list: (params: { firm: string; status?: string; salesman?: string; retailer?: string; search?: string; withTally?: boolean }) => get<OrdersListResponse>('', { ...params, withTally: params.withTally ? '1' : undefined }),
  tallyOrder: (key: string, firm: string) => get<TallyOrderDetailResponse>('/tally-order', { key, firm }),
  detail: (id: number, firm: string) => get<OrderDetailResponse>(`/${id}`, { firm }),
  auditLog: (firm: string, limit?: number) => get<OrderAuditResponse>('/audit-log', { firm, limit }),

  stockItemSearch: (firm: string, search: string, signal?: AbortSignal, elsewhere = false) => get<StockItemSearchResponse>('/stock-items', { firm, search, elsewhere: elsewhere ? '1' : undefined }, signal),
  priceLookup: (firm: string, itemName: string) => get<PriceLookupResponse>('/price-lookup', { firm, itemName }),
  priceLookupBatch: (firm: string, itemNames: string[], retailerLedgerName?: string) => post<PriceLookupBatchResponse>('/price-lookup-batch', { firm, itemNames, ...(retailerLedgerName ? { retailerLedgerName } : {}) }),
  pickCatalogue: (firm: string) => get<PickCatalogueResponse>('/pick-catalogue', { firm }),
  productStatusLookup: (firm: string, itemName: string) => get<ProductStatusLookupResponse>('/product-status', { firm, itemName }),

  create: (payload: CreateOrderPayload) => post<CreateOrderResponse>('', payload),
  submit: (id: number, firm: string) => post<OrderActionResponse>(`/${id}/submit`, { firm }),
  approve: async (id: number, firm: string, note?: string, opts?: { sendToTally?: boolean; overrideReason?: string; ask?: AskUser; seen?: OrderSeen }) => {
    const { ask, ...sendOpts } = opts || {};
    const r: any = await postAsking(`/${id}/approve`, { firm, note, ...sendOpts }, ask);
    if (r?.tallyWaits) r.tallyMessage = r.tallyWaits;
    const t = r?.tally;
    if (t && !t.pending && typeof window !== 'undefined') {
      const failed = t.ok === false || t.recorded === 'Failed' || (t.status && t.status >= 400);
      const vno = t.tallyVoucherNumber || t.voucherNumber || t.result?.voucherNumber || '';
      r.tallyMessage = t.pending
        ? 'Approved. Tally is busy, so the sales order is still on its way; the order shows "In Tally" by itself when it gets there.'
        : failed ? `Approved, but the sales order did not reach Tally: ${t.error || 'see the order'}. Send it again from the order.`
          : `Approved and sent to Tally as a sales order${vno ? ` (${vno})` : ''}.`;
      r.tallyFailed = !!failed && !t.pending;
    }
    return r as OrderActionResponse & { tallyMessage?: string; tallyFailed?: boolean; cancelled?: boolean };
  },
  partialApprove: (id: number, firm: string, items: PartialApproveItemInput[], note?: string, overrideReason?: string, ask?: AskUser, seen?: OrderSeen): Promise<OrderActionResponse> => postAsking(`/${id}/partial-approve`, { firm, items, note, overrideReason, seen }, ask),
  creditAhead: (firm: string, retailer: string, amount: number) => get<{ ok: boolean; check?: OrderPaymentCheck }>('/credit-ahead', { firm, retailer, amount }),
  reject: (id: number, firm: string, reason: string, shopMessage?: string) => post<OrderActionResponse>(`/${id}/reject`, { firm, reason, shopMessage }),
  reopen: (id: number, firm: string, reason?: string) => post<OrderActionResponse>(`/${id}/reopen`, { firm, reason }),
  detailWithShop: (id: number, firm: string) => get<OrderDetailResponse>(`/${id}`, { firm, shop: '1' }),
  hold: (id: number, firm: string, reason: string) => post<OrderActionResponse>(`/${id}/hold`, { firm, reason, shopReads: true }),
  addNote: (id: number, firm: string, note: string) => post<OrderActionResponse>(`/${id}/note`, { firm, note }),
  releaseHold: (id: number, firm: string, note?: string, ask?: AskUser): Promise<OrderActionResponse> => postAsking(`/${id}/release-hold`, { firm, note }, ask),
  cancel: (id: number, firm: string, reason: string, shopMessage?: string) => post<OrderActionResponse>(`/${id}/cancel`, { firm, reason, shopMessage }),
  editItem: (id: number, firm: string, itemId: number, patch: { quantity?: number; rate?: number; stockItemName?: string }, ask?: AskUser): Promise<OrderActionResponse> => postAsking(`/${id}/items/${itemId}`, { firm, ...patch }, ask),
  sendToDispatch: (id: number, firm: string, overrideReason?: string) => post<OrderActionResponse>(`/${id}/send-to-dispatch`, { firm, overrideReason }),
  recordTallyExport: (id: number, firm: string, status: 'Exported' | 'Failed', voucherNumber?: string) => post<OrderActionResponse>(`/${id}/tally-export-status`, { firm, status, voucherNumber }),

  catalogTree: (firm: string) => get<CatalogTree>('/catalog/tree', { firm }),
  catalogItems: (firm: string, p: { brand?: string; category?: string; sub?: string; search?: string }) => get<CatalogItemsResponse>('/catalog/items', { firm, ...p }),

  tallyDryRun: (id: number, firm: string, overrides?: TallyPushOverrides) => post<any>(`/${id}/tally-dry-run`, { firm, ...(overrides || {}) }),
  tallyPush: (id: number, firm: string, overrides?: TallyPushOverrides & { forceReExport?: boolean; forceReason?: string }) => post<any>(`/${id}/tally-push`, { firm, ...(overrides || {}) }),
  tallySend: (id: number, firm: string, opts?: { forceReExport?: boolean; forceReason?: string; again?: boolean }) => post<TallySendResult>(`/${id}/tally-send`, { firm, ...(opts || {}) }),
  tallyProgress: (id: number, firm: string) => get<TallyProgress>(`/${id}/tally-progress`, { firm }),
  tallyExportAttempts: (id: number, firm: string) => get<{ ok: boolean; rows: TallyExportAttempt[] }>(`/${id}/tally-export-attempts`, { firm }),
  tallyExportInfo: (id: number, firm: string) => get<TallyExportInfo>(`/${id}/tally-export-info`, { firm }),
  tallyReadiness: (firm: string) => getAbsolute<TallyReadiness>(`/api/tally-export/tally-readiness?firm=${encodeURIComponent(firm)}`),
};

async function getAbsolute<T>(path: string): Promise<T> {
  const token = getToken();
  const res = await fetch(path, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw Object.assign(new Error(b.error || `${res.status}`), { status: res.status }); }
  return res.json();
}

export interface TallyExportAttempt {
  id: number; order_id: number; idempotency_key: string; source_order_id: string; stage: 'dry_run' | 'push';
  status: 'pending' | 'success' | 'failed' | 'uncertain'; tally_open: number | null; voucher_number: string | null;
  error_message: string | null; force_re_export: number; force_reason: string | null; author: string | null;
  created_at: string; resolved_at: string | null;
}
export interface TallyExportInfo {
  ok: boolean; exported?: boolean; tallyVoucherNumber?: string; pushedAt?: string; mirrorVoucherNumber?: string;
  tally?: {
    voucherType: string; voucherDate: string; optional: boolean | null; created: number; altered: number; errors: number;
    masterId: string; confirmedAt: string; indexCheckedAt: string;
    seen: { voucherNumber: string; voucherType: string; date: string; masterId: string; lastSeenAt: string; lastSyncedAt: string } | null;
  } | null;
}
export interface TallyReadiness {
  ok: boolean; open: boolean; host?: string; port?: number; selectedCompany?: string | null; lastSyncTime?: string | null; reason?: string | null;
}

export type TallySendResult ={ ok: boolean; queued?: boolean; alreadyExported?: boolean; blocked?: boolean; voucherNumber?: string | null; error?: string };
export type TallyProgress = { ok: boolean; state: 'none' | 'sending' | 'exported' | 'failed'; since?: string; pickedUp?: boolean; voucherNumber?: string | null; error?: string | null; at?: string | null };

export interface TallyPushOverrides {
  salesLedgerName?: string;
  godown?: string;
  buyerName?: string;
  effectiveDate?: string; 
}

export interface CatalogSub { sub: string; itemCount: number }
export interface CatalogCategory { category: string; itemCount: number; subs: CatalogSub[] }
export interface CatalogBrand { brand: string; itemCount: number; categories: CatalogCategory[] }
export interface CatalogTree { brands: CatalogBrand[] }
export interface CatalogItemRow { name: string; firm: string; brand: string; category: string; sub: string; unit: string;  rate: number | null; closingQty: number | null; soldQty: number; lastSaleDate: string }
export interface CatalogItemsResponse { total: number; rows: CatalogItemRow[] }
