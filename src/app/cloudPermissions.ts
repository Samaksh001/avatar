import type { Permissions } from '../types/iam';

const FULL: Permissions = {
  viewAllFirms: true, viewAllSalesmen: true, viewAllRetailers: true, viewAllReports: true,
  manageUsers: true, assignRoles: true, assignFirms: true, assignSalesmen: true, assignRetailers: true,
  manageProductIntelligence: true, managePricing: true, createOrders: true, approveOrders: true, manageCreditControl: true,
  manageDispatch: true, createSchemes: true, createTasks: true, approveAdvertisement: true, manageTargets: true,
  viewAuditLogs: true, useAiCommandCentre: true, changeSettings: true, exportToTally: true, manageTierRules: true,
  manageAccountConfirmation: true, viewAccountConfirmation: true,
  manageProductTasks: true, manageGifts: true,
};
const VIEW_ONLY: Permissions = {
  viewAllFirms: true, viewAllSalesmen: true, viewAllRetailers: true, viewAllReports: true,
  manageUsers: false, assignRoles: false, assignFirms: false, assignSalesmen: false, assignRetailers: false,
  manageProductIntelligence: false, managePricing: false, createOrders: false, approveOrders: false, manageCreditControl: false,
  manageDispatch: false, createSchemes: false, createTasks: false, approveAdvertisement: false, manageTargets: false,
  viewAuditLogs: true, useAiCommandCentre: false, changeSettings: false, exportToTally: false, manageTierRules: false,
  manageAccountConfirmation: false, viewAccountConfirmation: true,
  manageProductTasks: false, manageGifts: false,
};

export function permissionsForNativeRole(role: 'owner' | 'admin' | 'member' | 'viewer'): Permissions {
  return role === 'owner' || role === 'admin' ? FULL : VIEW_ONLY;
}

export function legacyRoleForNativeRole(role: 'owner' | 'admin' | 'member' | 'viewer'): 'Admin' | 'Accountant' {
  return role === 'owner' || role === 'admin' ? 'Admin' : 'Accountant';
}

export function permissionsForLegacyRole(legacyRole: string, capabilities: Partial<Permissions> | null | undefined): Permissions {
  if (legacyRole === 'Admin') return FULL;
  const row = capabilities || {};
  const out = {} as Permissions;
  for (const key of Object.keys(FULL) as (keyof Permissions)[]) out[key] = !!row[key];
  return out;
}
