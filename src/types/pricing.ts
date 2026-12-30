import type { PIStatus, PIClassification } from './productIntelligence';

export type CostMethod = 'latest' | 'wavg3' | 'wavg5' | 'highest' | 'manual';
export type ExpenseMode = 'percentage' | 'fixedPerUnit' | 'fixedTotalByQty' | 'fixedTotalByValue';
export type RoundingRule = 'none' | 'nearest1' | 'nearest5' | 'nearest10' | 'nearest50';
export type ReviewDecision = 'Draft' | 'Needs Review' | 'Suggested' | 'Approved' | 'Rejected' | 'Ignored' | 'Locked';
export type VersionStatus = 'Draft' | 'Active' | 'Archived';
export type MatchMethod = 'remembered' | 'code_exact' | 'code_in_name' | 'name_exact' | 'alias' | 'fuzzy_high' | 'fuzzy_low' | 'category_match' | 'multiple_matches' | 'manual' | 'unmatched';
export type MatchConfidence = 'High' | 'Medium' | 'Low' | 'None';

export interface PricingVersion {
  id: number; firm: string; version_number: number; import_date: string; imported_by: string;
  effective_date: string | null; source_filename: string | null;
  row_count: number; matched_count: number; unmatched_count: number; edited_rows: number; review_rows: number;
  skipped_row_count?: number; category?: string | null;
  status: VersionStatus; change_summary: string | null; created_at: string;
}

export type PriceListCategory = 'LED' | 'Wire & Pipe' | 'Accessories' | 'Appliances';
export type PriceListSummary = PricingVersion & { category: PriceListCategory };

export interface PurchaseHistoryEvent {
  date: string; qty: number; amount: number; rate: number; supplier: string; voucherNo: string; voucherType: string; firm: string;
  voucherId: number | null;
}

export interface RiskFlags {
  costIncreased: boolean; costDecreased: boolean; marginRisk: boolean; lossMaking: boolean;
  underpriced: boolean; overpricingRisk: boolean; costUnknown: boolean;
  priceUpdateRequired: boolean; manualReviewRequired: boolean; locked: boolean; unmatched: boolean;
  multipleMatches: boolean; duplicateCode: boolean; invalidPrice: boolean; bigPriceChange: boolean;
  importedCostMismatch?: boolean;
}

export interface MatchCandidate { itemKey: string; tallyName: string; firm: string; classification: PIClassification | null }

export interface PricingRow {
  id: number; versionId: number; firm: string;
  productCode: string | null; importedName: string;
  matchedItemKey: string | null; matchedTallyName: string | null; matchedFirm: string | null;
  matchMethod: MatchMethod; matchConfidence: MatchConfidence;
  classification: PIClassification | 'Unknown'; statuses: PIStatus[];
  category: string | null; unit: string | null; hsnCode: string | null; gstRate: number | null;
  mrp: number | null; sellingPrice: number; dealerPrice: number | null; distributorPrice: number | null;
  previousSellingPrice: number | null; baseCostImported: number | null;
  priceChangePct: number | null; priceChangeValue: number | null;
  remarks: string | null; adminRemarks: string | null; reviewStatus: string; reviewReason: string | null;
  freightPct: number; additionalCost: number; packingCost: number; handlingCost: number; bufferPct: number;
  gstPaid: number; discountPct: number; rlp: number | null;
  expenseMode: ExpenseMode; costMethod: CostMethod; costMethodLabel: string;
  manualLockedCost: number | null; isLocked: boolean; targetMarginPct: number; roundingRule: RoundingRule;
  createdAt: string; updatedAt: string;

  latestPurchaseCost: number | null; latestPurchaseDate: string | null; latestSupplier: string | null;
  previousPurchaseCost: number | null; weightedAvgLast3: number | null; weightedAvgLast5: number | null;
  highestRecentCost: number | null; purchaseEventCount: number;
  selectedCost: number | null; costSource: string; costUnknown: boolean;
  importedCost: number | null; tallyCost: number | null; costMismatch: boolean;
  purchaseHistory: PurchaseHistoryEvent[];

  freightAmount: number | null; bufferAmount: number | null; landedSubtotal: number | null; safeCost: number | null;

  marginValue: number | null; marginPct: number | null; markupPct: number | null;
  requiredSellingPrice: number | null; priceChangeNeeded: number | null;
  estimatedProfitPerUnit: number | null; salesQty: number; salesValue: number; lastSaleDate: string;
  estimatedTotalProfit: number | null; contributionPct?: number | null;

  suggestedPriceRaw: number | null; suggestedPrice: number | null; newMarginAtSuggested: number | null;

