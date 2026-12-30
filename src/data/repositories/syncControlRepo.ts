import { getToken } from './iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';

const BASE = '/api/sync-control';

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const token = getToken();
  return { ...(extra || {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() };
}
function withFirm(path: string, firm: string): string {
  return `${path}${path.includes('?') ? '&' : '?'}firm=${encodeURIComponent(firm)}`;
}
async function get<T = any>(path: string, firm: string): Promise<{ status: number; body: T }> {
  const res = await fetch(`${BASE}${withFirm(path, firm)}`, { headers: authHeaders() });
  const body = await res.json().catch(() => ({} as any));
  return { status: res.status, body };
}
async function post<T = any>(path: string, payload: any, firm: string): Promise<{ status: number; body: T }> {
  const res = await fetch(`${BASE}${path}`, { method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify({ ...payload, firm }) });
  const body = await res.json().catch(() => ({} as any));
  return { status: res.status, body };
}

export interface SyncProgress { stage: string; entityType: string; step: number; totalSteps: number; percent: number; status: string; message: string }
export interface SyncJob {
  jobId: string; mode: 'full' | 'incremental' | 'handover'; companyName: string; fromDate: string; toDate: string;
  status: 'queued' | 'running' | 'success' | 'partial' | 'failed' | 'cancelled';
  startedAt: string; finishedAt: string; progress: SyncProgress; runId?: number;
  result?: { status: string; batches: number; successfulBatches: number; partialBatches: number; failedBatches: number; skippedBatches: number; savedRowsInRun: number };
  warning?: string; error?: string;
  displayStatus?: string; heartbeatAt?: string; lastProgressAt?: string; stopRequestedAt?: string; phase?: string;
  candidate?: { candidateId: string; state: string; resumed: boolean; promotionMs?: number; handedOverWithoutFetch?: boolean };
  phaseTimings?: Record<string, number>;
}
export interface SyncCandidate {
  candidateId: string; state: string; fromDate: string; toDate: string; createdAt: string; updatedAt: string;
  lastError: string; validatedCounts: Record<string, number> | null; handoverAttempts: number; canHandOver: boolean;
}
export interface SyncRun {
  id: number; company_name: string; sync_type: string; status: string; started_at: string; finished_at: string;
  error_message: string; batch_count: number; successful_batches: number; partial_batches: number;
  failed_batches: number; skipped_batches: number; saved_rows_in_run: number; date_from: string; date_to: string;
}
export type MirrorTotals = Record<string, number>;
export interface AutoSyncSettings {
  enabled: boolean;
  frequency: '5m' | '10m' | '15m' | '30m' | '1h' | '6h' | '24h';
  selectedCompany: string;
  lastSyncTime: string | null;
}

export const syncControlRepo = {
  status: (firm: string) => get<{ ok: boolean; bridge: { running: boolean; controlEnabled: boolean; port: number | null; version: string | null; modes: string[] } }>('/status', firm),
  autoSync: (firm: string) => get<{ ok: boolean; autoSync: AutoSyncSettings; error?: string }>('/auto-sync', firm),
  setAutoSync: (payload: { enabled: boolean; frequency: AutoSyncSettings['frequency']; companyName?: string }, firm: string) => post<{ ok: boolean; autoSync: AutoSyncSettings; error?: string }>('/auto-sync', payload, firm),
  companies: (firm: string) => get<{ ok: boolean; selectedCompany: string; tallyConnection: { ip: string; port: number }; companies: { companyName: string; hasMirror: boolean }[]; error?: string }>('/companies', firm),
  active: (firm: string) => get<{ ok: boolean; active: boolean; externalOperation: boolean; job: SyncJob | null; lastJob?: SyncJob | null }>('/active', firm),
  job: (jobId: string, firm: string) => get<{ ok: boolean; job: SyncJob; error?: string; bridgeStopped?: boolean; transient?: boolean; pending?: boolean }>(`/job/${encodeURIComponent(jobId)}`, firm),
  latest: (company: string, firm: string) => get<{ ok: boolean; run: SyncRun | null; mirrorTotals?: MirrorTotals; error?: string }>(`/latest?company=${encodeURIComponent(company)}`, firm),
  runs: (company: string, firm: string, limit = 20) => get<{ ok: boolean; runs: SyncRun[]; error?: string }>(`/runs?company=${encodeURIComponent(company)}&limit=${limit}`, firm),
  mirrorTotals: (company: string, firm: string) => get<{ ok: boolean; available: boolean; mirrorTotals?: MirrorTotals; error?: string }>(`/mirror-totals?company=${encodeURIComponent(company)}`, firm),
  testTally: (ip: string, port: number, firm: string) => post<{ ok: boolean; connected: boolean; message: string; companies: string[]; error?: string; bridgeStopped?: boolean }>('/tally-test', { ip, port }, firm),
  startSync: (payload: { mode: 'full' | 'incremental'; companyName: string; fromDate?: string; toDate?: string; ip?: string; port?: number; confirmFullReplacement?: boolean }, firm: string) =>
    post<{ ok: boolean; accepted?: boolean; job?: SyncJob; error?: string }>('/sync', payload, firm),
  stop: (firm: string) => post<{ ok: boolean; stopping: boolean; reason: string; job: SyncJob | null; error?: string }>('/stop', {}, firm),
  candidates: (company: string, firm: string) => get<{ ok: boolean; candidates: SyncCandidate[]; error?: string }>(`/candidates?company=${encodeURIComponent(company)}`, firm),
  handOver: (payload: { companyName: string; candidateId: string; confirm: boolean }, firm: string) =>
    post<{ ok: boolean; accepted?: boolean; job?: SyncJob; error?: string }>('/candidates/hand-over', payload, firm),
  discard: (payload: { companyName: string; candidateId: string; confirm: boolean }, firm: string) =>
    post<{ ok: boolean; discarded?: string; error?: string }>('/candidates/discard', payload, firm),
};
