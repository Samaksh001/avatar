import type Database from "better-sqlite3";
import { fetchVouchers } from "../tally/tallyClient";
import { replaceVouchers, upsertVouchers } from "../db/repositories/vouchersRepo";
import type { SyncEntityResult } from "../tally/tallyTypes";

export async function syncVouchers(
  db: Database.Database,
  ip: string,
  port: number,
  companyId: number,
  companyName: string,
  fromDate: string,
  toDate: string,
  mode: "full" | "incremental" = "full"
): Promise<SyncEntityResult> {
  const result = await fetchVouchers(ip, port, companyName, fromDate, toDate);
  if (!result.ok) {
    return { entityType: "vouchers", fetched: 0, inserted: 0, updated: 0, failed: 0, status: "failed", message: result.message };
  }
  const stats = mode === "incremental"
    ? upsertVouchers(db, companyId, companyName, result.data)
    : replaceVouchers(db, companyId, companyName, result.data);
  return {
    entityType: "vouchers",
    fetched: result.data.length,
    inserted: stats.inserted,
    updated: stats.updated,
    unchanged: stats.unchanged || 0,
    failed: stats.failed,
    status: stats.failed ? "partial" : "success",
    message: mode === "incremental"
      ? `Voucher incremental checked ${result.data.length} rows: ${stats.inserted} new, ${stats.updated} actually changed, ${stats.unchanged || 0} unchanged.`
      : `Voucher mirror replaced previous voucher rows for this company/date range: ${stats.inserted} inserted.`,
    details: {
      insertedKeys: stats.insertedKeys || [],
      changedKeys: stats.changedKeys || [],
      unchangedSampleKeys: stats.unchangedKeys || []
    }
  };
}
