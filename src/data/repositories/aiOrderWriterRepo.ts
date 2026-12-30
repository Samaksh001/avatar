import type { AiParseResponse, AiWriterReports, AiChatParseResponse } from '../../types/aiOrderWriter';
import { getToken } from './iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';

const BASE = '/api/ai-order-writer';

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

export const aiOrderWriterRepo = {
  parse: (firm: string, text: string, retailerLedgerName?: string, salesman?: string) => post<AiParseResponse>('/parse', { firm, text, retailerLedgerName, salesman }),
  parseChat: (firm: string, text: string) => post<AiChatParseResponse>('/parse-chat', { firm, text }),
  logCorrection: (logId: number, chosenItemName: string, remember?: boolean) => post<{ ok: boolean }>(`/log/${logId}/correct`, { chosenItemName, remember }),
  reports: (firm: string) => get<AiWriterReports>('/reports', { firm }),
};
