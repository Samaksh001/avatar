import * as Reports from '../../../server/lib/reports.mjs';
import { CLASS_MAP } from './analyticsContract.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { withScopedWarehouse } from '../../../server/lib/warehouseRuntime.mjs';

export const isComparativeWritePath = (pathname) => pathname === '/api/comparative';

export function queryComparativeWrite({ database, warehouse, pathname, body }) {
  if (!isComparativeWritePath(pathname)) return undefined;
  const b = body || {};
  const classes = CLASS_MAP[b.fact] || CLASS_MAP.sales;
  return withScopedWarehouse(warehouse, () => withScopedMetaDb(database, () => Reports.comparativeReport([warehouse], {
    classes, groupBy: b.groupBy || 'ledger', periods: b.periods || [],
    metric: b.metric || 'amount', display: b.display || 'amount', baseIndex: b.baseIndex || 0,
    filters: Array.isArray(b.filters) ? b.filters : [],
  })));
}
