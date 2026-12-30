import type { RetailerOverview, RetailerListResponse, RetailerDetailResponse } from '../../types/retailer';
import { getToken } from './iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';

const BASE = '/api/retailers';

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

export interface RetailerListParams {
  firm: string; search?: string; salesman?: string; riskLevel?: string; activity?: string;
  penetration?: string; minOutstanding?: number; maxOutstanding?: number; sort?: string; limit?: number; offset?: number;
  oldBooks?: 1; 
  scope?: 'mine' | 'all';
}

export interface UnpaidBill { bill: string; date: string | null; dueDate: string | null; amount: number; ageDays: number | null; overdueDays: number; overdue: boolean }
export interface UnpaidBillsResponse { ok: boolean; error?: string; notYourParty?: boolean; hasBillData?: boolean; bills?: UnpaidBill[]; billTotal?: number; overdueTotal?: number; onAccount?: number }

export interface ShopAccountBill { bill: string; date: string; dueDate: string; opening: number; pending: number; ageDays: number; overdueDays: number; firm: string; voucherId: number; narration?: string; parts: { narration?: string; date: string; amount: number; firm: string; voucherId: number; type: string; no: string }[] }
export interface ShopAccountEntry { date: string; no: string; type: string; debit: number; credit: number;  balance?: number; firm: string; voucherId: number; narration?: string }
export interface ShopAccountSlabs { notDue: number; d0: number; d30: number; d60: number; d90: number }
export interface ShopAccountResponse {
  ok: boolean; error?: string; firm: string; ledgerName: string; asOf: string; entries: ShopAccountEntry[]; bills: ShopAccountBill[]; byBill: ShopAccountSlabs; byDue: ShopAccountSlabs;
  onAccount: number; openingTotal: number; pendingTotal: number; overdueTotal: number; total: number; hasBills: boolean; unknownBills: number;
  months: { year: string; opening: number; debit: number; credit: number; closing: number; rows: { month: string; debit: number; credit: number; closing: number | null }[] };
}

const RETAILER_PAGE = 1000;

export interface CelebrationRow { firm: string; retailerLedgerName: string; type: 'Birthday' | 'Anniversary'; date: string; nextOccurrence: string; daysAway: number }

export interface StaffOnlinePayment { id: number; ref: string; test: boolean; amount: number; status: string; url: string; qr?: string; by: string; at: string; expiresAt: string; paidAt: string; method: string; entered: boolean; receiptNo: string }

