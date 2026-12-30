import { Worker } from "node:worker_threads";
import path from "node:path";
import { closeDb, getDbPath, setDbAccessSuspended } from "../db/database";
import { createStopFlag, requestStopOn } from "../sync/syncCancellation";
import { resumeReads, suspendReadsForHandover } from "./readWorkerClient";
import type { SyncProgress } from "../tally/tallyTypes";
import { claimTurn, createTurn, syncIsReading } from "../tally/tallyTurn";

type WorkerKind = "tally-debug" | "staged-sync" | "voucher-date-range" | "promote-candidate" | "stock-summary";

let activeWorker: { worker: Worker; kind: WorkerKind; stop: Int32Array; turn: Int32Array; sharable: boolean; abandon: (error: Error) => void } | null = null;
let activeMainProcessTask: string | null = null;
// Threads the watchdog has ended that have not exited yet. See forceEndWorkerTask.
const endingWorkers = new Set<Worker>();

// Tests point this at a fake worker; the app never changes it.
let workerScript: string | null = null;
export function setWorkerScriptForTests(file: string | null): void {
  workerScript = file;
}

export function endingWorkerCount(): number {
  return endingWorkers.size;
}

export function isWorkerTaskRunning(): boolean {
  return activeWorker !== null || activeMainProcessTask !== null;
}

// Ask the running sync to stop at its next safe point.
//
// It returns immediately and does NOT terminate the thread. The worker stops
// between batches, which is at most one Tally request away, because killing it
// mid-request would leave Tally still working on a request nobody is waiting
// for and the mirror half-written. See syncCancellation.ts.
export function requestStopWorkerTask(): { stopping: boolean; reason: string } {
  if (activeMainProcessTask && !orderBesideSync) {
    return { stopping: false, reason: `A short Tally operation (${activeMainProcessTask}) is running and finishes on its own.` };
  }
  if (!activeWorker) return { stopping: false, reason: "No sync is running." };
  requestStopOn(activeWorker.stop);
  return { stopping: true, reason: `Stopping the ${activeWorker.kind} after the batch that is running now. Tally is asked for nothing further.` };
}

export function forceEndWorkerTask(kind: WorkerKind): boolean {
  if (!activeWorker || activeWorker.kind !== kind) return false;
  const ending = activeWorker;
  activeWorker = null;
  endingWorkers.add(ending.worker);
  void ending.worker.terminate().catch(() => undefined);
  ending.abandon(new Error(`The ${kind} was ended because it showed no progress. Nothing it half-wrote is kept; the next sync asks Tally again.`));
  return true;
}

export function assertWorkerTaskIdle(action = "start another Tally operation"): void {
  const runningTask = activeWorker?.kind || activeMainProcessTask;
  if (runningTask) {
    throw new Error(`Cannot ${action} while ${runningTask} is running. Wait for the current Tally operation to finish.`);
  }
}

export async function runExclusiveMainProcessTallyTask<T>(label: string, task: () => Promise<T>): Promise<T> {
  assertWorkerTaskIdle(`start ${label}`);
  activeMainProcessTask = label;
  try {
    return await task();
  } finally {
    activeMainProcessTask = null;
  }
}

export const ORDER_MAX_WAIT_MS = 45_000;
const ORDER_POLL_MS = 25;
let waitingPriority = 0;

export function priorityWaiting(): boolean {
  return waitingPriority > 0;
}

let orderBesideSync = false;
function sharableTurn(): Int32Array | null {
  return activeWorker?.sharable ? activeWorker.turn : null;
}

