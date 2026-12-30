
export interface Scheme {
  id: number; name: string; firm: string; product_filter_type: 'item' | 'stockGroup'; product_filter_value: string;
  quantity_target: number; ratio_condition: string | null; incentive_amount: number; rank_multiplier: string | null;
  retailer_gift_condition: string | null; start_date: string; end_date: string; applicable_salesman: string | null;
  applicable_retailer_group: string | null; notes: string | null; status: string; created_by: string;
  created_at: string; updated_at: string;
}

export interface SchemeItem {
  id: number; scheme_id: number; firm: string; external_key: string; voucher_no: string | null; voucher_date: string | null;
  item_name: string; retailer_ledger_name: string; salesman: string | null; qty: number; amount: number;
  accountant_approved: number; accountant_dispatched: number; accountant_qty_confirmed: number | null;
  accountant_verified_by: string | null; accountant_verified_at: string | null;
  salesman_received: number | null; salesman_explained: number; salesman_accepted: number; salesman_followup_done: number;
  salesman_verified_by: string | null; salesman_verified_at: string | null;
  dispute_reason: string | null; returned: number; returned_reason: string | null; rejected: number; rejected_reason: string | null;
  status: string; created_at: string; updated_at: string;
}

export interface SchemeOverview {
  cards: { activeSchemes: number; completedSchemes: number; failedSchemes: number; totalDisputed: number; totalPendingVerification: number };
  schemes: { id: number; name: string; firm: string; startDate: string; endDate: string; status: string; daysLeft: number;
    overallCompletionPct: number; itemCount: number; disputedCount: number; pendingVerification: number }[];
}

export interface SchemeSalesmanRow {
  salesman: string; qtySold: number; amount: number; itemCount: number; fullyVerified: number; disputed: number;
  rank: number; completionPct: number; multiplier: number; incentiveEarned: number; qtyRemaining: number;
}

export interface SchemeProgress {
  scheme: Scheme & { derivedStatus: string; daysLeft: number; overallCompletionPct: number; totalQty: number };
  bySalesman: SchemeSalesmanRow[];
  itemCount: number;
}

export interface SchemeReports {
  scheme: SchemeProgress['scheme'];
  liveProgress: SchemeSalesmanRow[];
  rankWise: SchemeSalesmanRow[];
  incentivePayable: { salesman: string; rank: number; incentiveEarned: number }[];
  ratioCondition: { text: string | null; overallCompletionPct: number };
  salesmanWise: SchemeSalesmanRow[];
  productWise: { product: string; qty: number; amount: number; items: number }[];
  retailerWiseAdoption: { retailer: string; qty: number; amount: number; items: number }[];
  billedNotVerified: SchemeItem[];
  accountantVerifiedSalesmanPending: SchemeItem[];
  fullyVerified: SchemeItem[];
  disputed: SchemeItem[];
  returned: SchemeItem[];
  billedButNotSent: SchemeItem[];
  schemeLeakage: SchemeItem[];
}

export interface SchemeNotice {
  id: number; scheme_id: number | null; firm: string | null; title: string; description: string | null;
  file_name: string | null; file_path: string | null; file_mime: string | null; file_size: number | null;
  posted_by: string; created_at: string; ackCount: number; ackedByMe: boolean;
}
export interface SchemeNoticeAck { id: number; notice_id: number; user_name: string; role: string | null; acknowledged_at: string }

export interface CreateSchemePayload {
  name: string; firm: string; productFilterType: 'item' | 'stockGroup'; productFilterValue: string;
  quantityTarget: number; ratioCondition?: string; incentiveAmount: number; rankMultiplier?: { rank: number; multiplier: number }[];
  retailerGiftCondition?: string; startDate: string; endDate: string; applicableSalesman?: string[]; applicableRetailerGroup?: string; forUsers?: string[];
  notes?: string;
}