export const retailerRepo = {
  overview: (firm: string, range?: { from: string; to: string } | null) =>
    get<RetailerOverview>('/overview', { firm, ...(range ? { from: range.from, to: range.to } : {}) }),
  list: (p: RetailerListParams, signal?: AbortSignal) => get<RetailerListResponse>('', p, signal),
  listAll: async (p: Omit<RetailerListParams, 'limit' | 'offset'>, signal?: AbortSignal): Promise<RetailerListResponse> => {
    const { firm, ...rest } = p;
    const first = await get<RetailerListResponse>('', { firm, limit: RETAILER_PAGE, ...rest }, signal);
    const total = Number(first?.total) || 0;
    if (!first?.rows || first.rows.length >= total || first.rows.length < RETAILER_PAGE) return first;
    const offsets: number[] = [];
    for (let off = RETAILER_PAGE; off < total; off += RETAILER_PAGE) offsets.push(off);
    const pages = await Promise.all(offsets.map((offset) => get<RetailerListResponse>('', { firm, limit: RETAILER_PAGE, ...rest, offset }, signal)));
    const seen = new Set<string>();
    const rows = [first, ...pages].flatMap((page) => page?.rows || []).filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
    return { ...first, rows };
  },
  detail: (id: string, firm?: string) => get<RetailerDetailResponse>(`/${id}`, { firm }),
  account: (id: string) => get<ShopAccountResponse>(`/${id}/account`),
  unpaidBills: (id: string) => get<UnpaidBillsResponse>(`/${id}/unpaid-bills`),
  sellThese: (id: string) => get<{ ok: boolean; error?: string; offers?: { offer: string; why: string; atStake: number | null; kind: string }[]; note?: string }>(`/${id}/sell-these`),
  onlinePay: (id: string) => get<{ on: boolean; test?: boolean; max?: number; rows: StaffOnlinePayment[] }>(`/${id}/online-pay`),
  startOnlinePay: (id: string, amount: string, seen: number[]) => post<{ payment: StaffOnlinePayment; alreadyPaid?: boolean }>(`/${id}/online-pay`, { amount, seen }),
  checkOnlinePay: (id: string, payId: number) => post<{ payment: StaffOnlinePayment }>(`/${id}/online-pay/${payId}/check`, {}),
  saveProfile: (id: string, patch: Record<string, any>) => post<{ ok: boolean; error?: string }>(`/${id}/profile`, patch),
  addNote: (id: string, note: string, author?: string) => post<{ ok: boolean; error?: string }>(`/${id}/notes`, { note, author }),
  addTag: (id: string, tag: string) => post<{ ok: boolean }>(`/${id}/tags`, { tag }),
  removeTag: (id: string, tag: string) => post<{ ok: boolean }>(`/${id}/tags/delete`, { tag }),
  celebrations: (firm: string, withinDays?: number) => get<{ rows: CelebrationRow[] }>('/celebrations', { firm, withinDays }),

  getScoreOverride: (id: string) => get<{ ok: boolean; override: ScoreOverride | null }>(`/${id}/score-override`),
  setScoreOverride: (id: string, patch: ScoreOverridePatch) => post<{ ok: boolean; override?: ScoreOverride }>(`/${id}/score-override`, patch),
  clearScoreOverride: (id: string, fields?: string[]) => post<{ ok: boolean }>(`/${id}/score-override/clear`, { fields }),
  bulkSetScoreOverride: (ids: string[], patch: ScoreOverridePatch) => post<{ ok: boolean; count: number }>('/score-override/bulk', { ids, patch }),
  getScoreWeights: (firm?: string) => get<{ ok: boolean; weights: ScoreWeights; defaults: ScoreWeights }>('/score-weights', { firm }),
  setScoreWeights: (patch: Partial<ScoreWeights> & { note?: string }) => post<{ ok: boolean; weights: ScoreWeights }>('/score-weights', patch),
  scoreWeightsHistory: (limit?: number, firm?: string) => get<{ ok: boolean; rows: FormulaVersion<ScoreWeights>[] }>('/score-weights/history', { limit, firm }),
  rollbackScoreWeights: (versionId: number) => post<{ ok: boolean; weights?: ScoreWeights; error?: string }>('/score-weights/rollback', { versionId }),
  previewScoreWeights: (firm: string, weights: Partial<ScoreWeights>, limit?: number) =>
    post<{ ok: boolean; totalRetailers: number; rows: { ledgerName: string; firm: string; riskBefore: number; riskAfter: number; opportunityBefore: number; opportunityAfter: number; creditLimitBefore: number | null; creditLimitAfter: number | null }[] }>('/score-weights/preview', { firm, weights, limit }),

  previewBulkFormula: (ids: string[], field: BulkFormulaField, operation: BulkFormulaOperation, amount?: number) =>
    post<{ ok: boolean; error?: string; field?: string; label?: string; operation?: string; amount?: number | null; preview?: BulkFormulaPreviewRow[] }>('/bulk-formula/preview', { ids, field, operation, amount }),
  applyBulkFormula: (ids: string[], field: BulkFormulaField, operation: BulkFormulaOperation, amount: number | undefined, note: string | undefined) =>
    post<{ ok: boolean; error?: string; batchId?: string; field?: string; operation?: string; count?: number }>('/bulk-formula/apply', { ids, field, operation, amount, note }),
  rollbackBulkFormulaBatch: (batchId: string) => post<{ ok: boolean; error?: string; count?: number }>(`/bulk-formula/rollback/${encodeURIComponent(batchId)}`, {}),
  listBulkFormulaBatches: (limit: number | undefined, firm: string) => get<{ ok: boolean; batches: BulkFormulaBatch[]; fields: string[]; operations: string[] }>('/bulk-formula/batches', { limit, firm }),

  downloadFormulaExport: async (field: BulkFormulaField, format: 'csv' | 'xlsx', firm?: string) => {
    const token = getToken();
    const sp = new URLSearchParams({ format, ...(firm ? { firm } : {}) });
    const res = await fetch(`${BASE}/formula-export/${field}?${sp.toString()}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) { const body = await res.json().catch(() => ({})); throw Object.assign(new Error(body.error || `${res.status}`), { status: res.status }); }
    const disposition = res.headers.get('Content-Disposition') || '';
    const filenameMatch = disposition.match(/filename="([^"]+)"/);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filenameMatch?.[1] || `${field}-export.${format}`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
  downloadFormulaImportTemplate: async (field: BulkFormulaField) => {
    const token = getToken();
    const res = await fetch(`${BASE}/formula-export/${field}/template`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) { const body = await res.json().catch(() => ({})); throw Object.assign(new Error(body.error || `${res.status}`), { status: res.status }); }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = (res.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/)?.[1] || 'Empty sheet to fill.xlsx';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
  validateFormulaImport: async (field: BulkFormulaField, file: File) => {
    const token = getToken();
    const form = new FormData();
    form.append('file', file);
    const res = await fetch(`${BASE}/formula-import/${field}/validate`, { method: 'POST', headers: token ? { Authorization: `Bearer ${token}`, ...cloudCsrfHeader() } : cloudCsrfHeader(), body: form });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.ok === false) throw Object.assign(new Error(json.error || `${res.status}`), { status: res.status });
    return json as { ok: true; field: string; label: string; rows: FormulaImportRow[]; validCount: number; changeCount: number; errorCount: number };
  },
  applyFormulaImport: (field: BulkFormulaField, rows: { firm: string; ledgerName: string; overrideValueRaw: any; reason?: string }[]) =>
    post<{ ok: boolean; error?: string; batchId?: string; field?: string; count?: number }>(`/formula-import/${field}/apply`, { rows }),
  formulaImportExportLog: (limit?: number) => get<{ ok: boolean; rows: FormulaImportExportLogRow[] }>('/formula-import-export/log', { limit }),

  formulaHistory: (filters: { firm?: string; ledgerName?: string; field?: BulkFormulaField; dateFrom?: string; dateTo?: string; limit?: number }) =>
    get<{ ok: boolean; rows: FormulaHistoryRow[] }>('/formula-history', filters),
  downloadFormulaHistory: async (format: 'csv' | 'xlsx', filters: { firm?: string; ledgerName?: string; field?: BulkFormulaField; dateFrom?: string; dateTo?: string }) => {
    const token = getToken();
    const sp = new URLSearchParams({ format, ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) as Record<string, string> });
    const res = await fetch(`${BASE}/formula-history/export?${sp.toString()}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) { const body = await res.json().catch(() => ({})); throw Object.assign(new Error(body.error || `${res.status}`), { status: res.status }); }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `formula-history.${format}`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  formulaSnapshots: (filters: { firm?: string; ledgerName?: string; field?: BulkFormulaField; dateFrom?: string; dateTo?: string; limit?: number }) =>
    get<{ ok: boolean; rows: FormulaSnapshotRow[] }>('/formula-snapshots', filters),
  formulaSnapshotAsOf: (params: { firm: string; ledgerName: string; field: BulkFormulaField; asOf: string }) =>
    get<{ ok: boolean; snapshot: FormulaSnapshotRow | null; legacyNote?: string }>('/formula-snapshots/as-of', params),
  recalculateFormulas: (firm?: string, reason?: string) =>
    post<{ ok: boolean; error?: string; retailerCount?: number; snapshotCount?: number }>('/formula-recalculate', { firm, reason }),
};

export type BulkFormulaField = 'risk' | 'opportunity' | 'credit' | 'prestige';
export type BulkFormulaOperation = 'set' | 'increase_amount' | 'decrease_amount' | 'increase_percent' | 'decrease_percent' | 'clear';
export interface BulkFormulaPreviewRow { firm: string; ledgerName: string; current: number | null; next: number | null }
export interface BulkFormulaBatch { batchId: string; field: string; operation: string; author: string; note: string | null; createdAt: string; itemCount: number; rolledBackCount: number }

export interface FormulaImportRow {
  rowNumber: number; firm: string; ledgerName: string; overrideValueRaw: any; reason: string;
  value: number | null; clear: boolean; valid: boolean; unchanged?: boolean; errors: string[];
}
export interface FormulaImportExportLogRow {
  id: number; direction: 'export' | 'import'; field: string; firm: string | null; format: string | null;
  row_count: number; batch_id: string | null; author: string | null; created_at: string;
}
export interface FormulaHistoryRow {
  id: number; batch_id: string; firm: string; ledger_name: string; field: string; operation: string;
  previous_value: number | null; new_value: number | null; author: string; note: string | null;
  created_at: string; rolled_back_at: string | null;
}
export interface FormulaSnapshotRow {
  id: number; firm: string; ledger_name: string; field: string; calculated_at: string;
  formula_version: string; weights_snapshot_json: string; input_snapshot_json: string | null;
  computed_value: number | null; override_value: number | null; effective_value: number | null;
  trigger_type: string; author: string | null; reason: string | null; batch_id: string | null;
}

export interface FormulaVersion<T> { id: number; formulaKey: string; snapshot: T; author: string | null; note: string | null; createdAt: string }
export interface ScoreOverride {
  risk_score_override: number | null; opportunity_score_override: number | null; credit_limit: number | null; prestige_score_override: number | null;
  note: string | null; author: string; updated_at: string;
}
export interface ScoreOverridePatch {
  risk_score_override?: number | null; opportunity_score_override?: number | null; credit_limit?: number | null;  formula_limit?: number | null; prestige_score_override?: number | null; note?: string | null;
  reason?: string;
}
export interface ScoreWeights {
  riskOutstandingMaxPts: number; riskInactiveMaxPts: number; riskLowRepeatPts: number; riskOutstandingOverHalfSalesPts: number;
  oppWholesaleGapMaxPts: number; oppLowPenetrationPts: number; oppActiveBuyerPts: number; oppBroadBasketPts: number; oppFrequentBuyerPts: number;
  creditLimitSalesPct: number; creditLimitCollectionFloorPct: number; creditLimitDays?: number; creditLimitTopDays?: number; creditLimitMonths?: number; creditLimitTopPayPct?: number;
}
