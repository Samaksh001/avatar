import type {
  LoginResponse, MeResponse, AppUser, Role, RoleMatrixEntry, SalesmanProfile, SeniorMapping,
  RetailerAssignmentRow, AssignmentDiagnostics, AuditLogRow, UnifiedAuditRow, SessionLogRow, NotificationRow, SecuritySettings,
  NotificationKindRow,
} from '../../types/iam';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';
import { useApp } from '../../app/store';
import { isCloudNativeCached } from '../../app/cloudCapability';

function unwrap<T>(value: any, key: string): T {
  return value && typeof value === 'object' && !Array.isArray(value) && key in value ? value[key] : value;
}
function currentFirm(): string { return useApp.getState().firm; }

const TOKEN_KEY = 'avatar-bi-token';
export const getToken = () => (isCloudNativeCached() ? null : localStorage.getItem(TOKEN_KEY));
export const setToken = (t: string | null) => { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); };

async function get<T>(path: string, params?: Record<string, any>): Promise<T> {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  const qs = sp.toString();
  const token = getToken();
  const res = await fetch(`${path}${qs ? '?' + qs : ''}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) {
    const b = await res.json().catch(() => ({}));
    const error = new Error(b.error || `${res.status}`) as Error & { status?: number };
    error.status = res.status;
    throw error;
  }
  return res.json();
}
async function post<T>(path: string, body: any): Promise<T> {
  const token = getToken();
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() }, body: JSON.stringify(body) });
  if (!res.ok) {
    const b = await res.json().catch(() => ({}));
    const error = new Error(b.error || `${res.status}`) as Error & { status?: number };
    error.status = res.status;
    throw error;
  }
  return res.json();
}

export const authRepo = {
  login: (username: string, password: string) => post<LoginResponse>('/api/auth/login', { username, password }),
  logout: () => post<{ ok: boolean }>('/api/auth/logout', {}),
  changePassword: (current: string, next: string) => post<{ ok: boolean; token: string }>('/api/auth/change-password', { current, next }),
  me: () => get<MeResponse>('/api/auth/me'),
};

export const iamRepo = {
  roles: () => get<any>('/api/iam/roles').then((v) => unwrap<Role[]>(v, 'rows')),
  brands: () => get<{ key: string; name: string; items: number }[]>('/api/iam/brands'),
  users: () => get<any>('/api/iam/users').then((v) => unwrap<AppUser[]>(v, 'rows')),
  serviceCentresForLogins: () => get<{ ok: boolean; rows: { id: number; name: string }[] }>('/api/iam/service-centres').then((v) => v.rows || []),
  createUser: (body: Record<string, any>) => post<{ ok: boolean; id?: number; error?: string }>('/api/iam/users', body),
  updateUser: (id: number, body: Record<string, any>) => post<{ ok: boolean; error?: string; orphanedJuniors?: number[] }>(`/api/iam/users/${id}`, body),
  deleteUser: (id: number, tasksTo?: number) => post<{ ok: boolean; error?: string; name?: string }>(`/api/iam/users/${id}/delete`, { tasksTo }),
  permissionMatrix: () => get<any>('/api/iam/permission-matrix').then((v) => unwrap<RoleMatrixEntry[]>(v, 'matrix')),
  updateRolePermissions: (role: Role, patch: Record<string, boolean>) => post<{ ok: boolean }>(`/api/iam/permission-matrix/${encodeURIComponent(role)}`, patch),
  pageAccess: () => get<any>('/api/iam/page-access').then((v) => unwrap<{ role: Role; paths: Record<string, boolean>; updatedAt: string }[]>(v, 'rows')),
  updateRolePageAccess: (role: Role, patch: Record<string, boolean | null>) => post<{ ok: boolean; error?: string }>(`/api/iam/page-access/${encodeURIComponent(role)}`, patch),

  salesmanProfiles: () => get<any>('/api/iam/salesman-profiles').then((v) => unwrap<SalesmanProfile[]>(v, 'rows')),
  saveSalesmanProfile: (body: Record<string, any>) => post<{ ok: boolean }>('/api/iam/salesman-profiles', body),
  seniorMappings: () => get<any>('/api/iam/senior-mappings').then((v) => unwrap<SeniorMapping[]>(v, 'rows')),
  setSeniorMapping: (seniorUserId: number, juniorUserId: number) => post<{ ok: boolean }>('/api/iam/senior-mappings', { seniorUserId, juniorUserId }),
  removeSeniorMapping: (seniorUserId: number, juniorUserId: number) => post<{ ok: boolean }>('/api/iam/senior-mappings/delete', { seniorUserId, juniorUserId }),

  retailerAssignments: (firm: string, source?: string, search?: string) => get<{ rows: RetailerAssignmentRow[] }>('/api/iam/retailer-assignments', { firm, source, search }),
  retailerAssignmentDiagnostics: (firm: string) => get<AssignmentDiagnostics>('/api/iam/retailer-assignments/diagnostics', { firm }),
  assignRetailer: (body: Record<string, any>) => post<{ ok: boolean }>('/api/iam/retailer-assignments/assign', body),
  bulkAssignRetailers: (body: { firm: string; retailerLedgerNames: string[]; assignedSalesmanUserId: number }) => post<{ ok: boolean; count?: number; error?: string }>('/api/iam/retailer-assignments/bulk-assign', body),
  refreshAssignmentsFromTally: (firm: string) => post<{ ok: boolean; updated: number }>('/api/iam/retailer-assignments/refresh', { firm }),

  auditLogs: (params: Record<string, any>) => get<any>('/api/iam/audit-logs', params).then((v) => unwrap<AuditLogRow[]>(v, 'rows')),
  unifiedAuditLogs: (params: Record<string, any>) => get<{ rows: UnifiedAuditRow[] }>('/api/audit/unified', { ...params, firm: params.firm || currentFirm() }),
  unifiedAuditSources: () => get<{ sources: string[] }>('/api/audit/unified/sources', { firm: currentFirm() }),
  sessionLogs: () => get<any>('/api/iam/session-logs').then((v) => unwrap<SessionLogRow[]>(v, 'rows')),
  securitySettings: () => get<any>('/api/iam/security-settings').then((v) => unwrap<SecuritySettings>(v, 'settings')),
  saveSecuritySettings: (patch: Record<string, any>) => post<{ ok: boolean; settings: SecuritySettings }>('/api/iam/security-settings', patch),
};

export const notificationRepo = {
  list: () => get<NotificationRow[]>('/api/notifications', { firm: currentFirm() }),
  listAll: () => get<NotificationRow[]>('/api/notifications', { firm: currentFirm(), all: '1' }),
  markRead: (id: number) => post<{ ok: boolean }>(`/api/notifications/${id}/read`, {}),
  kinds: () => get<{ ok: boolean; defaultMuted: string[]; kinds: NotificationKindRow[] }>('/api/notifications/kinds', { firm: currentFirm() }),
  setKindMuted: (kind: string, muted: boolean) => post<{ ok: boolean; error?: string; kinds?: NotificationKindRow[] }>(`/api/notifications/kinds/${encodeURIComponent(kind)}`, { muted }),
};
