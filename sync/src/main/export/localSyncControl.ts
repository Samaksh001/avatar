import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { closeDb } from "../db/database";
import { getSettings, saveSettings } from "../config/settingsStore";
import type { AppLogger } from "../logs/logger";
import type { StagedSyncResult } from "../staged/stagedSync";
import { isValidTallyDate } from "../staged/syncSafety";
import { companyStorage, listCompanyStorages, selectCompanyDatabase, useCompanyDatabase } from "../storage/companyStorage";
import type { PersistedRun } from "../storage/shortReads";
import { quickCompanyNames, quickSettings } from "../sync/quickStatus";
import { readInBackground } from "../workers/readWorkerClient";
import { testTallyConnection } from "../tally/tallyClient";
import type { SyncProgress } from "../tally/tallyTypes";
import {
  isWorkerTaskRunning,
  requestStopWorkerTask,
  runExclusiveMainProcessTallyTask,
  runWorkerTask
} from "../workers/runWorker";
import { VALIDATED_STATES, listCandidates, readCandidate, removeCandidate } from "../storage/syncCandidate";
import { HEARTBEAT_INTERVAL_MS, displayStatusFor, phaseFor, type SyncDisplayStatus, type SyncJobStatus } from "./syncJobStatus";


// "handover" is a job that hands an already validated candidate over to the
// live mirror without asking Tally for anything.
type SyncMode = "full" | "incremental" | "handover";

export type BridgeHttpResult = {
  statusCode: number;
  payload: unknown;
};

type SyncJob = {
  jobId: string;
  mode: SyncMode;
  companyName: string;
  fromDate: string;
  toDate: string;
  batchSize: number;
  status: SyncJobStatus;
  createdAt: string;
  startedAt: string;
  finishedAt: string;
  updatedAt: string;
  progress: SyncProgress;
  runId?: number;
  result?: {
    status: StagedSyncResult["status"];
    batches: number;
    successfulBatches: number;
    partialBatches: number;
    failedBatches: number;
    skippedBatches: number;
    savedRowsInRun: number;
  };
  mirrorTotals?: Record<string, number>;
  warning?: string;
  error?: string;
  // Liveness and meaning, so no screen has to guess from a stale progress
  // line (see syncJobStatus.ts). heartbeatAt is refreshed by this process
  // every few seconds while the job's worker is alive; a job whose heartbeat
  // stops reads "Not responding", never "Running".
  phase: string;
  heartbeatAt: string;
  lastProgressAt: string;
  stopRequestedAt?: string;
  displayStatus?: SyncDisplayStatus;
  candidate?: StagedSyncResult["candidate"];
  phaseTimings?: StagedSyncResult["phaseTimings"];
  voucherFetch?: StagedSyncResult["voucherFetch"];
};

const jobs = new Map<string, SyncJob>();
let activeJobId = "";
// The most recent job to finish, so a screen that lost track of a job while it
// ran can still be told how it ended rather than keep showing it as running.
let lastFinishedJobId = "";
const progressListeners = new Set<(job: SyncJob) => void>();

export function onBridgeJobProgress(listener: (job: SyncJob) => void): () => void {
  progressListeners.add(listener);
  return () => progressListeners.delete(listener);
}

function recordProgress(job: SyncJob, progress: SyncProgress): void {
  job.progress = { ...progress };
  job.phase = phaseFor(progress);
  job.updatedAt = nowIso();
  job.lastProgressAt = job.updatedAt;
  job.heartbeatAt = job.updatedAt;
  for (const listener of progressListeners) {
    try {
      listener(publicJob(job));
    } catch {
      // A window that went away must not break the job.
    }
  }
}

const tallyDateSchema = z.string().trim().transform((value) => value.replace(/-/g, ""))
  .refine(isValidTallyDate, "Date must be a real calendar date in YYYYMMDD or YYYY-MM-DD format.");

const connectionSchema = z.object({
  ip: z.string().trim().min(1).optional(),
  port: z.coerce.number().int().min(1).max(65535).optional()
});

