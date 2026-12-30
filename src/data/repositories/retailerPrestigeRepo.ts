import { getToken } from './iamRepo';
import type { TierDefinition, TierAssignment, RetailerPrestigeDetail, TierOverride, PrestigeDashboard, ScoreComponent, Benefit } from '../../types/retailerPrestige';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';

const BASE = '/api/retailer-prestige';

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
  const res = await fetch(`${BASE}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() }, body: JSON.stringify(body || {}) });
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw Object.assign(new Error(b.error || `${res.status}`), { status: res.status }); }
  return res.json();
}

export const retailerPrestigeRepo = {
  tiers: (ruleScope: string) => get<{ rows: TierDefinition[] }>('/tiers', { firm: ruleScope }),
  assignments: (ruleScope: string) => get<{ rows: TierAssignment[] }>('/assignments', { firm: ruleScope }),
  retailer: (id: string, ruleScope?: string, firm?: string) => get<RetailerPrestigeDetail>(`/retailers/${id}`, { ruleScope, firm }),
  recalculateAll: (firm: string) => post<{ ok: boolean; retailerCount: number }>('/recalculate', { firm }),
  recalculateOne: (id: string) => post<{ ok: boolean }>(`/retailers/${id}/recalculate`, {}),
  overrides: (firm: string, status?: string) => get<{ rows: TierOverride[] }>('/overrides', { firm, status }),
  createOverride: (id: string, body: { overrideTierKey: string; reason: string; note?: string; startDate?: string; expiryDate: string; ruleScope?: string }) =>
    post<{ ok: boolean; id?: number; error?: string }>(`/retailers/${id}/override`, body),
  revokeOverride: (overrideId: number, reason?: string) => post<{ ok: boolean }>(`/overrides/${overrideId}/revoke`, { reason }),

  dashboard: (ruleScope: string) => get<PrestigeDashboard>('/dashboard', { firm: ruleScope }),
  movement: (firm: string, ruleScope?: string, retailerLedgerName?: string, limit?: number) => get<{ rows: any[] }>('/movement', { firm, ruleScope, retailerLedgerName, limit }),
  saveTierDefinition: (row: {
    firm: string; tierKey: string; tierOrder: number; name: string; shortLabel?: string; description?: string; icon?: string; visualToken?: string;
    minScore: number; maxScore: number; minRelationshipMonths?: number; gates?: any; benefitKeys?: string[]; reviewFrequencyDays?: number; active?: boolean;
  }) => post<{ ok: boolean; id?: number; error?: string }>('/tiers', row),
  scoreComponents: (firm: string) => get<{ rows: ScoreComponent[] }>('/score-components', { firm }),
  saveScoreComponent: (row: { firm: string; componentKey: string; label: string; maxPoints: number; minPoints?: number; period?: string; config?: any; active?: boolean; note?: string }) =>
    post<{ ok: boolean; id?: number; error?: string }>('/score-components', row),
  scoreComponentsHistory: (firm: string, limit?: number) => get<{ ok: boolean; rows: { id: number; formulaKey: string; snapshot: ScoreComponent[]; author: string | null; note: string | null; createdAt: string }[] }>('/score-components/history', { firm, limit }),
  rollbackScoreComponents: (firm: string, versionId: number) => post<{ ok: boolean; error?: string }>('/score-components/rollback', { firm, versionId }),
  previewScoreComponents: (firm: string, draftComponents: { componentKey: string; maxPoints: number; minPoints?: number }[], limit?: number) =>
    post<{ ok: boolean; changedCount: number; totalRetailers: number; rows: { firm: string; retailerLedgerName: string; scoreBefore: number; scoreAfter: number }[] }>('/score-components/preview', { firm, draftComponents, limit }),
  benefits: () => get<{ rows: Benefit[] }>('/benefits'),
  saveBenefit: (row: { benefitKey: string; name: string; description?: string; category?: string; requiresApproval?: boolean; firmApplicability?: string; active?: boolean }) =>
    post<{ ok: boolean; id?: number; error?: string }>('/benefits', row),
};