  riskFlags: RiskFlags; reviewReasons: string[]; riskScore: number; costChangePct: number | null;
  manualReviewRequired: boolean; pushAllowed: string | null; pushSeverity: string | null;

  decision: ReviewDecision; decisionNote: string | null; decidedAt: string | null;
  extraColumns: Record<string, string>;
}

export interface WorkbookTotals { totalSellingValue: number; totalEstimatedProfit: number; totalSalesValue: number; avgMarginPct: number | null }
export interface WorkbookResponse { version: PricingVersion | null; rows: PricingRow[]; totals: WorkbookTotals | null }

export interface PricingOverview {
  hasActiveVersion: boolean; activeVersion?: PricingVersion; versionCount: number;
  totalProducts: number; matchedCount: number; unmatchedCount: number; reviewCount: number;
  lossMakingCount: number; marginRiskCount: number; costUnknownCount?: number; lockedCount: number;
  totalEstimatedProfit: number; avgMarginPct: number | null; versions: PricingVersion[];
}

export interface SheetInfo { name: string; index: number }
export interface ListSheetsResponse { format: 'csv' | 'xlsx'; sheets: SheetInfo[] }
export interface ParseSheetResponse {
  columns: string[]; rows: string[][]; format: string; sheetName: string; rowCount: number;
  headerRowIndex: number; totalGridRows: number; warning: string | null; grid: (string | number)[][] | null;
  suggestedMapping: Record<string, string>; requiredFields: string[]; mappableFields: string[]; filename: string;
}
export interface ValidationIssue { rowIndex: number; field: string; severity: 'error' | 'warning'; message: string }
export interface ValidationResult { issues: ValidationIssue[]; errorCount: number; warningCount: number; rowCount: number; cleanRowCount: number }
export interface TypedImportRow {
  productCode?: string; importedName?: string; sellingPrice?: number | null;
  category?: string; unit?: string; mrp?: number | null; dealerPrice?: number | null; distributorPrice?: number | null;
  baseCostImported?: number | null; gstRate?: number | null; hsnCode?: string; effectiveDate?: string; remarks?: string;
  extraColumns?: Record<string, string>;
}
export interface ColumnMapResponse { rows: TypedImportRow[]; validation: ValidationResult }

export interface MatchedImportRow extends TypedImportRow {
  matchedItemKey: string | null; matchedTallyName: string | null; matchedFirm: string | null;
  matchMethod: MatchMethod; matchConfidence: MatchConfidence;
  matchedClassification: PIClassification | null; matchedStatuses: PIStatus[];
  candidates: MatchCandidate[];
}

export interface CostsRow {
  id: number; productCode: string | null; importedName: string; matchedTallyName: string | null;
  costMethod: CostMethod; costMethodLabel: string; costSource: string; costUnknown: boolean;
  latestPurchaseCost: number | null; latestPurchaseDate: string | null; latestSupplier: string | null;
  previousPurchaseCost: number | null; weightedAvgLast3: number | null; weightedAvgLast5: number | null;
  highestRecentCost: number | null; manualLockedCost: number | null; isLocked: boolean;
  selectedCost: number | null; purchaseEventCount: number; purchaseHistory: PurchaseHistoryEvent[]; costChangePct: number | null;
}
export interface CostsResponse { version: PricingVersion | null; rows: CostsRow[] }

export interface ProfitabilityCategory { category: string; sellingValue: number; profit: number; salesValue: number; productCount: number }
export interface ProfitabilityResponse extends WorkbookResponse { byCategory: ProfitabilityCategory[] }

export interface ProfitabilityAllResponse { rows: PricingRow[]; totals: WorkbookTotals }

export interface SimulateOverrides {
  costMethod?: CostMethod; freightPct?: number; additionalCost?: number; bufferPct?: number;
  targetMarginPct?: number; roundingRule?: RoundingRule; newSellingPrice?: number;
  costIncreasePct?: number; costDecreasePct?: number; competitorPrice?: number;
}
export interface CostWaterfall {
  selectedCost: number | null; freightAmount: number | null; additionalCost: number; packingCost: number;
  handlingCost: number; bufferAmount: number | null; safeCost: number | null;
}
export interface SimulateResponse {
  ok: boolean; error?: string;
  baseline: { safeCost: number | null; marginPct: number | null; sellingPrice: number; estimatedProfitPerUnit: number | null; waterfall: CostWaterfall };
  simulated: {
    safeCost: number | null; currentMargin: number | null; newMargin: number | null; markupPct: number | null;
    sellingPrice: number; estimatedProfitPerUnit: number | null; profitChange: number | null;
    requiredPrice: number | null; suggestedPrice: number | null; salesQty: number;
    estimatedTotalProfit: number | null; profitTotalChange: number | null; waterfall: CostWaterfall;
  };
  warnings: string[]; riskFlags: RiskFlags; recommendation: string;
}

