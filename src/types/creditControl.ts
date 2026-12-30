
export interface AgeingBuckets { '0-30': number; '31-60': number; '61-90': number; '90+': number; Unknown: number }

export interface OutstandingRiskRow {
  retailer: string;
  firm: string;
  salesman: string;
  mobile: string;
  group: string;
  outstanding: number;
  overdue: number;
  oldestBillDate: string;
  avgDelayDays: number;
  buckets: AgeingBuckets | null;
  openPromises: number;
  brokenPromises: number;
  activeHolds: number;
  suggestedAction: string;
  retailerId?: string | null; creditLimit?: number | null; creditLimitManual?: boolean; creditLimitComputed?: number | null;
}

export interface CreditSettings {
  id: number;
  default_overdue_days: number;
  high_outstanding_threshold: number;
  require_promise_threshold: number;
  allow_salesman_release: number;
  require_accountant_approval: number;
  require_admin_for_risky: number;
  auto_detect_fulfillment: number;
  reminder_days: number;
  escalation_days: number;
  updated_at: string;
}

export interface OutstandingRiskResponse { rows: OutstandingRiskRow[]; settings: CreditSettings; asOf: string; advances?: { amount: number; count: number } }

export interface CreditOverview {
  cards: Record<string, number | null>;
  ageingBuckets: { label: string; value: number }[];
  ageingOther?: number;
  promiseStatusSplit: { label: string; value: number }[];
  salesmanPerformance: SalesmanPerformance[];
  asOf: string;
}

export interface SalesmanPerformance {
  salesman: string; created: number; fulfilled: number; failed: number;
  fulfilledValue: number; failedValue: number; reliability: number | null;
}

export interface Promise {
  id: number; firm: string; retailer_ledger_name: string; salesman: string | null; related_order: string | null;
  outstanding_amount: number; overdue_amount: number; promise_amount: number; promise_date: string; promise_note: string | null;
  requested_by: string; approved_by: string | null; approval_status: string; promise_status: string;
  fulfilled_amount: number; fulfilled_date: string | null; failure_reason: string | null; escalation_level: number;
  created_at: string; updated_at: string;
  liveStatus?: string; suggestedFulfilled?: boolean; receiptSince?: number;
  requested_by_user_id?: number | null; over_balance_reason?: string | null;
  cancel_reason?: string | null; cancelled_by?: string | null; cancelled_at?: string | null;
  recordedBy?: string; balanceNow?: number | null; overBalance?: boolean;
}
export interface PromisesResponse { rows: Promise[]; asOf: string }

export interface PaymentHold {
  id: number; firm: string; order_ref: string | null; retailer_ledger_name: string; hold_reason: string | null;
  outstanding_amount: number; required_promise_amount: number; hold_status: string;
  released_by: string | null; released_at: string | null; linked_promise_id: number | null; note: string | null;
  created_at: string; updated_at: string;
  created_by?: string | null; 
}
export interface HoldsResponse { rows: PaymentHold[] }

export interface ReliabilityRow {
  retailer: string; firm: string; salesman: string | null; made: number; kept: number; broken: number;
  fulfilledValue: number; failedValue: number; avgDelay: number; reliability: number | null;
}
export interface ReliabilityResponse { rows: ReliabilityRow[]; salesmanPerformance: SalesmanPerformance[] }

export interface CreditAuditRow {
  id: number; firm: string | null; module: string; action: string; entity: string | null; entity_id: number | null;
  before_json: string | null; after_json: string | null; note: string | null; author: string; created_at: string;
}
export interface CreditAuditResponse { rows: CreditAuditRow[] }
