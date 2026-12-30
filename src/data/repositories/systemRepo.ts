import type { SystemStatus } from '../../types/system';
import { getToken } from './iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';

async function get<T>(path: string): Promise<T> {
  const token = getToken();
  const res = await fetch(path, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw Object.assign(new Error(b.error || `${res.status}`), { status: res.status }); }
  return res.json();
}
async function post<T>(path: string, body: any = {}): Promise<T> {
  const token = getToken();
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() }, body: JSON.stringify(body) });
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw Object.assign(new Error(b.error || `${res.status}`), { status: res.status }); }
  return res.json();
}

export interface HealthOverview {
  ok: boolean; checkedAt: string;
  /** Set for everybody but the owner: only what is running, without details. */
  limited?: boolean;
  bi: { running: boolean; port: number };
  tally: { running?: boolean; reachable?: boolean; port?: number; error?: string } & Record<string, any>;
  bridge: { running: boolean; controlEnabled?: boolean; port?: number | null; version?: string | null; launcherConfigured?: boolean } & Record<string, any>;
  localAi: { running: boolean; installed: boolean; model: string | null };
  syncDataDir: string | null;
  mirrors: { company: string; dbPath: string; sizeMb: number; modifiedAt: string }[];
  frontendBuild: { builtAt: string; ageHours: number } | null;
  backup?: BackupStatus;
  driveBackup?: { staleHours: number; sources: { key: string; label: string; setUp: boolean; ok: boolean; lastSuccess: string | null; lastRun: string | null; ageHours: number | null; stale: boolean; errors: string[] }[] };
  ngrok: { running: boolean; publicUrl: string | null };
  whatsapp: {
    provider: {
      mode: string; configured: boolean; phoneNumberId: string; hasToken: boolean;
      hasAccessToken?: boolean; hasVerifyToken?: boolean; hasAppSecret?: boolean;
      secretsFilePresent?: boolean; publicWebhookUrl?: string; configError?: string;
    };
    phoneIndex: Record<string, number> | null;
    /** What Meta said at the last real check. */
    meta?: 'working' | 'not answering' | 'not checked';
  } | null;
  outsideAi?: { label: string; state: 'working' | 'not answering' | 'not checked' }[];
  credentials?: {
    accounts: { id: number; username: string; name: string; role: string; lastLoginAt: string | null }[];
    message: string;
  } | null;
  whatsappBridge?: {
    serviceRunning: boolean | null; localWebhookRunning: boolean; tunnelRunning: boolean;
    tunnelUsed?: boolean; webhookUrl?: string;
    publicUrl: string | null; expectedPublicUrl: string | null; unexpectedTunnelUrl: string | null;
    ngrokAgentRunning: boolean; providerConfigured: boolean; providerMode: string; checkedAt: string;
  } | null;
}

export interface BackupStatus {
  folder: string; ownFolder: boolean; keep: number; running: boolean; late: boolean; ageHours: number | null;
  files: { name: string; bytes: number; at: string }[];
  last: { ok: boolean; at: string; error: string } | null;
}
export interface UsageEntry {
  userId?: string;
  day: string; scope: string; subjectKey: string; category: string; route: string;
  requestCount: number; successCount: number; errorCount: number; blockedCount: number;
  inputBytes: number; outputBytes: number; updatedAt: string;
}

export interface UsageBudgetOverview {
  day: string; totalRequests: number; totalBlocked: number; bufferedRows: number; lastFlushedAt: string | null;
  budgets: Record<string, { perUser: number; perAccount: number }>;
  categories: Record<string, UsageEntry>;
  topRoutes: UsageEntry[];
  topUsers: UsageEntry[];
  notes: string[];
}

export const systemRepo = {
  status: () => get<SystemStatus>('/api/system/status'),
  healthOverview: () => get<HealthOverview>('/api/system/health-overview'),
  usageBudget: () => get<UsageBudgetOverview>('/api/system/usage-budget'),
  saveUsageLimits: (budgets: UsageBudgetOverview['budgets']) => post<{ ok: boolean }>('/api/system/usage-budget', { budgets }),
  resetUsage: (userId: string) => post<{ ok: boolean }>('/api/system/usage-budget/reset', { userId }),
  backups: () => get<BackupStatus>('/api/system/backups'),
  backUpNow: () => post<BackupStatus & { name: string }>('/api/system/backups'),
  setBackupFolder: (folder: string) => post<BackupStatus>('/api/system/backups/folder', { folder }),
  startBridge: () => post<{ started: boolean; alreadyRunning?: boolean; reason?: string }>('/api/system/start-bridge'),
  startAi: () => post<{ started: boolean; installed?: boolean; reason?: string }>('/api/system/start-ai'),
  ensureAll: () => post<{ ok: boolean; bridge: any; ollama: any; status: SystemStatus }>('/api/orchestrator/ensure'),
  setBridgePath: (path: string) => post<{ ok: boolean }>('/api/system/bridge-path', { path }),
  setupStatus: () => get<{ completed: boolean }>('/api/setup/status'),
  setupComplete: () => post<{ ok: boolean }>('/api/setup/complete'),
  checkDataPath: (path: string) => post<{ ok: boolean; exists: boolean; writable: boolean; hasBooks?: boolean; freeSpaceGb: number | null; error: string | null }>('/api/setup/data-path-check', { path }),
  checkPublicUrl: (url: string) => post<{ ok: boolean; deferred?: boolean; reachable?: boolean | null; warning?: string | null; error?: string }>('/api/setup/public-url-check', { url }),
};
