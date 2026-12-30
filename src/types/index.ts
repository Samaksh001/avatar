
export interface Company {
  key: string;
  name: string;
  oldBooks?: boolean;
  successor?: string;
  dbPath: string;
  sizeBytes: number;
  mtime: number;
}

export interface CompaniesResponse {
  ok: boolean;
  error?: string;
  dataPath: string;
  defaultPath: string;
  sampleBooks?: boolean;
  companies: Company[];
}

export type FirmSelection = string; 

export interface DateRange {
  from: string; 
  to: string;   
}

export type FactKind = 'sales' | 'purchase' | 'receipt' | 'payment' | 'creditNote' | 'debitNote' | 'all' | 'salesNet' | 'salesGross' | 'purchaseGross' | 'expense';

export type GroupByDim =
  | 'ledger' | 'bills' | 'voucherNumber' | 'voucherType'
  | 'ledgerGroup' | 'directLedgerGroup' | 'parentLedgerGroup' | 'salesmen' | 'rootLedgerGroup' | 'ledgerGroupPath'
  | 'stockItem' | 'stockGroup' | 'directStockGroup' | 'parentStockGroup' | 'rootStockGroup' | 'stockGroupPath' | 'stockCategory'
  | 'costCenter' | 'costCategory'
  | 'month' | 'date' | 'quarter' | 'fy' | 'firm';

export type FilterField =
  | 'ledger' | 'directLedgerGroup' | 'parentLedgerGroup' | 'salesmen' | 'rootLedgerGroup' | 'ledgerGroupPath' | 'ledgerGroupAny'
  | 'stockItem' | 'directStockGroup' | 'parentStockGroup' | 'rootStockGroup' | 'stockGroupPath' | 'stockCategory' | 'stockGroupAny'
  | 'voucherType' | 'voucherNumber' | 'ledgerAddress' | 'ledgerState' | 'priceLevel' | 'firm';

export interface AdvFilter {
  field: FilterField;
  values: string[];
}

export interface FilterOption { value: string; count: number; }

export type ValueMode = 'amount' | 'quantity' | 'gross' | 'net' | 'percentage' | 'growth';

export interface GroupRow {
  name: string;
  amount: number;
  qty: number;
  voucherCount: number;
  contribution: number;
  growth: number | null;
  prev: number;
}

export type CompareWith = 'prev_period' | 'prev_year' | 'none';

export interface GroupedReport {
  groupBy: GroupByDim;
  groupByLabel: string;
  itemMode: boolean;
  rows: GroupRow[];
  total: { amount: number; qty: number; voucherCount: number };
  chart: { name: string; value: number }[];
  warnings: string[];
  unavailable?: boolean;
  compareWith?: CompareWith;
  compareLabel?: string;
  compareRange?: { from: string; to: string };
  ownFirms?: { amount: number; lines: number; parties: { party: string; amount: number }[] } | null;
  otherMoney?: { amount: number; count: number; ownFirm: number; label: string; basis?: string };
  period?: { from: string | null; to: string | null; label: string };
}

export interface KpiValue { amount: number; count: number; basis?: string; gross?: number; advances?: number; }

export interface DashboardData {
  kpis: Record<string, KpiValue>;
  trend: { name: string; sales: number; purchase: number; receipt: number; payment: number }[];
  topLedgers: { name: string; value: number }[];
  topItems: { name: string; value: number }[];
  topGroups: { name: string; value: number }[];
  vtypeDist: { name: string; value: number }[];
  warnings?: string[]; incomplete?: boolean;
}

export interface VoucherListRow {
  voucherId: number;
  date: string;
  voucherNo: string;
  voucherType: string;
  cls: string;
  party: string;
  amount: number;
  narration: string;
  firm: string;
}

export interface ReconciliationRow {
  firm: string;
  voucherId: number;
  date: string;
  voucherNo: string;
  voucherType: string;
  cls: string;
  clsLabel: string;
  itemName: string;
  stockGroupPath: string;
  rootStockGroup: string;
  qty: number;
  rate: number;
  amount: number;
  allocatedTax: number;
  allocatedRoundoff: number;
  grossAmount: number;
  signedAmount: number;
  grossAllocationRatio: number;
  qtyRateCheck: number;
  included: boolean;
  reason: string;
}

export interface ReconciliationResult {
  ledger: string;
  rootStockGroup: string;
  range: DateRange | null;
  totals: {
    grossSales: number; returns: number; netMovement: number; otherClassAmount: number;
    voucherCount: number; lineCount: number; excludedLineCount: number;
  };
  classBreakdown: Record<string, number>;
  rows: ReconciliationRow[];
}

export interface VoucherDetail {
  voucher: {
    no: string; type: string; cls: string; date: string; party: string;
    amount: number; mag: number; narration: string; ref: string; firm: string;
  };
  items: { name: string; group: string; qty: number; unit: string; rate: number; amount: number }[];
  ledgerEntries: { ledger: string; amount: number; type: string }[];
  bill?: BillBreakup | null;
}
export interface BillBreakup {
  lines: { name: string; hsn: string; qty: number; unit: string; per: string; rate: number; disc: number; gst: number; amount: number }[];
  itemsTotal: number; charges: { name: string; amount: number }[]; total: number; gap: number; words: string;
  qty: { n: number; unit: string } | null; priceLevel: string; goodsLedger: string;
  tax: { inter: boolean; taxable: number; total: number; rows: { hsn: string; taxable: number; rate: number; cgst: number; sgst: number; igst: number; tax: number }[] } | null;
  sellerGstin: string; buyerGstin: string; placeOfSupply: string; terms: string; irn: string; ackNo: string;
}
