import { safeFetch } from './testRun.mjs';

const DEFAULT_BASE = 'https://api.httpsms.com';

export function isConfigured(cfg) {
  return !!(cfg?.apiKey && cfg?.fromNumber);
}

export async function sendSms({ to, body, cfg }) {
  if (!isConfigured(cfg)) return { status: 'simulated', messageId: null };
  const base = String(cfg.apiBase || DEFAULT_BASE).replace(/\/+$/, '');
  try {
    const res = await safeFetch()(`${base}/v1/messages/send`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': cfg.apiKey },
      body: JSON.stringify({ from: cfg.fromNumber, to: String(to), content: body }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { status: 'failed', error: data?.message || data?.error || `HTTP ${res.status}` };
    return { status: 'sent', messageId: data?.data?.id || data?.id || null };
  } catch (error) {
    return { status: 'failed', error: String(error?.message || error) };
  }
}
