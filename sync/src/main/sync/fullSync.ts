import { getDb, getDbPath } from "../db/database";
import { upsertCompany } from "../db/repositories/companiesRepo";
import { addSyncLog } from "../db/repositories/syncLogsRepo";
import { saveSettings } from "../config/settingsStore";
import type { SyncInput, SyncResult, SyncEntityResult, SyncProgress } from "../tally/tallyTypes";
import { syncLedgers } from "./syncLedgers";
import { syncStockItems } from "./syncStockItems";
import { syncPriceLevels } from "./syncPriceLevels";
import { syncVouchers } from "./syncVouchers";
import { syncStockSummary } from "./syncStockSummary";

function logEntity(companyName: string, syncType: string, result: SyncEntityResult, startedAt: string): void {
  addSyncLog(getDb(), {
    companyName,
    syncType,
    entityType: result.entityType,
    status: result.status,
    startedAt,
    finishedAt: new Date().toISOString(),
    recordsFetched: result.fetched,
    recordsInserted: result.inserted,
    recordsUpdated: result.updated,
    recordsFailed: result.failed,
    errorMessage: result.status === "failed" ? result.message : "",
    details: result
  });
}

export async function runFullSync(
  input: SyncInput,
  syncType: "full" | "incremental" = "full",
  progress?: (progress: SyncProgress) => void
): Promise<SyncResult> {
  if (!input.companyName.trim()) {
    throw new Error("Select a detected Tally company before running sync.");
  }
  if (!input.fromDate || !input.toDate) {
    throw new Error("Select a voucher date range before running sync.");
  }
  const startedAt = new Date().toISOString();
  const db = getDb();
  const company = upsertCompany(db, input.companyName, true);
  const results: SyncEntityResult[] = [];
  const runs = [
    { entityType: "ledgers", run: () => syncLedgers(db, input.ip, input.port, company.id, input.companyName, progress) },
    { entityType: "stock_items", run: () => syncStockItems(db, input.ip, input.port, company.id, input.companyName) },
    { entityType: "price_levels", run: () => syncPriceLevels(db, company.id, input.companyName) },
    { entityType: "vouchers", run: () => syncVouchers(db, input.ip, input.port, company.id, input.companyName, input.fromDate, input.toDate, syncType) },
    { entityType: "stock_summary", run: () => syncStockSummary() }
  ];

  for (const [index, item] of runs.entries()) {
    progress?.({
      stage: `Syncing ${item.entityType}`,
      entityType: item.entityType,
      step: index + 1,
      totalSteps: runs.length,
      percent: Math.round((index / runs.length) * 100),
      status: "running",
      message: `Fetching and replacing ${item.entityType} mirror rows.`
    });
    const entityStartedAt = new Date().toISOString();
    const result = await item.run();
    results.push(result);
    logEntity(input.companyName, syncType, result, entityStartedAt);
    progress?.({
      stage: `Finished ${item.entityType}`,
      entityType: item.entityType,
      step: index + 1,
      totalSteps: runs.length,
      percent: Math.round(((index + 1) / runs.length) * 100),
      status: result.status,
      message: result.message,
      fetched: result.fetched,
      inserted: result.inserted,
      updated: result.updated,
      unchanged: result.unchanged,
      failed: result.failed
    });
  }

  const finishedAt = new Date().toISOString();
  saveSettings({ ip: input.ip, port: input.port, selectedCompany: input.companyName, lastSyncTime: finishedAt });
  return { companyName: input.companyName, syncType, startedAt, finishedAt, dbPath: getDbPath(), results };
}
