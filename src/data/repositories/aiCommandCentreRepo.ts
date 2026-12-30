import { indiaIsoDate } from '../../utils/indiaDate';
import type { AiAnswer, GuidedQuery, AiStatus, TopInsightsResponse, ExplainInsightResponse } from '../../types/aiCommandCentre';
import { getToken } from './iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';

const BASE = '/api/ai-command-centre';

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

export const aiCommandCentreRepo = {
  ask: (firm: string, question: string, prev?: string, history?: { q: string; a: string }[]) =>
    post<AiAnswer>('/ask', { firm, question, prev, history }),
  status: (firm?: string) => get<AiStatus>('/status', firm ? { firm } : undefined),
  topInsights: (firm: string, limit?: number, range?: { from: string; to: string } | null) => get<TopInsightsResponse>('/insights', { firm, limit, from: range?.from, to: range?.to }),
  explainInsight: (id: string, firm: string, range?: { from: string; to: string } | null) => post<ExplainInsightResponse>('/insights/explain', { id, firm, from: range?.from, to: range?.to }),
  questions: () => get<{ questions: string[] }>('/questions'),
  guidedQueries: () => get<{ queries: GuidedQuery[] }>('/guided-queries'),
  log: (limit?: number) => get<{ rows: any[] }>('/log', { limit }),

  createTask: async (body: { title: string; taskType: string; firm: string; dueDate: string; notes?: string; targetProductName?: string; targetRetailerLedgerName?: string }) => {
    const token = getToken();
    const res = await fetch('/api/tasks', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() }, body: JSON.stringify(body) });
    if (!res.ok) { const b = await res.json().catch(() => ({})); throw Object.assign(new Error(b.error || `${res.status}`), { status: res.status }); }
    const made = await res.json();
    if (made?.ok === false) throw new Error(made.error || 'Could not create the task.');
    return made;
  },

  report: async (firm: string, question: string): Promise<{ blob: Blob; filename: string }> => {
    const token = getToken();
    const res = await fetch(`${BASE}/report`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() }, body: JSON.stringify({ firm, question }) });
    if (!res.ok) { const b = await res.json().catch(() => ({})); throw Object.assign(new Error(b.error || `${res.status}`), { status: res.status }); }
    const disposition = res.headers.get('Content-Disposition') || '';
    const m = disposition.match(/filename="([^"]+)"/);
    return { blob: await res.blob(), filename: m ? m[1] : `command-centre-report-${indiaIsoDate()}.xlsx` };
  },

  interpret: (question: string, firm: string, range?: { from: string; to: string } | null) =>
    post<QueryPlan>('/interpret', { question, firm, range }),
  planRegistries: (firm: string) => get<{ measures: QueryPlanMeasure[]; dimensions: QueryPlanDimension[] }>('/plan-registries', { firm }),
  planPreview: (plan: QueryPlan) => post<PlanPreviewResult>('/plan-preview', { plan }),
  planReport: async (plan: QueryPlan, originalPlan: QueryPlan): Promise<{ blob: Blob; filename: string }> => {
    const token = getToken();
    const res = await fetch(`${BASE}/plan-report`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() }, body: JSON.stringify({ plan, originalPlan }) });
    if (!res.ok) { const b = await res.json().catch(() => ({})); throw Object.assign(new Error(b.error || `${res.status}`), { status: res.status }); }
    const disposition = res.headers.get('Content-Disposition') || '';
    const m = disposition.match(/filename="([^"]+)"/);
    return { blob: await res.blob(), filename: m ? m[1] : `ai-report-${indiaIsoDate()}.xlsx` };
  },
  history: (limit: number | undefined, firm: string) => get<{ rows: QueryHistoryEntry[] }>('/history', { limit, firm }),
  rerunHistory: (id: number) => post<PlanPreviewResult>(`/history/${id}/rerun`, {}),
};

export interface QueryPlanMeasure { id: string; label: string }
export interface QueryPlanDimension { id: string; label: string }
export interface QueryPlanFilter { field: string; label?: string; values: string[] }
export interface QueryPlanGeography { raw: string; level: 'city' | 'district' }
export interface QueryPlanAmbiguity { term: string; reason: string }
export interface QueryPlan {
  ok: boolean; question: string; measure: QueryPlanMeasure; dimensions: QueryPlanDimension[];
  filters: QueryPlanFilter[]; firm: string; dateRange: { from: string; to: string } | null;
  geography: QueryPlanGeography | null; sort: 'amount_desc' | 'amount_asc' | 'name_asc';
  limit: number | null; outputFormat: string; ambiguousTerms: QueryPlanAmbiguity[]; needsClarification: boolean;
  error?: string;
}
export interface PlanPreviewRow { name: string; amount: number; qty: number | null; voucherCount?: number; salesman?: string; city?: string }
export interface PlanPreviewResult {
  ok: boolean; error?: string; denied?: boolean; interpretation?: QueryPlan; dataSource?: string; freshness?: string;
  rowCount?: number; previewRows?: PlanPreviewRow[]; secondaryPreviewRows?: PlanPreviewRow[]; total?: number;
  truncated?: boolean; scopeNarrowed?: boolean; warnings?: string[];
}
export interface QueryHistoryEntry {
  id: number; user_id: number; user_name: string; question: string; original_plan: QueryPlan; final_plan: QueryPlan;
  firm: string; row_count: number | null; status: string; error: string | null; export_filename: string | null;
  execution_ms: number | null; created_at: string;
}
