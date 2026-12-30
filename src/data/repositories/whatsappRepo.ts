import { getToken } from './iamRepo';
import type {
  WaInboxResponse, WaConversationDetail, WaUnknownRow, WaHandover, WaIntent, WaOrderDraft,
  WaTemplate, WaSendLogRow, WaSettings, WaStatus, WaTestBotResult, WaSuggestion, WaMetaHealth,
  WaStatementResult, WaReminderResult, WaPaymentReminderRow, WaSort, WaHandoff,
} from '../../types/whatsapp';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';

const BASE = '/api/whatsapp';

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

export async function startWhatsAppBridge(): Promise<{ ok: boolean; started?: boolean; alreadyRunning?: boolean; tunnelRunning?: boolean; reason?: string | null }> {
  const token = getToken();
  const res = await fetch('/api/system/start-whatsapp-bridge', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() },
    body: '{}',
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error || `${res.status}`), { status: res.status });
  return body;
}

export interface WaCustomerLead { id: number; phone: string | null; name: string; town: string; kind: string; text: string; created_at: string; status: string; conversation_id: number | null; assigned_to?: string | null; source?: string | null }

export interface WaKeyForm {
  on: boolean; phoneNumberId: string; wabaId: string; appId: string; saved: { accessToken: boolean; appSecret: boolean; verifyToken: boolean };
  configError: string; fromServer: boolean; webhookUrl: string; webhookNote?: string;
}
export const whatsappRepo = {
  keys: () => get<WaKeyForm>('/keys'),
  saveKeys: (body: Record<string, unknown>) => post<WaKeyForm>('/keys', body),
  checkLink: () => get<{ ok: boolean; skipped?: string; problems?: { key: string; text: string }[] }>('/link-check', { now: 1 }),
  status: (force = false) => get<WaStatus>('/status', { force: force ? 1 : undefined }),
  metaHealth: (force: boolean, firm: string) => get<WaMetaHealth>('/meta-health', { force: force ? 1 : undefined, firm }),
  repairMetaSubscription: (firm: string) => post<{ ok: boolean; repaired: boolean; alreadySubscribed: boolean; health: WaMetaHealth; error?: string | null }>('/repair-subscription', { firm }),
  startBridge: startWhatsAppBridge,
  inbox: (params: { filter?: string; search?: string; folder?: string; firm: string }) => get<WaInboxResponse>('/inbox', params),
  staff: (firm: string) => get<{ rows: { name: string; role: string }[] }>('/staff', { firm }),
  setFolder: (id: number, category: string, firm: string) => post<{ ok: boolean; sort?: WaSort; error?: string }>(`/conversations/${id}/folder`, { category, firm }),
  serviceHandoff: (id: number, body: { kind: 'complaint' | 'replacement'; issueText: string; productName?: string }, firm: string) =>
    post<{ ok: boolean; already?: boolean; handoff?: WaHandoff; error?: string }>(`/conversations/${id}/service-handoff`, { ...body, firm }),
  orderPaste: (id: number, firm: string) => get<{ ok: boolean; text?: string; error?: string }>(`/conversations/${id}/order-paste`, { firm }),
  assignLead: (id: number, staff: string) => post<{ ok: boolean; error?: string }>(`/customer-leads/${id}/assign`, { staff }),
  conversation: (id: number, firm: string) => get<WaConversationDetail>(`/conversations/${id}`, { firm }),
  unknown: (firm: string) => get<{ rows: WaUnknownRow[] }>('/unknown', { firm }),
  customerLeads: () => get<{ rows: WaCustomerLead[] }>('/customer-leads', {}),
  setLeadStatus: (id: number, status: string) => post<{ ok: boolean }>(`/customer-leads/${id}/status`, { status }),
  handovers: (status: string | undefined, firm: string) => get<{ rows: WaHandover[] }>('/handovers', { status, firm }),
  intents: (lowOnly: boolean | undefined, firm: string) => get<{ rows: WaIntent[] }>('/intents', { lowOnly: lowOnly ? 1 : undefined, firm }),
  drafts: (firm: string, status?: string, opts?: { search?: string; limit?: number; offset?: number }) =>
    get<{ rows: WaOrderDraft[]; total?: number; offset?: number }>('/drafts', { status, firm, search: opts?.search || undefined, limit: opts?.limit, offset: opts?.offset }),
  templates: (firm: string) => get<{ rows: WaTemplate[] }>('/templates', { firm }),
  sendLog: (limit: number | undefined, firm: string) => get<{ rows: WaSendLogRow[] }>('/send-log', { limit, firm }),
  settings: (firm: string) => get<{ ok: boolean; settings: WaSettings }>('/settings', { firm }),
  phoneIndexAudit: (firm: string) => get(`/phone-index-audit`, { firm }),
  statementPreview: (id: number, from: string, to: string, firm: string) => get<WaStatementResult>(`/conversations/${id}/statement-preview`, { from, to, firm }),
  sendStatement: (id: number, from: string, to: string, firm: string) => post<WaStatementResult>(`/conversations/${id}/statement-send`, { from, to, firm }),
  reminderPreview: (id: number, firm: string) => get<WaReminderResult>(`/conversations/${id}/reminder-preview`, { firm }),
  sendReminder: (id: number, templateName: string | undefined, language: string | undefined, firm: string, force = false) => post<WaReminderResult>(`/conversations/${id}/reminder-send`, { templateName, language, force, firm }),
  reminders: (limit: number | undefined, firm: string) => get<{ rows: WaPaymentReminderRow[] }>('/reminders', { limit, firm }),
  downloadDocument: async (id: number) => {
    const token = getToken();
    const res = await fetch(`${BASE}/documents/${id}/download`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) { const body = await res.json().catch(() => ({})); throw Object.assign(new Error(body.error || `${res.status}`), { status: res.status }); }
    const blob = await res.blob();
    const disposition = res.headers.get('content-disposition') || '';
    const match = disposition.match(/filename\*?=(?:UTF-8''|")?([^";]+)/i);
    const filename = decodeURIComponent((match?.[1] || `statement-${id}.pdf`).replace(/"/g, ''));
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  reply: (id: number, text: string, firm: string) => post<{ ok: boolean; deliveryStatus: string; error?: string | null }>(`/conversations/${id}/reply`, { text, firm }),
  sendSelfServiceMenu: (id: number, firm: string) => post<{ ok: boolean; deliveryStatus?: string; windowClosed?: boolean; error?: string | null }>(`/conversations/${id}/send-menu`, { firm }),
  assign: (id: number, staff: string, firm: string) => post(`/conversations/${id}/assign`, { staff, firm }),
  setMode: (id: number, mode: 'bot' | 'human', firm: string) => post(`/conversations/${id}/mode`, { mode, firm }),
  setAutoAnswerOff: (id: number, off: boolean, firm: string) => post<{ ok: boolean; autoAnswerOff: boolean }>(`/conversations/${id}/auto-answer`, { off, firm }),
  resolve: (id: number, firm: string) => post(`/conversations/${id}/resolve`, { firm }),
  link: (id: number, s: WaSuggestion) => post<{ ok: boolean }>(`/conversations/${id}/link`, { retailerLedgerId: s.retailerLedgerId, firm: s.firm, retailerLedgerName: s.retailerLedgerName }),
  block: (id: number, firm: string) => post(`/conversations/${id}/block`, { firm }),
  resolveHandover: (id: number, firm: string) => post(`/handovers/${id}/resolve`, { firm }),
  reviewIntent: (id: number, firm: string) => post(`/intents/${id}/review`, { firm }),
  approveDraft: (id: number, priceLevel: string | undefined, firm: string) => post<{ ok: boolean; orderId?: number; orderNumber?: string; error?: string }>(`/drafts/${id}/approve`, { priceLevel, firm }),
  rejectDraft: (id: number, firm: string, note?: string) => post(`/drafts/${id}/reject`, { note, firm }),
  correctDraftLine: (draftId: number, logId: number, firm: string, chosenItemName?: string, quantity?: number, remember?: boolean) =>
    post<{ ok: boolean; confidence?: string; status?: string; readyForApproval?: boolean; error?: string }>(`/drafts/${draftId}/correct-line`, { logId, chosenItemName, quantity, remember, firm }),
  addTemplate: (t: { name: string; category?: string; language?: string; body?: string }, firm: string) => post(`/templates`, { ...t, firm }),
  syncMetaTemplates: (firm: string) => post<{ ok: boolean; total: number; inserted: number; updated: number; removed: number; statusCounts: Record<string, number> }>('/templates/sync-meta', { firm }),
  deleteTemplate: (id: number, firm: string) => post(`/templates/${id}/delete`, { firm }),
  sendTemplateTest: (conversationId: number, templateName: string, language: string | undefined, firm: string, components?: any[]) => post<{ ok: boolean; previewOnly?: boolean; preview?: string; note?: string; deliveryStatus?: string; error?: string | null }>(`/templates/0/send-test`, { conversationId, templateName, language, components, firm }),
  saveSettings: (patch: Partial<WaSettings>, firm: string) => post<{ ok: boolean; settings: WaSettings }>(`/settings`, { ...patch, firm }),
  testBot: (text: string, phone: string | undefined, firm: string) => post<WaTestBotResult>(`/test-bot`, { text, phone, firm }),
  rebuildIndex: (firm: string) => post(`/rebuild-index`, { firm }),
};
