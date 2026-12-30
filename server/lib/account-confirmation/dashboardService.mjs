import * as Store from './accountConfirmationStore.mjs';
import * as Iam from '../iamDirectory.mjs';
import * as Assignment from '../retailerAssignment.mjs';
import * as Perm from '../permissions.mjs';
import { normName } from '../util.mjs';
import { shopKey } from '../warehouseRuntime.mjs';

export function enrichWithSalesman(rows, firm) {
  const assignments = Assignment.resolveAssignments({ firm });
  const byKey = new Map(assignments.map((a) => [`${a.firm}::${normName(a.retailerLedgerName)}`, a]));
  const usersById = new Map(Iam.listUsers().map((u) => [u.id, u]));
  return rows.map((r) => {
    const a = byKey.get(`${r.firm}::${shopKey(r.firm)(r.retailer_ledger_name)}`);
    const salesmanUserId = a?.assignedSalesmanUserId ?? null;
    const salesmanName = salesmanUserId != null ? (usersById.get(salesmanUserId)?.name || null) : null;
    return { ...r, salesmanUserId, salesmanName };
  });
}

export function listDashboardRequests({ firm, user }) {
  const rows = Store.listLatestRequestPerRetailer(firm);
  const enriched = enrichWithSalesman(rows, firm);
  const visibleIds = Perm.visibleSalesmanUserIds(user);
  return visibleIds === null ? enriched : Assignment.filterRowsBySalesmanScope(enriched, visibleIds);
}

export function listSalesmenForFirm(firm, user) {
  const visibleIds = Perm.visibleSalesmanUserIds(user);
  const assignedIds = new Set(Assignment.resolveAssignments({ firm }).map((a) => a.assignedSalesmanUserId).filter((id) => id != null));
  return Iam.listUsers()
    .filter((u) => u.active !== false && (u.role === 'Salesman' || u.role === 'Senior Salesman'))
    .filter((u) => assignedIds.has(u.id))
    .filter((u) => visibleIds === null || visibleIds.includes(u.id))
    .map((u) => ({ id: u.id, name: u.name, role: u.role }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
