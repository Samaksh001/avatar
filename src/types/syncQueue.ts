
export interface SyncQueueItem {
  id: number; client_id: string | null; idempotency_key: string; entity_type: string; payload_json: string;
  client_created_at: string | null; user_id: number | null; user_name: string | null; firm: string | null;
  status: string; result_json: string | null; error: string | null; conflict_reason: string | null;
  synced_at: string | null; created_at: string; updated_at: string;
  discarded_at?: string | null; discarded_by?: string | null; discard_note?: string | null;
  retried_at?: string | null; retried_by?: string | null;
}

export interface SyncReports {
  cards: { total: number; pending: number; synced: number; failed: number; conflicts: number; unauthorized?: number; discarded?: number; needsAction?: number };
  offlineOrders: SyncQueueItem[]; failedSync: SyncQueueItem[]; conflictLog: SyncQueueItem[]; pendingSync: SyncQueueItem[];
  unauthorizedSync?: SyncQueueItem[]; discardedSync?: SyncQueueItem[];
}

export interface SyncNeedsAction { ok: boolean; failed: number; unauthorized: number; conflicts: number; needsAction: number }
