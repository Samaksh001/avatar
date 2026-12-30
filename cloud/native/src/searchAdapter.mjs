import * as Search from '../../../server/lib/globalSearch.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { withScopedWarehouse } from '../../../server/lib/warehouseRuntime.mjs';

export const isSearchReadPath = (pathname) => pathname === '/api/search/global';

export function querySearchRead({ database, warehouse, url }) {
  if (!isSearchReadPath(url.pathname)) return undefined;
  const firm = String(url.searchParams.get('firm') || '').trim();
  return withScopedWarehouse(warehouse, () => withScopedMetaDb(database, () => Search.globalSearch({ firm, query: url.searchParams.get('q') || '' })));
}