const syncRequestSchema = z.object({
  mode: z.enum(["full", "incremental"]),
  companyName: z.string().trim().min(1),
  fromDate: tallyDateSchema,
  toDate: tallyDateSchema,
  batchSize: z.coerce.number().int().min(1).max(10000).default(10000),
  ip: z.string().trim().min(1).optional(),
  port: z.coerce.number().int().min(1).max(65535).optional(),
  confirmFullReplacement: z.boolean().default(false)
}).refine((value) => value.fromDate <= value.toDate, {
  message: "From date must be on or before To date.",
  path: ["toDate"]
}).refine((value) => value.mode !== "full" || value.confirmFullReplacement, {
  message: "Fresh Full Sync requires explicit confirmation.",
  path: ["confirmFullReplacement"]
});


function nowIso(): string {
  return new Date().toISOString();
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message || error.name;
  return String(error || "Unknown error.");
}

function validationError(error: z.ZodError): BridgeHttpResult {
  return {
    statusCode: 400,
    payload: {
      ok: false,
      error: "Invalid bridge request.",
      details: error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }))
    }
  };
}

// Counted in the read thread (storage/mirrorTotals.ts): on the main process a
// cold count froze the window and this bridge for minutes.
async function mirrorSnapshot(companyName: string): Promise<{
  available: boolean;
  hasMirror: boolean;
  mirrorTotals?: Record<string, number>;
  error?: string;
}> {
  const hasMirror = fs.existsSync(companyStorage(companyName).dbPath);
  try {
    return { available: true, hasMirror, mirrorTotals: await readInBackground<Record<string, number>>("mirrorTotals", companyName) };
  } catch (error) {
    return {
      available: false,
      hasMirror,
      error: `Current mirror totals are temporarily unavailable: ${errorText(error)}`
    };
  }
}

function summarizeResult(result: StagedSyncResult): NonNullable<SyncJob["result"]> {
  return {
    status: result.status,
    batches: result.batches.length,
    successfulBatches: result.batches.filter((batch) => batch.status === "success").length,
    partialBatches: result.batches.filter((batch) => batch.status === "partial" || batch.status === "heavy").length,
    failedBatches: result.batches.filter((batch) => batch.status === "failed").length,
    skippedBatches: result.batches.filter((batch) => batch.status === "skipped").length,
    savedRowsInRun: result.batches.reduce((total, batch) => total + Number(batch.savedCount || 0), 0)
  };
}

function publicJob(job: SyncJob): SyncJob {
  return {
    ...job,
    progress: { ...job.progress },
    mirrorTotals: job.mirrorTotals ? { ...job.mirrorTotals } : undefined,
    displayStatus: displayStatusFor(job)
  };
}

function pruneJobs(): void {
  const terminal = [...jobs.values()]
    .filter((job) => !["queued", "running"].includes(job.status))
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  for (const job of terminal.slice(50)) jobs.delete(job.jobId);
}

