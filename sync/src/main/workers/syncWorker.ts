import fs from "node:fs";
import path from "node:path";
import { parentPort, workerData } from "node:worker_threads";
import { closeDb, getDb, setDbPathOverride } from "../db/database";
import { runTallyDebug } from "../debug/tallyDebug";
import {
  candidateFileStat,
  companyStorage,
  mirrorCounts,
  promoteValidatedCandidate,
  quickCheck,
  stampCandidateGeneration,
  type PromotionStage
} from "../storage/companyStorage";
import {
  REUSABLE_STATES,
  VALIDATED_STATES,
  candidateDbPath,
  createCandidate,
  findReusableCandidate,
  listCandidates,
  readCandidate,
  removeCandidate,
  transitionCandidate,
  type CandidateManifest
} from "../storage/syncCandidate";
import {
  assertCompanyOpenInTally,
  runStagedSync,
  runStockSummaryRefresh,
  runVoucherDateRangeSync,
  type StagedSyncInput,
  type StagedSyncResult,
  type VoucherDateRangeSyncInput
} from "../staged/stagedSync";
import { installStopFlag, stopRequested } from "../sync/syncCancellation";
import { installTurn } from "../tally/tallyTurn";
import type { SyncProgress } from "../tally/tallyTypes";

function postSuccess(result: unknown): void {
  closeDb();
  parentPort?.postMessage({ ok: true, result });
}

function progress(update: SyncProgress): void {
  parentPort?.postMessage({ type: "progress", progress: update });
}

function closeDbQuietly(): void {
  try {
    closeDb();
  } catch {
    // The error that brought us here is the one worth reporting.
  }
}

// The Electron main process keeps the live mirror open for the desktop view,
// and opening a database runs migrations, which write. Nothing may write to
// the live mirror while a handover is copying into it, so the main process
// closes its handle and suspends that view first, and reopens after.
function requestParentDatabaseClose(): Promise<void> {
  const port = parentPort;
  if (!port) throw new Error("A handover cannot contact the Electron main process.");
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      port.off("message", onMessage);
      reject(new Error("Timed out while waiting for the Electron main process to release the live company database."));
    }, 30000);
    const onMessage = (message: { type?: string; error?: string }) => {
      if (message?.type !== "promotion-db-closed" && message?.type !== "promotion-db-close-failed") return;
      clearTimeout(timeout);
      port.off("message", onMessage);
      if (message.type === "promotion-db-close-failed") {
        reject(new Error(`The live company database could not be released for the handover. ${message.error || "Unknown close error."}`));
      } else {
        resolve();
      }
    };
    port.on("message", onMessage);
    port.postMessage({ type: "prepare-promotion" });
  });
}

const HANDOVER_MESSAGES: Record<PromotionStage, string> = {
  "verifying-candidate": "Checking the validated database before handing it over.",
  "saving-previous-mirror": "Saving a copy of the current mirror first.",
  copying: "Handing the new mirror over. Finishing safe handover -- this completes even if Stop is pressed.",
  "verifying-live": "Checking that the live mirror now matches the validated database.",
  "restoring-previous": "That check failed; putting the previous mirror back.",
  "cleaning-up": "Handover verified; tidying up."
};

async function handOver(manifest: CandidateManifest): Promise<{ manifest: CandidateManifest; promotionMs: number }> {
  await requestParentDatabaseClose();
  const started = Date.now();
  try {
    const promoted = await promoteValidatedCandidate(manifest, {
      onStage: (stage) => progress({
        stage: "Finishing safe handover",
        entityType: "promotion",
        step: 4,
        totalSteps: 4,
        percent: stage === "cleaning-up" ? 99 : 98,
        message: HANDOVER_MESSAGES[stage],
        status: "running"
      })
    });
    return { manifest: promoted, promotionMs: Date.now() - started };
  } finally {
    setDbPathOverride(companyStorage(manifest.companyName).dbPath);
    parentPort?.postMessage({ type: "promotion-finished" });
  }
}

function writeTimingsReport(input: StagedSyncInput, result: StagedSyncResult): void {
  try {
    const dir = companyStorage(input.companyName).reportsDir;
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, `full-sync-timings-run-${result.runId}.json`),
      JSON.stringify({ writtenAt: new Date().toISOString(), companyName: input.companyName, fromDate: input.fromDate, toDate: input.toDate, runId: result.runId, status: result.status, phases: result.phaseTimings || {}, voucherFetch: result.voucherFetch || null, candidate: result.candidate || null }, null, 2)
    );
  } catch {
    // Diagnostic only.
  }
}

