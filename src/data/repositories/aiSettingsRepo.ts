import { getToken } from './iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';

export interface AiSettings {
  enabled: boolean;
  url: string;
  model: string;
  timeoutMs: number;
  temperature: number;
}
export interface AiGatewayStatus extends AiSettings {
  reachable: boolean;
  active: boolean;
  models: string[];
  modelPulled: boolean | null;
}
export interface AiSettingsResponse {
  settings: AiSettings;
  status: AiGatewayStatus;
  installed: boolean;
}
export interface ModelLabResult {
  ok: boolean;
  model: string;
  ms?: number;
  response?: string;
  error?: string;
  evalCount?: number | null;
}

function authHeaders(json = false): Record<string, string> {
  const token = getToken();
  return { ...(json ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() };
}
async function jsonOrThrow<T>(res: Response): Promise<T> {
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw Object.assign(new Error((b as any).error || `${res.status}`), { status: res.status }); }
  return res.json();
}

export interface AiUsageRow { id: number; at: string; role: string; who: string; question: string; tools: string; steps: number; provider: string; model: string; calls: number; prompt_tokens: number; completion_tokens: number; total_tokens: number; ms: number; ok: number }
export interface AiUsageReport { rows: AiUsageRow[]; byDay: { day: string; role: string; answers: number; tokens: number; calls: number }[]; byProviderToday: { provider: string; model: string; answers: number; tokens: number }[] }
export const aiSettingsRepo = {
  usage: async (days = 7): Promise<AiUsageReport> => jsonOrThrow(await fetch(`/api/ai/usage?days=${days}`, { headers: authHeaders() })),
  get: async (): Promise<AiSettingsResponse> => jsonOrThrow(await fetch('/api/ai/settings', { headers: authHeaders() })),
  save: async (patch: Partial<AiSettings>): Promise<AiSettingsResponse> =>
    jsonOrThrow(await fetch('/api/ai/settings', { method: 'POST', headers: authHeaders(true), body: JSON.stringify(patch) })),
  test: async (body: { prompt: string; model?: string; timeoutMs?: number }): Promise<ModelLabResult> =>
    jsonOrThrow(await fetch('/api/ai/model-lab/test', { method: 'POST', headers: authHeaders(true), body: JSON.stringify(body) })),
  startAi: async (): Promise<{ started: boolean; installed?: boolean; reason?: string }> =>
    jsonOrThrow(await fetch('/api/system/start-ai', { method: 'POST', headers: authHeaders(true), body: '{}' })),
};
