import { reportRepo } from '../data/repositories/reportRepo';
import { companyRepo } from '../data/repositories/companyRepo';
import {
  dashboardRepo, outstandingRepo, ledgerRepo, stockRepo, orderRepo, analyticsRepo, voucherRepo, warehouseRepo,
} from '../data/repositories';
import { memo, sig } from './cache';
import type { DateRange, FirmSelection, FactKind, GroupByDim, ValueMode, AdvFilter } from '../types';

export const dashboardService = {
  load: (firm: FirmSelection, range: DateRange | null) =>
    memo(sig('dash', firm, range), () => dashboardRepo.get(firm, range)),
};

export const reportService = {
  grouped: (p: { firm: FirmSelection; range: DateRange | null; fact: FactKind; groupBy: GroupByDim; valueMode?: ValueMode; search?: string; filters?: AdvFilter[]; compareWith?: string }) =>
    memo(sig('grp', p.firm, p.range, p.fact, p.groupBy, p.valueMode, p.search, p.filters, p.compareWith), () => reportRepo.grouped(p)),
  comparative: (p: any) => reportRepo.comparative(p),
  vouchers: (p: any) => reportRepo.vouchers(p),
  voucherDetail: (firm: string, id: number, filters?: AdvFilter[]) => memo(sig('vd', firm, id, filters), () => reportRepo.voucherDetail(firm, id, filters)),
  filterOptions: (firm: FirmSelection, field: string, q: string) => reportRepo.filterOptions(firm, field, q),
  reconciliation: (p: { firm: FirmSelection; range: DateRange | null; ledger: string; rootStockGroup?: string }) =>
    memo(sig('recon', p.firm, p.range, p.ledger, p.rootStockGroup), () => reportRepo.reconciliation(p)),
};

export const salesService = {
  report: (firm: FirmSelection, range: DateRange | null, groupBy: GroupByDim, valueMode: ValueMode, search: string) =>
    reportService.grouped({ firm, range, fact: 'sales', groupBy, valueMode, search }),
};

export const outstandingService = {
  receivable: (firm: FirmSelection) => memo(sig('out-r', firm), () => outstandingRepo.get(firm, 'receivable')),
  payable: (firm: FirmSelection) => memo(sig('out-p', firm), () => outstandingRepo.get(firm, 'payable')),
};

export const ledgerService = {
  search: (firm: FirmSelection, q: string) => ledgerRepo.search(firm, q),
  statement: (firm: FirmSelection, ledger: string, range: DateRange | null, filters?: AdvFilter[]) =>
    memo(sig('led', firm, ledger, range, filters), () => ledgerRepo.statement(firm, ledger, range, filters)),
  daybook: (firm: FirmSelection, range: DateRange | null, voucherType: string, search: string) =>
    memo(sig('dbk', firm, range, voucherType, search), () => ledgerRepo.daybook(firm, range, voucherType, search)),
  voucherTypes: (firm: FirmSelection) => memo(sig('vt', firm), () => ledgerRepo.voucherTypes(firm)),
  cashBank: (firm: FirmSelection) => memo(sig('cb', firm), () => ledgerRepo.cashBank(firm)),
};

export const stockService = {
  summary: (firm: FirmSelection, groupBy: string, search: string, fl?: AdvFilter[], godown?: string, range?: DateRange | null) => memo(sig('stk', firm, groupBy, search, fl, godown, range?.from, range?.to), () => stockRepo.summary(firm, groupBy, search, fl, godown, range)),
  movement: (firm: FirmSelection, range: DateRange | null, search: string, fl?: AdvFilter[]) => memo(sig('mov', firm, range, search, fl), () => stockRepo.movement(firm, range, search, fl)),
  godowns: (firm: FirmSelection) => memo(sig('godowns', firm), () => warehouseRepo.godowns(firm)),
};

export const orderService = {
  salesOrders: (firm: FirmSelection, range: DateRange | null, search: string, waitingDays?: DateRange | null) => memo(sig('so', firm, range, search, waitingDays || null), () => orderRepo.salesOrders(firm, range, search, waitingDays)),
  purchaseOrders: (firm: FirmSelection) => memo(sig('po', firm), () => orderRepo.purchaseOrders(firm)),
};

export const analyticsService = {
  top: (firm: FirmSelection, range: DateRange | null, limit: number, fl?: AdvFilter[]) => memo(sig('top', firm, range, limit, fl), () => analyticsRepo.top(firm, range, limit, fl)),
  inactiveCustomers: (firm: FirmSelection, sinceDays: number, fl?: AdvFilter[]) => memo(sig('ic', firm, sinceDays, fl), () => analyticsRepo.inactiveCustomers(firm, sinceDays, fl)),
  inactiveItems: (firm: FirmSelection, sinceDays: number, fl?: AdvFilter[]) => memo(sig('ii', firm, sinceDays, fl), () => analyticsRepo.inactiveItems(firm, sinceDays, fl)),
  hierarchyDiagnostics: (firm: FirmSelection) => analyticsRepo.hierarchyDiagnostics(firm),
};

export const dataQualityService = {
  load: (firm: FirmSelection) => companyRepo.dataQuality(firm),
};

export { companyRepo, voucherRepo };
