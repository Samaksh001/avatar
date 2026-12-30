import * as Store from './iamDirectory.mjs';
import { sameBusiness } from './companyFamily.mjs';

function perms(user) {
  if (!user) return {};
  return Store.getPermissionsForRole(user.role) || {};
}

export function can(user, capability) {
  return !!perms(user)[capability];
}

export function canViewModule(user, moduleName) {
  if (!user) return false;
  if (user.role === 'Admin') return true;
  const MODULE_CAPABILITY = {
    'product-intelligence': 'manageProductIntelligence',
    pricing: 'managePricing',
    'credit-control': 'manageCreditControl',
    dispatch: 'manageDispatch',
    'audit-logs': 'viewAuditLogs',
    'user-management': 'manageUsers',
    'ai-command-centre': 'useAiCommandCentre',
    settings: 'changeSettings',
  };
  const cap = MODULE_CAPABILITY[moduleName];
  if (cap) return can(user, cap);
  return true;
}

export function canViewFirm(user, firm) {
  if (!user) return false;
  const named = (user.firmAccess || []).filter((f) => !!f && f !== '__combined__');
  if (user.role === 'Admin' || (can(user, 'viewAllFirms') && named.length === 0)) return true;
  if (!firm || firm === '__combined__') return true; 
  return named.includes(firm) || named.some((n) => sameBusiness(n, firm));
}

export function visibleSalesmanUserIds(user) {
  if (!user) return [];
  if (can(user, 'viewAllSalesmen')) return null; 
  if (user.role === 'Senior Salesman') return [user.id, ...Store.juniorsOf(user.id)];
  return [user.id];
}

export function canViewSalesman(user, salesmanUserId) {
  const ids = visibleSalesmanUserIds(user);
  if (ids === null) return true;
  return ids.includes(Number(salesmanUserId));
}

export function canViewRetailerBySalesman(user, retailerSalesmanUserId) {
  if (!user) return false;
  if (can(user, 'viewAllRetailers')) return true;
  const ids = visibleSalesmanUserIds(user);
  if (ids === null) return true;
  if (retailerSalesmanUserId == null) return false; 
  return ids.includes(Number(retailerSalesmanUserId));
}

export const canCreateOrder = (user) => can(user, 'createOrders');
export const canCreateScheme = (user) => can(user, 'createSchemes');
export const canCreateTask = (user) => can(user, 'createTasks');
export const canApproveAdvertisement = (user) => can(user, 'approveAdvertisement');
export const canUseAiCommandCentre = (user) => can(user, 'useAiCommandCentre');
export const canApproveOrder = (user) => can(user, 'approveOrders');
export const canExportToTally = (user) => can(user, 'exportToTally');
export const canManagePricing = (user) => can(user, 'managePricing');
export const canManageProductIntelligence = (user) => can(user, 'manageProductIntelligence');
export const canManageDispatch = (user) => can(user, 'manageDispatch');
export const canManageCreditControl = (user) => can(user, 'manageCreditControl');
export const canManageTargets = (user) => can(user, 'manageTargets');
export const canManageTierRules = (user) => can(user, 'manageTierRules');
export const canManageAccountConfirmation = (user) => can(user, 'manageAccountConfirmation');
export const canViewAuditLogs = (user) => can(user, 'viewAuditLogs');
export const canManageUsers = (user) => can(user, 'manageUsers');
