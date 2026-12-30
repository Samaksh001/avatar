import * as Points from '../../../server/lib/pointsLedger.mjs';
import { withScopedWarehouse } from '../../../server/lib/warehouseRuntime.mjs';
import * as Perm from '../../../server/lib/permissions.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { resolveLegacyActor } from './legacyPermissionBridge.mjs';

const READ = new Set(['/api/points/balance', '/api/points/ledger', '/api/points/leaderboard']);
export const isPointsReadPath = (pathname) => READ.has(pathname);

export function queryPointsRead({ database, warehouse, url, actor }) {
  if (!isPointsReadPath(url.pathname)) return undefined;
  const firm = url.searchParams.get('firm') || undefined;
  const refresh = warehouse ? undefined : () => {};
  const scoped = (fn) => (warehouse ? withScopedWarehouse(warehouse, fn) : fn());
  return withScopedMetaDb(database, () => scoped(() => {
    if (url.pathname === '/api/points/leaderboard') {
      return { rows: Points.leaderboardWithFreshPoints({ firm, periodStart: url.searchParams.get('periodStart') || undefined, periodEnd: url.searchParams.get('periodEnd') || undefined, refresh }) };
    }
    const legacy = resolveLegacyActor(actor);
    if (!legacy) throw new Error('No recognized staff account for this session yet');
    const requested = url.searchParams.get('userId') ? Number(url.searchParams.get('userId')) : null;
    let userId = legacy.id;
    if (requested && requested !== legacy.id) {
      const visibleIds = Perm.visibleSalesmanUserIds(legacy);
      if (visibleIds === null || visibleIds.includes(requested)) userId = requested;
    }
    if (url.pathname === '/api/points/balance') return { userId, balance: Points.balanceWithFreshPoints(userId, { firm, refresh }) };
    return { rows: Points.ledgerWithFreshPoints({ userId, firm, refresh }) };
  }));
}
