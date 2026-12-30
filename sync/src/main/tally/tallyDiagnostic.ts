// Stage tracing for Tally requests. Off unless asked for.
import fs from "node:fs";
import path from "node:path";

const TRACE_ENABLED = process.env.AVATAR_SYNC_TRACE === "1";

// Keep the trace bounded even while it is on: a hang hunt wants the last few
// minutes, never a file that grows until the disk is full.
const MAX_TRACE_BYTES = 8 * 1024 * 1024;

let resolvedLogPath: string | null = null;

function logPath(): string {
  if (resolvedLogPath) return resolvedLogPath;
  resolvedLogPath = path.resolve(process.cwd(), "logs", "tally-diagnostic.log");
  return resolvedLogPath;
}

function rotateIfLarge(filePath: string): void {
  try {
    if (fs.statSync(filePath).size < MAX_TRACE_BYTES) return;
    fs.rmSync(`${filePath}.1`, { force: true });
    fs.renameSync(filePath, `${filePath}.1`);
  } catch {
    // No trace file yet, or it is locked. Either way the append below decides.
  }
}

export function isTraceEnabled(): boolean {
  return TRACE_ENABLED;
}

export function diag(stage: string, detail = ""): void {
  if (!TRACE_ENABLED) return;
  try {
    const filePath = logPath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    rotateIfLarge(filePath);
    fs.appendFileSync(filePath, `${new Date().toISOString()} [${process.pid}] ${stage}${detail ? " " + detail : ""}\n`, "utf8");
  } catch {
    // Tracing must never be the reason a sync fails.
  }
}

let heartbeatHandle: NodeJS.Timeout | null = null;

// A stopped heartbeat in the trace proves the event loop was blocked, which
// separates a synchronous stall from a slow network call. Only useful while a
// hang is being chased, so it follows the same flag.
export function startHeartbeat(): void {
  if (!TRACE_ENABLED || heartbeatHandle) return;
  heartbeatHandle = setInterval(() => diag("heartbeat"), 1000);
  heartbeatHandle.unref?.();
}

export function stopHeartbeat(): void {
  if (!heartbeatHandle) return;
  clearInterval(heartbeatHandle);
  heartbeatHandle = null;
}
