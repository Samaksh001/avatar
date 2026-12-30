import type { SyncInput, SyncResult, SyncEntityResult, SyncProgress } from "../tally/tallyTypes";
import { runFullSync } from "./fullSync";

function yyyymmdd(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}${month}${day}`;
}

export async function runIncrementalSync(input: SyncInput, progress?: (progress: SyncProgress) => void): Promise<SyncResult> {
  const toDate = input.toDate || yyyymmdd(new Date());
  const from = new Date();
  from.setDate(from.getDate() - 7);
  const result = await runFullSync({ ...input, fromDate: yyyymmdd(from), toDate }, "incremental", progress);
  const filtered: SyncEntityResult[] = result.results.filter((item) => item.entityType !== "ledgers" || item.status !== "skipped");
  return { ...result, syncType: "incremental", results: filtered };
}
