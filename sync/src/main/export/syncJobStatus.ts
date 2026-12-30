// What a sync job IS right now, in words a screen can show as they are.
//
// A leaf module, so it is tested directly and read the same way by every
// screen that shows a job.
import type { SyncProgress } from "../tally/tallyTypes";

export type SyncJobStatus = "queued" | "running" | "success" | "partial" | "failed" | "cancelled";

export type SyncDisplayStatus =
  | "Queued"
  | "Running"
  | "Waiting for Tally"
  | "Stopping"
  | "Finishing safe handover"
  | "Not responding"
  | "Completed"
  | "Completed with problems"
  | "Failed"
  | "Cancelled";

// How often the bridge refreshes a running job's heartbeat, and how long a
// silence means the job is not being worked on any more. The worker thread
// can legitimately be busy for a minute inside one SQLite statement, but the
// heartbeat comes from the bridge's own event loop, which such work does not
// block -- so a minute of silence is a real fault, not a slow step.
export const HEARTBEAT_INTERVAL_MS = 5_000;
export const NOT_RESPONDING_AFTER_MS = 60_000;

export function isTerminalStatus(status: string): boolean {
  return status === "success" || status === "partial" || status === "failed" || status === "cancelled";
}

export function displayStatusFor(
  job: { status: string; progress?: Pick<SyncProgress, "entityType"> | null; heartbeatAt?: string; stopRequestedAt?: string },
  now: number = Date.now()
): SyncDisplayStatus {
  switch (job.status) {
    case "queued":
      return "Queued";
    case "success":
      return "Completed";
    case "partial":
      return "Completed with problems";
    case "failed":
      return "Failed";
    case "cancelled":
      return "Cancelled";
    default:
      break;
  }
  const heartbeat = Date.parse(job.heartbeatAt || "");
  if (Number.isFinite(heartbeat) && now - heartbeat > NOT_RESPONDING_AFTER_MS) return "Not responding";
  const entity = job.progress?.entityType || "";
  // A handover cannot be interrupted -- it is one transaction -- so it is shown
  // as what it is even after Stop was pressed.
  if (entity === "promotion") return "Finishing safe handover";
  if (job.stopRequestedAt) return "Stopping";
  if (entity === "waiting-for-tally") return "Waiting for Tally";
  return "Running";
}

// The coarse phase a progress update belongs to, for timings and for screens
// that group a run into steps.
export function phaseFor(progress: Pick<SyncProgress, "entityType" | "status">): string {
  if (progress.status === "success" || progress.status === "failed") return "done";
  switch (progress.entityType) {
    case "setup":
    case "starting":
    case "start":
      return "setup";
    case "masters":
      return "masters";
    case "vouchers":
      return "vouchers";
    case "waiting-for-tally":
      return "waiting-for-tally";
    case "reports":
      return "balances";
    case "reconciliation":
      return "validation";
    case "validated":
      return "validated";
    case "promotion":
      return "handover";
    case "complete":
      return "done";
    default:
      return progress.entityType || "running";
  }
}
