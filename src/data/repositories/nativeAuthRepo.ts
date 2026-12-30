export type ServiceAppRole = 'ADMIN' | 'REGISTRAR' | 'SERVICE_CENTRE';
export type NativeUser = {
  id: string;
  companyId: string;
  email: string;
  name: string;
  mobile: string | null;
  role: 'owner' | 'admin' | 'member' | 'viewer';
  status: string;
  mfaEnabled: boolean;
  mfaExempt: boolean;
  replacementRole: 'ADMIN' | 'PICKUP' | 'OFFICE' | 'VIEWER' | null;
  replacementCompany?: string | null;
  serviceRole?: ServiceAppRole | null;
  serviceCentreId?: number | null;
  lastLoginAt: string | null;
  createdAt: string;
};
export type NativeLegacyLink = {
  firmAccess: string[];
  openableCompanyIds?: string[];
  companyNames?: Record<string, string>;
  newerBooks?: Record<string, string>;
  combinedEligible: boolean;
  legacyId?: number;
  legacyName?: string;
  legacyRole?: 'Admin' | 'Salesman' | 'Senior Salesman' | 'Accountant' | 'Dispatcher';
  capabilities?: Record<string, boolean>;
  visibleSalesmanUserIds?: number[] | null;
} | null;
export type NativeEnrichedUser = NativeUser & { legacy: NativeLegacyLink };

export type NativeLoginResult =
  | { ok: true; user: NativeUser; mfaRequired: boolean; mfaEnrollmentRequired: boolean; csrfToken: string }
  | { ok: false; error: string };
export type NativeMfaSetupResult = { ok: true; secret: string; otpauthUrl: string } | { ok: false; error: string };
export type NativeMfaResult = { ok: true; csrfToken: string } | { ok: false; error: string };
export type NativeSessionResult =
  | { ok: true; user: NativeUser; csrfToken: string; permissions: string[]; expiresAt: number }
  | { ok: false; error: string };
export type NativeAuthorizeResult =
  | { ok: true; user: NativeEnrichedUser; companyId: string; csrfToken: string }
  | { ok: false; error: string };
export type NativeUsersResult = { ok: true; users: NativeUser[] } | { ok: false; error: string };
export type NativeCreateUserResult = { ok: true; user: NativeUser } | { ok: false; error: string };
export type NativeDevice = { id: string; companyId: string; name: string; status: string; createdAt: string; updatedAt: string; lastHeartbeatAt: string | null };
export type NativeDevicesResult = { ok: true; devices: NativeDevice[] } | { ok: false; error: string };
export type NativeCreateEnrollmentResult = { ok: true; enrollment: { id: string; deviceName: string; expiresAt: number; code: string } } | { ok: false; error: string };

async function call<T>(path: string, init: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, credentials: 'same-origin' });
  const body = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  return body as T;
}
function jsonInit(body: unknown, csrf?: string): RequestInit {
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(csrf ? { 'x-avatar-csrf': csrf } : {}) },
    body: JSON.stringify(body),
  };
}

export const nativeAuthRepo = {
  login: (companyId: string, email: string, password: string) =>
    call<NativeLoginResult>('/api/native/auth/login', jsonInit({ companyId, email, password })),

  mfaSetup: (csrf: string) => call<NativeMfaSetupResult>('/api/native/auth/mfa/setup', jsonInit({}, csrf)),
  mfaConfirm: (code: string, csrf: string) => call<NativeMfaResult>('/api/native/auth/mfa/confirm', jsonInit({ code }, csrf)),
  mfaVerify: (code: string, csrf: string) => call<NativeMfaResult>('/api/native/auth/mfa/verify', jsonInit({ code }, csrf)),

  session: () => call<NativeSessionResult>('/api/native/auth/session', { credentials: 'same-origin' }),
  authorize: (companyId: string) => call<NativeAuthorizeResult>('/api/native/auth/authorize', jsonInit({ companyId })),

  logout: (csrf: string) => call<{ ok: boolean }>('/api/native/auth/logout', jsonInit({}, csrf)),

  listUsers: (firm?: string) => call<NativeUsersResult>(`/api/native/auth/users${firm ? `?firm=${encodeURIComponent(firm)}` : ''}`, { credentials: 'same-origin' }),
  createUser: (input: { email: string; name: string; password: string; role: 'admin' | 'member' | 'viewer'; mobile?: string; mfaExempt?: boolean; firm?: string; replacementRole?: 'ADMIN' | 'PICKUP' | 'OFFICE' | 'VIEWER'; replacementCompany?: string | null; serviceRole?: ServiceAppRole; serviceCentreId?: number | null }, csrf: string) =>
    call<NativeCreateUserResult>('/api/native/auth/native-users', jsonInit(input, csrf)),
  resetPassword: (userId: string, newPassword: string, csrf: string) =>
    call<{ ok: boolean; error?: string }>(`/api/native/iam/users/${encodeURIComponent(userId)}/reset-password`, jsonInit({ newPassword }, csrf)),
  updateUser: (userId: string, patch: { name?: string; email?: string; mobile?: string; role?: 'admin' | 'member' | 'viewer'; mfaExempt?: boolean; replacementRole?: 'ADMIN' | 'PICKUP' | 'OFFICE' | 'VIEWER' | ''; replacementCompany?: string | null; serviceRole?: ServiceAppRole | ''; serviceCentreId?: number | null }, csrf: string) =>
    call<NativeCreateUserResult>(`/api/native/auth/native-users/${encodeURIComponent(userId)}`, jsonInit(patch, csrf)),
  deleteUser: (userId: string, csrf: string) =>
    call<{ ok: boolean; userId?: string; error?: string }>(`/api/native/auth/native-users/${encodeURIComponent(userId)}/delete`, jsonInit({}, csrf)),
  changeOwnPassword: (currentPassword: string, newPassword: string, csrf: string) =>
    call<{ ok: boolean; error?: string }>('/api/native/auth/change-password', jsonInit({ currentPassword, newPassword }, csrf)),

  listDevices: () => call<NativeDevicesResult>('/api/native/auth/devices', { credentials: 'same-origin' }),
  createDeviceEnrollment: (deviceName: string, csrf: string) =>
    call<NativeCreateEnrollmentResult>('/api/native/auth/device-enrollments', jsonInit({ deviceName }, csrf)),
  revokeDevice: (deviceId: string, csrf: string) =>
    call<{ ok: boolean; deviceId?: string; status?: string; error?: string }>(`/api/native/auth/devices/${encodeURIComponent(deviceId)}/revoke`, jsonInit({}, csrf)),
};