async function executeSyncJob(
  job: SyncJob,
  input: z.infer<typeof syncRequestSchema>,
  logger: AppLogger
): Promise<void> {
  const settings = getSettings();
  const workerInput = {
    ip: input.ip || settings.ip,
    port: input.port || settings.port,
    companyName: input.companyName,
    fromDate: input.fromDate,
    toDate: input.toDate,
    batchSize: input.batchSize
  };

  job.status = "running";
  job.startedAt = nowIso();
  job.updatedAt = job.startedAt;
  job.heartbeatAt = job.startedAt;
  const heartbeat = setInterval(() => {
    job.heartbeatAt = nowIso();
  }, HEARTBEAT_INTERVAL_MS);
  heartbeat.unref?.();
  logger.info(`Bridge started ${job.mode} sync job ${job.jobId} for ${job.companyName}, ${job.fromDate}-${job.toDate}.`);

  try {
    useCompanyDatabase(job.companyName);
    closeDb();
    const result = await runWorkerTask<StagedSyncResult>(
      "staged-sync",
      { input: workerInput, mode: job.mode, freshReset: job.mode === "full" },
      (progress) => recordProgress(job, progress)
    );
    job.runId = result.runId;
    job.result = summarizeResult(result);
    job.status = result.stopped ? "cancelled" : result.status;
    job.candidate = result.candidate;
    job.phaseTimings = result.phaseTimings;
    job.voucherFetch = result.voucherFetch;
    if (result.status === "success") {
      saveSettings({
        ip: workerInput.ip,
        port: workerInput.port,
        selectedCompany: workerInput.companyName,
        lastSyncTime: nowIso(),
        lastSyncByCompany: { ...getSettings().lastSyncByCompany, [input.companyName]: nowIso() }
      });
    }
    logger.info(`Bridge sync job ${job.jobId} finished ${result.status} as run ${result.runId}.`);
  } catch (error) {
    job.status = "failed";
    job.error = errorText(error);
    job.progress = {
      stage: "Sync failed",
      entityType: "failed",
      step: 0,
      totalSteps: 0,
      percent: 100,
      status: "failed",
      message: job.error
    };
    logger.error(`Bridge sync job ${job.jobId} failed: ${job.error}`);
  } finally {
    clearInterval(heartbeat);
    try {
      // Never under an order push that started meanwhile: it needs its own company.
      if (!isWorkerTaskRunning()) selectCompanyDatabase(job.companyName);
    } catch (error) {
      job.warning = `Sync finished, but the selected company database could not be reopened in the desktop view: ${errorText(error)}`;
      logger.error(job.warning);
    }
    const snapshot = await mirrorSnapshot(job.companyName);
    if (snapshot.available) {
      job.mirrorTotals = snapshot.mirrorTotals;
    } else {
      job.warning = [job.warning, snapshot.error].filter(Boolean).join(" ");
    }
    job.finishedAt = nowIso();
    job.updatedAt = job.finishedAt;
    job.phase = "done";
    lastFinishedJobId = job.jobId;
    if (activeJobId === job.jobId) activeJobId = "";
    pruneJobs();
  }
}

export function syncControlCapabilities(): Record<string, unknown> {
  return {
    enabled: true,
    apiVersion: 2,
    modes: ["full", "incremental", "handover"],
    stop: true,
    candidates: true,
    statusModel: "heartbeat",
    asynchronousJobs: true,
    oneTallyOperationAtATime: true,
    fullSyncUsesCandidateDatabase: true,
    incrementalPreservesUnchangedRows: true,
    launchRequirement: "Avatar Sync must be running on this PC, as its window or in --background mode. A job started here shows in the window like one started there."
  };
}

export async function getBridgeCompanies(): Promise<BridgeHttpResult> {
  const settings = quickSettings();
  const companies = await Promise.all(quickCompanyNames().map(async (companyName) => ({
    companyName,
    hasMirror: await fs.promises.access(companyStorage(companyName).dbPath).then(() => true, () => false)
  })));
  return {
    statusCode: 200,
    payload: {
      ok: true,
      selectedCompany: settings.selectedCompany,
      tallyConnection: { ip: settings.ip, port: settings.port },
      companies
    }
  };
}

const autoSyncSchema = z.object({
  enabled: z.boolean(),
  frequency: z.enum(["5m", "10m", "15m", "30m", "1h", "6h", "24h"]).optional(),
  companyName: z.string().trim().max(200).optional()
});

function autoSyncView() {
  const settings = getSettings();
  const selected = settings.selectedCompany;
  return {
    enabled: settings.syncType === "automatic",
    frequency: settings.syncFrequency,
    selectedCompany: selected,
    lastSyncTime: (selected && settings.lastSyncByCompany[selected]) || settings.lastSyncTime || null,
    lastSyncByCompany: settings.lastSyncByCompany
  };
}

export function getBridgeAutoSync(): BridgeHttpResult {
  return { statusCode: 200, payload: { ok: true, autoSync: autoSyncView() } };
}

export function setBridgeAutoSync(input: unknown): BridgeHttpResult {
  const parsed = autoSyncSchema.safeParse(input);
  if (!parsed.success) return validationError(parsed.error);
  const { enabled, frequency, companyName } = parsed.data;
  // Only a company this machine keeps a mirror for; anything else is refused
  // rather than silently leaving the old one selected.
  if (companyName && !listCompanyStorages().some((info) => info.companyName === companyName)) {
    return { statusCode: 404, payload: { ok: false, error: `This PC has no Avatar Sync data for "${companyName}".` } };
  }
  saveSettings({
    syncType: enabled ? "automatic" : "manual",
    ...(frequency ? { syncFrequency: frequency } : {}),
    ...(companyName ? { selectedCompany: companyName } : {}),
    syncTypeChosen: true
  });
  return { statusCode: 200, payload: { ok: true, autoSync: autoSyncView() } };
}

