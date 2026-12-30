import type {
  DispatchOverview, DispatchOrdersResponse, DispatchOrderDetail, TransportReportResponse, DispatcherPerfResponse,
  ShortageOverview, ShortagesResponse, LostRevenueResponse, RecoveredResponse, GroupedDispatchResponse, ShortageBreakdownResponse,
  PendingBillsResponse, DispatchBoardResponse, BillTimelineResponse, DelayReasonsResponse,
  BillsResponse, BillDetail, BillDispatchStatus, DispatchOrderRow,
} from '../../types/dispatchShortage';
import { getToken } from './iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';

async function get<T>(base: string, path: string, params?: Record<string, any>): Promise<T> {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  const qs = sp.toString();
  const token = getToken();
  const res = await fetch(`${base}${path}${qs ? '?' + qs : ''}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw Object.assign(new Error(b.error || `${res.status}`), { status: res.status }); }
  return res.json();
}
async function post<T>(base: string, path: string, body: any): Promise<T> {
  const token = getToken();
  const res = await fetch(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() }, body: JSON.stringify(body) })
    .catch(() => { throw new Error('No network. This was not saved. Try again when you are online.'); });
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw Object.assign(new Error(b.error || `${res.status}`), { status: res.status }); }
  return res.json();
}

/** A camera photo made smaller, so it goes up fast and stays under the server's limit. The original goes if it cannot be read. */
async function smallPhoto(file: File): Promise<File> {
  if (!/^image\//.test(file.type) || file.size < 1_500_000) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bmp.width * scale)); canvas.height = Math.max(1, Math.round(bmp.height * scale));
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.85));
    return blob && blob.size < file.size ? new File([blob], 'bilty.jpg', { type: 'image/jpeg' }) : file;
  } catch { return file; }
}

/** Only the boxes somebody changed, so saving never puts back an older copy of the rest. An emptied box goes as ''. */
export function changedOnly<T extends object>(now: T, loaded: T): Partial<T> {
  return Object.fromEntries(Object.entries(now).filter(([k, v]) => String(v ?? '').trim() !== String((loaded as any)[k] ?? '').trim())) as Partial<T>;
}

const D = '/api/dispatch';
const S = '/api/shortages';

export interface DispatchSaveBody {
  baseUpdatedAt?: string; party?: string; status?: string; sendAll?: boolean; dispatchedQty?: number;
  items?: { key: string; sentQty?: number; nowQty?: number; shortQty?: number; shortNote?: string }[];
  transport?: Record<string, string | number | null>; issueReason?: string; note?: string;
  overrideReason?: string;
}
export interface DispatchSaveResult { ok: boolean; error?: string; conflict?: boolean; row?: DispatchOrderRow | null; onHold?: unknown; canOverride?: boolean }

export const dispatchRepo = {
  overview: (firm: string, source?: 'app' | 'tally') => get<DispatchOverview>(D, '/overview', { firm, source }),
  orders: (firm: string, status?: string, search?: string, source?: 'app' | 'tally') => get<DispatchOrdersResponse>(D, '/orders', { firm, status, search, source }),
  orderDetail: (firm: string, orderNumber: string, party?: string, date?: string, key?: string) => get<DispatchOrderDetail>(D, `/orders/${encodeURIComponent(orderNumber)}`, { firm, party, date, key }),
  updateStatus: (orderNumber: string, firm: string, status: string, author?: string, overrideReason?: string) => post<{ ok: boolean; error?: string; onHold?: unknown; canOverride?: boolean }>(D, `/${encodeURIComponent(orderNumber)}/status`, { firm, status, author, overrideReason }),
  updateTransport: (orderNumber: string, firm: string, patch: Record<string, any>, author?: string, overrideReason?: string) => post<{ ok: boolean; error?: string; onHold?: unknown; canOverride?: boolean }>(D, `/${encodeURIComponent(orderNumber)}/transport`, { firm, patch, author, overrideReason }),
  save: async (orderNumber: string, firm: string, body: DispatchSaveBody) => {
    const result = await post<DispatchSaveResult>(D, `/${encodeURIComponent(orderNumber)}/save`, { firm, ...body });
    if (result?.ok === false) throw Object.assign(new Error(result.error || 'That did not save. Try again.'), { conflict: !!result.conflict, row: result.row, onHold: result.onHold, canOverride: !!result.canOverride });
    return result;
  },
  undo: async (orderNumber: string, firm: string, baseUpdatedAt?: string, party?: string) => {
    const result = await post<DispatchSaveResult>(D, `/${encodeURIComponent(orderNumber)}/undo`, { firm, baseUpdatedAt, party });
    if (result?.ok === false) throw Object.assign(new Error(result.error || 'That did not undo. Try again.'), { conflict: !!result.conflict, row: result.row });
    return result;
  },
  uploadBiltyPhoto: async (orderNumber: string, firm: string, file: File, party?: string) => {
    const token = getToken();
    const form = new FormData();
    form.append('photo', await smallPhoto(file));
    const qs = new URLSearchParams({ firm, ...(party ? { party } : {}) }).toString();
    const res = await fetch(`${D}/${encodeURIComponent(orderNumber)}/bilty-photo?${qs}`, { method: 'POST', headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() }, body: form });
    const b = await res.json().catch(() => ({}));
    if (!res.ok || b?.ok === false) throw new Error(b.error || 'The photo did not save. Try again.');
    return b as DispatchSaveResult;
  },
  biltyPhotoBlobUrl: async (file: string) => {
    const token = getToken();
    const res = await fetch(`${D}/bilty-photo/${encodeURIComponent(file)}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) throw new Error('The photo could not be opened.');
    return URL.createObjectURL(await res.blob());
  },
  transportReport: (firm: string) => get<TransportReportResponse>(D, '/transport-report', { firm }),
  dispatcherPerformance: (firm: string) => get<DispatcherPerfResponse>(D, '/dispatcher-performance', { firm }),
  updatePacking: (orderNumber: string, firm: string, packedQty?: number, dispatchedQty?: number, author?: string, overrideReason?: string) => post<{ ok: boolean; error?: string; onHold?: unknown; canOverride?: boolean }>(D, `/${encodeURIComponent(orderNumber)}/packing`, { firm, packedQty, dispatchedQty, author, overrideReason }),
  retailerWise: (firm: string) => get<GroupedDispatchResponse>(D, '/retailer-wise', { firm }),
  firmWise: (firm: string) => get<GroupedDispatchResponse>(D, '/firm-wise', { firm }),
  pendingBills: (firm: string) => get<PendingBillsResponse>(D, '/pending-bills', { firm }),
  holdBill: (firm: string, externalKey: string, voucherNumber: string, party: string, reason: string) =>
    post<{ ok: boolean; error?: string }>(D, '/pending-bills/hold', { firm, externalKey, voucherNumber, party, reason }),
  releaseBill: (firm: string, externalKey: string) => post<{ ok: boolean; error?: string }>(D, '/pending-bills/release', { firm, externalKey }),
  bills: (firm: string, status?: BillDispatchStatus, from?: string, to?: string) => get<BillsResponse>(D, '/bills', { firm, status, from, to }),
  transportRates: (firm?: string) => get<{ rates: { company?: string; party?: string; name: string; station: string; perNag: number; bilty: number; confirmed?: boolean }[] }>('/api', '/transport-rates', { firm }),
  purchaseBills: (from?: string, to?: string) => get<any>(D, '/purchase-bills', { from, to }),
  savePurchase: async (body: Record<string, any>) => {
    const result = await post<any>(D, '/purchase-bills/save', body);
    if (result?.ok === false) throw new Error(result.error || 'That did not save. Try again.');
    return result;
  },
  cities: (firm: string, party: string) => get<{ cities: string[]; suggested: string; from: '' | 'last' | 'address' }>(D, '/cities', { firm, party }),
  billDetail: (firm: string, key: string) => get<BillDetail>(D, '/bills/detail', { firm, key }),
  markBill: async (firm: string, mark: { key: string; sent: boolean; packed?: boolean; reasonCode?: string; note?: string; vehicleNumber?: string; transporterName?: string; station?: string; city?: string; lrNumber?: string; nag?: string; freightAmount?: string; freightPayer?: string; overrideReason?: string }) => {
    const result = await post<BillDetail>(D, '/bills/mark', { firm, ...mark });
    if (result?.ok === false) throw new Error(result.error || 'That did not save. Try again.');
    return result;
  },
  undoBill: async (firm: string, key: string) => {
    const result = await post<BillDetail>(D, '/bills/mark/undo', { firm, key });
    if (result?.ok === false) throw new Error(result.error || 'That did not undo. Try again.');
    return result;
  },
  pendingAds: (firm: string, retailer: string) => get<{ rows: PendingAd[] }>('/api/advertisement', '/for-retailer', { firm, retailer }),
  decideAd: (id: number, packed: boolean, reason?: string, orderNumber?: string) =>
    post<{ ok: boolean; error?: string; request?: PendingAd }>('/api/advertisement', `/requests/${id}/dispatch-decision`, { packed, reason, orderNumber }),
};

