import type Database from "better-sqlite3";
import { fetchLedgerGroups, fetchLedgers, fetchLedgersByGroup } from "../tally/tallyClient";
import { replaceLedgerGroups } from "../db/repositories/ledgerGroupsRepo";
import { replaceLedgers } from "../db/repositories/ledgersRepo";
import type { Ledger, SyncEntityResult, SyncProgress } from "../tally/tallyTypes";

export async function syncLedgers(
  db: Database.Database,
  ip: string,
  port: number,
  companyId: number,
  companyName: string,
  progress?: (progress: SyncProgress) => void
): Promise<SyncEntityResult> {
  progress?.({
    stage: "Fetching ledger groups",
    entityType: "ledgers",
    step: 1,
    totalSteps: 4,
    percent: 2,
    status: "running",
    message: "Reading Tally account groups before ledger merge."
  });
  const groupsResult = await fetchLedgerGroups(ip, port, companyName);
  if (groupsResult.ok) {
    replaceLedgerGroups(db, companyId, companyName, groupsResult.data);
  }

  progress?.({
    stage: "Fetching all ledgers",
    entityType: "ledgers",
    step: 1,
    totalSteps: 4,
    percent: 8,
    status: "running",
    message: "Reading the broad Ledger collection from Tally."
  });
  const result = await fetchLedgers(ip, port, companyName);
  if (!result.ok) {
    return { entityType: "ledgers", fetched: 0, inserted: 0, updated: 0, failed: 0, status: "failed", message: result.message };
  }

  const merged = new Map<string, Ledger>();
  for (const ledger of result.data) {
    if (ledger.name) merged.set(ledger.name.trim().toLowerCase(), ledger);
  }

  const failedGroups: string[] = [];
  const groupNames = groupsResult.ok ? groupsResult.data.map((group) => group.name).filter(Boolean) : [];
  for (const [index, groupName] of groupNames.entries()) {
    progress?.({
      stage: `Scanning ledger group: ${groupName}`,
      entityType: "ledgers",
      step: 1,
      totalSteps: 4,
      percent: Math.min(80, 10 + Math.round((index / Math.max(1, groupNames.length)) * 70)),
      status: "running",
      message: `Merged ${merged.size} ledgers so far from ${index}/${groupNames.length} groups.`
    });
    await pause(120);
    const groupLedgers = await fetchLedgersByGroup(ip, port, companyName, groupName);
    if (!groupLedgers.ok) {
      failedGroups.push(`${groupName}: ${groupLedgers.message}`);
      continue;
    }
    for (const ledger of groupLedgers.data) {
      if (ledger.name) {
        merged.set(ledger.name.trim().toLowerCase(), ledger.parent ? ledger : { ...ledger, parent: groupName });
      }
    }
  }

  const ledgers = [...merged.values()];
  progress?.({
    stage: "Saving merged ledgers",
    entityType: "ledgers",
    step: 1,
    totalSteps: 4,
    percent: 85,
    status: "running",
    message: `Saving ${ledgers.length} unique ledgers to SQLite.`
  });
  const stats = replaceLedgers(db, companyId, companyName, ledgers);
  const status: SyncEntityResult["status"] = stats.failed || failedGroups.length || !groupsResult.ok ? "partial" : "success";
  return {
    entityType: "ledgers",
    fetched: ledgers.length,
    inserted: stats.inserted,
    updated: stats.updated,
    failed: stats.failed,
    status,
    message: [
      `Ledger mirror replaced previous ledger rows for this company. Base ledger fetch: ${result.data.length}. Group-wise merged total: ${ledgers.length}. Ledger groups: ${groupsResult.ok ? groupsResult.data.length : 0}.`,
      groupsResult.ok ? "" : `Ledger group fetch failed: ${groupsResult.message}`,
      failedGroups.length ? `Failed group scans: ${failedGroups.slice(0, 10).join(" | ")}${failedGroups.length > 10 ? ` | +${failedGroups.length - 10} more` : ""}` : ""
    ].filter(Boolean).join(" ")
  };
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
