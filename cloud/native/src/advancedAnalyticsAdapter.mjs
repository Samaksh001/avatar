import * as AdvancedAnalytics from '../../../server/lib/advancedAnalytics.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { withScopedWarehouse } from '../../../server/lib/warehouseRuntime.mjs';

const READ = new Set(['/api/advanced-analytics/meta', '/api/advanced-analytics/view', '/api/advanced-analytics/monthly-trend', '/api/advanced-analytics/compare', '/api/advanced-analytics/avatar-vs-wholesale']);
export const isAdvancedAnalyticsReadPath = (pathname) => READ.has(pathname);

export function queryAdvancedAnalyticsRead({ database, warehouse, url }) {
  if (!isAdvancedAnalyticsReadPath(url.pathname)) return undefined;
  if (url.pathname === '/api/advanced-analytics/meta') {
    return { dimensions: AdvancedAnalytics.DIMENSIONS, modes: AdvancedAnalytics.VIEW_MODES, retailerOnlyModes: [...AdvancedAnalytics.RETAILER_ONLY_MODES], timeModes: AdvancedAnalytics.TIME_MODES, timeModeLabels: AdvancedAnalytics.TIME_MODE_LABELS };
  }
  const firm = String(url.searchParams.get('firm') || '').trim();
  return withScopedWarehouse(warehouse, () => withScopedMetaDb(database, () => {
    if (url.pathname === '/api/advanced-analytics/view') return AdvancedAnalytics.getAnalyticsView({ firm, dimension: url.searchParams.get('dimension'), mode: url.searchParams.get('mode'), timeMode: url.searchParams.get('timeMode'), customFrom: url.searchParams.get('customFrom') || undefined, customTo: url.searchParams.get('customTo') || undefined });
    if (url.pathname === '/api/advanced-analytics/monthly-trend') return AdvancedAnalytics.getMonthlyTrend({ firm, dimension: url.searchParams.get('dimension'), months: url.searchParams.get('months') ? Number(url.searchParams.get('months')) : undefined, valueMode: url.searchParams.get('valueMode') || undefined });
    if (url.pathname === '/api/advanced-analytics/compare') return AdvancedAnalytics.compareEntities({ firm, dimension: url.searchParams.get('dimension'), valueA: url.searchParams.get('valueA'), valueB: url.searchParams.get('valueB'), timeMode: url.searchParams.get('timeMode'), customFrom: url.searchParams.get('customFrom') || undefined, customTo: url.searchParams.get('customTo') || undefined });
    return AdvancedAnalytics.compareAvatarVsWholesale({ firm, timeMode: url.searchParams.get('timeMode'), customFrom: url.searchParams.get('customFrom') || undefined, customTo: url.searchParams.get('customTo') || undefined });
  }));
}