export interface SuggestionRow {
  id: number; productCode: string | null; importedName: string; matchedTallyName: string | null;
  currentPrice: number; safeCost: number | null; currentMargin: number | null; targetMargin: number;
  suggestedPrice: number; newMargin: number | null; priceGapPct: number | null;
  reason: string; action: string; confidence: 'High' | 'Medium' | 'Low'; statuses: PIStatus[];
  pushAllowed: string | null; riskFlags: RiskFlags; decision: ReviewDecision; decisionNote: string | null; isLocked: boolean;
}
export interface SuggestionsResponse { version: PricingVersion | null; rows: SuggestionRow[] }

export interface ApprovalRow {
  id: number; productCode: string | null; importedName: string; currentPrice: number; suggestedPrice: number | null;
  currentMargin: number | null; suggestedMargin: number | null; reason: string; riskFlags: RiskFlags; riskScore: number;
  createdDate: string; status: ReviewDecision; adminNote: string | null; isLocked: boolean;
}
export interface ApprovalResponse { version: PricingVersion | null; rows: ApprovalRow[] }

export interface ExcelNotInTallyRow { rowId: number; category: string; productCode: string | null; importedName: string }
export interface TallyNotInExcelRow { tallyName: string; firm: string; group: string; category: string; closingQty: number; rate: number }
export interface CoverageGapsResponse {
  excelNotInTally: ExcelNotInTallyRow[]; tallyNotInExcel: TallyNotInExcelRow[];
  cards: { excelNotInTallyCount: number; tallyNotInExcelCount: number };
}

export interface CompetitorRow {
  id: number; item_key: string; firm: string; competitor_brand: string | null; competitor_product: string | null;
  competitor_price: number; source: string | null; market: string | null; note: string | null; created_by: string; created_at: string;
}
export interface CompetitorComparisonRow {
  productCode: string | null; importedName: string; avatarPrice: number; competitorBrand: string | null;
  competitorProduct: string | null; competitorPrice: number; source: string | null; market: string | null;
  date: string; note: string | null; difference: number; differencePct: number | null; marginRoom: number | null;
  suggestedAction: string; id: number;
}
export interface CompetitorComparisonResponse { version: PricingVersion | null; rows: CompetitorComparisonRow[] }

export interface DiagnosticsResponse {
  version: PricingVersion | null;
  summary: {
    totalRows: number; skippedRowCount: number; unmatchedCount: number; multipleMatchesCount: number; lowConfidenceCount: number;
    noCostCount: number; noPurchaseHistoryCount: number; missingSellingPriceCount: number; marginRiskCount: number;
    lossMakingCount: number; manualLockedCount: number; needingReviewCount: number; duplicateCodeCount: number;
    avatarNotInPriceListCount: number;
  };
  unmatched: { id: number; productCode: string | null; importedName: string; sellingPrice: number }[];
  multipleMatches: { id: number; productCode: string | null; importedName: string; sellingPrice: number }[];
  lowConfidence: { id: number; productCode: string | null; importedName: string; matchedTallyName: string | null; matchMethod: MatchMethod }[];
  noCost: { id: number; productCode: string | null; importedName: string; matchedTallyName: string | null; isLocked: boolean }[];
  missingSellingPrice: { id: number; productCode: string | null; importedName: string; sellingPrice: number | null }[];
  duplicateCodes: { productCode: string; count: number }[];
  avatarNotInPriceList: { itemKey: string; tallyName: string; firm: string }[];
}

export interface WorkbookColumn {
  id: number; version_id: number; col_key: string; label: string; source: 'original' | 'custom';
  data_type: 'text' | 'number'; position: number; editable: number; created_at: string;
}

export interface AuditLogRow {
  id: number; version_id: number; row_id: number; item_key: string | null; field: string;
  old_value: string | null; new_value: string | null; change_type: string; changed_by: string; changed_at: string;
}

export interface LockedRowSummary { id: number; productCode: string | null; importedName: string; manualLockedCost: number | null; updatedAt: string }

export interface VersionCompareRow { productCode: string | null; importedName: string; oldPrice: number | null; newPrice: number; changePct: number | null; status: 'New' | 'Unchanged' | 'Increased' | 'Decreased' }

export interface HelpSection { id: string; title: string; body: string }
export interface HelpResponse { sections: HelpSection[] }

export interface RowEdit { rowId: number; patch: Record<string, any> }
