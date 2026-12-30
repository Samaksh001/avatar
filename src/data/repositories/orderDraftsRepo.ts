import type { OrderPaymentCheck } from '../../types/orderManagement';
import { getToken } from './iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';

const BASE = '/api/order-drafts';

async function get<T>(path: string, params?: Record<string, any>): Promise<T> {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  const qs = sp.toString();
  const token = getToken();
  const res = await fetch(`${BASE}${path}${qs ? '?' + qs : ''}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw Object.assign(new Error(b.error || `${res.status}`), { status: res.status }); }
  return res.json();
}
async function post<T>(path: string, body: any): Promise<T> {
  const token = getToken();
  const res = await fetch(`${BASE}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() }, body: JSON.stringify(body) });
  const parsed = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(parsed.error || `${res.status}`), { status: res.status });
  return parsed;
}

export interface DraftCandidate { name: string; group: string; unit: string; closingQty: number; rate: number; score: number; method: string; brand: string | null }
export interface DraftLine {
  lineId: number; originalText: string; interpretedText: string;
  matchedItem: { name: string; group: string; unit: string } | null;
  itemKey: string | null; itemCode: string | null; brand: string | null;
  requestedQty: number | null; normalizedQty: number | null; unit: string | null;
  resolvedPrice: number | null; priceLevel: string | null; priceSource: string | null;
  availableStock: number | null; stockFreshness: string | null;
  confidence: 'High' | 'Medium' | 'Low' | 'None'; matchReason: string | null;
  warnings: string[]; validationErrors: string[]; candidates: DraftCandidate[];
  checks?: { kind: 'rate' | 'qty' | 'product' | 'return'; text: string; rate?: number }[]; whichOne?: number; isReturn?: boolean;
  correctionState: 'none' | 'corrected' | 'remembered' | 'not_remembered' | 'removed';
  removed: boolean;
}
export interface OrderDraft {
  id: number; source_channel: string; source_reference: string | null; firm: string;
  retailer_ledger_id: string | null; retailer_ledger_name: string | null; salesman: string | null;
  created_by: string | null; raw_input: string; parse_version: number;
  status: 'draft' | 'needs_correction' | 'ready' | 'submitted' | 'cancelled';
  linked_order_id: number | null; note: string | null; created_at: string; updated_at: string;
  lines: DraftLine[];
}
export interface TypedOrderPreviewLine { said: string; product: string | null; qty: number; unit: string; rate: number; amount: number; sure: boolean; flags: string[]; info?: string[] }
export interface TypedOrderPreview { ok: boolean; error?: string; lines?: TypedOrderPreviewLine[]; total?: number; unsure?: number;
  /** Lines typed, lines that were read as a note, and the shop's credit with this order on top. */
  typed?: number; notes?: string[]; credit?: OrderPaymentCheck | null }
export interface DraftAuditRow { id: number; draft_id: number; action: string; author: string | null; detail_json: string | null; created_at: string }

export const orderDraftsRepo = {
  list: (params: { firm?: string; status?: string; mine?: boolean; sourceChannel?: string }) =>
    get<{ rows: OrderDraft[] }>('', { ...params, mine: params.mine ? '1' : undefined }),
  get: (id: number) => get<{ ok: boolean; draft?: OrderDraft; error?: string }>(`/${id}`),
  audit: (id: number) => get<{ rows: DraftAuditRow[] }>(`/${id}/audit`),

  create: (payload: { firm: string; retailerLedgerName?: string; retailerLedgerId?: string; salesman?: string; text: string; sourceChannel?: string; sourceReference?: string; note?: string }) =>
    post<{ ok: boolean; draftId?: number; draft?: OrderDraft; error?: string }>('', payload),
  preview: (payload: { firm: string; retailerLedgerName?: string; text: string }) =>
    post<TypedOrderPreview>('/preview', payload),
  createFromPastedChat: (payload: { firm: string; text: string; sourceChannel?: string; sourceReference?: string }) =>
    post<{ ok: boolean; drafts?: OrderDraft[]; notRead?: string[]; error?: string }>('/paste-chat', payload),

  correctLine: (draftId: number, lineId: number, patch: { chosenItemName?: string; quantity?: number; unit?: string; remove?: boolean; restore?: boolean; remember?: boolean }) =>
    post<{ ok: boolean; status?: string; line?: DraftLine; error?: string }>(`/${draftId}/lines/${lineId}/correct`, patch),
  setRetailer: (draftId: number, retailerLedgerName: string, retailerLedgerId?: string) =>
    post<{ ok: boolean; draft?: OrderDraft; error?: string }>(`/${draftId}/retailer`, { retailerLedgerName, retailerLedgerId }),
  submit: (draftId: number, acknowledgeWarnings = false, quick = false) =>
    post<{ ok: boolean; orderId?: number; orderNumber?: string; alreadyCreated?: boolean; blockingErrors?: string[]; blockingLineIds?: number[]; warnings?: string[]; requiresAcknowledgement?: boolean; error?: string }>(`/${draftId}/submit`, { acknowledgeWarnings, quick }),
  discard: (draftId: number, note?: string) =>
    post<{ ok: boolean; error?: string }>(`/${draftId}/discard`, { note }),
};
