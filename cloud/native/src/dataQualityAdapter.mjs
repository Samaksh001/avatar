import * as DataQuality from '../../../server/lib/dataQuality.mjs';
import { resolveWarehouses } from '../../../server/lib/warehouseRuntime.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { withScopedWarehouse } from '../../../server/lib/warehouseRuntime.mjs';

export const isDataQualityReadPath = (pathname) => pathname === '/api/data-quality';

export function queryDataQualityRead({ database, warehouse, url }) {
  if (!isDataQualityReadPath(url.pathname)) return undefined;
  const firm = String(url.searchParams.get('firm') || '').trim();
  if (firm === '__combined__') throw new Error('A single real firm is required (Combined is not yet supported for this route).');
  return withScopedWarehouse(warehouse, () => withScopedMetaDb(database, () => DataQuality.getDataQualityReport(resolveWarehouses(firm))));
}
