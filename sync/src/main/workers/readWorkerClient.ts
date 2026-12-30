// Main-process side of readWorker.ts: hands the window's reads to the read
// thread and returns a promise, so the main process stays free to draw the
// window and answer the bridge while the disk works.
//
// A fresh-sync handover must have every handle on the company file closed.
// suspendReadsForHandover() stops the read thread (closing whatever it holds)
// and turns new reads away with the same message the desktop view already
// shows, until resumeReads().
import { Worker } from "node:worker_threads";
import path from "node:path";
import { dbAccessSuspendedMessage } from "../db/database";
import type { SyncRecoverySummary } from "../sync/syncRecovery";

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void };

export type ReadLane = "window" | "short";
const workers = new Map<ReadLane, Worker>();
let nextId = 1;
const pending = new Map<number, Pending & { lane: ReadLane }>();
let suspended = "";

function failAll(message: string, lane?: ReadLane): void {
  for (const [id, waiting] of pending) {
    if (lane && waiting.lane !== lane) continue;
    pending.delete(id);
    waiting.reject(new Error(message));
  }
}

function readThread(lane: ReadLane): Worker {
  const running = workers.get(lane);
  if (running) return running;
  const thread = new Worker(path.join(__dirname, "readWorker.js"));
  thread.on("message", (message: { id: number; ok: boolean; result?: unknown; error?: string }) => {
    const waiting = pending.get(message.id);
    if (!waiting) return;
    pending.delete(message.id);
    if (message.ok) waiting.resolve(message.result);
    else waiting.reject(new Error(message.error || "The read failed."));
  });
  thread.on("error", (error) => {
    if (workers.get(lane) !== thread) return;
    workers.delete(lane);
    failAll(`The data could not be read: ${error.message}`, lane);
  });
  thread.on("exit", () => {
    if (workers.get(lane) !== thread) return;
    workers.delete(lane);
    failAll("The data reader stopped. Try again.", lane);
  });
  workers.set(lane, thread);
  return thread;
}

export function readInBackground<T = unknown>(op: string, input: unknown, lane: ReadLane = "window"): Promise<T> {
  const blocked = suspended || dbAccessSuspendedMessage();
  if (blocked) return Promise.reject(new Error(blocked));
  return new Promise<T>((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve: resolve as (value: unknown) => void, reject, lane });
    readThread(lane).postMessage({ id, op, input });
  });
}

export async function suspendReadsForHandover(message: string): Promise<void> {
  suspended = message;
  const threads = [...workers.values()];
  workers.clear();
  failAll(message);
  await Promise.all(threads.map((thread) => thread.terminate()));
}

// The startup check, off the main process. Never rejects: a check that could
// not run is reported like one company's failure is.
export function recoverInBackground(): Promise<SyncRecoverySummary> {
  return new Promise((resolve) => {
    const failed = (message: string): SyncRecoverySummary => ({
      companiesChecked: 0, runsRecovered: 0, batchesRecovered: 0, orphanFilesRemoved: 0, orphanBytesRemoved: 0,
      lastGoodDatabasesRestored: 0, candidatesInterrupted: 0, candidatesKept: 0, errors: [message]
    });
    const thread = new Worker(path.join(__dirname, "recoveryWorker.js"));
    thread.once("message", (summary: SyncRecoverySummary) => resolve(summary));
    thread.once("error", (error) => resolve(failed(error.message)));
    thread.once("exit", (code) => resolve(failed(`The startup check stopped (code ${code}).`)));
  });
}

export function resumeReads(): void {
  suspended = "";
}