export async function billsFor(firms: string[], status?: BillDispatchStatus, range?: { from: string; to: string } | null): Promise<BillsResponse> {
  const parts = await Promise.all(firms.map((f) => dispatchRepo.bills(f, status, range?.from || undefined, range?.to || undefined)));
  const first = parts[0];
  if (!first) return { today: '', counts: { toSend: 0, toSendValue: 0, notSent: 0, notSentValue: 0, sent: 0, sentValue: 0, sentAssumed: 0, sentToday: 0, sentTodayValue: 0 }, rows: [] } as unknown as BillsResponse;
  const counts = { ...first.counts };
  for (const part of parts.slice(1)) {
    for (const k of Object.keys(counts) as (keyof BillsResponse['counts'])[]) {
      if (counts[k] === null && part.counts[k] === null) continue; 
      (counts as Record<string, number>)[k] = Math.round(((counts[k] || 0) + (part.counts[k] || 0)) * 100) / 100;
    }
  }
  return {
    ...first, counts,
    rows: parts.flatMap((part) => part.rows).sort((x, y) => (x.date === y.date ? x.party.localeCompare(y.party) : x.date < y.date ? 1 : -1)),
  };
}

export interface PendingAd {
  id: number;
  firm: string;
  retailer_ledger_name: string;
  salesman: string | null;
  item_type: string;
  reason: string | null;
  expected_benefit: string | null;
  status: string;
  cost: number | null;
  admin_decision_note: string | null;
  dispatch_status: string | null;
}

