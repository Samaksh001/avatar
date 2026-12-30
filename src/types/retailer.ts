
export interface RetailerRow {
  id: string;
  teamOwnerId?: number | null;
  notMine?: boolean;
  ownerLabel?: string;
  firm: string;
  ledgerName: string;
  group: string;
  directLedgerGroup: string;
  parentLedgerGroup: string;
  salesman: string;
  rootLedgerGroup: string;
  gstin: string;
  mobile: string;
  state: string;
  address: string;
  totalSales: number;
  avatarSales: number;
  wholesaleSales: number;
  avatarPenetration: number;
  wholesaleDependency: number;
  salesCount: number;
  orderCount: number;
  orderValue: number;
  lastSaleDate: string;
  lastOrderDate: string;
  outstanding: number;
  inactiveDays: number | null;
  activeCategories: number;
  avatarCategories: number;
  riskScore: number;
  riskScoreComputed?: number;
  riskScoreManual?: boolean;
  riskFactors: string[];
  opportunityScore: number;
  opportunityScoreComputed?: number;
  opportunityScoreManual?: boolean;
  opportunityFactors: string[];
  creditLimit?: number | null;
  creditLimitComputed?: number | null;
  creditLimitManual?: boolean;
  creditLimitFactors?: string[];
  overCreditLimit?: boolean;
  scoreOverrideNote?: string | null;
  importanceLevel?: string;
  creditBehavior?: string;
  ownerName?: string;
  oldBookOnly?: boolean;
}

export interface RetailerOverview {
  cards: Record<string, number>;
  distributions: {
    activitySplit: { label: string; value: number }[];
    outstandingRisk: { label: string; value: number }[];
    penetrationBands: { label: string; value: number }[];
  };
  topBySales: RetailerRow[];
  topByOutstanding: RetailerRow[];
  topByOpportunity: RetailerRow[];
}

export interface RetailerListResponse {
  total: number;
  rows: RetailerRow[];
  salesmen: string[];
  outstandingCounts?: { all: number; open: number; settled: number };
  canSeeAll?: boolean;
  scope?: 'mine' | 'all';
}

export interface RetailerProduct {
  name: string;
  classification: 'Avatar' | 'Wholesale';
  stockGroup: string;
  category: string;
  qty: number;
  value: number;
  repeatCount: number;
  avgQty: number;
  firstPurchaseDate: string;
  lastPurchaseDate: string;
  lastRate: number;
  statuses: string[];
}

export interface RetailerSale { voucherId: number; no: string; type: string; date: string; amount: number; narration: string;
  balance?: number; 
  firm?: string; 
  dueDate?: string;
}
export interface RetailerOrder { no: string; key?: string; date: string; party: string; itemCount: number; amount: number; appOrderId?: number; status?: string; dispatch?: { status: string; sentQty: number; leftQty: number } | null }
export interface RetailerTimelineEvent {
  date: string; module: string; action: string;
  amount?: number | null; quantity?: number | null; status?: string | null; note?: string | null;
  voucherId?: number | null; orderNumber?: string | null; ref?: string | null; firm?: string;
  orderKey?: string | null; appOrderId?: number | null;
}
export interface RetailerNote { id: number; firm: string; ledger_name: string; note: string; author: string; pinned: number; created_at: string }

export interface RetailerDispatchRow {
  source: 'app' | 'tally'; orderNumber: string; orderVoucherNo: string; orderDate: string; status: string; appOrderStatus?: string;
  totalOrderedQty: number; totalBilledQty: number; hasShortage: boolean; pendingQty: number; dispatchedQty: number;
  expectedDeliveryDate: string; deliveredAt: string;
  orderedText?: string; billedText?: string; sentText?: string; leftText?: string;
}
export interface RetailerShortageLine { orderNumber: string; orderVoucherNo?: string; item: string; shortageQty: number; shortageValue: number }
export interface RetailerPromise { id: number; promise_amount: number; promise_date: string; promise_status: string; liveStatus: string }
export interface RetailerVisit { id: number; visit_date: string; salesman: string; order_created: number; order_said?: number | null; no_order_reason: string | null }
export interface RetailerMismatch { issue: string; detail: string; source: string; severity: 'OK' | 'Pending' | 'Mismatch' | 'Risk' | 'Needs Action' }

export interface RetailerDetailResponse {
  ok: boolean;
  retailer: RetailerRow & {
    ownerName: string; secondaryMobile: string; email: string; importanceLevel: string; creditBehavior: string;
    birthday: string; anniversary: string; shopOpeningDate: string; competitorBrands: string;
    gpsLatitude: number | null; gpsLongitude: number | null; profileNotes: string;
    oldestUnpaidBillDate?: string | null; oldestUnpaidDays?: number | null;
  };
  products: RetailerProduct[];
  salesHistory: RetailerSale[];
  orders: RetailerOrder[];
  timeline: RetailerTimelineEvent[];
  priorPeriod: { billed: number; from: string; to: string } | null;
  salesByMonth?: { month: string; value: number }[];
  notes: RetailerNote[];
  tags: string[];
  pending: {
    dispatch: RetailerDispatchRow[]; shortages: RetailerShortageLine[]; collectionPromises: RetailerPromise[]; visits: RetailerVisit[];
    pendingDispatchCount: number; shortageValue: number; openPromiseCount: number; brokenPromiseCount: number; promisesKept: number; promisesDue: number; promisesNotDue: number; lastVisitDate: string | null;
  };
  mismatches: RetailerMismatch[];
}
