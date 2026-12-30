import * as SalesTargets from '../../../server/lib/salesTargets.mjs';
import * as FieldForce from '../../../server/lib/fieldForce.mjs';
import * as ProductTasks from '../../../server/lib/productTaskEngine.mjs';
import * as Iam from '../../../server/lib/iamDirectory.mjs';
import * as Assignment from '../../../server/lib/retailerAssignment.mjs';
import { listRetailers } from '../../../server/lib/retailer360.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { withScopedWarehouse } from '../../../server/lib/warehouseRuntime.mjs';
import { resolveSalesmanScope } from './legacyPermissionBridge.mjs';

export function isSalesmanMobileReadPath(pathname) {
  return pathname === '/api/native/mobile/salesman/bootstrap';
}

function requireSalesmanScope(actor) {
  const scope = resolveSalesmanScope(actor);
  if (!scope.ok) {
    const message = scope.reason === 'not_a_salesman'
      ? 'This account is not mapped to a salesman profile.'
      : 'No staff account is linked to this session.';
    const error = new Error(message);
    error.status = 403;
    throw error;
  }
  return scope;
}

export function querySalesmanMobileBootstrap({ database, warehouse, url, actor }) {
  if (!isSalesmanMobileReadPath(url.pathname)) return undefined;
  const firm = String(url.searchParams.get('firm') || '').trim();
  if (!firm || firm === '__combined__') throw new Error('A single firm is required.');
  return withScopedWarehouse(warehouse, () => withScopedMetaDb(database, () => {
    const scope = requireSalesmanScope(actor);
    const { legacyUser, profile, visibleSalesmanUserIds: visibleIds } = scope;

    const assignments = Assignment.resolveAssignments({ firm });
    const ownRetailerLedgerNames = new Set(
      assignments
        .filter((row) => visibleIds === null || (row.assignedSalesmanUserId != null && visibleIds.includes(row.assignedSalesmanUserId)))
        .map((row) => row.retailerLedgerName),
    );
    const { rows: scoredRetailers } = listRetailers({ firm, limit: 5000 });
    const retailers = scoredRetailers
      .filter((row) => ownRetailerLedgerNames.has(row.ledgerName))
      .map((row) => ({ id: row.id, ledgerName: row.ledgerName, mobile: row.mobile || '', outstanding: row.outstanding || 0, totalSales: row.totalSales || 0, inactiveDays: row.inactiveDays ?? null }))
      .sort((a, b) => b.outstanding - a.outstanding);

    const targets = Assignment.filterRowsBySalesmanScope(
      SalesTargets.listWithProgress({ firm, scopeType: 'salesman' }).rows,
      visibleIds,
    );

    const attendanceToday = FieldForce.myAttendanceToday(legacyUser.id);

    const tasks = ProductTasks.listProductTasks({ firm, assignedToUserId: legacyUser.id, status: 'Open' })
      .map((task) => ({ ...task, progress: ProductTasks.computeProgress(task) }));

    const notifications = Iam.listNotifications(legacyUser.id, legacyUser.role).slice(0, 20);

    return {
      ok: true,
      salesman: {
        userId: legacyUser.id, name: legacyUser.name, email: legacyUser.email, mobile: legacyUser.mobile,
        role: legacyUser.role, isSeniorSalesman: legacyUser.role === 'Senior Salesman',
        linkedLedgerGroup: profile.linkedLedgerGroup, linkedRoute: profile.linkedRoute, linkedTallyName: profile.linkedTallyName,
      },
      firm,
      retailers: { total: retailers.length, rows: retailers.slice(0, 100) },
      targets: { rows: targets },
      attendanceToday,
      tasks: { openCount: tasks.length, rows: tasks.slice(0, 20) },
      notifications: { unreadCount: notifications.filter((n) => !n.readAt).length, rows: notifications },
    };
  }));
}
