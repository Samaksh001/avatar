import { getToken } from './iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';
import type {
  StatementSnapshot, StatementWithEntries, AccountConfirmationSettings, GenerateSnapshotResult,
  ConfirmationRequest, InviteResult, RequestDetail, DisputeDetail, Dispute, ChainVerification, SnapshotVerification,
  Campaign, CampaignFilter, CampaignPreview, CampaignDetail, LaunchResult, ReminderRunResult, PublicUrlTestResult,
} from '../../types/accountConfirmation';

const BASE = '/api/account-confirmation';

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
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error || `${res.status}`), { status: res.status, code: json.code || null });
  return json;
}

export const accountConfirmationRepo = {
  settings: () => get<AccountConfirmationSettings>('/settings'),
  saveSettings: (patch: Partial<AccountConfirmationSettings>) => post<AccountConfirmationSettings>('/settings', patch),
  testOtpProvider: (phone: string) => post<{ ok: boolean; channel: string; status: string; providerMessageId: string | null; testCode: string | null; error?: string }>('/otp/provider-test', { phone }),
  testPublicAppUrl: (url: string) => post<PublicUrlTestResult>('/public-url/test', { url }),
  snapshots: (firm: string, retailerLedgerName: string) => get<{ rows: StatementSnapshot[] }>('/snapshots', { firm, retailerLedgerName }),
  snapshotsByRetailerId: (id: string, companyId?: string) => get<{ rows: StatementSnapshot[] }>(`/retailers/${id}/snapshots`, { companyId }),
  snapshot: (id: number) => get<StatementWithEntries>(`/snapshots/${id}`),
  generateSnapshot: (body: { firm: string; retailerLedgerName: string; forceStale?: boolean; staleOverrideReason?: string; supersedesId?: number }) =>
    post<GenerateSnapshotResult>('/snapshots/generate', body),
  downloadPdf: async (id: number, statementNumber: string) => {
    const token = getToken();
    const res = await fetch(`${BASE}/snapshots/${id}/pdf`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) { const body = await res.json().catch(() => ({})); throw Object.assign(new Error(body.error || `${res.status}`), { status: res.status }); }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${statementNumber}.pdf`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  invite: (snapshotId: number, channel?: string) => post<InviteResult>(`/snapshots/${snapshotId}/invite`, { channel }),
  reissueRequest: (requestId: number) => post<InviteResult>(`/requests/${requestId}/reissue`, {}),
  expireRequest: (requestId: number) => post<{ ok: boolean; error?: string; status?: string }>(`/requests/${requestId}/expire`, {}),
  requests: (firm: string, retailerLedgerName: string, companyId?: string) => get<{ rows: ConfirmationRequest[] }>('/requests', { firm, retailerLedgerName, companyId }),
  latestPerRetailer: (firm: string) => get<{ rows: ConfirmationRequest[] }>('/requests/latest-per-retailer', { firm }),
  salesmen: (firm: string) => get<{ rows: { id: number; name: string; role: string }[] }>('/salesmen', { firm }),
  requestDetail: (id: number) => get<RequestDetail>(`/requests/${id}`),
  relayCode: (requestId: number) => get<{ ok: boolean; relay: { code: string; expiresAt: string; attempts: number; maxAttempts: number } | null }>(`/requests/${requestId}/relay-code`),
  disputeDetail: (id: number) => get<DisputeDetail>(`/disputes/${id}`),
  uploadDisputeAttachment: async (disputeId: number, file: File, disputeItemId?: number) => {
    const token = getToken();
    const form = new FormData();
    form.append('file', file);
    if (disputeItemId != null) form.append('disputeItemId', String(disputeItemId));
    const res = await fetch(`${BASE}/disputes/${disputeId}/attachments`, { method: 'POST', headers: token ? { Authorization: `Bearer ${token}`, ...cloudCsrfHeader() } : cloudCsrfHeader(), body: form });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.ok) throw Object.assign(new Error(json.error || `${res.status}`), { status: res.status });
    return json as { ok: true; id: number };
  },
  reconciliationQueue: (firm: string, status?: string) => get<{ rows: (Dispute & { firm: string; retailer_ledger_name: string })[] }>('/reconciliation/queue', { firm, status }),
  verifyChain: (requestId: number) => get<ChainVerification>('/evidence/chain', { requestId }),
  verifySnapshot: (snapshotId: number) => get<SnapshotVerification>(`/evidence/snapshot/${snapshotId}`),
  resolveDispute: (disputeId: number, decision: 'accepted' | 'rejected' | 'partially_accepted', note: string) =>
    post<{ ok: boolean; error?: string; actionId?: number; disputeStatus?: string; requestStatus?: string }>(`/disputes/${disputeId}/resolve`, { decision, note }),
  previewCampaign: (firm: string, filter: CampaignFilter) => post<CampaignPreview>('/campaigns/preview', { firm, filter }),
  createCampaign: (body: { name: string; firm: string; cutoffDate: string; filter: CampaignFilter; channel?: string; reminderSchedule?: number[]; expiryDate?: string; owner?: string }) =>
    post<{ ok: boolean; error?: string; campaignId?: number }>('/campaigns', body),
  campaigns: (firm?: string) => get<{ rows: Campaign[] }>('/campaigns', { firm }),
  campaignDetail: (id: number) => get<CampaignDetail>(`/campaigns/${id}`),
  launchCampaign: (id: number) => post<LaunchResult>(`/campaigns/${id}/launch`, {}),
  runCampaignReminders: (id: number) => post<ReminderRunResult>(`/campaigns/${id}/reminders/run`, {}),
  runAllReminders: (firm?: string) => post<ReminderRunResult>('/reminders/run', { firm }),

  downloadAttachment: async (id: number, filename: string) => {
    const token = getToken();
    const res = await fetch(`${BASE}/attachments/${id}/download`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) { const body = await res.json().catch(() => ({})); throw Object.assign(new Error(body.error || `${res.status}`), { status: res.status }); }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};