export async function testBridgeTally(input: unknown): Promise<BridgeHttpResult> {
  const parsed = connectionSchema.safeParse(input);
  if (!parsed.success) return validationError(parsed.error);
  if (isWorkerTaskRunning() || activeJobId) {
    return { statusCode: 409, payload: { ok: false, error: "A Tally operation is already running. Wait for it to finish before testing the connection." } };
  }
  const settings = getSettings();
  const ip = parsed.data.ip || settings.ip;
  const port = parsed.data.port || settings.port;
  try {
    const result = await runExclusiveMainProcessTallyTask("bridge Tally connection test", () => testTallyConnection(ip, port));
    if (result.connected) saveSettings({ ip, port });
    return {
      statusCode: result.connected ? 200 : 503,
      payload: {
        ok: result.connected,
        connected: result.connected,
        message: result.message,
        ip,
        port,
        companies: result.companies.map((company) => company.name)
      }
    };
  } catch (error) {
    return { statusCode: 503, payload: { ok: false, connected: false, ip, port, error: errorText(error), companies: [] } };
  }
}

export function startBridgeSync(input: unknown, logger: AppLogger): BridgeHttpResult {
  const parsed = syncRequestSchema.safeParse(input);
  if (!parsed.success) return validationError(parsed.error);
  if (activeJobId || isWorkerTaskRunning()) {
    const active = activeJobId ? jobs.get(activeJobId) : undefined;
    return {
      statusCode: 409,
      payload: {
        ok: false,
        error: "Another Tally operation is already running. Avatar Sync never runs parallel Tally requests.",
        activeJob: active ? publicJob(active) : null
      }
    };
  }

  const createdAt = nowIso();
  const job: SyncJob = {
    jobId: randomUUID(),
    mode: parsed.data.mode,
    companyName: parsed.data.companyName,
    fromDate: parsed.data.fromDate,
    toDate: parsed.data.toDate,
    batchSize: parsed.data.batchSize,
    status: "queued",
    createdAt,
    startedAt: "",
    finishedAt: "",
    updatedAt: createdAt,
    phase: "queued",
    heartbeatAt: createdAt,
    lastProgressAt: createdAt,
    progress: {
      stage: "Queued",
      entityType: "starting",
      step: 0,
      totalSteps: 4,
      percent: 0,
      status: "pending",
      message: `Preparing ${parsed.data.mode} sync for ${parsed.data.companyName}.`
    }
  };
  jobs.set(job.jobId, job);
  activeJobId = job.jobId;
  void executeSyncJob(job, parsed.data, logger);
  return { statusCode: 202, payload: { ok: true, accepted: true, job: publicJob(job) } };
}

export function getBridgeSyncJob(jobId: string): BridgeHttpResult {
  const job = jobs.get(jobId);
  if (!job) {
    return { statusCode: 404, payload: { ok: false, error: "Sync job is not in this bridge process. Use the latest-run endpoint for persisted history." } };
  }
  return { statusCode: 200, payload: { ok: true, job: publicJob(job) } };
}

export function getActiveBridgeSyncJob(): BridgeHttpResult {
  const job = activeJobId ? jobs.get(activeJobId) : undefined;
  const externalOperation = !job && isWorkerTaskRunning();
  return {
    statusCode: 200,
    payload: {
      ok: true,
      active: Boolean(job) || externalOperation,
      externalOperation,
      job: job ? publicJob(job) : null,
      lastJob: !job && lastFinishedJobId && jobs.has(lastFinishedJobId) ? publicJob(jobs.get(lastFinishedJobId) as SyncJob) : null
    }
  };
}

// Read in the read thread; a mirror that cannot be read has no runs to show.
async function persistedRuns(companyName: string, limit: number): Promise<PersistedRun[]> {
  return readInBackground<PersistedRun[]>("syncRuns", { companyName, limit }, "short").catch(() => []);
}

