import type Database from "better-sqlite3";
import { fetchStockItems } from "../tally/tallyClient";
import { replaceStockItems } from "../db/repositories/stockItemsRepo";
import type { SyncEntityResult } from "../tally/tallyTypes";

export async function syncStockItems(db: Database.Database, ip: string, port: number, companyId: number, companyName: string): Promise<SyncEntityResult> {
  const result = await fetchStockItems(ip, port, companyName);
  if (!result.ok) {
    return { entityType: "stock_items", fetched: 0, inserted: 0, updated: 0, failed: 0, status: "failed", message: result.message };
  }
  const stats = replaceStockItems(db, companyId, companyName, result.data);
  return {
    entityType: "stock_items",
    fetched: result.data.length,
    inserted: stats.inserted,
    updated: stats.updated,
    failed: stats.failed,
    status: stats.failed ? "partial" : "success",
    message: "Stock item mirror replaced previous stock item rows for this company."
  };
}