// A fresh full sync, run through a candidate database that is handed over to
// the live mirror only after it has been fetched, validated and checked. See
// storage/syncCandidate.ts for the states and why they exist.
async function runFreshSync(task: { input: StagedSyncInput; discardExistingCandidate?: boolean }): Promise<StagedSyncResult> {
  const { input } = task;
  closeDb();
  const liveDbPath = companyStorage(input.companyName).dbPath;
  let manifest = findReusableCandidate(input.companyName, input.fromDate, input.toDate);
  if (manifest && task.discardExistingCandidate && !VALIDATED_STATES.includes(manifest.state)) {
    removeCandidate(manifest, "person");
    manifest = null;
  }

  // An earlier run of this exact range already validated: hand that over and
  // ask Tally for nothing.
  if (manifest && VALIDATED_STATES.includes(manifest.state)) {
    progress({
      stage: "Handing over an earlier validated sync",
      entityType: "promotion",
      step: 4,
      totalSteps: 4,
      percent: 97,
      message: `A full sync of this range was validated on ${manifest.updatedAt.slice(0, 10)} but never handed over. Handing it over now; Tally is not needed.`,
      status: "running"
    });
    const { manifest: promoted, promotionMs } = await handOver(manifest);
    return {
      runId: 0,
      companyName: input.companyName,
      status: "success",
      batches: [],
      phaseTimings: { promotion: promotionMs },
      candidate: { candidateId: promoted.candidateId, state: promoted.state, resumed: true, promotionMs, handedOverWithoutFetch: true }
    };
  }

  // Checked before a candidate is created or continued, so a company that is
  // not open in Tally leaves nothing behind. (runStagedSync checks again; the
  // handover above needs no Tally at all.)
  await assertCompanyOpenInTally(input);

  const resumed = Boolean(manifest);
  let current: CandidateManifest = manifest
    ? transitionCandidate(manifest, "fetching", { note: "continued by a new full sync" })
    : createCandidate(input.companyName, input.fromDate, input.toDate);
  // One unvalidated candidate per company is enough; older ones for other
  // ranges only take disk. Validated ones are never removed here.
  for (const other of listCandidates(input.companyName)) {
    if (other.candidateId === current.candidateId || VALIDATED_STATES.includes(other.state) || !REUSABLE_STATES.includes(other.state)) continue;
    try {
      removeCandidate(other, "unvalidated-cleanup");
    } catch {
      // Locked; the next run tidies it.
    }
  }
  if (resumed) {
    progress({ stage: "Continuing an earlier full sync", entityType: "setup", step: 0, totalSteps: 4, percent: 1, message: "Continuing from the database an earlier run left behind. Everything already saved is kept and checked again.", status: "running" });
  }

  setDbPathOverride(candidateDbPath(current));
  stampCandidateGeneration(getDb(), current.candidateId);

  let result: StagedSyncResult;
  try {
    result = await runStagedSync(input, "full", progress, {
      resumeCandidate: resumed,
      handoverFollows: true,
      onLifecycle: (stage) => {
        current = transitionCandidate(current, stage, { note: stage === "fetched" ? "masters and vouchers saved" : "validation started" });
      }
    });
  } catch (error) {
    closeDbQuietly();
    const message = error instanceof Error ? error.message : String(error);
    current = transitionCandidate(current, current.state === "validating" ? "fetched" : current.state, { lastError: message, note: "run failed; candidate kept to continue from" });
    setDbPathOverride(liveDbPath);
    throw new Error(`${message} The candidate database was kept; the next full sync of this range continues from it instead of starting again.`);
  }
  try {
    getDb().pragma("wal_checkpoint(TRUNCATE)");
  } catch {
    // closeDb below still flushes.
  }
  closeDb();

  if (result.status !== "success") {
    current = transitionCandidate(current, current.state === "validating" ? "fetched" : current.state, {
      lastError: result.stopped ? "Stopped at the user's request." : "The run finished with items to review, so the candidate was not validated.",
      note: result.stopped ? "stopped; candidate kept to continue from" : "not validated; candidate kept to continue from"
    });
    setDbPathOverride(liveDbPath);
    const kept = { ...result, candidate: { candidateId: current.candidateId, state: current.state, resumed } };
    writeTimingsReport(input, kept);
    return kept;
  }

  // The integrity check runs here, once, while the candidate's pages are still
  // in the OS cache from the run that wrote them. A corrupt candidate is kept
  // for inspection but is never marked validated, so it can never be handed over.
  closeDb();
  const integrityResult = quickCheck(candidateDbPath(current));
  if (integrityResult !== "ok") {
    const failed = transitionCandidate(current, current.state, {
      lastError: `SQLite's quick check failed on the candidate after validation: ${integrityResult}`
    });
    throw new Error(`${failed.lastError} The candidate was kept and was not handed over.`);
  }
  const checkedFile = candidateFileStat(candidateDbPath(current));
  current = transitionCandidate(current, "validated", {
    validatedCounts: mirrorCounts(candidateDbPath(current), input.companyName),
    integrity: checkedFile
      ? { checkedAt: new Date().toISOString(), sizeBytes: checkedFile.size, mtimeMs: checkedFile.mtimeMs, result: "ok" }
      : undefined,
    note: `run ${result.runId} validated`
  });

  // The last safe place to honour Stop. From here the handover runs to its
  // end, because it is one transaction that either commits or rolls back.
  if (stopRequested()) {
    setDbPathOverride(liveDbPath);
    const stopped: StagedSyncResult = { ...result, status: "partial", stopped: true, candidate: { candidateId: current.candidateId, state: current.state, resumed } };
    writeTimingsReport(input, stopped);
    return stopped;
  }

  const { manifest: promoted, promotionMs } = await handOver(current);
  result.phaseTimings = { ...(result.phaseTimings || {}), promotion: promotionMs };
  setDbPathOverride(liveDbPath);
  const finished: StagedSyncResult = { ...result, candidate: { candidateId: promoted.candidateId, state: promoted.state, resumed, promotionMs } };
  writeTimingsReport(input, finished);
  progress({ stage: "Sync finished", entityType: "complete", step: 4, totalSteps: 4, percent: 100, message: "Fetched, validated and handed over. The live mirror is verified.", status: "success" });
  return finished;
}

