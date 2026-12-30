import { getAdapter } from '../../config/dataSource';
import type { DateRange, FirmSelection, AdvFilter } from '../../types';
import type { HierarchyType, HierarchyLevel } from '../../types/hierarchy';
import type { SalesmanDistributionOverview, SalesmanDistributionNode } from '../../types/salesmanDistribution';
import { encodeFilters } from './reportRepo';

function rp(range: DateRange | null) { return range ? { from: range.from, to: range.to } : {}; }

export const hierarchyRepo = {
  roots: (firm: FirmSelection, type: HierarchyType, fact: string, range: DateRange | null) =>
    getAdapter().get<HierarchyLevel>('/hierarchy/roots', { firm, type, fact, ...rp(range) }),
  children: (firm: FirmSelection, type: HierarchyType, group: string, fact: string, range: DateRange | null) =>
    getAdapter().get<HierarchyLevel>('/hierarchy/children', { firm, type, group, fact, ...rp(range) }),
};

export const salesmanDistributionRepo = {
  overview: (firm: FirmSelection, fact: string, range: DateRange | null) =>
    getAdapter().get<SalesmanDistributionOverview>('/salesman-distribution/overview', { firm, fact, ...rp(range) }),
  node: (firm: FirmSelection, group: string, salesman: string, fact: string, range: DateRange | null) =>
    getAdapter().get<SalesmanDistributionNode>('/salesman-distribution/node', { firm, group, salesman, fact, ...rp(range) }),
};

export const dashboardRepo = {
  get: (firm: FirmSelection, range: DateRange | null) => getAdapter().get<any>('/dashboard', { firm, ...rp(range) }),
};

export const outstandingRepo = {
  get: (firm: FirmSelection, type: 'receivable' | 'payable') => getAdapter().get<any>('/outstanding', { firm, type }),
};

export const ledgerRepo = {
  search: (firm: FirmSelection, q: string) => getAdapter().get<any>('/ledgers', { firm, q }),
  statement: (firm: FirmSelection, ledger: string, range: DateRange | null, fl?: AdvFilter[]) =>
    getAdapter().get<any>('/ledger-statement', { firm, ledger, filters: encodeFilters(fl), ...rp(range) }),
  daybook: (firm: FirmSelection, range: DateRange | null, voucherType: string, search: string) =>
    getAdapter().get<any>('/daybook', { firm, voucherType, search, ...rp(range) }),
  voucherTypes: (firm: FirmSelection) => getAdapter().get<{ rows: string[] }>('/voucher-types', { firm }),
  cashBank: (firm: FirmSelection) => getAdapter().get<any>('/cashbank', { firm }),
};

export const stockRepo = {
  summary: (firm: FirmSelection, groupBy: string, search: string, fl?: AdvFilter[], godown?: string, range?: DateRange | null) => getAdapter().get<any>('/stock', { firm, groupBy, search, filters: encodeFilters(fl), godown, ...rp(range || null) }),
  page: (firm: FirmSelection, search: string, limit: number) => getAdapter().get<any>('/stock', { firm, groupBy: 'stockItem', search, limit }),
  browse: (firm: FirmSelection, p: { groupBy: string; search?: string; filters?: { field: string; values: string[] }[]; godown?: string; limit?: number }) =>
    getAdapter().get<any>('/stock', { firm, groupBy: p.groupBy, search: p.search || '', filters: encodeFilters(p.filters as AdvFilter[] | undefined), godown: p.godown || undefined, limit: p.limit || undefined }),
  movement: (firm: FirmSelection, range: DateRange | null, search: string, fl?: AdvFilter[]) => getAdapter().get<any>('/item-movement', { firm, search, filters: encodeFilters(fl), ...rp(range) }),
  itemPrices: (firm: FirmSelection, name: string) => getAdapter().get<{ rows: ItemPriceCard[] }>('/stock/item-prices', { firm, name }),
};
export type TallyPrice = { level: string; rate: number; asOfDate: string };
export type ItemPriceCard = { firm: string; name: string; qty: number | null; prices: TallyPrice[]; godowns?: Record<string, number>; godownsAt?: string | null };

export const warehouseRepo = {
  godowns: (firm: FirmSelection) => getAdapter().get<{ rows: { name: string; firm: string; stockKnown?: boolean }[] }>('/warehouse/godowns', { firm }),
};

export const orderRepo = {
  salesOrders: (firm: FirmSelection, range: DateRange | null, search: string, waitingDays?: DateRange | null) => getAdapter().get<any>('/sales-orders', { firm, search, ...rp(range), ...(waitingDays ? { waitingFrom: waitingDays.from, waitingTo: waitingDays.to } : {}) }),
  purchaseOrders: (firm: FirmSelection) => getAdapter().get<any>('/purchase-orders', { firm }),
};

export const salesRepo = {
};

export const voucherRepo = {
  detail: (firm: string, id: number) => getAdapter().get<any>(`/voucher/${encodeURIComponent(firm)}/${id}`),
};

export const analyticsRepo = {
  top: (firm: FirmSelection, range: DateRange | null, limit: number, fl?: AdvFilter[]) => getAdapter().get<any>('/top', { firm, limit, filters: encodeFilters(fl), ...rp(range) }),
  inactiveCustomers: (firm: FirmSelection, sinceDays: number, fl?: AdvFilter[]) => getAdapter().get<any>('/inactive-customers', { firm, sinceDays, filters: encodeFilters(fl) }),
  inactiveItems: (firm: FirmSelection, sinceDays: number, fl?: AdvFilter[]) => getAdapter().get<any>('/inactive-items', { firm, sinceDays, filters: encodeFilters(fl) }),
  hierarchyDiagnostics: (firm: FirmSelection) => getAdapter().get<any>('/hierarchy-diagnostics', { firm }),
};
