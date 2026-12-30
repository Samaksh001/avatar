export type TallyConnectionInput = {
  ip: string;
  port: number;
};

export type FetchBasicDataInput = TallyConnectionInput & {
  companyName: string;
  fromDate?: string;
  toDate?: string;
};

export type Settings = {
  ip: string;
  port: number;
  selectedCompany: string;
  syncType: "manual" | "automatic";
  syncFrequency: "5m" | "10m" | "15m" | "30m" | "1h" | "6h" | "24h";
  syncTypeChosen: boolean;
  lastFullSweepAt: string;
  lastSyncByCompany: Record<string, string>;
  lastFullSweepByCompany: Record<string, string>;
  changeNumbersByCompany: Record<string, { quick: string; wide: string; wideAt: string; sweep: string }>;
  lastSyncTime: string;
  fastBills?: boolean;
  tallyStartWaitMinutes: number;
  officeFrom: number;
  officeTo: number;
  allowSalesOrderExport?: boolean;
  tallyPushMode?: "dryRunOnly" | "enabled";
  defaultVoucherType?: "Sales Order";
  createAsOptional?: boolean;
  preventDuplicateSourceOrderId?: boolean;
  saveXmlLogs?: boolean;
  requireApprovalBeforePush?: boolean;
  allowedCompanies?: string[];
};

export type TallyRequestResult<T> = {
  ok: boolean;
  message: string;
  requestXml?: string;
  rawXml: string;
  parsedXml: unknown;
  data: T[];
};

export type TallyConnectionResult = {
  connected: boolean;
  message: string;
  companies: Company[];
  rawXml: string;
  parsedXml: unknown;
};

export type Company = {
  name: string;
  // The company's last voucher / master alteration number (Tally's AltVchID /
  // AltMstID). Any voucher created or altered moves AltVchID, so an unchanged
  // value means nothing to fetch. Empty when Tally did not send it.
  altVchId?: string;
  altMstId?: string;
};

export type LedgerGroup = {
  name: string;
  parent?: string;
  primaryGroup?: string;
  guid?: string;
  masterId?: string;
};

export type Ledger = {
  name: string;
  parent?: string;
  mailingName?: string;
  address?: string;
  state?: string;
  country?: string;
  gstin?: string;
  mobile?: string;
  phone?: string;
  email?: string;
  openingBalance?: string;
  closingBalance?: string;
  creditLimit?: string;
  creditPeriod?: string;
  guid?: string;
  masterId?: string;
};

export type StockItem = {
  name: string;
  parent?: string;
  stockCategory?: string;
  baseUnits?: string;
  alternateUnit?: string;
  hsnCode?: string;
  gstRate?: string;
  openingBalance?: string;
  closingBalance?: string;
  standardRate?: string;
  lastSalesRate?: string;
  lastPurchaseRate?: string;
  priceLevels?: string[];
  guid?: string;
  masterId?: string;
};

export type Voucher = {
  voucherNumber?: string;
  voucherType?: string;
  date?: string;
  partyName?: string;
  amount?: string;
  narration?: string;
  referenceNumber?: string;
  guid?: string;
  masterId?: string;
};

export type BasicDataResult = {
  companyName: string;
  fetchedAt: string;
  companies: TallyRequestResult<Company>;
  ledgers: TallyRequestResult<Ledger>;
  stockItems: TallyRequestResult<StockItem>;
  vouchers: TallyRequestResult<Voucher>;
};

export type SyncInput = TallyConnectionInput & {
  companyName: string;
  fromDate: string;
  toDate: string;
  batchSize?: number;
};

export type SyncEntityResult = {
  entityType: string;
  fetched: number;
  inserted: number;
  updated: number;
  unchanged?: number;
  failed: number;
  status: "success" | "partial" | "failed" | "skipped";
  message: string;
  details?: unknown;
};

export type SyncProgress = {
  stage: string;
  entityType: string;
  step: number;
  totalSteps: number;
  percent: number;
  status: "pending" | "running" | "success" | "partial" | "failed" | "skipped";
  message: string;
  fetched?: number;
  inserted?: number;
  updated?: number;
  unchanged?: number;
  failed?: number;
};

export type SyncResult = {
  companyName: string;
  syncType: "full" | "incremental";
  startedAt: string;
  finishedAt: string;
  dbPath: string;
  results: SyncEntityResult[];
};
