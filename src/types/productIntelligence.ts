
export type PIClassification = 'Avatar' | 'Wholesale' | 'Unknown';

export type PIStatus =
  | 'Range Keeper' | 'Selling' | 'High Potential' | 'New Launch' | 'Seasonal'
  | 'Cost Issue' | 'Product Issue' | 'Complaint Issue' | 'Old Stock'
  | 'Slow Moving' | 'Dead Stock' | 'Contractor Product' | 'Retail Product'
  | 'Rural Product' | 'Urban Product' | 'Market Specific'
  | 'Do Not Push' | 'Push Carefully' | 'Priority Push';

export type PIPushPriority = 'Normal' | 'Low' | 'High' | 'Priority' | 'Avoid';

export interface PIProduct {
  itemKey: string;
  firm: string;
  tallyName: string;
  displayName: string;
  sku: string;
  directStockGroup: string;
  parentStockGroup: string;
  rootStockGroup: string;
  stockGroupPath: string;
  category: string;
  unit: string;
  classification: PIClassification;
  statuses: PIStatus[];
  pushPriority: PIPushPriority;
  complaintRisk: boolean;
  costIssueReason: string;
  productIssueReason: string;
  complaintReason: string;
  sellingMarkets: string[];
  weakMarkets: string[];
  avoidMarkets: string[];
  adminNotes: string;
  updatedAt: string;
  salesQty: number;
  salesValue: number;
  voucherCount: number;
  retailerCount: number;
  lastSaleDate: string;
  purchaseQty: number;
  purchaseValue: number;
  lastPurchaseDate: string;
  currentStock: number;
  stockValue: number;
}

export interface PIProductDetail {
  itemKey: string;
  tally_name: string;
  display_name: string;
  sku: string;
  firm: string;
  meta: {
    directStockGroup?: string;
    parentStockGroup?: string;
    rootStockGroup?: string;
    stockGroupPath?: string;
    category?: string;
    unit?: string;
  };
  intelligence: {
    classification: PIClassification;
    statuses: PIStatus[];
    aliases: string[];
    pushPriority: PIPushPriority;
    complaintRisk: boolean;
    complaintReason: string;
    costIssueReason: string;
    productIssueReason: string;
    sellingMarkets: string[];
    weakMarkets: string[];
    avoidMarkets: string[];
    adminNotes: string;
    updatedAt: string;
  };
  computed: {
    salesQty: number;
    salesValue: number;
    voucherCount: number;
    retailerCount: number;
    purchaseQty: number;
    purchaseValue: number;
    currentStock: number;
    stockValue: number;
  };
  monthlySales: { month: string; qty: number; value: number; vouchers: number }[];
  retailers: { name: string; qty: number; value: number; lastDate: string }[];
  history: { id: number; change_type: string; old_value: string; new_value: string; changed_by: string; changed_at: string }[];
}

export interface PIOverview {
  totalItems: number;
  classified: number;
  unclassified: number;
  classCounts: Record<string, number>;
  statusCounts: Record<string, number>;
  samakhSalesValue: number;
  wholesaleSalesValue: number;
  samakhStockValue: number;
  topBrands: { brand: string; sales: number; count: number }[];
  avatarCategories: { cat: string; count: number }[];
}

export interface PIProductsResponse {
  rows: PIProduct[];
  total: number;
  page: number;
  limit: number;
}

export type PIWeeklyAction =
  | 'Push This Week' | 'Watch' | 'Hold' | 'Keep Range Only'
  | 'Clear Slowly' | 'Do Not Push' | 'Reorder Watch' | 'On order' | 'Manual Review Needed';

export type PIRiskLevel = 'High' | 'Medium' | 'Low';
export type PIConfidence = 'High' | 'Medium' | 'Low';

export type PIReviewReasonTag =
  | 'classification_conflict' | 'unclassified'
  | 'conflicting_statuses' | 'cost_issue' | 'high_stock_no_tag';

export interface PIWeeklyScore {
  weeklyAction: PIWeeklyAction;
  weeklyScore: number;
  riskLevel: PIRiskLevel;
  confidence: PIConfidence;
  weeklyReason: string;
  reviewReasonTag: PIReviewReasonTag | null;
  stockPressure: string;
}

export interface PIWeeklyProduct {
  key: string;
  tallyName: string;
  displayName: string;
  productCode: string;
  classification: PIClassification;
  category: string;
  salesmen: string;
  parentStockGroup: string;
  directStockGroup: string;
  statuses: PIStatus[];
  pushPriority: string;
  salesValue: number;
  salesQty: number;
  prevSalesValue: number;
  retailerCount: number;
  lastSaleDate: string;
  currentStock: number;
  stockValue: number;
  manualDecision: string | null;
  manualNotes: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  weeklyAction: PIWeeklyAction;
  autoAction?: PIWeeklyAction;
  autoReason?: string;
  decidedByOwner?: boolean;
  weeklyScore: number;
  riskLevel: PIRiskLevel;
  confidence: PIConfidence;
  weeklyReason: string;
  reviewReasonTag: PIReviewReasonTag | null;
}

export interface PIWeeklyWatchlist {
  id: string;
  label: string;
  desc: string;
  products: PIWeeklyProduct[];
}

export interface PIWeeklySummary {
  total: number;
  byAction: Record<string, number>;
  byRisk: Record<string, number>;
  byConfidence: Record<string, number>;
  highStockValueRiskCount: number;
  rangeKeeperLowStockCount: number;
  slowMovingStockValue: number;
  deadStockValue: number;
  notSafeCount: number;
}

export interface PIWeeklyCharts {
  riskValueByLevel: { level: PIRiskLevel; stockValue: number }[];
  pushByCategory: { category: string; count: number }[];
  manualReviewReasons: { tag: string; label: string; count: number }[];
  stockValueByAction: { action: string; stockValue: number }[];
}

export interface PIWeeklyActionsResponse {
  products: PIWeeklyProduct[];
  summary: PIWeeklySummary;
  watchlists: PIWeeklyWatchlist[];
  charts: PIWeeklyCharts;
  comparedAgainst: { from: string; to: string } | null;
}

export interface PIRule {
  id: number;
  rule_name: string;
  field: string;
  operator: string;
  value: string;
  result: string;
  active: number;
  created_at: string;
}
