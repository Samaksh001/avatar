
export interface TaskRow {
  id: number; title: string; task_type: string; firm: string; assigned_to_user_id: number | null; assigned_to_name: string | null;
  target_retailer_ledger_name: string | null; target_product_name: string | null; target_product_filter_type: string;
  frequency: string; due_date: string; status: string; progress_note: string | null; completed_at: string | null;
  failed_reason: string | null; notes: string | null; created_by: string; created_at: string; updated_at: string;
  points?: number;
  review_status?: 'Waiting' | 'Accepted' | 'Sent back' | null;
  reviewed_by?: string | null;
  review_note?: string | null;
}

export interface TaskOverview {
  cards: { totalAssigned: number; pending: number; completed: number; failed: number; overdue: number };
  bySalesman: { salesman: string; assigned: number; completed: number; failed: number; pending: number }[];
  productWise: { product: string; assigned: number; completed: number }[];
  retailerWise: { retailer: string; assigned: number; completed: number }[];
}

export interface CreateTaskPayload {
  title: string; taskType: string; firm: string; assignedToUserId?: number; assignedToName?: string;
  targetRetailerLedgerName?: string; targetProductName?: string; targetProductFilterType?: 'item' | 'stockGroup' | 'brand';
  targetBrand?: string;
  frequency?: 'Once' | 'Daily' | 'Weekly'; dueDate: string; notes?: string;
  points?: number;
}
