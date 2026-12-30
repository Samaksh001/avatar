
export interface AdRequest {
  id: number; firm: string; retailer_ledger_name: string; salesman: string | null;
  requested_by_user_id: number | null; requested_by_name: string | null;
  item_type: string; reason: string | null; expected_benefit: string | null; photo_note: string | null; salesman_note: string | null;
  status: string; admin_decision_note: string | null; shop_message?: string | null; cost: number | null; date_issued: string | null;
  decided_by: string | null; decided_at: string | null; created_at: string; updated_at: string;
}

export interface AdOverview {
  cards: { totalRequests: number; pending: number; approved: number; rejected: number; hold: number; issued: number; completed: number; totalCost: number };
  rows: AdRequest[];
}

export interface AdDecisionContext {
  request: AdRequest;
  retailer: { importanceLevel: string; creditBehavior: string; totalSales: number; avatarSales: number; avatarPenetration: number;
    outstanding: number | null; state: string; lastSaleDate: string } | null;
}

export interface AdReports {
  all: AdRequest[]; approved: AdRequest[]; rejected: AdRequest[]; pending: AdRequest[];
  salesmanWise: { salesman: string; requests: number; approved: number; rejected: number; cost: number }[];
  retailerWise: { retailer: string; requests: number; cost: number }[];
  cityWise: { city: string; requests: number; cost: number }[];
  costReport: { id: number; retailer: string; item: string; cost: number; dateIssued: string | null }[];
  approvalLog: any[];
}

export interface CreateAdRequestPayload {
  firm: string; retailerLedgerName: string; itemType: string; reason?: string; expectedBenefit?: string;
  photoNote?: string; salesmanNote?: string;
}