export async function runPriorityMainProcessTallyTask<T>(label: string, task: () => Promise<T>, maxWaitMs = ORDER_MAX_WAIT_MS): Promise<T> {
  const until = Date.now() + maxWaitMs;
  let held: Int32Array | null = null;
  let release: () => void = () => undefined;
  waitingPriority += 1;
  try {
    for (;;) {
      const turn = sharableTurn();
      if (turn !== held) {
        release();
        held = turn;
        release = turn ? claimTurn(turn) : () => undefined;
      }
      if (!activeMainProcessTask && (!activeWorker || (held && !syncIsReading(held)))) break;
      if (Date.now() >= until) break;
      await new Promise((resolve) => setTimeout(resolve, ORDER_POLL_MS));
    }
    // Nothing is awaited between the look above and taking the slot here.
    if (activeMainProcessTask || (activeWorker && (!held || syncIsReading(held)))) assertWorkerTaskIdle(`start ${label}`);
    activeMainProcessTask = label;
    orderBesideSync = activeWorker !== null;
    try {
      return await task();
    } finally {
      activeMainProcessTask = null;
      orderBesideSync = false;
    }
  } finally {
    release();
    waitingPriority -= 1;
  }
}

export function runWorkerTask<T>(kind: WorkerKind, payload: unknown, onProgress?: (progress: SyncProgress) => void): Promise<T> {
  assertWorkerTaskIdle(`start ${kind}`);
  return new Promise((resolve, reject) => {
    const stop = createStopFlag();
    const turn = createTurn();
    const worker = new Worker(workerScript || path.join(__dirname, "syncWorker.js"), {
      workerData: {
        kind,
        payload,
        dbPath: getDbPath(),
        stopBuffer: stop.buffer,
        turnBuffer: turn.buffer
      }
    });
    let settled = false;
    let abandoned = false;
    let terminalMessage: { ok: boolean; result?: T; error?: string } | null = null;

    const release = () => {
      if (activeWorker?.worker === worker) activeWorker = null;
      // A thread the watchdog already gave up on handed the window back then;
      // when it finally exits it must not touch a newer run's state.
      if (abandoned) return;
      setDbAccessSuspended();
      resumeReads();
    };
    activeWorker = {
      worker,
      kind,
      stop: stop.view,
      turn: turn.view,
      sharable: kind === "stock-summary" || (kind === "staged-sync" && (payload as { freshReset?: boolean } | null)?.freshReset === false),
      abandon: (error: Error) => {
        if (settled) return;
        release();
        abandoned = true;
        settled = true;
        reject(error);
      }
    };

    worker.on("message", (message: { type?: string; ok?: boolean; result?: T; error?: string; progress?: SyncProgress }) => {
      if (message.type === "progress" && message.progress) {
        onProgress?.(message.progress);
        return;
      }
      if (message.type === "promotion-finished") {
        // The handover is over, committed or rolled back: the desktop view
        // may open the live mirror again.
        setDbAccessSuspended();
        resumeReads();
        return;
      }
      if (message.type === "prepare-promotion") {
        const handover = "The fresh sync is atomically replacing the selected company's database. Data Explorer will be available again in a moment.";
        setDbAccessSuspended(handover);
        // The window's read thread lets go of the file first (it is stopped),
        // then the main process; only then may the handover begin.
        void suspendReadsForHandover(handover).catch(() => undefined).then(() => {
          try {
            closeDb();
            worker.postMessage({ type: "promotion-db-closed" });
          } catch (error) {
            setDbAccessSuspended();
            resumeReads();
            worker.postMessage({
              type: "promotion-db-close-failed",
              error: error instanceof Error ? error.message : String(error)
            });
          }
        });
        return;
      }
      terminalMessage = {
        ok: Boolean(message.ok),
        result: message.result,
        error: message.error
      };
    });

    worker.once("error", (error) => {
      release();
      if (settled) return;
      settled = true;
      reject(error);
    });
    worker.once("exit", (code) => {
      endingWorkers.delete(worker);
      release();
      if (settled) return;
      settled = true;
      if (code !== 0) return reject(new Error(`Worker exited with code ${code}`));
      if (!terminalMessage) return reject(new Error("Worker exited without returning a result."));
      if (!terminalMessage.ok) return reject(new Error(terminalMessage.error || "Worker task failed."));
      resolve(terminalMessage.result as T);
    });
  });
}
