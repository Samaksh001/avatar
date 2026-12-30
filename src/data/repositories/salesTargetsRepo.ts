import type { SalesTargetsResponse, CreateTargetPayload, UpdateTargetPayload, SalesTargetRow, TargetScopeType, TargetMetric, TargetDrilldownResponse } from '../../types/salesTargets';
import { getToken } from './iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';

const BASE = '/api/sales-targets';

export interface SalesmanPerson { userId: number; name: string; role: string; group: string | null; inFirm: boolean }

export function salesmanChoices(data: { rows: string[]; people?: SalesmanPerson[] } | null | undefined) {
  const rows = data?.rows || [];
  const people = (data?.people || []).filter((p) => p.inFirm);
  const taken = new Set(people.map((p) => p.group));
  return {
    people,
    unlinked: (data?.people || []).filter((p) => !p.group),
    otherGroups: rows.filter((g) => !taken.has(g)),
    labelOf: (group: string) => { const names = people.filter((p) => p.group === group).map((p) => p.name); return names.length ? `${names.join(', ')} · ${group}` : group; },
  };
}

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
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw Object.assign(new Error(b.error || `${res.status}`), { status: res.status }); }
  return res.json();
}

export const salesTargetsRepo = {
  list: (firm: string, scopeType?: TargetScopeType, metric?: TargetMetric) => get<SalesTargetsResponse>('', { firm, scopeType, metric }),
  salesmen: (firm: string) => get<{ rows: string[]; people?: SalesmanPerson[] }>('/salesmen', { firm }),
  cities: (firm: string) => get<{ rows: string[] }>('/cities', { firm }),
  brands: (firm: string) => get<{ rows: string[] }>('/brands', { firm }),
  create: (payload: CreateTargetPayload) => post<{ ok: boolean; target?: SalesTargetRow; error?: string }>('', payload),
  update: (id: number, patch: UpdateTargetPayload) => post<{ ok: boolean; target?: SalesTargetRow; error?: string }>(`/${id}`, patch),
  remove: (id: number) => post<{ ok: boolean; error?: string }>(`/${id}/delete`, {}),
  drilldown: (id: number) => get<TargetDrilldownResponse>(`/${id}/drilldown`),

  previewReconcile: (id: number) => get<ReconcileResult>(`/${id}/reconcile`),
  applyReconcile: (id: number) => post<ReconcileResult>(`/${id}/reconcile`, {}),
  ledgerDrilldown: (id: number, filters?: LedgerDrilldownFilters) => get<{ ok: boolean; error?: string; gross: number; deductions: number; net: number; eventCount: number; events: LedgerEvent[] }>(`/${id}/ledger-drilldown`, filters as any),
  closedPeriods: (firm: string) => get<{ rows: ClosedPeriod[] }>('/closed-periods', { firm }),
  closePeriod: (p: { firm: string; scopeType: TargetScopeType; scopeValue: string; periodStart: string; periodEnd: string; reason?: string }) => post<{ ok: boolean; error?: string }>('/periods/close', p),
  reopenPeriod: (p: { firm: string; scopeType: TargetScopeType; scopeValue: string; periodStart: string; periodEnd: string }) => post<{ ok: boolean; error?: string }>('/periods/reopen', p),
  linkReplacementReference: (eventId: number, replacementReference: string) => post<{ ok: boolean; error?: string }>(`/ledger-events/${eventId}/replacement-link`, { replacementReference }),
};

export interface LedgerDrilldownFilters {
  eventType?: string; dateFrom?: string; dateTo?: string; party?: string; product?: string; city?: string; salesman?: string;
}

export interface ReconcileResult {
  ok: boolean; error?: string; applied?: boolean; message?: string;
  ledgerGross?: number; ledgerDeductions?: number; ledgerNet?: number; ledgerNetBefore?: number; ledgerNetAfter?: number;
  liveTotal?: number; diff?: number; matches?: boolean; periodClosed?: boolean; eventCount?: number;
}
export interface LedgerEvent {
  id: number; event_type: string; source_type: string; source_id: string; salesman: string | null; retailer_ledger_name: string | null;
  city: string | null; event_date: string; amount_impact: number; quantity_impact: number | null; direction: string; reversal_of_event_id: number | null;
  group_key: string | null; metadata_json: string | null; author: string | null; reason: string | null; created_at: string;
}
export interface ClosedPeriod {
  id: number; firm: string; scope_type: string; scope_value: string; period_start: string; period_end: string;
  closed_at: string; closed_by: string | null; reason: string | null;
}