export const dispatchBoardRepo = {
  board: (firm: string, asOf?: string) => get<DispatchBoardResponse>(D, '/board', { firm, asOf }),
  timeline: (firm: string, externalKey: string) => get<BillTimelineResponse>(D, '/bill-timeline', { firm, externalKey }),
  delayReasons: (firm: string) => get<DelayReasonsResponse>(D, '/delay-reasons', { firm }),
  hold: (firm: string, externalKey: string, reasonCode: string, note?: string) =>
    post<{ ok: boolean; error?: string }>(D, '/plan/hold', { firm, externalKey, reasonCode, note }),
  release: (firm: string, externalKey: string, note?: string) =>
    post<{ ok: boolean; error?: string }>(D, '/plan/release', { firm, externalKey, note }),
  reschedule: (firm: string, externalKey: string, toDate: string, reasonCode?: string, note?: string) =>
    post<{ ok: boolean; error?: string }>(D, '/plan/reschedule', { firm, externalKey, toDate, reasonCode, note }),
  explain: (firm: string, externalKey: string, reasonCode: string, note?: string) =>
    post<{ ok: boolean; error?: string }>(D, '/plan/explain', { firm, externalKey, reasonCode, note }),
};

export const shortageRepo = {
  overview: (firm: string) => get<ShortageOverview>(S, '/overview', { firm }),
  list: (firm: string, status?: string) => get<ShortagesResponse>(S, '', { firm, status }),
  updateStatus: (firm: string, orderNumber: string, itemName: string, patch: Record<string, any>) => post<{ ok: boolean }>(S, '/status', { firm, orderNumber, itemName, patch }),
  lostRevenue: (firm: string) => get<LostRevenueResponse>(S, '/lost-revenue', { firm }),
  recovered: (firm: string) => get<RecoveredResponse>(S, '/recovered', { firm }),
  breakdown: (firm: string, dimension: string, status?: string) => get<ShortageBreakdownResponse>(S, '/breakdown', { firm, dimension, status }),
};