function taskCompanyName(payload: unknown): string {
  const p = payload as { companyName?: unknown; input?: { companyName?: unknown } } | null;
  if (typeof p?.input?.companyName === "string" && p.input.companyName.trim()) return p.input.companyName;
  if (typeof p?.companyName === "string" && p.companyName.trim()) return p.companyName;
  return "";
}

// Second lock: a company's sync never writes into a file that already holds a
// different company. If the wrong file is ever chosen again, the run stops
// before it saves a single row, and says which file it refused.
function assertDatabaseBelongsTo(company: string): void {
  const db = getDb();
  const hasCompanies = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'companies'").get();
  if (!hasCompanies) return;
  const other = db.prepare("SELECT company_name FROM companies WHERE company_name <> ? LIMIT 1").get(company) as { company_name?: string } | undefined;
  if (other?.company_name) {
    throw new Error(`Stopped before saving anything: this sync is for ${company}, but the database it was given already holds ${other.company_name}. Nothing was written.`);
  }
}

async function main(): Promise<void> {
  // Before any Tally work, so a stop pressed a second after Start is seen.
  installStopFlag(workerData.stopBuffer);
  installTurn(workerData.turnBuffer);
  setDbPathOverride(workerData.dbPath);
  const named = taskCompanyName(workerData.payload);
  if (named) setDbPathOverride(companyStorage(named).dbPath);
  if (named && workerData.kind !== "promote-candidate" && workerData.kind !== "tally-debug") assertDatabaseBelongsTo(named);

  if (workerData.kind === "tally-debug") {
    const result = await runTallyDebug(workerData.payload);
    postSuccess(result);
    return;
  }

  if (workerData.kind === "staged-sync") {
    const task = workerData.payload as {
      input: StagedSyncInput;
      mode: "master" | "transactions" | "reports" | "full" | "incremental";
      freshReset?: boolean;
      discardExistingCandidate?: boolean;
    };
    const result = task.freshReset
      ? await runFreshSync(task)
      : await runStagedSync(task.input, task.mode, progress);
    postSuccess(result);
    return;
  }

  if (workerData.kind === "promote-candidate") {
    const { companyName, candidateId } = workerData.payload as { companyName: string; candidateId: string };
    const manifest = readCandidate(companyName, candidateId);
    if (!manifest) throw new Error(`No candidate ${candidateId} exists for ${companyName}.`);
    const { manifest: promoted, promotionMs } = await handOver(manifest);
    postSuccess({ companyName, candidateId, state: promoted.state, promotionMs });
    return;
  }

  if (workerData.kind === "stock-summary") {
    postSuccess(await runStockSummaryRefresh(workerData.payload as StagedSyncInput));
    return;
  }

  if (workerData.kind === "voucher-date-range") {
    const result = await runVoucherDateRangeSync(workerData.payload as VoucherDateRangeSyncInput);
    postSuccess(result);
    return;
  }

  throw new Error(`Unknown worker task: ${workerData.kind}`);
}

main()
  .catch((error) => {
    try {
      closeDb();
    } catch {
      // Preserve the original sync error if SQLite cleanup also fails.
    }
    parentPort?.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : "Unknown worker error."
    });
  });
