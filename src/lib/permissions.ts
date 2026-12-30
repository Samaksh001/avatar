import type { AppUser, Permissions } from '../types/iam';

export function can(permissions: Permissions | null, capability: keyof Permissions): boolean {
  if (!permissions) return false;
  return !!permissions[capability];
}

export function canDecideCredit(user: AppUser | null, permissions: Permissions | null): boolean {
  return user?.role === 'Admin' || can(permissions, 'manageCreditControl');
}
export function canSetCreditLimit(user: AppUser | null, permissions: Permissions | null): boolean {
  return canDecideCredit(user, permissions) || !!(permissions as unknown as Record<string, boolean> | null)?.applyIndividualOverride;
}

const MODULE_CAPABILITY: Record<string, keyof Permissions> = {
  'product-intelligence': 'manageProductIntelligence',
  pricing: 'managePricing',
  'credit-control': 'manageCreditControl',
  dispatch: 'manageDispatch',
  'audit-logs': 'viewAuditLogs',
  'user-management': 'manageUsers',
  'ai-command-centre': 'useAiCommandCentre',
  settings: 'changeSettings',
};

export function canViewModule(user: AppUser | null, permissions: Permissions | null, moduleName: string): boolean {
  if (!user) return false;
  if (user.role === 'Admin') return true;
  const cap = MODULE_CAPABILITY[moduleName];
  if (cap) return can(permissions, cap);
  return true; 
}
