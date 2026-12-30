
export type Role = 'Admin' | 'Salesman' | 'Senior Salesman' | 'Accountant' | 'Dispatcher' | 'Company Salesman';

export interface Permissions {
  viewAllFirms: boolean; viewAllSalesmen: boolean; viewAllRetailers: boolean; viewAllReports: boolean;
  manageUsers: boolean; assignRoles: boolean; assignFirms: boolean; assignSalesmen: boolean; assignRetailers: boolean;
  manageProductIntelligence: boolean; managePricing: boolean; createOrders: boolean; approveOrders: boolean; manageCreditControl: boolean;
  manageDispatch: boolean; createSchemes: boolean; createTasks: boolean; approveAdvertisement: boolean; manageTargets: boolean;
  viewAuditLogs: boolean; useAiCommandCentre: boolean; changeSettings: boolean; exportToTally: boolean; manageTierRules: boolean;
  manageAccountConfirmation: boolean; viewAccountConfirmation: boolean;
  manageProductTasks: boolean; manageGifts: boolean;
}

export interface AppUser {
  id: number; name: string; email: string; mobile: string; username: string; role: Role; active: boolean;
  seniorSalesmanId: number | null; firmAccess: string[];
  createdAt: string; updatedAt: string; lastLoginAt: string | null;
  phoneApps?: PhoneApps | null;
  brandAccess?: string[];
}
export interface PhoneApps {
  replacementRole: 'PICKUP' | 'OFFICE' | 'ADMIN' | 'VIEWER' | null; replacementCompany: string | null; replacementCompanies?: string[];
  serviceRole: 'REGISTRAR' | 'SERVICE_CENTRE' | 'ADMIN' | null; serviceCentreId: number | null; serviceCentreName: string | null;
  serviceOnly?: boolean;
}

export interface LoginResponse { ok: boolean; mustChangePassword?: boolean; token?: string; expiresAt?: string; user?: AppUser; error?: string }
export interface MeResponse { ok: boolean; mustChangePassword?: boolean; user?: AppUser; permissions?: Permissions; error?: string }

export interface RoleMatrixEntry { role: Role; permissions: Permissions; updatedAt: string }

export interface SalesmanProfile {
  id: number; userId: number; salesmanName: string | null; linkedLedgerGroup: string | null;
  linkedRoute: string | null; linkedTallyName: string | null; seniorSalesmanId: number | null;
  firmAccess: string[]; active: boolean;
}

export interface SeniorMapping { id: number; senior_user_id: number; junior_user_id: number; created_at: string }

export interface RetailerAssignmentRow {
  firm: string; retailerLedgerName: string; retailerId: string;
  tallyGroup: string; tallyGroupResolved: boolean;
  assignedSalesmanUserId: number | null; source: string; confidence: string | null; conflicting: boolean;
}
export interface AssignmentDiagnostics {
  summary: {
    total: number; assignedCount: number; unassignedCount: number; byTallyGroupCount: number;
    manualCount: number; importedCount: number; conflictingCount: number;
    unknownWithUnlinkedGroupCount: number; unknownNoGroupCount: number;
  };
  conflicting: RetailerAssignmentRow[]; unassigned: RetailerAssignmentRow[];
  unlinkedGroups: { tallyGroup: string; retailerCount: number }[];
}

export interface AuditLogRow {
  id: number; timestamp: string; user_id: number | null; user_name: string | null; role: string | null;
  firm: string | null; module: string; action: string; entity_type: string | null; entity_id: string | null;
  before_json: string | null; after_json: string | null; note: string | null; device: string | null;
}

export interface UnifiedAuditRow {
  id: number; source: string; module: string | null; action: string; entity: string | null; entityId: string | number | null;
  firm: string | null; author: string | null; note: string | null; createdAt: string;
}

export interface SessionLogRow {
  id: number; user_id: number | null; username: string | null; token: string; action: string;
  device: string | null; created_at: string; expires_at: string | null;
}

export interface NotificationRow {
  id: number; firm: string | null; title: string; message: string; module: string | null;
  entityType: string | null; entityId: string | null; priority: 'Low' | 'Normal' | 'High' | 'Critical';
  status: 'Unread' | 'Read' | 'Archived'; createdAt: string; readAt: string | null; broadcast: boolean;
  party?: string | null; kind?: string; kindLabel?: string; muted?: boolean; done?: string | null;
  repeats?: number; ids?: number[]; firstAt?: string | null;
}

export interface NotificationKindRow {
  key: string; label: string; total: number; unread: number; muted: boolean; mutedByDefault: boolean; latestAt: string | null;
}

export interface SecuritySettings { id: number; session_expiry_hours: number; min_password_length: number; salesmen_see_all_shops?: number; updated_at: string }
