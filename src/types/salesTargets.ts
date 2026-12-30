
export type TargetScopeType = 'salesman' | 'city';
export type TargetMetric = 'total_sales' | 'avatar_sales' | 'collection' | `brand:${string}`;
export type TargetStatus = 'Achieved' | 'On Track' | 'Behind' | 'At Risk' | 'Missed' | 'Not started';

export const brandOfMetric = (metric: string): string | null => (metric.startsWith('brand:') && metric.length > 6 ? metric.slice(6) : null);
export function metricLabel(metric: string, short = false): string {
  const brand = brandOfMetric(metric);
  if (brand) return `${brand} sales`;
  if (metric === 'avatar_sales') return 'Avatar sales';
  if (metric === 'collection') return 'Collection';
  return short ? 'Sales' : 'Total sales';
}

export type TargetCountStage = 'tally_sales' | 'order_created' | 'packing_completed' | 'approved' | 'dispatched';

export interface SalesTargetRow {
  id: number; firm: string; scopeType: TargetScopeType; scopeValue: string; metric: TargetMetric;
  periodStart: string; periodEnd: string; targetAmount: number; countStage: TargetCountStage; note: string | null;
  setBy: string | null; createdAt: string; updatedAt: string;
  actual: number; remaining: number; pct: number; status: TargetStatus; pendingAppOrders: number; tallyOrders?: number;
  expectedPct?: number; expectedByToday?: number; brand?: string | null;
  salesman?: string;
}
export interface SalesTargetsResponse { rows: SalesTargetRow[] }

export interface CreateTargetPayload {
  firm: string; scopeType: TargetScopeType; scopeValue: string; metric: TargetMetric;
  periodStart: string; periodEnd: string; targetAmount: number; countStage?: TargetCountStage; note?: string;
}
export interface UpdateTargetPayload {
  scopeType?: TargetScopeType; scopeValue?: string; metric?: TargetMetric;
  periodStart?: string; periodEnd?: string; targetAmount?: number; countStage?: TargetCountStage; note?: string;
}

export interface TargetDrilldownAppOrderRow { orderNumber: string; retailer: string; city: string | null; date: string; amount: number; status: string; packedQty?: number; totalQty?: number }
export interface TargetDrilldownBillRow { voucherNumber: string; party: string; city: string | null; date: string; amount: number; type: string }
export interface TargetDrilldownRollupRow { party?: string; city: string; amount: number; bills: number }
export interface TargetDrilldownDeductionRow { voucherNumber: string; party: string; date: string; amount: number }
export interface TargetDrilldownResponse {
  ok: boolean; error?: string; kind?: 'app_orders' | 'tally_bills';
  rows?: TargetDrilldownAppOrderRow[];
  bills?: TargetDrilldownBillRow[]; byParty?: TargetDrilldownRollupRow[]; byCity?: TargetDrilldownRollupRow[];
  deductions?: TargetDrilldownDeductionRow[];
  grossAmount?: number; deductionAmount?: number; netAmount?: number;
}
