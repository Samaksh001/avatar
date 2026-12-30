import { getAdapter } from '../../config/dataSource';
import { ownBrand, useCompany } from '../../app/company';
import type { GroupedReport, DateRange, FirmSelection, FactKind, GroupByDim, ValueMode, VoucherListRow, VoucherDetail, AdvFilter, FilterOption, ReconciliationResult } from '../../types';

interface BaseParams { firm: FirmSelection; range: DateRange | null; }
function rangeParams(range: DateRange | null) {
  return range ? { from: range.from, to: range.to } : {};
}
/** Sent as a brand to mean "our own brand"; the server knows which goods those are. */
export const OWN_BRAND = '__own__';
export const brandLabel = (value: string) => (value === OWN_BRAND ? ownBrand() : value);
/** Our own brand to start with, or every brand when the company has none. */
export const ownBrandPick = (): AdvFilter[] => (useCompany.getState().profile.brand.mode === 'none' ? [] : [{ field: 'rootStockGroup', values: [OWN_BRAND] }]);

export function encodeFilters(filters?: AdvFilter[]): string | undefined {
  const active = (filters || []).filter((f) => f.values && f.values.length);
  return active.length ? JSON.stringify(active) : undefined;
}

export interface ProductSalesGroup { key: string; name: string; qty: number; value: number; last: string; bills: number; shops: number; firm?: string; town?: string }
export interface ProductSalesResponse {
  item: string; unit: string; lastSold: string; total: { qty: number; value: number; bills: number; shops: number };
  months: ProductSalesGroup[]; shops: ProductSalesGroup[]; towns: ProductSalesGroup[]; salesmen: ProductSalesGroup[];
  bills: { firm: string; voucherId: number; no: string; date: string; party: string; isReturn: boolean; narration?: string; qty: number; value: number }[];
}

export const reportRepo = {
  productSales: (p: BaseParams & { item: string; shop?: string; town?: string; salesman?: string; bills?: number }) =>
    getAdapter().get<ProductSalesResponse>('/product-sales', { firm: p.firm, item: p.item, shop: p.shop || undefined, town: p.town || undefined, salesman: p.salesman || undefined, bills: p.bills, ...rangeParams(p.range) }),

  grouped: (p: BaseParams & { fact: FactKind; groupBy: GroupByDim; valueMode?: ValueMode; search?: string; filters?: AdvFilter[]; compareWith?: string }) =>
    getAdapter().get<GroupedReport>('/report', {
      firm: p.firm, fact: p.fact, groupBy: p.groupBy, valueMode: p.valueMode, search: p.search,
      compareWith: p.compareWith || 'prev_period',
      filters: encodeFilters(p.filters), ...rangeParams(p.range),
    }),

  comparative: (p: { firm: FirmSelection; fact: FactKind; groupBy: GroupByDim; metric: string; display: string; periods: any[]; baseIndex?: number; filters?: AdvFilter[] }) =>
    getAdapter().post<any>('/comparative', { ...p, filters: (p.filters || []).filter((f) => f.values && f.values.length) }),

  vouchers: (p: BaseParams & { fact?: FactKind; dim?: string; value?: string; search?: string; filters?: AdvFilter[]; limit?: number }) =>
    getAdapter().get<{ rows: VoucherListRow[]; total: { amount: number; count: number }; byKind?: { kind: string; count: number; amount: number }[] }>('/vouchers', {
      firm: p.firm, fact: p.fact, dim: p.dim, value: p.value, search: p.search, limit: p.limit,
      filters: encodeFilters(p.filters), ...rangeParams(p.range),
    }),

  salesOrderLines: (firm: string, key: string, no: string) => getAdapter().get<{ ok: boolean; rows: { name: string; qty: number; unit: string; rate: number; amount: number }[] }>('/sales-order-lines', { firm, key, no }),
  voucherDetail: (firm: string, id: number, filters?: AdvFilter[]) => getAdapter().get<VoucherDetail>(`/voucher/${encodeURIComponent(firm)}/${id}`, { filters: encodeFilters(filters) }),

  filterOptions: (firm: FirmSelection, field: string, q: string, limit = 300) =>
    getAdapter().get<{ field: string; label: string; total: number; rows: FilterOption[] }>('/filter-options', { firm, field, q, limit }),

  reconciliation: (p: BaseParams & { ledger: string; rootStockGroup?: string }) =>
    getAdapter().get<ReconciliationResult>('/reconciliation', { firm: p.firm, ledger: p.ledger, rootStockGroup: p.rootStockGroup, ...rangeParams(p.range) }),
};
