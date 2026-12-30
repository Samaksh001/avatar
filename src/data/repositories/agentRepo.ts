import { getToken } from './iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';
import type { AgentAction, AgentReply } from '../../components/AgentChat';

async function req<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const token = getToken();
  const res = await fetch(`/api/ai${path}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json', ...cloudCsrfHeader() } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `Something went wrong (${res.status}).`);
  return data as T;
}

export interface AiProvider { id: string; label: string; private: boolean; hasKey: boolean; tested?: boolean; saved?: boolean; models: string[]; resting: number; lastError: string; okCalls: number; failedCalls: number; today: number; lastOkAt: string; lastMs: number }

export const agentRepo = {
  ask: (messages: { role: 'user' | 'assistant'; content: string }[]) => req<AgentReply>('POST', '/agent', { messages }),
  confirm: (action: AgentAction) => req<{ ok: boolean; error?: string }>('POST', '/agent/confirm', { action }),
  providers: () => req<{ providers: AiProvider[] }>('GET', '/providers'),
  saveKeys: (keys: Record<string, unknown>) => req<{ ok: boolean }>('POST', '/providers/keys', keys),
  test: (provider?: string) => req<{ ok: boolean; provider?: string; model?: string; ms?: number; reply?: string; tried?: string[] }>('POST', '/providers/test', { provider }),
};