export async function getBridgeSyncRuns(companyName: string, requestedLimit: string | null): Promise<BridgeHttpResult> {
  const limit = Math.max(1, Math.min(100, Number(requestedLimit || 20) || 20));
  const wantedCompany = companyName.trim();
  if (wantedCompany) {
    return { statusCode: 200, payload: { ok: true, companyName: wantedCompany, runs: await persistedRuns(wantedCompany, limit) } };
  }
  const runs = (await Promise.all(quickCompanyNames().map((name) => persistedRuns(name, limit))))
    .flat()
    .sort((left, right) => String(right.started_at).localeCompare(String(left.started_at)))
    .slice(0, limit);
  return { statusCode: 200, payload: { ok: true, companyName: "", runs } };
}

export async function getLatestBridgeSyncRun(companyName: string): Promise<BridgeHttpResult> {
  const wantedCompany = companyName.trim();
  if (!wantedCompany) return { statusCode: 400, payload: { ok: false, error: "company query parameter is required." } };
  const run = (await persistedRuns(wantedCompany, 1))[0] || null;
  const snapshot = await mirrorSnapshot(wantedCompany);
  return {
    statusCode: snapshot.available ? 200 : 503,
    payload: { ok: snapshot.available, companyName: wantedCompany, run, ...snapshot }
  };
}

export async function getBridgeMirrorTotals(companyName: string): Promise<BridgeHttpResult> {
  const wantedCompany = companyName.trim();
  if (!wantedCompany) return { statusCode: 400, payload: { ok: false, error: "company query parameter is required." } };
  const snapshot = await mirrorSnapshot(wantedCompany);
  return {
    statusCode: snapshot.available ? 200 : 503,
    payload: {
      ok: snapshot.available,
      companyName: wantedCompany,
      ...snapshot
    }
  };
}

// ---- stopping, and fresh-sync candidates --------------------------------------

export function stopBridgeSync(): BridgeHttpResult {
  const job = activeJobId ? jobs.get(activeJobId) : undefined;
  const outcome = requestStopWorkerTask();
  if (job && outcome.stopping && !job.stopRequestedAt) {
    job.stopRequestedAt = nowIso();
    job.updatedAt = job.stopRequestedAt;
  }
  const handingOver = job?.progress.entityType === "promotion";
  return {
    statusCode: 200,
    payload: {
      ok: true,
      stopping: outcome.stopping,
      reason: handingOver
        ? "Finishing safe handover. The handover is a single transaction and completes on its own; nothing further starts after it."
        : outcome.reason,
      job: job ? publicJob(job) : null
    }
  };
}

export function listBridgeCandidates(companyName: string): BridgeHttpResult {
  const wanted = companyName.trim();
  if (!wanted) return { statusCode: 400, payload: { ok: false, error: "company query parameter is required." } };
  const candidates = listCandidates(wanted).map((manifest) => ({
    candidateId: manifest.candidateId,
    state: manifest.state,
    fromDate: manifest.fromDate,
    toDate: manifest.toDate,
    createdAt: manifest.createdAt,
    updatedAt: manifest.updatedAt,
    lastError: manifest.lastError || "",
    validatedCounts: manifest.validatedCounts || null,
    handoverAttempts: manifest.promotion?.attempts?.length || 0,
    canHandOver: VALIDATED_STATES.includes(manifest.state),
    history: manifest.history.slice(-10)
  }));
  return { statusCode: 200, payload: { ok: true, companyName: wanted, candidates } };
}

const candidateRequestSchema = z.object({
  companyName: z.string().trim().min(1),
  candidateId: z.string().trim().min(1)
});

