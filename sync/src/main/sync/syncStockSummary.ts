import type { SyncEntityResult } from "../tally/tallyTypes";

export async function syncStockSummary(): Promise<SyncEntityResult> {
  return {
    entityType: "stock_snapshots",
    fetched: 0,
    inserted: 0,
    updated: 0,
    failed: 0,
    status: "skipped",
    message: "Stock summary XML is not enabled in Phase 2 until verified against this Tally setup."
  };
}