export function startBridgeHandover(input: unknown, logger: AppLogger): BridgeHttpResult {
  const parsed = candidateRequestSchema.safeParse(input);
  if (!parsed.success) return validationError(parsed.error);
  if (activeJobId || isWorkerTaskRunning()) {
    return { statusCode: 409, payload: { ok: false, error: "Another operation is already running. A handover waits for it to finish." } };
  }
  const manifest = readCandidate(parsed.data.companyName, parsed.data.candidateId);
  if (!manifest) return { statusCode: 404, payload: { ok: false, error: "No such candidate for this company." } };
  if (!VALIDATED_STATES.includes(manifest.state)) {
    return { statusCode: 409, payload: { ok: false, error: `This candidate is ${manifest.state}, not validated. Run the full sync of ${manifest.fromDate}-${manifest.toDate} again to continue it.` } };
  }
  const createdAt = nowIso();
  const job: SyncJob = {
    jobId: randomUUID(),
    mode: "handover",
    companyName: manifest.companyName,
    fromDate: manifest.fromDate,
    toDate: manifest.toDate,
    batchSize: 0,
    status: "queued",
    createdAt,
    startedAt: "",
    finishedAt: "",
    updatedAt: createdAt,
    phase: "queued",
    heartbeatAt: createdAt,
    lastProgressAt: createdAt,
    progress: { stage: "Queued", entityType: "promotion", step: 4, totalSteps: 4, percent: 97, status: "pending", message: "Handing a validated sync over to the live mirror. Tally is not needed." }
  };
  jobs.set(job.jobId, job);
  activeJobId = job.jobId;
  void executeHandoverJob(job, manifest.candidateId, logger);
  return { statusCode: 202, payload: { ok: true, accepted: true, job: publicJob(job) } };
}

async function executeHandoverJob(job: SyncJob, candidateId: string, logger: AppLogger): Promise<void> {
  job.status = "running";
  job.startedAt = nowIso();
  job.updatedAt = job.startedAt;
  job.heartbeatAt = job.startedAt;
  const heartbeat = setInterval(() => {
    job.heartbeatAt = nowIso();
  }, HEARTBEAT_INTERVAL_MS);
  heartbeat.unref?.();
  logger.info(`Bridge started handover job ${job.jobId} for candidate ${candidateId} of ${job.companyName}.`);
  try {
    useCompanyDatabase(job.companyName);
    closeDb();
    const outcome = await runWorkerTask<{ state: string; promotionMs: number }>(
      "promote-candidate",
      { companyName: job.companyName, candidateId },
      (progress) => recordProgress(job, progress)
    );
    job.status = "success";
    job.candidate = { candidateId, state: outcome.state, resumed: true, promotionMs: outcome.promotionMs, handedOverWithoutFetch: true };
    job.phaseTimings = { promotion: outcome.promotionMs };
    recordProgress(job, { stage: "Handover finished", entityType: "complete", step: 4, totalSteps: 4, percent: 100, status: "success", message: "The validated sync is live and verified." });
    logger.info(`Handover job ${job.jobId} finished in ${outcome.promotionMs} ms.`);
  } catch (error) {
    job.status = "failed";
    job.error = errorText(error);
    job.progress = { stage: "Handover failed", entityType: "failed", step: 0, totalSteps: 0, percent: 100, status: "failed", message: job.error };
    logger.error(`Handover job ${job.jobId} failed: ${job.error}`);
  } finally {
    clearInterval(heartbeat);
    try {
      useCompanyDatabase(job.companyName);
    } catch (error) {
      job.warning = `The desktop view could not reopen the company database: ${errorText(error)}`;
    }
    const snapshot = await mirrorSnapshot(job.companyName);
    if (snapshot.available) job.mirrorTotals = snapshot.mirrorTotals;
    job.finishedAt = nowIso();
    job.updatedAt = job.finishedAt;
    job.phase = "done";
    lastFinishedJobId = job.jobId;
    if (activeJobId === job.jobId) activeJobId = "";
    pruneJobs();
  }
}

const discardRequestSchema = candidateRequestSchema.extend({ confirm: z.literal(true) });

// Only a person discards a candidate, and only by saying so.
export function discardBridgeCandidate(input: unknown): BridgeHttpResult {
  const parsed = discardRequestSchema.safeParse(input);
  if (!parsed.success) return validationError(parsed.error);
  if (activeJobId || isWorkerTaskRunning()) {
    return { statusCode: 409, payload: { ok: false, error: "Wait for the running operation to finish before discarding a candidate." } };
  }
  const manifest = readCandidate(parsed.data.companyName, parsed.data.candidateId);
  if (!manifest) return { statusCode: 404, payload: { ok: false, error: "No such candidate for this company." } };
  try {
    removeCandidate(manifest, "person");
  } catch (error) {
    return { statusCode: 409, payload: { ok: false, error: errorText(error) } };
  }
  return { statusCode: 200, payload: { ok: true, discarded: manifest.candidateId, state: manifest.state } };
}
