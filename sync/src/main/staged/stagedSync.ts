import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { getDb } from "../db/database";
import { ensureVoucherReadIndex } from "../db/voucherReadIndex";
import { LONG_STEP_ENTITY } from "../sync/syncWatchdog";
import { upsertCompany } from "../db/repositories/companiesRepo";
import { fetchCompanies, postTallyRawXml, parseXml, QUICK_CHECK, waitUntilTallyIsFree } from "../tally/tallyClient";
import { VoucherBatchSizer, takeAlterIdBatch, type VoucherBatchObservation } from "./voucherBatchSizer";
import { diag } from "../tally/tallyDiagnostic";
import { waitedForOrdersMs } from "../tally/tallyTurn";
import type { SyncProgress } from "../tally/tallyTypes";
import { entityExtractors, voucherRecordExternalKey, type NormalizedRecord } from "../entities/entityExtractors";
import { saveEntityRecords } from "../entities/entityStore";
import type { EntityName } from "../entities/entityXml";
import { companyStorage } from "../storage/companyStorage";
import { pruneCompanyDebug } from "../storage/debugRetention";
import {
  applyAuthoritativeLedgerPeriodBalances,
  applyPeriodOpeningSnapshot,
  periodOpeningSnapshotDate,
  rebuildLedgerGroupBalances,
  markMastersMissingFromIndex,
  retireSupersededMasters,
  rebuildPartyBalancesFromHierarchy,
  refreshLedgerGroupHierarchy,
  validateMirrorReconciliation,
  type ReconciliationResult
} from "../reconciliation/mirrorReconciliation";
import {
  buildAllVoucherAlterIdListXml,
  buildAllVouchersWithinAlterIdsXml,
  buildBudgetIndexXml,
  buildCostCategoryIndexXml,
  buildCostCentreIndexXml,
  buildCurrencyIndexXml,
  buildGodownIndexXml,
  buildLedgerDeepXml,
  buildLedgersWithinAlterIdsXml,
  buildLedgerGroupIndexXml,
  buildLedgerIndexXml,
  buildLedgerReportBalancesXml,
  buildPurchaseOrdersXml,
  buildStockCategoryIndexXml,
  buildStockGroupIndexXml,
  buildStockItemDeepXml,
  buildStockItemIndexXml,
  buildStockItemsWithinAlterIdsXml,
  buildStockSummaryXml,
  buildTrialBalanceXml,
  buildUnitsIndexXml,
  buildVoucherTypeIndexXml,
  buildVoucherAlterIdListXml,
  type FetchDepth
} from "./stagedXml";
import { assertRequestBudget, daysBetween, estimateRequestRisk, responseGuard } from "./requestBudget";
import { writeSyncValidationReport } from "../validation/syncValidation";
import { allSyncStatusesSucceeded, assertValidSyncRange, isExactVoucherType, normalizedVoucherType } from "./syncSafety";
import { isSyncStopped, throwIfStopped } from "../sync/syncCancellation";
import { gentleRanges, TallyStrain } from "../sync/officeHours";

export type StagedSyncInput = {
  ip: string;
  port: number;
  companyName: string;
  fromDate: string;
  toDate: string;
  batchSize?: number;
  voucherCeiling?: number;
  voucherPaceMs?: number;
  // Office hours only (sync/officeHours.ts): the most days one voucher request
  // covers, and the slow or incomplete answers that end the pass.
  voucherListDays?: number;
  slowAnswerMs?: number;
  badAnswerLimit?: number;
};

export type VoucherDateRangeSyncInput = StagedSyncInput & {
  voucherTypes?: string[];
  forceResync?: boolean;
};

export type BatchResult = {
  batchId?: number;
  entityType: string;
  fetchDepth: FetchDepth;
  dateFrom?: string;
  dateTo?: string;
  voucherType?: string;
  responseSizeMb: number;
  rawCount: number;
  parsedCount: number;
  normalizedCount: number;
  savedCount: number;
  failedCount: number;
  splitCount: number;
  retryCount: number;
  status: "success" | "partial" | "failed" | "skipped" | "heavy";
  error?: string;
  debugDir?: string;
  timing?: BatchTiming;
};

export type BatchTiming = {
  vouchers: number;
  responseBytes: number;
  // Request sent until the whole response had arrived, without the time it
  // stood aside for an app order: a slow order is not a slow Tally answer.
  tallyMs: number;
  // XML parse; above 5 MB this runs in a worker thread.
  parseMs: number;
  // Entity extraction and the parent/child integrity checks.
  extractMs: number;
  // The single SQLite transaction: purge the voucher's old children, save all.
  writeMs: number;
  // Diagnostic dumps.
  debugMs: number;
  // Probing until Tally was free again after a failed request, and standing
  // aside for app orders.
  waitedForTallyMs: number;
};

// Wall-clock time per phase of one staged sync, reported with the result and
// written into the run report.
export type PhaseTimings = Record<string, number>;

export type StagedSyncResult = {
  runId: number;
  companyName: string;
  status: "success" | "partial" | "failed";
  batches: BatchResult[];
  // True only when a person pressed Stop. The status is still "partial",
  // deliberately, so a fresh sync discards its candidate; this is what lets
  // the window say "stopped" instead of implying something went wrong.
  stopped?: boolean;
  // Where the run's time went, phase by phase, and inside the voucher fetch.
  phaseTimings?: PhaseTimings;
  voucherFetch?: VoucherFetchTiming;
  // Set by the worker for a fresh sync: the candidate it ran through, whether
  // it continued an earlier one, and what became of it.
  candidate?: { candidateId: string; state: string; resumed: boolean; promotionMs?: number; handedOverWithoutFetch?: boolean };
};

function dayRanges(fromDate: string, toDate: string): Array<{ fromDate: string; toDate: string }> {
  const ranges: Array<{ fromDate: string; toDate: string }> = [];
  for (let date = parseDate(fromDate); date <= parseDate(toDate); date = addDays(date, 1)) {
    const tallyDate = toTallyDate(date);
    ranges.push({ fromDate: tallyDate, toDate: tallyDate });
  }
  return ranges;
}

let syncLocked = false;
// Set for the length of one staged run so a wait for Tally, deep inside the
// voucher recovery, is shown on screen as "Waiting for Tally" rather than as a
// sync that has stopped moving.
let reportTallyWait: ((waiting: boolean, why: string) => void) | null = null;
const DEFAULT_ALTER_ID_RANGE = 500;
const MAX_MASTER_ALTER_ID_RANGE = 10000;
// Voucher detail XML contains nested ledger, inventory, bill and batch allocations.
// Keep the user-selected range for lightweight master requests, but cap voucher
// details so a dense ALTERID range cannot create a 150MB+ response in Electron.
const MAX_VOUCHER_ALTER_ID_RANGE = 1000;
const STAGED_TALLY_TIMEOUT_MS = 180000;

function nowIso(): string {
  return new Date().toISOString();
}

function normalizeName(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function errorText(error: unknown): string {
  if (error instanceof Error) {
    return error.message || error.stack || error.name || "Unknown Error";
  }
  if (typeof error === "string") return error || "Unknown string error";
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

function safePath(value: string): string {
  return value.replace(/[<>:"/\\|?*\u0000-\u001F]/g, "_").slice(0, 120);
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function toTallyDate(date: Date): string {
  return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`;
}

function parseDate(value: string): Date {
  return new Date(Number(value.slice(0, 4)), Number(value.slice(4, 6)) - 1, Number(value.slice(6, 8)));
}

function textValue(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value).trim();
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    return textValue(record["#text"] ?? record._ ?? record.NAME ?? record["@_NAME"] ?? record.name);
  }
  return "";
}

function asArray<T>(value: T | T[] | undefined | null): T[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function findObjectsByKey(root: unknown, objectKey: string): Record<string, unknown>[] {
  const wanted = objectKey.toUpperCase();
  const records: Record<string, unknown>[] = [];
  function walk(node: unknown): void {
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (!node || typeof node !== "object") return;
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      if (key.toUpperCase() === wanted) {
        records.push(...asArray(value).filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object")));
      }
      walk(value);
    }
  }
  walk(root);
  return records;
}

function extractAlterIds(parsedXml: unknown, objectKey: string): number[] {
  const ids = findObjectsByKey(parsedXml, objectKey)
    .map((record) => Number(textValue(record.ALTERID ?? record.AlterID ?? record.alter_id)))
    .filter((id) => Number.isFinite(id) && id > 0);
  return [...new Set(ids)].sort((a, b) => a - b);
}

function rawTagCount(rawXml: string, ...tags: string[]): number {
  return tags.reduce((total, tag) => {
    const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return total + (rawXml.match(new RegExp(`<${escaped}(?:\\s|>)`, "gi")) || []).length;
  }, 0);
}

function rawObjectTagCount(rawXml: string, tag: string): number {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Tally's CMPINFO section contains scalar metadata such as <VOUCHER>2</VOUCHER>.
  // Exported master/transaction objects carry attributes, so requiring whitespace
  // after the tag excludes CMPINFO counters without weakening object-count checks.
  return (rawXml.match(new RegExp(`<${escaped}\\s+[^>]*>`, "gi")) || []).length;
}

function rawEntityCount(rawXml: string, entity: EntityName): number {
  if (["companies"].includes(entity)) return rawObjectTagCount(rawXml, "COMPANY");
  if (entity === "ledger_groups") return rawObjectTagCount(rawXml, "GROUP");
  if (["ledgers", "ledger_report_balances", "receivables", "payables"].includes(entity)) return rawObjectTagCount(rawXml, "LEDGER");
  if (entity === "stock_groups") return rawObjectTagCount(rawXml, "STOCKGROUP");
  if (entity === "stock_categories") return rawObjectTagCount(rawXml, "STOCKCATEGORY");
  if (entity === "units") return rawObjectTagCount(rawXml, "UNIT");
  if (entity === "godowns") return rawObjectTagCount(rawXml, "GODOWN");
  if (entity === "voucher_types") return rawObjectTagCount(rawXml, "VOUCHERTYPE");
  if (entity === "price_levels") return rawObjectTagCount(rawXml, "PRICELEVEL");
  if (entity === "cost_categories") return rawObjectTagCount(rawXml, "COSTCATEGORY");
  if (entity === "cost_centres") return rawObjectTagCount(rawXml, "COSTCENTRE");
  if (entity === "currencies") return rawObjectTagCount(rawXml, "CURRENCY");
  if (entity === "budgets") return rawObjectTagCount(rawXml, "BUDGET");
  if (entity === "stock_items") return rawObjectTagCount(rawXml, "STOCKITEM");
  if (["vouchers", "sales_orders", "purchase_orders"].includes(entity)) return rawObjectTagCount(rawXml, "VOUCHER");
  if (entity === "voucher_items") return Math.max(rawTagCount(rawXml, "ALLINVENTORYENTRIES.LIST"), rawTagCount(rawXml, "INVENTORYENTRIES.LIST"));
  if (entity === "bill_references") return rawTagCount(rawXml, "BILLALLOCATIONS.LIST");
  if (entity === "stock_batches") return rawTagCount(rawXml, "BATCHALLOCATIONS.LIST") || rawTagCount(rawXml, "GODOWNALLOCATIONS.LIST");
  if (entity === "trial_balance") return rawTagCount(rawXml, "DSPACCNAME");
  if (entity === "stock_summary") return rawObjectTagCount(rawXml, "STOCKITEM") || rawTagCount(rawXml, "DSPSTKINFO");
  return 0;
}

const EXACT_RAW_PARSED_ENTITIES = new Set<EntityName>([
  "companies",
  "ledger_groups",
  "ledgers",
  "stock_groups",
  "stock_categories",
  "units",
  "godowns",
  "voucher_types",
  "price_levels",
  "stock_items",
  "vouchers",
  "ledger_report_balances",
  "trial_balance",
  "stock_summary"
]);

function rawParsedCountAligned(entity: EntityName, rawCount: number, parsedCount: number): boolean {
  if (!EXACT_RAW_PARSED_ENTITIES.has(entity)) return true;
  return rawCount === parsedCount;
}

function numericIdRanges(ids: number[], requestedSize: number, maximumSpan: number): Array<{ start: number; end: number }> {
  const maxRecords = Math.max(1, Math.min(maximumSpan, Math.floor(requestedSize || DEFAULT_ALTER_ID_RANGE)));
  const uniqueIds = [...new Set(ids)].filter((id) => Number.isFinite(id) && id > 0).sort((a, b) => a - b);
  const ranges: Array<{ start: number; end: number }> = [];
  if (!uniqueIds.length) return ranges;

  // ALTERID values are not guaranteed to be dense. Walking every number between
  // the first and last changed value turns a small delta into a historical rebuild.
  // A range therefore contains only observed IDs, bounded both by count and width.
  let start = uniqueIds[0];
  let end = start;
  let count = 1;
  for (const id of uniqueIds.slice(1)) {
    if (count >= maxRecords || id - start + 1 > maximumSpan) {
      ranges.push({ start, end });
      start = id;
      end = id;
      count = 1;
      continue;
    }
    end = id;
    count += 1;
  }
  ranges.push({ start, end });
  return ranges;
}

function alterIdRanges(ids: number[], batchSize: number): Array<{ start: number; end: number }> {
  return numericIdRanges(ids, batchSize, MAX_MASTER_ALTER_ID_RANGE);
}

function voucherAlterIdRanges(ids: number[], batchSize: number): Array<{ start: number; end: number }> {
  return numericIdRanges(ids, batchSize, MAX_VOUCHER_ALTER_ID_RANGE);
}


function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// DATA requests are a different animal: they pull complete voucher bodies for
// a range of ALTERIDs, and a legitimately large range can take much longer, so
// they keep a generous bound. It is deliberately still shorter than the old
// 180s, because runVoucherAlterRangeAdaptive already responds to a timeout by
// splitting the range into smaller ones -- a shorter timeout makes that
// recovery start sooner instead of after three lost minutes.
const TALLY_INDEX_TIMEOUT_MS = 90_000;
const TALLY_DATA_TIMEOUT_MS = 90_000;
const TALLY_REPORT_TIMEOUT_MS = 600_000;
const REPORT_ENTITIES = new Set(["ledger_report_balances", "trial_balance", "stock_summary"]);

const INDEX_RETRY_ATTEMPTS = 2;
const TALLY_INDEX_RETRY_TIMEOUT_MS = 180_000;
const isTallyTimeout = (error: unknown) => /did not respond before the timeout|timed? ?out|ETIMEDOUT|ESOCKETTIMEDOUT/i.test(errorText(error));

function tallyTimeoutMs(kind: "index" | "data" | "report" | "index-retry"): number {
  if (kind === "index-retry") return TALLY_INDEX_RETRY_TIMEOUT_MS;
  const variable = kind === "index" ? "AVATAR_SYNC_TALLY_INDEX_TIMEOUT_MS" : kind === "report" ? "AVATAR_SYNC_TALLY_REPORT_TIMEOUT_MS" : "AVATAR_SYNC_TALLY_DATA_TIMEOUT_MS";
  const override = Number(process.env[variable]);
  if (Number.isFinite(override) && override > 0) return override;
  return kind === "index" ? TALLY_INDEX_TIMEOUT_MS : kind === "report" ? TALLY_REPORT_TIMEOUT_MS : TALLY_DATA_TIMEOUT_MS;
}

function postStagedTallyXml(input: StagedSyncInput, xml: string, kind: "index" | "data" | "report" | "index-retry" = "data"): Promise<string> {
  // The one place every Tally request in a staged sync passes through, and
  // therefore the right place for the stop.
  //
  // Here, a stop takes effect before the next request Tally is asked for,
  // whatever phase the sync is in and whatever phases are added later. It
  // still cannot interrupt a request already sent, which is deliberate: an
  // abandoned Tally request keeps Tally busy for another eighty seconds.
  throwIfStopped(`before a Tally ${kind} request`);
  const timeoutMs = tallyTimeoutMs(kind);
  diag("staged:postStagedTallyXml:enter", `xmlBytes=${xml.length} kind=${kind} timeoutMs=${timeoutMs}`);
  return postTallyRawXml(input.ip, input.port, xml, {
    timeoutMs,
    // Still no automatic retry here. The staged sync's own adaptive splitting
    // is the recovery path, and a blind retry of a request that just occupied
    // Tally for its whole timeout only doubles the damage.
    retryOnTimeout: false
  }).then(
    (result) => {
      diag("staged:postStagedTallyXml:resolved", `bytes=${result.length}`);
      return result;
    },
    (error) => {
      diag("staged:postStagedTallyXml:rejected", String(error instanceof Error ? error.message : error));
      throw error;
    }
  );
}

// A COMPANY THAT IS NOT OPEN IN TALLY ANSWERS WITH NOTHING, NOT AN ERROR.
export async function assertCompanyOpenInTally(input: StagedSyncInput): Promise<void> {
  const companies = await fetchCompanies(input.ip, input.port, QUICK_CHECK);
  if (!companies.ok) {
    throw new Error(`Could not ask Tally which companies are open, so nothing was synced: ${companies.message}`);
  }
  const wanted = input.companyName.trim().toLowerCase();
  const open = companies.data.map((company) => company.name.trim());
  if (!open.some((name) => name.toLowerCase() === wanted)) {
    throw new Error(
      `"${input.companyName}" is not open in Tally, so nothing was synced. ` +
      `Open companies: ${open.length ? open.join(", ") : "none"}. ` +
      "Tally answers a request for a company that is not open with an empty list rather than an error, which would look like every record had been deleted."
    );
  }
}

function monthRanges(fromDate: string, toDate: string): Array<{ fromDate: string; toDate: string }> {
  const ranges: Array<{ fromDate: string; toDate: string }> = [];
  let cursor = parseDate(fromDate);
  const end = parseDate(toDate);
  while (cursor <= end) {
    const monthEnd = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0);
    const rangeEnd = monthEnd < end ? monthEnd : end;
    ranges.push({ fromDate: toTallyDate(cursor), toDate: toTallyDate(rangeEnd) });
    cursor = addDays(rangeEnd, 1);
  }
  return ranges;
}

function voucherCheckpointKey(range: { fromDate: string; toDate: string }): string {
  return `vouchers:${range.fromDate}-${range.toDate}`;
}

function splitRange(fromDate: string, toDate: string, maxDays: number): Array<{ fromDate: string; toDate: string }> {
  const ranges: Array<{ fromDate: string; toDate: string }> = [];
  let cursor = parseDate(fromDate);
  const end = parseDate(toDate);
  while (cursor <= end) {
    const rangeEnd = addDays(cursor, maxDays - 1) < end ? addDays(cursor, maxDays - 1) : end;
    ranges.push({ fromDate: toTallyDate(cursor), toDate: toTallyDate(rangeEnd) });
    cursor = addDays(rangeEnd, 1);
  }
  return ranges;
}

function createRun(companyName: string, syncType: string): number {
  markStaleRunningWork("Previous sync was interrupted before it could finish. Marked stale before starting a new clean run.");
  const row = getDb().prepare("INSERT INTO sync_runs (company_name, sync_type, status, started_at) VALUES (?, ?, 'running', ?)").run(companyName, syncType, nowIso());
  return Number(row.lastInsertRowid);
}

function finishRun(runId: number, status: string, error = ""): void {
  getDb().prepare("UPDATE sync_runs SET status = ?, finished_at = ?, error_message = ? WHERE id = ?").run(status, nowIso(), error, runId);
}

function insertBatch(runId: number, input: StagedSyncInput, batch: Partial<BatchResult> & { entityType: string; fetchDepth: FetchDepth }): number {
  const row = getDb().prepare(`
    INSERT INTO sync_batches (run_id, company_name, entity_type, fetch_depth, date_from, date_to, voucher_type, estimated_risk, request_started_at, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'running', ?, ?)
  `).run(runId, input.companyName, batch.entityType, batch.fetchDepth, batch.dateFrom || "", batch.dateTo || "", batch.voucherType || "", "LOW", nowIso(), nowIso(), nowIso());
  return Number(row.lastInsertRowid);
}

function updateBatch(batchId: number, result: BatchResult): void {
  getDb().prepare(`
    UPDATE sync_batches SET request_finished_at = ?, response_size_mb = ?, raw_count = ?, parsed_count = ?, normalized_count = ?,
      saved_count = ?, failed_count = ?, split_count = ?, retry_count = ?, status = ?, error_message = ?, debug_dir = ?, timing_json = ?, updated_at = ?
    WHERE id = ?
  `).run(nowIso(), result.responseSizeMb, result.rawCount, result.parsedCount, result.normalizedCount, result.savedCount, result.failedCount, result.splitCount, result.retryCount, result.status, result.error || "", result.debugDir || "", result.timing ? JSON.stringify(result.timing) : null, nowIso(), batchId);
}

function recordSkippedBatch(runId: number, input: StagedSyncInput, entityType: string, message: string): BatchResult {
  const batchId = insertBatch(runId, input, { entityType, fetchDepth: "INDEX" });
  const result: BatchResult = {
    batchId,
    entityType,
    fetchDepth: "INDEX",
    responseSizeMb: 0,
    rawCount: 0,
    parsedCount: 0,
    normalizedCount: 0,
    savedCount: 0,
    failedCount: 0,
    splitCount: 0,
    retryCount: 0,
    status: "skipped",
    error: message
  };
  updateBatch(batchId, result);
  return result;
}

type DerivedPriceLevel = { name: string; sources: Set<string> };

function addPriceLevelName(names: Map<string, DerivedPriceLevel>, candidate: unknown, source: string): void {
  const name = textValue(candidate).replace(/\s+/g, " ").trim();
  if (!name || /^not applicable$/i.test(name)) return;
  const key = name.toLowerCase();
  const existing = names.get(key) || { name, sources: new Set<string>() };
  existing.sources.add(source);
  names.set(key, existing);
}

function collectPriceLevelNames(node: unknown, names: Map<string, DerivedPriceLevel>, source: string): void {
  if (Array.isArray(node)) {
    node.forEach((item) => collectPriceLevelNames(item, names, source));
    return;
  }
  if (!node || typeof node !== "object") return;
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (key.toUpperCase() === "PRICELEVEL") {
      addPriceLevelName(names, value, source);
    }
    collectPriceLevelNames(value, names, source);
  }
}

function recordDerivedPriceLevels(runId: number, input: StagedSyncInput): BatchResult {
  const names = new Map<string, DerivedPriceLevel>();
  const db = getDb();
  const ledgerRows = db.prepare(`
    SELECT price_level
    FROM ledgers
    WHERE company_name = ? AND COALESCE(price_level, '') <> ''
  `).all(input.companyName) as Array<{ price_level: string }>;
  ledgerRows.forEach((row) => {
    addPriceLevelName(names, row.price_level, "ledger.PRICELEVEL");
  });

  const stockRows = db.prepare(`
    SELECT raw_json
    FROM stock_items
    WHERE company_name = ? AND raw_json LIKE '%PRICELEVEL%'
  `).all(input.companyName) as Array<{ raw_json: string }>;
  stockRows.forEach((row) => {
    try {
      collectPriceLevelNames(JSON.parse(row.raw_json), names, "stock_items.raw_json PRICELEVEL/FULLPRICELIST");
    } catch {
      // A malformed raw JSON row should not stop the sync; it will simply not contribute a derived price level.
    }
  });

  const records: NormalizedRecord[] = [...names.values()]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(({ name, sources }) => ({
      name,
      raw: {
        source: [...sources].sort().join(", "),
        note: "Derived from safe Ledger/Stock Item PRICELEVEL fields. Standalone Price Level Tally object requests are skipped because this setup returned Incorrect Object Type / connection reset."
      }
    }));
  const batchId = insertBatch(runId, input, { entityType: "price_levels", fetchDepth: "INDEX" });
  const company = upsertCompany(getDb(), input.companyName, true);
  const saveStats = saveEntityRecords(getDb(), "price_levels", company.id, input.companyName, records, { replace: true });
  const result: BatchResult = {
    entityType: "price_levels",
    fetchDepth: "INDEX",
    responseSizeMb: 0,
    rawCount: records.length,
    parsedCount: records.length,
    normalizedCount: records.length,
    savedCount: saveStats.savedCount,
    failedCount: saveStats.failedCount,
    splitCount: 0,
    retryCount: 0,
    status: saveStats.failedCount ? "partial" : "success",
    error: records.length
      ? "Derived from safe ledger and stock item PRICELEVEL fields; no standalone Price Level Tally object request was sent."
      : "No safe Ledger/Stock Item PRICELEVEL values found; standalone Price Level Tally object request skipped to avoid Incorrect Object Type."
  };
  updateBatch(batchId, result);
  return result;
}

function getCommittedAlterId(companyName: string, entityType: string): number {
  const row = getDb().prepare("SELECT last_committed_alter_id FROM sync_state WHERE company_name = ? AND entity_type = ?").get(companyName, entityType) as { last_committed_alter_id?: number } | undefined;
  return Number(row?.last_committed_alter_id || 0);
}

function setTempAlterId(companyName: string, entityType: string, alterId: number): void {
  getDb().prepare(`
    INSERT INTO sync_state (company_name, entity_type, temp_alter_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(company_name, entity_type) DO UPDATE SET
      temp_alter_id = MAX(sync_state.temp_alter_id, excluded.temp_alter_id),
      updated_at = excluded.updated_at
  `).run(companyName, entityType, alterId, nowIso(), nowIso());
}

function resetTemporaryAlterIds(companyName: string): void {
  // A failed/interrupted run must never donate its uncommitted checkpoint to a
  // later successful run. Every run starts from its last verified checkpoint.
  getDb().prepare(`
    UPDATE sync_state
    SET temp_alter_id = last_committed_alter_id, updated_at = ?
    WHERE company_name = ?
  `).run(nowIso(), companyName);
}

function commitAlterIds(companyName: string): void {
  getDb().prepare("UPDATE sync_state SET last_committed_alter_id = temp_alter_id, last_successful_sync_at = ?, updated_at = ? WHERE company_name = ?").run(nowIso(), nowIso(), companyName);
}

function markFailedState(companyName: string): void {
  getDb().prepare("UPDATE sync_state SET last_failed_sync_at = ?, updated_at = ? WHERE company_name = ?").run(nowIso(), nowIso(), companyName);
}

function markStaleRunningWork(reason: string): void {
  const now = nowIso();
  const db = getDb();
  db.transaction(() => {
    db.prepare(`
      UPDATE sync_batches
      SET status = 'failed',
        request_finished_at = COALESCE(NULLIF(request_finished_at, ''), ?),
        failed_count = CASE WHEN failed_count > 0 THEN failed_count ELSE 1 END,
        error_message = CASE WHEN COALESCE(error_message, '') = '' THEN ? ELSE error_message END,
        updated_at = ?
      WHERE status = 'running'
    `).run(now, reason, now);
    db.prepare(`
      UPDATE sync_runs
      SET status = 'failed',
        finished_at = COALESCE(NULLIF(finished_at, ''), ?),
        error_message = CASE WHEN COALESCE(error_message, '') = '' THEN ? ELSE error_message END
      WHERE status = 'running'
    `).run(now, reason);
  })();
}

function clearCompanyMirrorForMode(input: StagedSyncInput, mode: "master" | "transactions" | "reports" | "full"): void {
  const db = getDb();
  const company = upsertCompany(db, input.companyName, true);
  const resetMaster = mode === "master" || mode === "full";
  const resetTransactions = mode === "transactions" || mode === "full";
  const resetReports = mode === "reports" || mode === "full";
  const deleteByCompany = (table: string) => db.prepare(`DELETE FROM ${table} WHERE company_id = ? OR company_name = ?`).run(company.id, input.companyName);
  const deleteByCompanyName = (table: string) => db.prepare(`DELETE FROM ${table} WHERE company_name = ?`).run(input.companyName);

  db.transaction(() => {
    if (resetTransactions) {
      deleteByCompany("voucher_items");
      deleteByCompany("bill_references");
      deleteByCompany("stock_batches");
      deleteByCompany("sales_order_items");
      deleteByCompany("purchase_order_items");
      deleteByCompany("vouchers");
      deleteByCompany("sales_orders");
      deleteByCompany("purchase_orders");
      deleteByCompanyName("voucher_ledger_entries");
      deleteByCompanyName("tally_voucher_index");
      deleteByCompanyName("tally_sales_order_index");
    }
    if (resetMaster) {
      deleteByCompany("ledgers");
      deleteByCompany("ledger_groups");
      deleteByCompany("stock_items");
      deleteByCompany("stock_groups");
      deleteByCompany("stock_categories");
      deleteByCompany("units");
      deleteByCompany("godowns");
      deleteByCompany("voucher_types");
      deleteByCompany("price_levels");
      deleteByCompany("cost_categories");
      deleteByCompany("cost_centres");
      deleteByCompany("currencies");
      deleteByCompany("budgets");
      deleteByCompanyName("tally_ledger_index");
      deleteByCompanyName("tally_ledger_group_index");
      deleteByCompanyName("tally_stock_item_index");
      deleteByCompanyName("tally_stock_group_index");
      deleteByCompany("ledger_group_balances");
    }
    if (resetReports) {
      deleteByCompany("ledger_report_balances");
      deleteByCompany("receivables");
      deleteByCompany("payables");
      deleteByCompany("trial_balance_lines");
      deleteByCompany("stock_summary_lines");
      deleteByCompany("ledger_group_balances");
      db.prepare("DELETE FROM stock_snapshots WHERE company_id = ? OR company_name = ?").run(company.id, input.companyName);
    }
    db.prepare("DELETE FROM sync_state WHERE company_name = ?").run(input.companyName);
  })();
}

function compactDebugSummary(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined || typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) {
    return { count: value.length, sample: depth < 2 ? value.slice(0, 5).map((item) => compactDebugSummary(item, depth + 1)) : undefined };
  }
  if (typeof value === "object") {
    const compact: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (["raw", "records", "parsed", "normalized"].includes(key.toLowerCase())) continue;
      compact[key] = compactDebugSummary(item, depth + 1);
    }
    return compact;
  }
  return String(value);
}

function debugPayloadAudit(rawXml: string): { responseBytes: number; responseSha256: string } {
  return {
    responseBytes: Buffer.byteLength(rawXml, "utf8"),
    responseSha256: createHash("sha256").update(rawXml, "utf8").digest("hex")
  };
}

async function saveDebug(
  input: StagedSyncInput,
  entityType: string,
  requestXml: string,
  rawXml: string,
  parsed: unknown,
  normalized: unknown[],
  summary: unknown,
  options: { capturePayload?: boolean } = {}
): Promise<string> {
  const dir = path.join(companyStorage(input.companyName).debugDir, "staged", entityType, new Date().toISOString().replace(/[:.]/g, "-"));
  const errors: string[] = [];
  const capturePayload = options.capturePayload ?? true;
  try {
    await fs.mkdir(dir, { recursive: true });
    await safeDebugWrite(path.join(dir, "request.xml"), requestXml, errors);
    if (capturePayload) {
      await safeDebugWrite(path.join(dir, "response.xml"), rawXml, errors);
      await safeDebugWrite(path.join(dir, "parsed.json"), JSON.stringify(parsed), errors);
      await safeDebugWrite(path.join(dir, "normalized.json"), JSON.stringify(normalized), errors);
    }
    await safeDebugWrite(path.join(dir, "summary.json"), JSON.stringify({
      capturePayload,
      audit: debugPayloadAudit(rawXml),
      summary: compactDebugSummary(summary),
      normalizedCount: normalized.length,
      debugWriteErrors: errors
    }), errors);
    if (errors.length) await safeDebugWrite(path.join(dir, "debug-write-errors.txt"), errors.join("\n"), []);
  } catch (error) {
    return `debug write skipped: ${errorText(error)}`;
  }
  pruneCompanyDebug(companyStorage(input.companyName).debugDir);
  return dir;
}

async function saveBundleDebugBase(
  input: StagedSyncInput,
  bundleType: string,
  requestXml: string,
  rawXml: string,
  parsed: unknown,
  summary: unknown,
  options: { capturePayload?: boolean } = {}
): Promise<string> {
  const dir = path.join(companyStorage(input.companyName).debugDir, "staged", bundleType, new Date().toISOString().replace(/[:.]/g, "-"));
  const errors: string[] = [];
  const capturePayload = options.capturePayload ?? true;
  try {
    await fs.mkdir(dir, { recursive: true });
    await safeDebugWrite(path.join(dir, "request.xml"), requestXml, errors);
    if (capturePayload) {
      await safeDebugWrite(path.join(dir, "response.xml"), rawXml, errors);
      await safeDebugWrite(path.join(dir, "parsed.json"), JSON.stringify(parsed), errors);
    }
    await safeDebugWrite(path.join(dir, "summary.json"), JSON.stringify({
      capturePayload,
      audit: debugPayloadAudit(rawXml),
      summary: compactDebugSummary(summary),
      debugWriteErrors: errors
    }), errors);
    if (errors.length) await safeDebugWrite(path.join(dir, "debug-write-errors.txt"), errors.join("\n"), []);
  } catch (error) {
    return `debug write skipped: ${errorText(error)}`;
  }
  pruneCompanyDebug(companyStorage(input.companyName).debugDir);
  return dir;
}

async function saveBundleEntityDebug(
  debugDir: string,
  entityType: string,
  normalized: unknown[],
  summary: unknown,
  options: { capturePayload?: boolean } = {}
): Promise<void> {
  if (debugDir.startsWith("debug write skipped:")) return;
  const errors: string[] = [];
  const capturePayload = options.capturePayload ?? true;
  if (capturePayload) await safeDebugWrite(path.join(debugDir, `${entityType}-normalized.json`), JSON.stringify(normalized), errors);
  await safeDebugWrite(path.join(debugDir, `${entityType}-summary.json`), JSON.stringify({
    capturePayload,
    normalizedCount: normalized.length,
    summary: compactDebugSummary(summary),
    debugWriteErrors: errors
  }), errors);
  if (errors.length) await safeDebugWrite(path.join(debugDir, `${entityType}-debug-write-errors.txt`), errors.join("\n"), []);
}

async function safeDebugWrite(filePath: string, content: string, errors: string[]): Promise<void> {
  try {
    await fs.writeFile(filePath, content, "utf8");
  } catch (error) {
    errors.push(`${path.basename(filePath)}: ${errorText(error)}`);
  }
}

// The validation this worker most recently ran, so the run report can reuse
// it instead of validating the whole mirror again.
let latestRunValidation: { runId: number; result: ReconciliationResult } | null = null;

async function saveSyncReport(input: StagedSyncInput, result: StagedSyncResult): Promise<void> {
  const isDiscoveryBatch = (batch: BatchResult) => batch.entityType.endsWith("_alter_ids") || (batch.fetchDepth === "INDEX" && batch.savedCount === 0);
  const rawParsedAligned = (batch: BatchResult) =>
    batch.rawCount === batch.parsedCount ||
    // Tally collection exports commonly include one empty object sentinel.
    // The parser correctly rejects it because it has no identity.
    (EXACT_RAW_PARSED_ENTITIES.has(batch.entityType as EntityName) && batch.rawCount === batch.parsedCount + 1);
  const hasSavedBatchByEntity = new Set(result.batches.filter((batch) => !isDiscoveryBatch(batch)).map((batch) => batch.entityType));
  const needsAttention = (batch: BatchResult) =>
    batch.status === "failed" ||
    batch.status === "partial" ||
    batch.status === "heavy" ||
    batch.status === "skipped" ||
    batch.failedCount > 0 ||
    (EXACT_RAW_PARSED_ENTITIES.has(batch.entityType as EntityName) && !rawParsedAligned(batch)) ||
    (!isDiscoveryBatch(batch) && batch.normalizedCount > 0 && batch.normalizedCount !== batch.savedCount);
  const totals = result.batches.reduce(
    (acc, batch) => {
      const discoveryOnly = isDiscoveryBatch(batch) && hasSavedBatchByEntity.has(batch.entityType);
      if (!discoveryOnly) {
        acc.rawCount += batch.rawCount;
        acc.parsedCount += batch.parsedCount;
        acc.normalizedCount += batch.normalizedCount;
        acc.savedCount += batch.savedCount;
        acc.failedCount += batch.failedCount;
      }
      acc.failedBatches += batch.status === "failed" ? 1 : 0;
      acc.partialBatches += batch.status === "partial" ? 1 : 0;
      acc.heavyBatches += batch.status === "heavy" ? 1 : 0;
      acc.skippedBatches += batch.status === "skipped" ? 1 : 0;
      return acc;
    },
    { rawCount: 0, parsedCount: 0, normalizedCount: 0, savedCount: 0, failedCount: 0, failedBatches: 0, partialBatches: 0, heavyBatches: 0, skippedBatches: 0 }
  );
  const byEntity = new Map<string, { batches: number; rawCount: number; parsedCount: number; normalizedCount: number; savedCount: number; failedCount: number; statuses: Record<string, number>; warnings: string[]; unexpectedRawMismatch: boolean }>();
  for (const batch of result.batches) {
    const row = byEntity.get(batch.entityType) || { batches: 0, rawCount: 0, parsedCount: 0, normalizedCount: 0, savedCount: 0, failedCount: 0, statuses: {}, warnings: [], unexpectedRawMismatch: false };
    const discoveryOnly = isDiscoveryBatch(batch) && hasSavedBatchByEntity.has(batch.entityType);
    row.batches += 1;
    if (!discoveryOnly) {
      row.rawCount += batch.rawCount;
      row.parsedCount += batch.parsedCount;
      row.normalizedCount += batch.normalizedCount;
      row.savedCount += batch.savedCount;
      row.failedCount += batch.failedCount;
    }
    row.statuses[batch.status] = (row.statuses[batch.status] || 0) + 1;
    if (EXACT_RAW_PARSED_ENTITIES.has(batch.entityType as EntityName) && !rawParsedAligned(batch)) row.unexpectedRawMismatch = true;
    if (discoveryOnly) row.warnings.push(`Discovery batch saw ${batch.rawCount} rows; final saved rows are shown from data-save batches.`);
    if (batch.status !== "success" && batch.error) row.warnings.push(batch.error);
    if (!isDiscoveryBatch(batch) && batch.normalizedCount > 0 && batch.normalizedCount !== batch.savedCount) {
      row.warnings.push(`mapped ${batch.normalizedCount}, saved ${batch.savedCount}`);
    }
    byEntity.set(batch.entityType, row);
  }
  for (const row of byEntity.values()) {
    if (row.normalizedCount > 0 && row.normalizedCount !== row.savedCount) {
      row.warnings.push(`entity total mapped ${row.normalizedCount}, saved ${row.savedCount}`);
    }
  }
  for (const [entityType, row] of byEntity.entries()) {
    if (EXACT_RAW_PARSED_ENTITIES.has(entityType as EntityName) && row.unexpectedRawMismatch) {
      row.warnings.push(`raw XML count ${row.rawCount}, parsed count ${row.parsedCount}`);
    }
  }
  const entityMismatchCount = [...byEntity.entries()].filter(
    ([entityType, row]) =>
      (row.normalizedCount > 0 && row.normalizedCount !== row.savedCount) ||
      (EXACT_RAW_PARSED_ENTITIES.has(entityType as EntityName) && row.unexpectedRawMismatch)
  ).length;
  const mirrorAudit: ReconciliationResult | null = latestRunValidation?.runId === result.runId
    ? latestRunValidation.result
    : null;
  const report = {
    generatedAt: nowIso(),
    companyName: input.companyName,
    runId: result.runId,
    status: result.status,
    verdict: totals.failedBatches || totals.partialBatches || totals.heavyBatches || totals.skippedBatches || totals.failedCount || entityMismatchCount || (mirrorAudit && !mirrorAudit.valid) ? "REVIEW_REQUIRED" : "OK",
    totals,
    entities: [...byEntity.entries()].map(([entityType, row]) => {
      const { unexpectedRawMismatch: _internalMismatchFlag, ...summary } = row;
      return { entityType, ...summary, warnings: [...new Set(row.warnings)] };
    }),
    attentionBatches: result.batches.filter(
      needsAttention
    ),
    mirrorAudit: mirrorAudit || { skipped: "Not validated by this quick pass; the full check validates the whole mirror." },
    timings: { phases: result.phaseTimings || {}, voucherFetch: result.voucherFetch || null },
    note: "READ ONLY local sync report. Tally raw/parsed/normalized/saved counts are used to identify whether loss happened in XML response, parser, mapper, or SQLite save."
  };
  const dir = companyStorage(input.companyName).reportsDir;
  const errors: string[] = [];
  try {
    await fs.mkdir(dir, { recursive: true });
    const reportJson = JSON.stringify(report);
    await safeDebugWrite(path.join(dir, "latest-sync-report.json"), reportJson, errors);
    await safeDebugWrite(path.join(dir, `sync-report-${new Date().toISOString().replace(/[:.]/g, "-")}.json`), reportJson, errors);
    if (errors.length) await safeDebugWrite(path.join(dir, "latest-report-write-errors.txt"), errors.join("\n"), []);
  } catch {
    // Report exports are diagnostic. They must not turn a successful database mirror into a failed sync.
  }
}

async function runRequest(
  runId: number,
  input: StagedSyncInput,
  entity: EntityName,
  entityType: string,
  fetchDepth: FetchDepth,
  xml: string,
  options: { dateFrom?: string; dateTo?: string; voucherType?: string; save?: boolean; replace?: boolean; requestShape?: "date" | "alter-id"; requireNonEmpty?: boolean } = {}
): Promise<{ batch: BatchResult; records: NormalizedRecord[] }> {
  diag("runRequest:enter", `entityType=${entityType} fetchDepth=${fetchDepth}`);
  const budget = estimateRequestRisk({ entityType, companyName: input.companyName, dateFrom: options.dateFrom, dateTo: options.dateTo, voucherType: options.voucherType, fetchDepth });
  if (options.requestShape !== "alter-id") assertRequestBudget(budget);
  diag("runRequest:budget-ok");
  const batchId = insertBatch(runId, input, { entityType, fetchDepth, dateFrom: options.dateFrom, dateTo: options.dateTo, voucherType: options.voucherType });
  diag("runRequest:batch-inserted", `batchId=${batchId}`);
  let rawXml = "";
  try {
    rawXml = await postStagedTallyXml(input, xml, fetchDepth === "INDEX" ? "index" : REPORT_ENTITIES.has(entity) ? "report" : "data");
    diag("runRequest:post-returned", `bytes=${rawXml.length}`);
    const guard = responseGuard(rawXml);
    diag("runRequest:guard-computed", `action=${guard.action}`);
    if (guard.action === "split" || guard.action === "unsafe_stop") {
      const debugDir = await saveDebug(input, entityType, xml, rawXml, null, [], { guard });
      const batch: BatchResult = { batchId, entityType, fetchDepth, dateFrom: options.dateFrom, dateTo: options.dateTo, voucherType: options.voucherType, responseSizeMb: guard.sizeMb, rawCount: 0, parsedCount: 0, normalizedCount: 0, savedCount: 0, failedCount: 0, splitCount: 1, retryCount: 0, status: guard.action === "unsafe_stop" ? "failed" : "heavy", error: guard.message, debugDir };
      updateBatch(batchId, batch);
      return { batch, records: [] };
    }
    diag("runRequest:before-parseXml", `bytes=${rawXml.length}`);
    const parsed = await parseXml(rawXml);
    diag("runRequest:after-parseXml");
    const extracted = entityExtractors[entity](parsed, {
      ...input,
      fromDate: options.dateFrom ?? input.fromDate,
      toDate: options.dateTo ?? input.toDate
    });
    diag("runRequest:after-entityExtractors", `records=${extracted.records.length} failed=${extracted.failedCount}`);
    if (options.voucherType && (entity === "vouchers" || entity === "sales_orders" || entity === "voucher_items")) {
      extracted.records = extracted.records.filter((record) => isExactVoucherType(String(record.voucher_type || ""), options.voucherType || ""));
      extracted.normalizedCount = extracted.records.length;
    }
    if (options.requireNonEmpty && extracted.records.length === 0) {
      const error = `${entityType} returned no records from an authoritative Tally request. The response was saved for diagnosis; no replacement or deletion was applied.`;
      const debugDir = await saveDebug(input, entityType, xml, rawXml, parsed, [], { guard, extracted, error });
      const batch: BatchResult = {
        batchId,
        entityType,
        fetchDepth,
        dateFrom: options.dateFrom,
        dateTo: options.dateTo,
        voucherType: options.voucherType,
        responseSizeMb: guard.sizeMb,
        rawCount: rawEntityCount(rawXml, entity),
        parsedCount: extracted.normalPathCount + extracted.fallbackPathCount,
        normalizedCount: 0,
        savedCount: 0,
        failedCount: 1,
        splitCount: guard.action === "warn_split" ? 1 : 0,
        retryCount: 0,
        status: "partial",
        error,
        debugDir
      };
      updateBatch(batchId, batch);
      return { batch, records: [] };
    }
    const rawCount = rawEntityCount(rawXml, entity);
    const parsedCount = extracted.normalPathCount + extracted.fallbackPathCount;
    const parserCountMismatch = !rawParsedCountAligned(entity, rawCount, parsedCount);
    if (extracted.failedCount > 0 || parserCountMismatch) {
      const errors = [
        extracted.failedCount > 0 ? `${entityType} mapper rejected ${extracted.failedCount} record(s).` : "",
        parserCountMismatch ? `${entityType} raw/parsed count mismatch (${rawCount} raw versus ${parsedCount} parsed).` : ""
      ].filter(Boolean);
      const error = `${errors.join(" ")} Existing rows were preserved and this batch remains eligible for retry.`;
      const debugDir = await saveDebug(input, entityType, xml, rawXml, parsed, extracted.records, { guard, extracted, error }, { capturePayload: true });
      const batch: BatchResult = {
        batchId,
        entityType,
        fetchDepth,
        dateFrom: options.dateFrom,
        dateTo: options.dateTo,
        voucherType: options.voucherType,
        responseSizeMb: guard.sizeMb,
        rawCount,
        parsedCount,
        normalizedCount: extracted.records.length,
        savedCount: 0,
        failedCount: Math.max(1, extracted.failedCount, Math.abs(rawCount - parsedCount)),
        splitCount: guard.action === "warn_split" ? 1 : 0,
        retryCount: 0,
        status: "partial",
        error,
        debugDir
      };
      updateBatch(batchId, batch);
      return { batch, records: [] };
    }
    const company = upsertCompany(getDb(), input.companyName, true);
    const saveStats = options.save === false
      ? { savedCount: 0, failedCount: 0, errors: [] }
      : saveEntityRecords(getDb(), entity, company.id, input.companyName, extracted.records, {
          fromDate: options.dateFrom ?? input.fromDate,
          toDate: options.dateTo ?? input.toDate,
          batchSize: input.batchSize || DEFAULT_ALTER_ID_RANGE,
          replace: options.replace ?? false,
          strict: true
        });
    const capturePayload = Boolean(saveStats.failedCount || guard.action === "warn_split");
    const debugDir = await saveDebug(input, entityType, xml, rawXml, parsed, extracted.records, { guard, extracted, saveStats }, { capturePayload });
    const batch: BatchResult = { batchId, entityType, fetchDepth, dateFrom: options.dateFrom, dateTo: options.dateTo, voucherType: options.voucherType, responseSizeMb: guard.sizeMb, rawCount, parsedCount, normalizedCount: extracted.records.length, savedCount: saveStats.savedCount, failedCount: saveStats.failedCount, splitCount: guard.action === "warn_split" ? 1 : 0, retryCount: 0, status: saveStats.failedCount ? "partial" : "success", error: guard.action === "warn_split" ? guard.message : "", debugDir };
    updateBatch(batchId, batch);
    return { batch, records: extracted.records };
  } catch (error) {
    const message = options.voucherType ? `${options.voucherType}: ${errorText(error)}` : errorText(error);
    const debugDir = rawXml
      ? await saveDebug(input, entityType, xml, rawXml, null, [], { error: message, source: "request or XML parsing failure" }, { capturePayload: true })
      : undefined;
    const batch: BatchResult = { batchId, entityType, fetchDepth, dateFrom: options.dateFrom, dateTo: options.dateTo, voucherType: options.voucherType, responseSizeMb: rawXml ? Buffer.byteLength(rawXml, "utf8") / 1024 / 1024 : 0, rawCount: rawXml ? rawEntityCount(rawXml, entity) : 0, parsedCount: 0, normalizedCount: 0, savedCount: 0, failedCount: 1, splitCount: 0, retryCount: 1, status: "failed", error: message, debugDir };
    updateBatch(batchId, batch);
    return { batch, records: [] };
  }
}

function isTransientTallyFailure(batch: BatchResult): boolean {
  const message = (batch.error || "").toLowerCase();
  return (
    batch.status === "failed" &&
    (message.includes("timeout") ||
      message.includes("econnreset") ||
      message.includes("not reachable") ||
      message.includes("socket") ||
      message.includes("connection"))
  );
}

function batchesSucceeded(batches: BatchResult[]): boolean {
  return allSyncStatusesSucceeded(batches.map((batch) => batch.status));
}

function shouldSplitMasterBatch(batch: BatchResult): boolean {
  return isTransientTallyFailure(batch) || batch.status === "heavy" || /response above|unsafe|too large/i.test(batch.error || "");
}

function isUnsupportedOptionalObject(batch: BatchResult): boolean {
  return batch.status === "failed" && /incorrect object type|cannot understand|unknown object|could not find (?:the )?(?:collection|object)|not supported/i.test(batch.error || "");
}

function previouslyUnsupportedOptionalObject(companyName: string, entityType: string): string {
  const row = getDb().prepare(`
    SELECT error_message
    FROM sync_batches
    WHERE company_name = ? AND entity_type = ? AND status = 'skipped'
      AND LOWER(COALESCE(error_message, '')) LIKE '%does not expose optional%'
    ORDER BY id DESC LIMIT 1
  `).get(companyName, entityType) as { error_message?: string } | undefined;
  return String(row?.error_message || "");
}

async function runRequestWithRetry(
  runId: number,
  input: StagedSyncInput,
  entity: EntityName,
  entityType: string,
  fetchDepth: FetchDepth,
  xml: string,
  options: { dateFrom?: string; dateTo?: string; voucherType?: string; save?: boolean; replace?: boolean; requestShape?: "date" | "alter-id"; requireNonEmpty?: boolean; maxRetries?: number } = {}
): Promise<{ batch: BatchResult; records: NormalizedRecord[] }> {
  const maxRetries = options.maxRetries ?? 3;
  const { maxRetries: _maxRetries, ...runOptions } = options;
  let last = await runRequest(runId, input, entity, entityType, fetchDepth, xml, runOptions);
  for (let attempt = 1; attempt <= maxRetries && isTransientTallyFailure(last.batch); attempt += 1) {
    await sleep(15000 * attempt);
    last = await runRequest(runId, input, entity, entityType, fetchDepth, xml, runOptions);
    last.batch.retryCount += attempt;
  }
  if (isTransientTallyFailure(last.batch)) {
    throw new Error(`${entityType} sync stopped because Tally XML server dropped the batch after ${maxRetries + 1} attempts: ${last.batch.error}`);
  }
  return last;
}

async function runLedgerPeriodReports(runId: number, input: StagedSyncInput): Promise<BatchResult[]> {
  const batches: BatchResult[] = [];
  const balances = await runRequest(
    runId, input, "ledger_report_balances", "ledger_report_balances", "BASIC",
    buildLedgerReportBalancesXml(input.companyName, input.fromDate, input.toDate),
    { dateFrom: input.fromDate, dateTo: input.toDate, save: true, replace: true, requireNonEmpty: true }
  );
  batches.push(balances.batch);

  const openingDate = periodOpeningSnapshotDate(input.fromDate);
  const opening = await runRequest(
    runId, input, "ledger_report_balances", "ledger_period_opening_snapshot", "BASIC",
    buildLedgerReportBalancesXml(input.companyName, openingDate, openingDate),
    { dateFrom: openingDate, dateTo: openingDate, save: false, requireNonEmpty: true }
  );
  batches.push(opening.batch);
  if (opening.batch.status === "success") {
    const appliedCount = applyPeriodOpeningSnapshot(getDb(), input.companyName, input.fromDate, input.toDate, opening.records);
    opening.batch.savedCount = appliedCount;
    const openingBatchRow = getDb().prepare(`
      SELECT id FROM sync_batches
      WHERE run_id = ? AND entity_type = 'ledger_period_opening_snapshot'
      ORDER BY id DESC LIMIT 1
    `).get(runId) as { id?: number } | undefined;
    if (openingBatchRow?.id) updateBatch(openingBatchRow.id, opening.batch);
  }
  applyAuthoritativeLedgerPeriodBalances(getDb(), input.companyName, input.fromDate, input.toDate);
  const partyBalances = rebuildPartyBalancesFromHierarchy(getDb(), input.companyName, input.fromDate, input.toDate);
  for (const entityType of ["receivables", "payables"] as const) {
    const savedCount = partyBalances[entityType];
    const batchId = insertBatch(runId, input, { entityType, fetchDepth: "BASIC", dateFrom: input.fromDate, dateTo: input.toDate });
    const batch: BatchResult = {
      entityType,
      fetchDepth: "BASIC",
      dateFrom: input.fromDate,
      dateTo: input.toDate,
      responseSizeMb: 0,
      rawCount: balances.records.length,
      parsedCount: balances.records.length,
      normalizedCount: savedCount,
      savedCount,
      failedCount: 0,
      splitCount: 0,
      retryCount: 0,
      status: "success",
      error: partyBalances.warnings.join(" ")
    };
    updateBatch(batchId, batch);
    batches.push(batch);
  }
  return batches;
}

async function runStockRangeAdaptive(
  runId: number,
  input: StagedSyncInput,
  startAlterId: number,
  endAlterId: number,
  depth = 0
): Promise<BatchResult[]> {
  const rangeLabel = `ALTERID ${startAlterId}-${endAlterId}`;
  const result = await runRequest(
    runId,
    input,
    "stock_items",
    "stock_items",
    "BASIC",
    buildStockItemsWithinAlterIdsXml(input.companyName, startAlterId, endAlterId),
    { save: true, requestShape: "alter-id", voucherType: rangeLabel }
  );
  const width = endAlterId - startAlterId + 1;
  if (!shouldSplitMasterBatch(result.batch) || width <= 10 || depth >= 8) {
    return [{ ...result.batch, error: result.batch.error ? `${rangeLabel}: ${result.batch.error}` : result.batch.error }];
  }

  const midpoint = Math.floor((startAlterId + endAlterId) / 2);
  await sleep(15000);
  const left = await runStockRangeAdaptive(runId, input, startAlterId, midpoint, depth + 1);
  await sleep(5000);
  const right = await runStockRangeAdaptive(runId, input, midpoint + 1, endAlterId, depth + 1);
  const children = [...left, ...right];
  const recovered: BatchResult = batchesSucceeded(children)
    ? { ...result.batch, failedCount: 0, splitCount: result.batch.splitCount + 1, status: "success", error: `${rangeLabel}: recovered by smaller stock-item ALTERID ranges.` }
    : { ...result.batch, splitCount: result.batch.splitCount + 1, error: `${rangeLabel}: timed out; split into smaller stock-item ALTERID ranges.` };
  if (recovered.batchId) updateBatch(recovered.batchId, recovered);
  return [recovered, ...children];
}

async function runLedgerRangeAdaptive(
  runId: number,
  input: StagedSyncInput,
  startAlterId: number,
  endAlterId: number,
  depth = 0
): Promise<BatchResult[]> {
  const rangeLabel = `ALTERID ${startAlterId}-${endAlterId}`;
  const result = await runRequest(
    runId,
    input,
    "ledgers",
    "ledgers",
    "BASIC",
    buildLedgersWithinAlterIdsXml(input.companyName, startAlterId, endAlterId),
    { save: true, requestShape: "alter-id", voucherType: rangeLabel }
  );
  const width = endAlterId - startAlterId + 1;
  if (!shouldSplitMasterBatch(result.batch) || width <= 10 || depth >= 8) {
    return [{ ...result.batch, error: result.batch.error ? `${rangeLabel}: ${result.batch.error}` : result.batch.error }];
  }

  const midpoint = Math.floor((startAlterId + endAlterId) / 2);
  await sleep(15000);
  const left = await runLedgerRangeAdaptive(runId, input, startAlterId, midpoint, depth + 1);
  await sleep(5000);
  const right = await runLedgerRangeAdaptive(runId, input, midpoint + 1, endAlterId, depth + 1);
  const children = [...left, ...right];
  const recovered: BatchResult = batchesSucceeded(children)
    ? { ...result.batch, failedCount: 0, splitCount: result.batch.splitCount + 1, status: "success", error: `${rangeLabel}: recovered by smaller ledger ALTERID ranges.` }
    : { ...result.batch, splitCount: result.batch.splitCount + 1, error: `${rangeLabel}: timed out; split into smaller ledger ALTERID ranges.` };
  if (recovered.batchId) updateBatch(recovered.batchId, recovered);
  return [recovered, ...children];
}

function purgeChangedVoucherChildren(
  companyName: string,
  vouchers: NormalizedRecord[],
  salesOrders: NormalizedRecord[],
  purchaseOrders: NormalizedRecord[]
): void {
  const db = getDb();
  // One lookup per statement, so each can use its own index.
  const voucherItemsByKey = db.prepare("DELETE FROM voucher_items WHERE company_name = ? AND voucher_external_key = ?");
  const voucherItemsByVoucherId = db.prepare("DELETE FROM voucher_items WHERE company_name = ? AND voucher_id IN (SELECT id FROM vouchers WHERE external_key = ?)");
  const voucherLedger = db.prepare("DELETE FROM voucher_ledger_entries WHERE company_name = ? AND voucher_external_key = ?");
  const billReferencesByKey = db.prepare("DELETE FROM bill_references WHERE company_name = ? AND voucher_external_key = ?");
  const billReferencesByIdentity = db.prepare("DELETE FROM bill_references WHERE company_name = ? AND voucher_type = ? AND voucher_number = ? AND voucher_date = ?");
  const stockBatchesByKey = db.prepare("DELETE FROM stock_batches WHERE company_name = ? AND voucher_external_key = ?");
  const stockBatchesByIdentity = db.prepare("DELETE FROM stock_batches WHERE company_name = ? AND voucher_type = ? AND voucher_number = ? AND voucher_date = ?");
  const salesItems = db.prepare("DELETE FROM sales_order_items WHERE company_name = ? AND sales_order_external_key = ?");
  const purchaseItems = db.prepare("DELETE FROM purchase_order_items WHERE company_name = ? AND purchase_order_external_key = ?");
  db.transaction(() => {
    for (const voucher of vouchers) {
      const externalKey = voucherExternalKey(companyName, voucher);
      const voucherType = textValue(voucher.voucher_type);
      const voucherNumber = textValue(voucher.voucher_number);
      const voucherDate = textValue(voucher.date);
      voucherItemsByKey.run(companyName, externalKey);
      voucherItemsByVoucherId.run(companyName, externalKey);
      voucherLedger.run(companyName, externalKey);
      billReferencesByKey.run(companyName, externalKey);
      billReferencesByIdentity.run(companyName, voucherType, voucherNumber, voucherDate);
      stockBatchesByKey.run(companyName, externalKey);
      stockBatchesByIdentity.run(companyName, voucherType, voucherNumber, voucherDate);
    }
    for (const order of salesOrders) salesItems.run(companyName, salesOrderExternalKey(companyName, order));
    for (const order of purchaseOrders) purchaseItems.run(companyName, purchaseOrderExternalKey(companyName, order));
  })();
}

export type SavedVoucherIdentity = {
  external_key: string;
  voucher_number: string;
  voucher_type: string;
  voucher_date: string;
  tally_guid?: string | null;
  alter_id?: number | string | null;
};

export function deleteSavedVoucherBundles(companyName: string, rows: SavedVoucherIdentity[]): number {
  if (!rows.length) return 0;
  const db = getDb();
  const removeVoucherItems = db.prepare("DELETE FROM voucher_items WHERE company_name = ? AND voucher_external_key = ?");
  const removeVoucherLedgers = db.prepare("DELETE FROM voucher_ledger_entries WHERE company_name = ? AND voucher_external_key = ?");
  const removeBillReferences = db.prepare("DELETE FROM bill_references WHERE company_name = ? AND voucher_external_key = ?");
  const removeStockBatches = db.prepare("DELETE FROM stock_batches WHERE company_name = ? AND voucher_external_key = ?");
  const ordersOf = (table: "sales_orders" | "purchase_orders") => ({
    byGuid: db.prepare(`SELECT external_key FROM ${table} WHERE company_name = ? AND tally_guid = ?`),
    byAlterId: db.prepare(`SELECT external_key FROM ${table} WHERE company_name = ? AND CAST(COALESCE(alter_id, '0') AS INTEGER) = ? AND order_number = ? AND order_date = ?`),
    remove: db.prepare(`DELETE FROM ${table} WHERE company_name = ? AND external_key = ?`)
  });
  const salesOrders = ordersOf("sales_orders");
  const purchaseOrders = ordersOf("purchase_orders");
  const removeSalesOrderItems = db.prepare("DELETE FROM sales_order_items WHERE company_name = ? AND sales_order_external_key = ?");
  const removePurchaseOrderItems = db.prepare("DELETE FROM purchase_order_items WHERE company_name = ? AND purchase_order_external_key = ?");
  const removeVoucherIndexByGuid = db.prepare("DELETE FROM tally_voucher_index WHERE company_name = ? AND guid = ?");
  const removeVoucherIndexByAlterId = db.prepare("DELETE FROM tally_voucher_index WHERE company_name = ? AND alter_id = ? AND voucher_type = ? AND voucher_number = ? AND date = ?");
  const removeSalesOrderIndexByGuid = db.prepare("DELETE FROM tally_sales_order_index WHERE company_name = ? AND guid = ?");
  const removeSalesOrderIndexByAlterId = db.prepare("DELETE FROM tally_sales_order_index WHERE company_name = ? AND alter_id = ? AND voucher_number = ? AND date = ?");
  const removeVoucher = db.prepare("DELETE FROM vouchers WHERE company_name = ? AND external_key = ?");
  let deleted = 0;
  db.transaction(() => {
    for (const row of rows) {
      const guid = String(row.tally_guid || "").trim();
      const alterId = Number(row.alter_id || 0);
      removeVoucherItems.run(companyName, row.external_key);
      removeVoucherLedgers.run(companyName, row.external_key);
      removeBillReferences.run(companyName, row.external_key);
      removeStockBatches.run(companyName, row.external_key);
      for (const [orders, removeItems] of [[salesOrders, removeSalesOrderItems], [purchaseOrders, removePurchaseOrderItems]] as const) {
        const found = (guid
          ? orders.byGuid.all(companyName, guid)
          : alterId > 0 ? orders.byAlterId.all(companyName, alterId, row.voucher_number, row.voucher_date) : []) as Array<{ external_key: string }>;
        for (const order of found) {
          removeItems.run(companyName, order.external_key);
          orders.remove.run(companyName, order.external_key);
        }
      }
      if (guid) {
        removeVoucherIndexByGuid.run(companyName, guid);
        removeSalesOrderIndexByGuid.run(companyName, guid);
      } else if (alterId > 0) {
        removeVoucherIndexByAlterId.run(companyName, alterId, row.voucher_type, row.voucher_number, row.voucher_date);
        removeSalesOrderIndexByAlterId.run(companyName, alterId, row.voucher_number, row.voucher_date);
      }
      deleted += removeVoucher.run(companyName, row.external_key).changes;
    }
  })();
  return deleted;
}

function activeVoucherRecords(records: NormalizedRecord[]): NormalizedRecord[] {
  return records.filter((record) => !/^(yes|true|1)$/i.test(textValue(record.is_deleted)));
}

function voucherBundleChildCountErrors(
  recordSets: Partial<Record<EntityName, NormalizedRecord[]>>,
  voucherLedgerRows: NormalizedRecord[],
  salesOrderItemRows: NormalizedRecord[],
  purchaseOrderItemRows: NormalizedRecord[]
): string[] {
  const vouchers = activeVoucherRecords(recordSets.vouchers || []);
  const salesOrders = activeVoucherRecords(recordSets.sales_orders || []);
  const purchaseOrders = activeVoucherRecords(recordSets.purchase_orders || []);
  const expectedVoucherItems = vouchers.reduce((total, voucher) => total + voucherInventoryLines(voucher.raw).length, 0);
  const expectedVoucherLedgerEntries = vouchers.reduce((total, voucher) => total + voucherLedgerLines(voucher.raw).length, 0);
  const expectedBillReferences = vouchers.reduce(
    (voucherTotal, voucher) => voucherTotal + voucherLedgerLines(voucher.raw).reduce(
      (ledgerTotal, line) => ledgerTotal + firstObjectList(line, ["BILLALLOCATIONS.LIST", "BILLALLOCATIONS"]).length,
      0
    ),
    0
  );
  const expectedSalesOrderItems = salesOrders.reduce((total, voucher) => total + voucherInventoryLines(voucher.raw).length, 0);
  const expectedPurchaseOrderItems = purchaseOrders.reduce((total, voucher) => total + voucherInventoryLines(voucher.raw).length, 0);
  const comparisons = [
    { label: "voucher inventory lines", expected: expectedVoucherItems, actual: (recordSets.voucher_items || []).length },
    { label: "voucher ledger lines", expected: expectedVoucherLedgerEntries, actual: voucherLedgerRows.length },
    { label: "bill allocations", expected: expectedBillReferences, actual: (recordSets.bill_references || []).length },
    { label: "sales order inventory lines", expected: expectedSalesOrderItems, actual: salesOrderItemRows.length },
    { label: "purchase order inventory lines", expected: expectedPurchaseOrderItems, actual: purchaseOrderItemRows.length }
  ];
  return comparisons
    .filter((comparison) => comparison.expected !== comparison.actual)
    .map((comparison) => `${comparison.label}: parsed ${comparison.expected}, normalized ${comparison.actual}`);
}

// Records a voucher request's timing on its "vouchers" batch and persists it,
// on every path -- success, oversized, integrity failure, request failure -- so
// the sizer and the run report see the cost of failures as well.
function attachVoucherTiming(batches: BatchResult[], timing: BatchTiming, vouchers: number): void {
  const batch = batches.find((candidate) => candidate.entityType === "vouchers");
  if (!batch) return;
  batch.timing = { ...timing, vouchers };
  if (batch.batchId) updateBatch(batch.batchId, batch);
}

async function runVoucherBundle(
  runId: number,
  input: StagedSyncInput,
  xml: string,
  options: { dateFrom: string; dateTo: string; requestShape?: "alter-id"; expectedAlterIds?: number[] } = { dateFrom: "", dateTo: "" }
): Promise<{ batches: BatchResult[]; voucherRecords: NormalizedRecord[]; salesOrderRecords: NormalizedRecord[]; purchaseOrderRecords: NormalizedRecord[] }> {
  const entityDefs: Array<{ entity: EntityName; entityType: string }> = [
    { entity: "vouchers", entityType: "vouchers" },
    { entity: "sales_orders", entityType: "sales_orders" },
    { entity: "voucher_items", entityType: "voucher_items" },
    { entity: "bill_references", entityType: "bill_references" },
    { entity: "stock_batches", entityType: "stock_batches" },
    { entity: "purchase_orders", entityType: "purchase_orders" }
  ];
  const derivedEntityTypes = ["voucher_ledger_entries", "sales_order_items", "purchase_order_items"] as const;
  const allEntityTypes = [...entityDefs.map((def) => def.entityType), ...derivedEntityTypes];
  const batchIds = new Map(
    allEntityTypes.map((entityType) => [
      entityType,
      insertBatch(runId, input, { entityType, fetchDepth: "FULL", dateFrom: options.dateFrom, dateTo: options.dateTo })
    ])
  );
  const batchIdFor = (entityType: string): number => {
    const batchId = batchIds.get(entityType);
    if (!batchId) throw new Error(`Missing sync batch id for ${entityType}.`);
    return batchId;
  };

  let rawXml = "";
  const timing: BatchTiming = { vouchers: 0, responseBytes: 0, tallyMs: 0, parseMs: 0, extractMs: 0, writeMs: 0, debugMs: 0, waitedForTallyMs: 0 };
  const requestStarted = Date.now();
  const waitedBefore = waitedForOrdersMs();
  const noteTallyTime = (): void => {
    timing.waitedForTallyMs = waitedForOrdersMs() - waitedBefore;
    timing.tallyMs = Date.now() - requestStarted - timing.waitedForTallyMs;
  };
  try {
    rawXml = await postStagedTallyXml(input, xml);
    noteTallyTime();
    timing.responseBytes = Buffer.byteLength(rawXml, "utf8");
    const guard = responseGuard(rawXml);
    if (guard.action === "split" || guard.action === "unsafe_stop") {
      const debugDir = await saveBundleDebugBase(input, "voucher_bundle", xml, rawXml, null, {
        guard,
        source: "single voucher bundle response; shared by vouchers, sales_orders, and voucher_items"
      });
      const batches: BatchResult[] = [];
      for (let index = 0; index < entityDefs.length; index += 1) {
        throwIfStopped("between master entities");
        const def = entityDefs[index];
        await saveBundleEntityDebug(debugDir, def.entityType, [], { guard, source: "single voucher bundle response" });
        const batch: BatchResult = {
          batchId: batchIdFor(def.entityType),
          entityType: def.entityType,
          fetchDepth: "FULL",
          dateFrom: options.dateFrom,
          dateTo: options.dateTo,
          responseSizeMb: guard.sizeMb,
          rawCount: 0,
          parsedCount: 0,
          normalizedCount: 0,
          savedCount: 0,
          failedCount: guard.action === "unsafe_stop" ? 1 : 0,
          splitCount: 1,
          retryCount: 0,
          status: guard.action === "unsafe_stop" ? "failed" : "heavy",
          error: guard.message,
          debugDir
        };
        updateBatch(batchIdFor(def.entityType), batch);
        batches.push(batch);
      }
      for (const entityType of derivedEntityTypes) {
        const batch: BatchResult = {
          batchId: batchIdFor(entityType),
          entityType,
          fetchDepth: "FULL",
          dateFrom: options.dateFrom,
          dateTo: options.dateTo,
          responseSizeMb: guard.sizeMb,
          rawCount: 0,
          parsedCount: 0,
          normalizedCount: 0,
          savedCount: 0,
          failedCount: guard.action === "unsafe_stop" ? 1 : 0,
          splitCount: 1,
          retryCount: 0,
          status: guard.action === "unsafe_stop" ? "failed" : "heavy",
          error: guard.message,
          debugDir
        };
        updateBatch(batchIdFor(entityType), batch);
        batches.push(batch);
      }
      attachVoucherTiming(batches, timing, 0);
      return { batches, voucherRecords: [], salesOrderRecords: [], purchaseOrderRecords: [] };
    }

    const parseStarted = Date.now();
    const parsed = await parseXml(rawXml);
    timing.parseMs = Date.now() - parseStarted;
    const extractStarted = Date.now();
    const company = upsertCompany(getDb(), input.companyName, true);
    const batches: BatchResult[] = [];
    const recordSets: Partial<Record<EntityName, NormalizedRecord[]>> = {};

    const extractedSets = entityDefs.map((def) => ({ def, extracted: entityExtractors[def.entity](parsed, input) }));
    const allVoucherRecords = extractedSets.find((item) => item.def.entity === "vouchers")?.extracted.records || [];
    const orderKindCache = new Map<string, "sales" | "purchase" | "">();
    const orderKind = (record: NormalizedRecord) => {
      const type = textValue(record.voucher_type);
      if (!orderKindCache.has(type)) orderKindCache.set(type, orderKindForVoucherType(input.companyName, type));
      return orderKindCache.get(type) || "";
    };
    for (const item of extractedSets) {
      if (item.def.entity === "sales_orders") item.extracted.records = allVoucherRecords.filter((record) => orderKind(record) === "sales");
      if (item.def.entity === "purchase_orders") item.extracted.records = allVoucherRecords.filter((record) => orderKind(record) === "purchase");
      item.extracted.normalizedCount = item.extracted.records.length;
      recordSets[item.def.entity] = item.extracted.records;
    }
    const expectedAlterIds = new Set((options.expectedAlterIds || []).filter((id) => Number.isFinite(id) && id > 0));
    const returnedAlterIds = new Set(
      (recordSets.vouchers || [])
        .map((record) => Number(record.alter_id || 0))
        .filter((id) => Number.isFinite(id) && id > 0)
    );
    const missingAlterIds = [...expectedAlterIds].filter((id) => !returnedAlterIds.has(id));
    const voucherIntegrityError = missingAlterIds.length
      ? `Tally listed ${expectedAlterIds.size} changed voucher ALTERIDs for this batch, but the detail response omitted ${missingAlterIds.length}: ${missingAlterIds.slice(0, 25).join(", ")}${missingAlterIds.length > 25 ? "..." : ""}. The checkpoint will not advance.`
      : "";
    const voucherLedgerRows = extractVoucherLedgerEntryRows(input.companyName, recordSets.vouchers || []);
    const salesOrderItemRows = extractSalesOrderItemRows(input.companyName, recordSets.sales_orders || []);
    const purchaseOrderItemRows = extractPurchaseOrderItemRows(input.companyName, recordSets.purchase_orders || []);
    const extractionFailure = extractedSets.find(({ extracted }) => extracted.failedCount > 0);
    const voucherExtraction = extractedSets.find(({ def }) => def.entity === "vouchers")?.extracted;
    const voucherRawCount = rawEntityCount(rawXml, "vouchers");
    const voucherParsedCount = (voucherExtraction?.normalPathCount || 0) + (voucherExtraction?.fallbackPathCount || 0);
    const parentCountError = rawParsedCountAligned("vouchers", voucherRawCount, voucherParsedCount)
      ? ""
      : `voucher parents: raw XML ${voucherRawCount}, parsed ${voucherParsedCount}`;
    const childCountErrors = voucherBundleChildCountErrors(
      recordSets,
      voucherLedgerRows,
      salesOrderItemRows,
      purchaseOrderItemRows
    );
    const extractionError = extractionFailure
      ? `${extractionFailure.def.entityType} mapper reported ${extractionFailure.extracted.failedCount} failed record(s)`
      : "";
    const bundleIntegrityErrors = [voucherIntegrityError, parentCountError, extractionError, ...childCountErrors].filter(Boolean);
    const bundleIntegrityError = bundleIntegrityErrors.length
      ? `Voucher bundle integrity check failed; no rows were saved and the checkpoint will not advance. ${bundleIntegrityErrors.join("; ")}`
      : "";
    // Successful voucher bundles can be tens of MB. Keep the request, counts and
    // response fingerprint for every batch; retain full payloads whenever a
    // parent/child integrity check fails or the response itself is suspicious.
    timing.extractMs = Date.now() - extractStarted;
    const debugBaseStarted = Date.now();
    const bundleDebugDir = await saveBundleDebugBase(input, "voucher_bundle", xml, rawXml, parsed, {
      guard,
      missingAlterIds,
      childCountErrors,
      parentCountError,
      extractionError,
      source: "single voucher bundle response; one Tally POST feeds vouchers, sales_orders, voucher_items, voucher_ledger_entries, and sales_order_items"
    }, { capturePayload: Boolean(bundleIntegrityErrors.length || guard.action === "warn_split") });
    timing.debugMs += Date.now() - debugBaseStarted;
    if (bundleIntegrityErrors.length) {
      const incompleteBatches: BatchResult[] = [];
      for (const { def, extracted } of extractedSets) {
        await saveBundleEntityDebug(bundleDebugDir, def.entityType, extracted.records, {
          guard,
          extracted,
          missingAlterIds,
          childCountErrors,
          parentCountError,
          extractionError,
          source: "Voucher bundle integrity validation failed; no rows from this response were saved"
        }, { capturePayload: true });
        const batch: BatchResult = {
          batchId: batchIdFor(def.entityType),
          entityType: def.entityType,
          fetchDepth: "FULL",
          dateFrom: options.dateFrom,
          dateTo: options.dateTo,
          responseSizeMb: guard.sizeMb,
          rawCount: rawEntityCount(rawXml, def.entity),
          parsedCount: extracted.normalPathCount + extracted.fallbackPathCount,
          normalizedCount: extracted.records.length,
          savedCount: 0,
          failedCount: def.entity === "vouchers"
            ? Math.max(1, missingAlterIds.length, extracted.failedCount)
            : Math.max(1, extracted.failedCount),
          splitCount: 1,
          retryCount: 0,
          status: "partial",
          error: bundleIntegrityError,
          debugDir: bundleDebugDir
        };
        updateBatch(batchIdFor(def.entityType), batch);
        incompleteBatches.push(batch);
      }
      for (const result of [
        { entityType: "voucher_ledger_entries", count: voucherLedgerRows.length },
        { entityType: "sales_order_items", count: salesOrderItemRows.length },
        { entityType: "purchase_order_items", count: purchaseOrderItemRows.length }
      ]) {
        const batch: BatchResult = {
          batchId: batchIdFor(result.entityType),
          entityType: result.entityType,
          fetchDepth: "FULL",
          dateFrom: options.dateFrom,
          dateTo: options.dateTo,
          responseSizeMb: guard.sizeMb,
          rawCount: result.count,
          parsedCount: result.count,
          normalizedCount: result.count,
          savedCount: 0,
          failedCount: 1,
          splitCount: 1,
          retryCount: 0,
          status: "partial",
          error: bundleIntegrityError,
          debugDir: bundleDebugDir
        };
        updateBatch(batchIdFor(result.entityType), batch);
        incompleteBatches.push(batch);
      }
      attachVoucherTiming(incompleteBatches, timing, 0);
      return { batches: incompleteBatches, voucherRecords: [], salesOrderRecords: [], purchaseOrderRecords: [] };
    }

    const saveStatsByEntity = new Map<string, { savedCount: number; failedCount: number; errors: string[] }>();
    let voucherLedgerSaveStats = { savedCount: 0, failedCount: 0, errors: [] as string[] };
    let salesOrderItemSaveStats = { savedCount: 0, failedCount: 0, errors: [] as string[] };
    let purchaseOrderItemSaveStats = { savedCount: 0, failedCount: 0, errors: [] as string[] };

    // A voucher is not complete without its inventory, ledger, bill and order rows.
    // Keep every write in one SQLite transaction so a single row failure rolls back
    // the entire Tally response and leaves its ALTERIDs eligible for retry.
    const writeStarted = Date.now();
    getDb().transaction(() => {
      purgeChangedVoucherChildren(
        input.companyName,
        recordSets.vouchers || [],
        recordSets.sales_orders || [],
        recordSets.purchase_orders || []
      );
      for (const { def, extracted } of extractedSets) {
        const saveStats = saveEntityRecords(getDb(), def.entity, company.id, input.companyName, extracted.records, {
          fromDate: input.fromDate,
          toDate: input.toDate,
          batchSize: input.batchSize || DEFAULT_ALTER_ID_RANGE,
          replace: false,
          strict: true
        });
        saveStatsByEntity.set(def.entityType, saveStats);
      }
      voucherLedgerSaveStats = saveVoucherLedgerEntries(input.companyName, voucherLedgerRows, true);
      salesOrderItemSaveStats = saveSalesOrderItems(input.companyName, company.id, salesOrderItemRows, true);
      purchaseOrderItemSaveStats = savePurchaseOrderItems(input.companyName, company.id, purchaseOrderItemRows, true);
    })();
    timing.writeMs = Date.now() - writeStarted;
    const entityDebugStarted = Date.now();

    for (const { def, extracted } of extractedSets) {
      const saveStats = saveStatsByEntity.get(def.entityType) || { savedCount: 0, failedCount: 1, errors: ["Missing save statistics."] };
      await saveBundleEntityDebug(bundleDebugDir, def.entityType, extracted.records, {
        guard,
        extracted,
        saveStats,
        source: "single voucher bundle response; all parent and child rows committed atomically"
      }, { capturePayload: false });
      const isIncompleteVoucherSet = def.entity === "vouchers" && missingAlterIds.length > 0;
      const batch: BatchResult = {
        batchId: batchIdFor(def.entityType),
        entityType: def.entityType,
        fetchDepth: "FULL",
        dateFrom: options.dateFrom,
        dateTo: options.dateTo,
        responseSizeMb: guard.sizeMb,
        rawCount: rawEntityCount(rawXml, def.entity),
        parsedCount: extracted.normalPathCount + extracted.fallbackPathCount,
        normalizedCount: extracted.records.length,
        savedCount: saveStats.savedCount,
        failedCount: isIncompleteVoucherSet ? missingAlterIds.length : 0,
        splitCount: guard.action === "warn_split" ? 1 : 0,
        retryCount: 0,
        status: isIncompleteVoucherSet ? "partial" : "success",
        error: [guard.action === "warn_split" ? guard.message : "", isIncompleteVoucherSet ? voucherIntegrityError : ""].filter(Boolean).join("; "),
        debugDir: bundleDebugDir
      };
      updateBatch(batchIdFor(def.entityType), batch);
      batches.push(batch);
    }

    const derivedResults = [
      { entityType: "voucher_ledger_entries", rows: voucherLedgerRows, stats: voucherLedgerSaveStats, source: "derived from ALLLEDGERENTRIES/LEDGERENTRIES" },
      { entityType: "sales_order_items", rows: salesOrderItemRows, stats: salesOrderItemSaveStats, source: "derived from Sales Order inventory entries" },
      { entityType: "purchase_order_items", rows: purchaseOrderItemRows, stats: purchaseOrderItemSaveStats, source: "derived from Purchase Order inventory entries" }
    ];
    for (const result of derivedResults) {
      await saveBundleEntityDebug(bundleDebugDir, result.entityType, result.rows, {
        guard,
        saveStats: result.stats,
        source: `single voucher bundle response; ${result.source}`
      }, { capturePayload: false });
      const batch: BatchResult = {
        batchId: batchIdFor(result.entityType),
        entityType: result.entityType,
        fetchDepth: "FULL",
        dateFrom: options.dateFrom,
        dateTo: options.dateTo,
        responseSizeMb: guard.sizeMb,
        rawCount: result.rows.length,
        parsedCount: result.rows.length,
        normalizedCount: result.rows.length,
        savedCount: result.stats.savedCount,
        failedCount: 0,
        splitCount: guard.action === "warn_split" ? 1 : 0,
        retryCount: 0,
        status: "success",
        error: "",
        debugDir: bundleDebugDir
      };
      updateBatch(batchIdFor(result.entityType), batch);
      batches.push(batch);
    }

    timing.debugMs += Date.now() - entityDebugStarted;
    attachVoucherTiming(batches, timing, (recordSets.vouchers || []).length);

    return {
      batches,
      voucherRecords: recordSets.vouchers || [],
      salesOrderRecords: recordSets.sales_orders || [],
      purchaseOrderRecords: recordSets.purchase_orders || []
    };
  } catch (error) {
    const message = errorText(error);
    if (!timing.tallyMs) noteTallyTime();
    if (rawXml && !timing.responseBytes) timing.responseBytes = Buffer.byteLength(rawXml, "utf8");
    const debugDir = rawXml
      ? await saveBundleDebugBase(input, "voucher_bundle", xml, rawXml, null, {
          error: message,
          source: "voucher bundle request, XML parsing, integrity, or atomic SQLite failure"
        }, { capturePayload: true })
      : undefined;
    const batches = allEntityTypes.map((entityType) => {
      const batch: BatchResult = {
        batchId: batchIdFor(entityType),
        entityType,
        fetchDepth: "FULL",
        dateFrom: options.dateFrom,
        dateTo: options.dateTo,
        responseSizeMb: rawXml ? Buffer.byteLength(rawXml, "utf8") / 1024 / 1024 : 0,
        rawCount: rawXml ? rawTagCount(rawXml, entityType === "voucher_ledger_entries" ? "ALLLEDGERENTRIES.LIST" : entityType === "sales_order_items" || entityType === "purchase_order_items" ? "ALLINVENTORYENTRIES.LIST" : "VOUCHER") : 0,
        parsedCount: 0,
        normalizedCount: 0,
        savedCount: 0,
        failedCount: 1,
        splitCount: 0,
        retryCount: 1,
        status: "failed",
        error: message,
        debugDir
      };
      updateBatch(batchIdFor(entityType), batch);
      return batch;
    });
    attachVoucherTiming(batches, timing, 0);
    return { batches, voucherRecords: [], salesOrderRecords: [], purchaseOrderRecords: [] };
  }
}

// Pauses between requests give Tally room to breathe. The integration tests
// against a fake Tally scale them down; nothing else sets the scale.
function pace(ms: number): Promise<void> {
  const scale = Number(process.env.AVATAR_SYNC_PACING_SCALE);
  return sleep(Number.isFinite(scale) && scale >= 0 ? ms * scale : ms);
}

// Nothing more is sent to Tally until it answers the cheapest request there
// is. Returns how long that took.
async function waitForTallyBeforeNextRequest(input: StagedSyncInput, why: string): Promise<number> {
  const started = Date.now();
  reportTallyWait?.(true, why);
  const free = await waitUntilTallyIsFree(input.ip, input.port);
  if (free) reportTallyWait?.(false, why);
  if (!free) {
    throw new Error(
      `Tally did not answer even "List of Companies" ${why}. It is most likely still working on the request that was given up on -- ` +
      "Tally handles one request at a time -- so nothing further was sent to it. Everything already saved is kept."
    );
  }
  return Date.now() - started;
}

type VoucherBundleResult = {
  batches: BatchResult[];
  voucherRecords: NormalizedRecord[];
  salesOrderRecords: NormalizedRecord[];
  purchaseOrderRecords: NormalizedRecord[];
  // Set when Tally listed a voucher ALTERID and then, by the time its detail
  // was asked for, no longer had it: someone edited the voucher (it now has a
  // new ALTERID) or deleted it while the sync ran. freshAlterIds is that
  // month's list, read again at the moment the gap was noticed.
  changedDuringSync?: VoucherDrift;
};

type VoucherDrift = { vanishedAlterIds: number[]; freshAlterIds: number[] };

// A month's list is read again at most this many times per run. Staff editing
// in Tally during a long sync is normal; a month that keeps losing vouchers
// faster than it can be re-read is not, and is left for review.
const MAX_VOUCHER_DRIFT_RECHECKS_PER_MONTH = 8;

// A TIMEOUT IS NOT A LOST REQUEST.
async function runVoucherBundleWithRetry(
  runId: number,
  input: StagedSyncInput,
  xml: string,
  options: { dateFrom: string; dateTo: string; requestShape?: "alter-id"; expectedAlterIds?: number[] }
): Promise<VoucherBundleResult> {
  const first = await runVoucherBundle(runId, input, xml, options);
  if (!first.batches.some(isTransientTallyFailure)) return first;
  const waited = await waitForTallyBeforeNextRequest(input, "after a voucher request failed");
  const withWait = (result: VoucherBundleResult, extraMs: number): VoucherBundleResult => ({
    ...result,
    batches: result.batches.map((batch) => batch.timing ? { ...batch, timing: { ...batch.timing, waitedForTallyMs: batch.timing.waitedForTallyMs + extraMs } } : batch)
  });
  if ((options.expectedAlterIds || []).length > 1) return withWait(first, waited);

  const second = await runVoucherBundle(runId, input, xml, options);
  second.batches = second.batches.map((batch) => ({ ...batch, retryCount: batch.retryCount + 1 }));
  if (!second.batches.some(isTransientTallyFailure)) return withWait(second, waited);
  await waitForTallyBeforeNextRequest(input, "after a single voucher failed twice");
  const failed = second.batches.find(isTransientTallyFailure);
  throw new Error(`Voucher ALTERID ${(options.expectedAlterIds || [])[0] ?? "?"} could not be read: Tally dropped it twice, alone and with nothing else queued. ${failed?.error || ""}`);
}

function shouldSplitVoucherBatch(batch: BatchResult): boolean {
  return (
    isTransientTallyFailure(batch) ||
    ((batch.status === "failed" || batch.status === "heavy") && /response above|unsafe|too large/i.test(batch.error || "")) ||
    (batch.status === "partial" && /detail response omitted/i.test(batch.error || ""))
  );
}

function voucherBatchObservation(result: VoucherBundleResult, requested: number): VoucherBatchObservation {
  const vouchers = result.batches.find((batch) => batch.entityType === "vouchers") || result.batches[0];
  const responseBytes = Math.round((vouchers?.responseSizeMb || 0) * 1024 * 1024);
  const tallyMs = vouchers?.timing?.tallyMs || 0;
  const outcome: VoucherBatchObservation["outcome"] = result.batches.some(isTransientTallyFailure)
    ? "timed_out"
    : result.batches.some(shouldSplitVoucherBatch)
      ? "too_large"
      : batchesSucceeded(result.batches) ? "ok" : "failed";
  return { requested, returned: result.voucherRecords.length, responseBytes, tallyMs, outcome };
}

async function runVoucherAlterRangeAdaptive(
  runId: number,
  input: StagedSyncInput,
  dateFrom: string,
  dateTo: string,
  expectedAlterIds: number[],
  depth = 0,
  sizer?: VoucherBatchSizer,
  driftRechecks: Map<string, number> = new Map(),
  strain?: TallyStrain
): Promise<VoucherBundleResult> {
  const ids = [...new Set(expectedAlterIds)].filter((id) => Number.isFinite(id) && id > 0).sort((a, b) => a - b);
  if (!ids.length) return { batches: [], voucherRecords: [], salesOrderRecords: [], purchaseOrderRecords: [] };
  const start = ids[0];
  const end = ids[ids.length - 1];
  const result = await runVoucherBundleWithRetry(
    runId,
    input,
    buildAllVouchersWithinAlterIdsXml(input.companyName, start, end, dateFrom, dateTo),
    { dateFrom, dateTo, requestShape: "alter-id", expectedAlterIds: ids }
  );
  const seen = voucherBatchObservation(result, ids.length);
  sizer?.observe(seen);
  strain?.observe(seen.tallyMs, seen.outcome === "ok" && batchesSucceeded(result.batches));
  if (ids.length === 1 && onlyThisAlterIdWasOmitted(result, ids[0])) {
    const changed = await recheckOmittedVoucher(runId, input, dateFrom, dateTo, ids[0], result, driftRechecks);
    if (changed) return changed;
  }
  if (!result.batches.some(shouldSplitVoucherBatch) || ids.length <= 1 || depth >= 16) return result;
  // Tally is struggling: no smaller tries now, the next pass asks again.
  if (strain?.reason()) return result;

  const splitAt = Math.ceil(ids.length / 2);
  const leftIds = ids.slice(0, splitAt);
  const rightIds = ids.slice(splitAt);
  await pace(5000);
  const left = await runVoucherAlterRangeAdaptive(runId, input, dateFrom, dateTo, leftIds, depth + 1, sizer, driftRechecks, strain);
  if (strain?.reason()) return { ...result, batches: [...result.batches, ...left.batches] };
  await pace(3000);
  const right = await runVoucherAlterRangeAdaptive(runId, input, dateFrom, dateTo, rightIds, depth + 1, sizer, driftRechecks, strain);
  const children = [...left.batches, ...right.batches];
  const recoveredSuccessfully = batchesSucceeded(children);
  const recoveredParents = result.batches.map((batch) => {
    const recovered: BatchResult = recoveredSuccessfully
      ? {
          ...batch,
          failedCount: 0,
          splitCount: Math.max(1, batch.splitCount),
          status: "success",
          error: `ALTERID ${start}-${end} probe was recovered by splitting into smaller complete ranges.`
        }
      : {
          ...batch,
          splitCount: Math.max(1, batch.splitCount),
          error: `${batch.error || `ALTERID ${start}-${end} was incomplete.`} Smaller child ranges also require review.`
        };
    if (batch.batchId) updateBatch(batch.batchId, recovered);
    return recovered;
  });
  return {
    batches: [...recoveredParents, ...children],
    voucherRecords: [...left.voucherRecords, ...right.voucherRecords],
    salesOrderRecords: [...left.salesOrderRecords, ...right.salesOrderRecords],
    purchaseOrderRecords: [...left.purchaseOrderRecords, ...right.purchaseOrderRecords],
    changedDuringSync: mergeVoucherDrift(left.changedDuringSync, right.changedDuringSync)
  };
}

function mergeVoucherDrift(...drifts: Array<VoucherDrift | undefined>): VoucherDrift | undefined {
  const present = drifts.filter((drift): drift is VoucherDrift => Boolean(drift));
  if (!present.length) return undefined;
  return {
    vanishedAlterIds: [...new Set(present.flatMap((drift) => drift.vanishedAlterIds))].sort((a, b) => a - b),
    // A union loses nothing: an ALTERID that has vanished since has no row to protect.
    freshAlterIds: [...new Set(present.flatMap((drift) => drift.freshAlterIds))].sort((a, b) => a - b)
  };
}

// True when the one thing wrong with a single-voucher request is that Tally
// did not return that voucher -- not a size guard, a parse or a count failure.
function onlyThisAlterIdWasOmitted(result: VoucherBundleResult, alterId: number): boolean {
  if (result.voucherRecords.length || !result.batches.length) return false;
  return result.batches.every((batch) =>
    batch.status === "partial" &&
    new RegExp(`detail response omitted 1: ${alterId}\\b`).test(batch.error || "") &&
    !/voucher parents:|mapper reported|child/i.test(batch.error || "")
  );
}

// TALLY IS LIVE WHILE WE SYNC.
async function recheckOmittedVoucher(
  runId: number,
  input: StagedSyncInput,
  dateFrom: string,
  dateTo: string,
  alterId: number,
  result: VoucherBundleResult,
  driftRechecks: Map<string, number>
): Promise<VoucherBundleResult | null> {
  const month = `${dateFrom}-${dateTo}`;
  const used = driftRechecks.get(month) || 0;
  if (used >= MAX_VOUCHER_DRIFT_RECHECKS_PER_MONTH) return null;
  driftRechecks.set(month, used + 1);
  throwIfStopped("before reading a month's voucher list again");
  const fresh = await runAlterIdRequest(
    runId,
    input,
    "voucher_alter_id_recheck",
    "VOUCHER",
    buildAllVoucherAlterIdListXml(input.companyName, dateFrom, dateTo),
    { dateFrom, dateTo }
  );
  // An empty list is what Tally sends for a company that is no longer open,
  // not proof that a voucher was deleted.
  if (fresh.batch.status !== "success" || !fresh.alterIds.length || fresh.alterIds.includes(alterId)) return null;
  const note = `ALTERID ${alterId} is no longer in Tally: the voucher was edited or deleted after this sync listed it. Its current version, if any, is fetched in this run.`;
  const batches = result.batches.map((batch) => {
    const settled: BatchResult = { ...batch, status: "success", failedCount: 0, error: note };
    if (batch.batchId) updateBatch(batch.batchId, settled);
    return settled;
  });
  return {
    batches: [...batches, fresh.batch],
    voucherRecords: [],
    salesOrderRecords: [],
    purchaseOrderRecords: [],
    changedDuringSync: { vanishedAlterIds: [alterId], freshAlterIds: fresh.alterIds }
  };
}

async function runAlterIdRequest(
  runId: number,
  input: StagedSyncInput,
  entityType: string,
  objectKey: string,
  xml: string,
  options: { dateFrom?: string; dateTo?: string; voucherType?: string } = {}
): Promise<{ batch: BatchResult; alterIds: number[] }> {
  const batchId = insertBatch(runId, input, { entityType, fetchDepth: "INDEX", dateFrom: options.dateFrom, dateTo: options.dateTo, voucherType: options.voucherType });
  let rawXml = "";
  let retries = 0;
  try {
    for (;;) {
      try {
        rawXml = await postStagedTallyXml(input, xml, retries ? "index-retry" : "index");
        break;
      } catch (error) {
        if (!isTallyTimeout(error) || retries >= INDEX_RETRY_ATTEMPTS) throw error;
        retries++;
        diag("staged:alterIdRetry", `${entityType} ${options.dateFrom || ""}-${options.dateTo || ""} attempt ${retries + 1} after a timeout`);
        // Never resend into a busy Tally: wait until it answers the cheapest
        // request ("List of Companies") first, as tallyClient.ts does. If it
        // does not free up, the batch fails honestly, as before.
        if (!(await waitUntilTallyIsFree(input.ip, input.port))) throw error;
      }
    }
    const guard = responseGuard(rawXml);
    if (guard.action === "split" || guard.action === "unsafe_stop") {
      const debugDir = await saveDebug(input, entityType, xml, rawXml, null, [], { guard, alterIds: [] });
      const batch: BatchResult = {
        batchId,
        entityType,
        fetchDepth: "INDEX",
        dateFrom: options.dateFrom,
        dateTo: options.dateTo,
        voucherType: options.voucherType,
        responseSizeMb: guard.sizeMb,
        rawCount: 0,
        parsedCount: 0,
        normalizedCount: 0,
        savedCount: 0,
        failedCount: 1,
        splitCount: 1,
        retryCount: 0,
        status: guard.action === "unsafe_stop" ? "failed" : "heavy",
        error: guard.message,
        debugDir
      };
      updateBatch(batchId, batch);
      return { batch, alterIds: [] };
    }
    const parsed = await parseXml(rawXml);
    const alterIds = extractAlterIds(parsed, objectKey);
    const rawCount = rawObjectTagCount(rawXml, objectKey);
    const parserMismatch = rawCount !== alterIds.length;
    const debugDir = await saveDebug(input, entityType, xml, rawXml, parsed, alterIds.map((alter_id) => ({ alter_id, raw: { ALTERID: alter_id } })), { guard, alterIds }, { capturePayload: parserMismatch });
    const batch: BatchResult = {
      batchId,
      entityType,
      fetchDepth: "INDEX",
      dateFrom: options.dateFrom,
      dateTo: options.dateTo,
      voucherType: options.voucherType,
      responseSizeMb: guard.sizeMb,
      rawCount,
      parsedCount: alterIds.length,
      normalizedCount: alterIds.length,
      savedCount: 0,
      failedCount: parserMismatch ? rawCount : 0,
      splitCount: guard.action === "warn_split" ? 1 : 0,
      retryCount: 0,
      status: parserMismatch ? "partial" : "success",
      error: parserMismatch
        ? `Tally returned ${rawCount} ${objectKey} object(s), but ${alterIds.length} unique ALTERID values were parsed. The authoritative index was not trusted.`
        : guard.action === "warn_split" ? guard.message : "",
      debugDir
    };
    updateBatch(batchId, batch);
    return { batch, alterIds };
  } catch (error) {
    const message = errorText(error);
    const debugDir = rawXml
      ? await saveDebug(input, entityType, xml, rawXml, null, [], { error: message, source: "ALTERID index request or XML parsing failure" }, { capturePayload: true })
      : undefined;
    const batch: BatchResult = {
      batchId,
      entityType,
      fetchDepth: "INDEX",
      dateFrom: options.dateFrom,
      dateTo: options.dateTo,
      voucherType: options.voucherType,
      responseSizeMb: rawXml ? Buffer.byteLength(rawXml, "utf8") / 1024 / 1024 : 0,
      rawCount: rawXml ? rawObjectTagCount(rawXml, objectKey) : 0,
      parsedCount: 0,
      normalizedCount: 0,
      savedCount: 0,
      failedCount: 1,
      splitCount: 0,
      retryCount: 1,
      status: "failed",
      error: message,
      debugDir
    };
    updateBatch(batchId, batch);
    return { batch, alterIds: [] };
  }
}

async function runDateRequestWithSplitting(
  runId: number,
  input: StagedSyncInput,
  entity: EntityName,
  entityType: string,
  fetchDepth: FetchDepth,
  buildXml: (fromDate: string, toDate: string) => string,
  options: { dateFrom: string; dateTo: string; voucherType?: string; save?: boolean; minDays?: number }
): Promise<{ batches: BatchResult[]; records: NormalizedRecord[] }> {
  const first = await runRequest(runId, input, entity, entityType, fetchDepth, buildXml(options.dateFrom, options.dateTo), {
    dateFrom: options.dateFrom,
    dateTo: options.dateTo,
    voucherType: options.voucherType,
    save: options.save
  });
  if (first.batch.status !== "heavy" || daysBetween(options.dateFrom, options.dateTo) <= (options.minDays || 1)) {
    return { batches: [first.batch], records: first.records };
  }
  const nextSize = daysBetween(options.dateFrom, options.dateTo) > 7 ? 7 : 1;
  const batches: BatchResult[] = [first.batch];
  const records: NormalizedRecord[] = [];
  for (const range of splitRange(options.dateFrom, options.dateTo, nextSize)) {
    const retry = await runDateRequestWithSplitting(runId, input, entity, entityType, fetchDepth, buildXml, {
      ...options,
      dateFrom: range.fromDate,
      dateTo: range.toDate,
      minDays: 1
    });
    batches.push(...retry.batches.map((batch) => ({ ...batch, retryCount: batch.retryCount + 1 })));
    records.push(...retry.records);
  }
  return { batches, records };
}

function upsertIndex(table: string, companyName: string, records: NormalizedRecord[], kind: "master" | "stock_item" | "voucher" | "sales_order"): void {
  const now = nowIso();
  const deleteRenamedIdentity = getDb().prepare(`
    DELETE FROM ${table} WHERE company_name = @companyName AND name <> @name AND
      ((@guid <> '' AND guid = @guid) OR (@masterId <> '' AND master_id = @masterId))
  `);
  // A voucher that moved (new number, date or type) or an index row from
  // before identity keys existed is removed by each identity in its own
  // statement, so each uses its own index. The OR-combined statements these
  // replace were served by company alone: a read of the whole index for every
  // voucher saved. Deleting by one identity after another removes exactly the
  // union of what the OR matched.
  const voucherLike = kind === "voucher" || kind === "sales_order";
  const movedGuard = "(COALESCE(voucher_number, '') <> @voucherNumber OR COALESCE(date, '') <> @date OR COALESCE(voucher_type, '') <> @voucherType)";
  const movedBy = (column: "identity_key" | "guid" | "master_id", parameter: string) =>
    getDb().prepare(`DELETE FROM ${table} WHERE rowid IN (SELECT rowid FROM ${table} WHERE company_name = @companyName AND ${column} = @${parameter}) AND ${movedGuard}`);
  const deleteMovedByIdentityKey = voucherLike ? movedBy("identity_key", "identityKey") : null;
  const deleteMovedByGuid = voucherLike ? movedBy("guid", "guid") : null;
  const deleteMovedByMasterId = voucherLike ? movedBy("master_id", "actualMasterId") : null;
  const deleteLegacyByGuid = voucherLike ? getDb().prepare(`DELETE FROM ${table} WHERE company_name = @companyName AND COALESCE(identity_key, '') = '' AND guid = @guid`) : null;
  const deleteLegacyByMasterId = voucherLike ? getDb().prepare(`DELETE FROM ${table} WHERE company_name = @companyName AND COALESCE(identity_key, '') = '' AND master_id = @actualMasterId`) : null;
  const deleteLegacyByNaturalKey = voucherLike
    ? getDb().prepare(`DELETE FROM ${table} WHERE company_name = @companyName AND COALESCE(identity_key, '') = '' AND alter_id = @alterId AND COALESCE(voucher_number, '') = @voucherNumber AND COALESCE(date, '') = @date`)
    : null;
  const masterStmt = kind === "master"
    ? getDb().prepare(`
      INSERT INTO ${table} (company_name, name, guid, master_id, alter_id, parent, is_deleted, changed_status, last_seen_at, last_synced_at)
      VALUES (@companyName, @name, @guid, @masterId, @alterId, @parent, @isDeleted, @changedStatus, @now, @now)
      ON CONFLICT(company_name, name) DO UPDATE SET guid = excluded.guid, master_id = excluded.master_id,
        alter_id = excluded.alter_id, parent = excluded.parent, is_deleted = excluded.is_deleted,
        changed_status = CASE WHEN excluded.alter_id > ${table}.alter_id THEN 'CHANGED' ELSE 'UNCHANGED' END,
        last_seen_at = excluded.last_seen_at, last_synced_at = excluded.last_synced_at
    `)
    : null;
  const stockItemStmt = kind === "stock_item"
    ? getDb().prepare(`
      INSERT INTO ${table} (company_name, name, guid, master_id, alter_id, parent, base_units, is_deleted, changed_status, last_seen_at, last_synced_at)
      VALUES (@companyName, @name, @guid, @masterId, @alterId, @parent, @baseUnits, @isDeleted, @changedStatus, @now, @now)
      ON CONFLICT(company_name, name) DO UPDATE SET guid = excluded.guid, master_id = excluded.master_id,
        alter_id = excluded.alter_id, parent = excluded.parent, base_units = excluded.base_units, is_deleted = excluded.is_deleted,
        changed_status = CASE WHEN excluded.alter_id > ${table}.alter_id THEN 'CHANGED' ELSE 'UNCHANGED' END,
        last_seen_at = excluded.last_seen_at, last_synced_at = excluded.last_synced_at
    `)
    : null;
  const voucherStmt = kind === "voucher"
    ? getDb().prepare(`
      INSERT INTO ${table} (company_name, identity_key, name, guid, master_id, alter_id, date, voucher_number, voucher_type, party_ledger_name, amount, is_deleted, changed_status, last_seen_at, last_synced_at)
      VALUES (@companyName, @identityKey, @name, @guid, @masterId, @alterId, @date, @voucherNumber, @voucherType, @partyLedgerName, @amount, @isDeleted, @changedStatus, @now, @now)
      ON CONFLICT(company_name, identity_key) DO UPDATE SET name = excluded.name, guid = excluded.guid, master_id = excluded.master_id,
        alter_id = excluded.alter_id, party_ledger_name = excluded.party_ledger_name, amount = excluded.amount,
        date = excluded.date, voucher_number = excluded.voucher_number, voucher_type = excluded.voucher_type,
        is_deleted = excluded.is_deleted,
        changed_status = CASE WHEN excluded.alter_id > ${table}.alter_id THEN 'CHANGED' ELSE 'UNCHANGED' END,
        last_seen_at = excluded.last_seen_at, last_synced_at = excluded.last_synced_at
    `)
    : null;
  const salesOrderStmt = kind === "sales_order"
    ? getDb().prepare(`
      INSERT INTO ${table} (company_name, identity_key, name, guid, master_id, alter_id, date, voucher_number, voucher_type, party_ledger_name, is_deleted, changed_status, last_seen_at, last_synced_at)
      VALUES (@companyName, @identityKey, @name, @guid, @masterId, @alterId, @date, @voucherNumber, @voucherType, @partyLedgerName, @isDeleted, @changedStatus, @now, @now)
      ON CONFLICT(company_name, identity_key) DO UPDATE SET name = excluded.name, guid = excluded.guid, master_id = excluded.master_id,
        alter_id = excluded.alter_id, voucher_type = excluded.voucher_type, party_ledger_name = excluded.party_ledger_name,
        date = excluded.date, voucher_number = excluded.voucher_number,
        is_deleted = excluded.is_deleted,
        changed_status = CASE WHEN excluded.alter_id > ${table}.alter_id THEN 'CHANGED' ELSE 'UNCHANGED' END,
        last_seen_at = excluded.last_seen_at, last_synced_at = excluded.last_synced_at
    `)
    : null;
  const tx = getDb().transaction((rows: NormalizedRecord[]) => {
    for (const record of rows) {
      const alterId = Number(record.alter_id || 0);
      const actualMasterId = String(record.master_id || "");
      const guid = String(record.guid || "");
      const identityKey = kind === "voucher" || kind === "sales_order"
        ? guid || actualMasterId || String(record.voucher_key || record.voucher_retain_key || "") || `${record.voucher_type || ""}:${record.voucher_number || ""}:${record.date || ""}:${alterId}`
        : "";
      const params = {
        companyName,
        name: String(record.name || record.voucher_number || ""),
        guid,
        actualMasterId,
        masterId: actualMasterId || (identityKey ? `IDX:${identityKey}` : ""),
        identityKey,
        alterId,
        parent: String(record.parent_group || ""),
        baseUnits: String(record.base_unit || record.base_units || ""),
        date: String(record.date || ""),
        voucherNumber: String(record.voucher_number || ""),
        voucherType: String(record.voucher_type || ""),
        partyLedgerName: String(record.party_name || ""),
        amount: String(record.amount || ""),
        isDeleted: /^(yes|true|1)$/i.test(String(record.is_deleted || "").trim()) ? 1 : 0,
        changedStatus: "NEW",
        now
      };
      if (kind === "master" || kind === "stock_item") deleteRenamedIdentity.run(params);
      if (voucherLike) {
        if (params.guid) deleteLegacyByGuid?.run(params);
        if (params.actualMasterId) deleteLegacyByMasterId?.run(params);
        if (!params.guid && !params.actualMasterId) deleteLegacyByNaturalKey?.run(params);
        if (params.identityKey) deleteMovedByIdentityKey?.run(params);
        if (params.guid) deleteMovedByGuid?.run(params);
        if (params.actualMasterId) deleteMovedByMasterId?.run(params);
      }
      if (masterStmt) masterStmt.run(params);
      else if (stockItemStmt) stockItemStmt.run(params);
      else if (voucherStmt) voucherStmt.run(params);
      else if (salesOrderStmt) salesOrderStmt.run(params);
    }
  });
  tx(records);
}

function reconcileMasterDeletionSnapshot(
  companyName: string,
  indexTable: "tally_ledger_index" | "tally_stock_item_index",
  mirrorTable: "ledgers" | "stock_items",
  nameColumn: "ledger_name" | "item_name",
  records: NormalizedRecord[]
): void {
  if (!records.length) return;
  const now = nowIso();
  markMastersMissingFromIndex(getDb(), companyName, indexTable, mirrorTable, nameColumn, now);
  // An old copy of a master Tally deleted and made again under the same name
  // (see retireSupersededMasters).
  retireSupersededMasters(getDb(), companyName, indexTable, mirrorTable, nameColumn, now);
}

function reconcileCompleteMasterSnapshot(
  companyName: string,
  table: "ledger_groups" | "stock_groups" | "stock_categories" | "units" | "godowns" | "voucher_types" | "tally_ledger_index" | "tally_stock_item_index" | "tally_ledger_group_index" | "tally_stock_group_index",
  nameColumn: "group_name" | "category_name" | "unit_name" | "godown_name" | "voucher_type_name" | "name",
  records: NormalizedRecord[]
): number {
  if (!records.length) return 0;
  const currentNames = new Set(
    records
      .map((record) => normalizeName(String(record.name || "")))
      .filter(Boolean)
  );
  const rows = getDb()
    .prepare(`SELECT id, ${nameColumn} AS name FROM ${table} WHERE company_name = ? ORDER BY last_synced_at DESC, id DESC`)
    .all(companyName) as Array<{ id: number; name?: string }>;
  const remove = getDb().prepare(`DELETE FROM ${table} WHERE id = ?`);
  const retainedNames = new Set<string>();
  let deleted = 0;
  getDb().transaction(() => {
    for (const row of rows) {
      const name = normalizeName(row.name || "");
      if (!currentNames.has(name) || retainedNames.has(name)) {
        deleted += remove.run(row.id).changes;
      } else {
        retainedNames.add(name);
      }
    }
  })();
  return deleted;
}

function normalizedKey(value: unknown): string {
  return textValue(value).toLowerCase().replace(/\s+/g, " ").trim();
}

function voucherExternalKey(companyName: string, record: NormalizedRecord): string {
  return voucherRecordExternalKey(companyName, record);
}

function salesOrderExternalKey(companyName: string, record: NormalizedRecord): string {
  const stableIdentity = textValue(record.guid) || textValue(record.master_id) || textValue(record.voucher_key) || textValue(record.voucher_retain_key);
  if (stableIdentity) return `${companyName}:SALESORDER:ID:${stableIdentity}`;
  return [
    companyName,
    "SALESORDER",
    textValue(record.voucher_number),
    textValue(record.date),
    textValue(record.guid) || textValue(record.master_id) || textValue(record.alter_id)
  ].join(":");
}

function purchaseOrderExternalKey(companyName: string, record: NormalizedRecord): string {
  const stableIdentity = textValue(record.guid) || textValue(record.master_id) || textValue(record.voucher_key) || textValue(record.voucher_retain_key);
  if (stableIdentity) return `${companyName}:PURCHASEORDER:ID:${stableIdentity}`;
  return [
    companyName,
    "PURCHASEORDER",
    textValue(record.voucher_number),
    textValue(record.date),
    textValue(record.guid) || textValue(record.master_id) || textValue(record.alter_id)
  ].join(":");
}

function orderKindForVoucherType(companyName: string, voucherType: string): "sales" | "purchase" | "" {
  const rows = getDb().prepare(`
    SELECT voucher_type_name, parent_group FROM voucher_types WHERE company_name = ?
  `).all(companyName) as Array<{ voucher_type_name?: string; parent_group?: string }>;
  const byName = new Map(rows.map((row) => [normalizedKey(row.voucher_type_name), normalizedKey(row.parent_group)]));
  let current = normalizedKey(voucherType);
  const seen = new Set<string>();
  while (current && !seen.has(current)) {
    seen.add(current);
    if (current.includes("sales order")) return "sales";
    if (current.includes("purchase order")) return "purchase";
    current = byName.get(current) || "";
  }
  return "";
}

function firstObjectList(raw: Record<string, unknown>, keys: string[]): Record<string, unknown>[] {
  for (const key of keys) {
    const rows = asArray(raw[key]).filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"));
    if (rows.length) return rows;
  }
  return [];
}

function voucherInventoryLines(raw: Record<string, unknown>): Record<string, unknown>[] {
  return firstObjectList(raw, ["ALLINVENTORYENTRIES.LIST", "INVENTORYENTRIES.LIST"]);
}

function voucherLedgerLines(raw: Record<string, unknown>): Record<string, unknown>[] {
  return firstObjectList(raw, ["ALLLEDGERENTRIES.LIST", "LEDGERENTRIES.LIST", "ALLLEDGERENTRIES"]);
}

function extractVoucherLedgerEntryRows(companyName: string, vouchers: NormalizedRecord[]): NormalizedRecord[] {
  const rows: NormalizedRecord[] = [];
  for (const voucher of vouchers.filter((record) => !/^(yes|true|1)$/i.test(textValue(record.is_deleted)))) {
    const externalKey = voucherExternalKey(companyName, voucher);
    voucherLedgerLines(voucher.raw).forEach((line, index) => {
      const ledgerName = textValue(line.LEDGERNAME ?? line.NAME ?? line["@_NAME"]);
      rows.push({
        voucher_external_key: externalKey,
        voucher_number: textValue(voucher.voucher_number),
        ledger_name: ledgerName,
        amount: textValue(line.AMOUNT),
        is_deemed_positive: textValue(line.ISDEEMEDPOSITIVE),
        line_index: index,
        external_key_seed: `${externalKey}:LEDGER:${index}:${normalizedKey(ledgerName)}`,
        raw: line
      });
    });
  }
  return rows;
}

function extractSalesOrderItemRows(companyName: string, salesOrders: NormalizedRecord[]): NormalizedRecord[] {
  const rows: NormalizedRecord[] = [];
  for (const order of salesOrders.filter((record) => !/^(yes|true|1)$/i.test(textValue(record.is_deleted)))) {
    const externalKey = salesOrderExternalKey(companyName, order);
    voucherInventoryLines(order.raw).forEach((line, index) => {
      const itemName = textValue(line.STOCKITEMNAME ?? line.LEDGERNAME ?? line.NAME ?? line["@_NAME"]);
      rows.push({
        sales_order_external_key: externalKey,
        order_number: textValue(order.voucher_number),
        item_name: itemName,
        quantity: textValue(line.ACTUALQTY ?? line.BILLEDQTY ?? line.QTY),
        unit: textValue(line.UNIT) || textValue(line.ACTUALQTY ?? line.BILLEDQTY ?? line.QTY).replace(/^[-+]?\s*[\d,.]+\s*/, "").trim(),
        rate: textValue(line.RATE),
        amount: textValue(line.AMOUNT),
        line_index: index,
        external_key_seed: `${externalKey}:ITEM:${index}:${normalizedKey(itemName)}`,
        raw: line
      });
    });
  }
  return rows;
}

function extractPurchaseOrderItemRows(companyName: string, purchaseOrders: NormalizedRecord[]): NormalizedRecord[] {
  const rows: NormalizedRecord[] = [];
  for (const order of purchaseOrders.filter((record) => !/^(yes|true|1)$/i.test(textValue(record.is_deleted)))) {
    const externalKey = purchaseOrderExternalKey(companyName, order);
    voucherInventoryLines(order.raw).forEach((line, index) => {
      const itemName = textValue(line.STOCKITEMNAME ?? line.LEDGERNAME ?? line.NAME ?? line["@_NAME"]);
      rows.push({
        purchase_order_external_key: externalKey,
        order_number: textValue(order.voucher_number),
        item_name: itemName,
        quantity: textValue(line.ACTUALQTY ?? line.BILLEDQTY ?? line.QTY),
        unit: textValue(line.UNIT) || textValue(line.ACTUALQTY ?? line.BILLEDQTY ?? line.QTY).replace(/^[-+]?\s*[\d,.]+\s*/, "").trim(),
        rate: textValue(line.RATE),
        amount: textValue(line.AMOUNT),
        line_index: index,
        external_key_seed: `${externalKey}:ITEM:${index}:${normalizedKey(itemName)}`,
        raw: line
      });
    });
  }
  return rows;
}

function saveVoucherLedgerEntries(
  companyName: string,
  records: NormalizedRecord[],
  strict = false
): { savedCount: number; failedCount: number; errors: string[] } {
  const now = nowIso();
  const stats = { savedCount: 0, failedCount: 0, errors: [] as string[] };
  const db = getDb();
  const voucherLookup = db.prepare("SELECT id FROM vouchers WHERE external_key = ?");
  const stmt = db.prepare(`
    INSERT INTO voucher_ledger_entries (voucher_id, company_name, voucher_external_key, voucher_number, ledger_name, amount, is_deemed_positive, raw_json, external_key, last_synced_at, created_at, updated_at)
    VALUES (@voucherId, @companyName, @voucherExternalKey, @voucherNumber, @ledgerName, @amount, @isDeemedPositive, @rawJson, @externalKey, @now, @now, @now)
    ON CONFLICT(external_key) DO UPDATE SET voucher_id = excluded.voucher_id, voucher_external_key = excluded.voucher_external_key,
      voucher_number = excluded.voucher_number, ledger_name = excluded.ledger_name, amount = excluded.amount,
      is_deemed_positive = excluded.is_deemed_positive, raw_json = excluded.raw_json,
      last_synced_at = excluded.last_synced_at, updated_at = excluded.updated_at
  `);
  const tx = db.transaction((rows: NormalizedRecord[]) => {
    for (const record of rows) {
      try {
        const voucherExternal = textValue(record.voucher_external_key);
        const voucher = voucherLookup.get(voucherExternal) as { id?: number } | undefined;
        stmt.run({
          voucherId: voucher?.id || null,
          companyName,
          voucherExternalKey: voucherExternal,
          voucherNumber: textValue(record.voucher_number),
          ledgerName: textValue(record.ledger_name),
          amount: textValue(record.amount),
          isDeemedPositive: textValue(record.is_deemed_positive),
          rawJson: JSON.stringify(record.raw),
          externalKey: textValue(record.external_key_seed),
          now
        });
        stats.savedCount += 1;
      } catch (error) {
        if (strict) throw new Error(`voucher_ledger_entries row could not be saved: ${errorText(error)}`);
        stats.failedCount += 1;
        if (stats.errors.length < 20) stats.errors.push(errorText(error));
      }
    }
  });
  tx(records);
  return stats;
}

function saveSalesOrderItems(
  companyName: string,
  companyId: number,
  records: NormalizedRecord[],
  strict = false
): { savedCount: number; failedCount: number; errors: string[] } {
  const now = nowIso();
  const stats = { savedCount: 0, failedCount: 0, errors: [] as string[] };
  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO sales_order_items (company_id, company_name, entity_type, sales_order_external_key, order_number, item_name, quantity, unit, rate, amount, line_index, external_key, raw_json, last_synced_at, created_at, updated_at)
    VALUES (@companyId, @companyName, 'sales_order_items', @salesOrderExternalKey, @orderNumber, @itemName, @quantity, @unit, @rate, @amount, @lineIndex, @externalKey, @rawJson, @now, @now, @now)
    ON CONFLICT(external_key) DO UPDATE SET sales_order_external_key = excluded.sales_order_external_key,
      order_number = excluded.order_number, item_name = excluded.item_name, line_index = excluded.line_index,
      quantity = excluded.quantity, unit = excluded.unit, rate = excluded.rate, amount = excluded.amount,
      raw_json = excluded.raw_json, last_synced_at = excluded.last_synced_at, updated_at = excluded.updated_at
  `);
  const tx = db.transaction((rows: NormalizedRecord[]) => {
    for (const record of rows) {
      try {
        stmt.run({
          companyId,
          companyName,
          salesOrderExternalKey: textValue(record.sales_order_external_key),
          orderNumber: textValue(record.order_number),
          itemName: textValue(record.item_name),
          quantity: textValue(record.quantity),
          unit: textValue(record.unit),
          rate: textValue(record.rate),
          amount: textValue(record.amount),
          lineIndex: Number(record.line_index || 0),
          externalKey: textValue(record.external_key_seed),
          rawJson: JSON.stringify(record.raw),
          now
        });
        stats.savedCount += 1;
      } catch (error) {
        if (strict) throw new Error(`sales_order_items row could not be saved: ${errorText(error)}`);
        stats.failedCount += 1;
        if (stats.errors.length < 20) stats.errors.push(errorText(error));
      }
    }
  });
  tx(records);
  return stats;
}

function savePurchaseOrderItems(
  companyName: string,
  companyId: number,
  records: NormalizedRecord[],
  strict = false
): { savedCount: number; failedCount: number; errors: string[] } {
  const now = nowIso();
  const stats = { savedCount: 0, failedCount: 0, errors: [] as string[] };
  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO purchase_order_items (company_id, company_name, entity_type, purchase_order_external_key, order_number, item_name, quantity, unit, rate, amount, line_index, external_key, raw_json, last_synced_at, created_at, updated_at)
    VALUES (@companyId, @companyName, 'purchase_order_items', @purchaseOrderExternalKey, @orderNumber, @itemName, @quantity, @unit, @rate, @amount, @lineIndex, @externalKey, @rawJson, @now, @now, @now)
    ON CONFLICT(external_key) DO UPDATE SET purchase_order_external_key = excluded.purchase_order_external_key,
      order_number = excluded.order_number, item_name = excluded.item_name, line_index = excluded.line_index,
      quantity = excluded.quantity, unit = excluded.unit, rate = excluded.rate, amount = excluded.amount,
      raw_json = excluded.raw_json, last_synced_at = excluded.last_synced_at, updated_at = excluded.updated_at
  `);
  const tx = db.transaction((rows: NormalizedRecord[]) => {
    for (const record of rows) {
      try {
        stmt.run({
          companyId,
          companyName,
          purchaseOrderExternalKey: textValue(record.purchase_order_external_key),
          orderNumber: textValue(record.order_number),
          itemName: textValue(record.item_name),
          quantity: textValue(record.quantity),
          unit: textValue(record.unit),
          rate: textValue(record.rate),
          amount: textValue(record.amount),
          lineIndex: Number(record.line_index || 0),
          externalKey: textValue(record.external_key_seed),
          rawJson: JSON.stringify(record.raw),
          now
        });
        stats.savedCount += 1;
      } catch (error) {
        if (strict) throw new Error(`purchase_order_items row could not be saved: ${errorText(error)}`);
        stats.failedCount += 1;
        if (stats.errors.length < 20) stats.errors.push(errorText(error));
      }
    }
  });
  tx(records);
  return stats;
}

function changedByAlter(companyName: string, entityType: "ledgers" | "stock_items", records: NormalizedRecord[]): NormalizedRecord[] {
  const indexTable = entityType === "ledgers" ? "tally_ledger_index" : "tally_stock_item_index";
  const existingRows = getDb().prepare(`
    SELECT name, guid, master_id, alter_id
    FROM ${indexTable}
    WHERE company_name = ?
  `).all(companyName) as Array<{ name?: string; guid?: string; master_id?: string; alter_id?: number }>;
  const existingByIdentity = new Map<string, number>();
  for (const row of existingRows) {
    const alterId = Number(row.alter_id || 0);
    for (const identity of [
      textValue(row.guid) ? `g:${textValue(row.guid)}` : "",
      textValue(row.master_id) ? `m:${textValue(row.master_id)}` : "",
      normalizeName(textValue(row.name)) ? `n:${normalizeName(textValue(row.name))}` : ""
    ]) {
      if (identity) existingByIdentity.set(identity, alterId);
    }
  }
  const observed = records.map((record) => Number(record.alter_id || 0)).filter((id) => Number.isFinite(id) && id > 0);
  const observedMax = observed.length ? Math.max(...observed) : 0;
  const changed = records.filter((record) => {
    const currentAlterId = Number(record.alter_id || 0);
    const identities = [
      textValue(record.guid) ? `g:${textValue(record.guid)}` : "",
      textValue(record.master_id) ? `m:${textValue(record.master_id)}` : "",
      normalizeName(textValue(record.name)) ? `n:${normalizeName(textValue(record.name))}` : ""
    ].filter(Boolean);
    const savedAlterId = identities.map((identity) => existingByIdentity.get(identity)).find((value) => value !== undefined);
    return savedAlterId === undefined || currentAlterId !== Number(savedAlterId || 0);
  });
  if (observedMax > 0) setTempAlterId(companyName, entityType, observedMax);
  return changed;
}

function existingVoucherAlterIds(companyName: string, alterIds: number[]): Set<number> {
  const found = new Set<number>();
  const ids = [...new Set(alterIds)].filter((id) => Number.isFinite(id) && id > 0);
  for (let offset = 0; offset < ids.length; offset += 900) {
    const chunk = ids.slice(offset, offset + 900);
    if (!chunk.length) continue;
    const placeholders = chunk.map(() => "?").join(", ");
    const rows = getDb().prepare(`
      SELECT alter_id FROM tally_voucher_index
      WHERE company_name = ? AND alter_id IN (${placeholders}) AND COALESCE(is_deleted, 0) = 0
    `).all(companyName, ...chunk) as Array<{ alter_id?: number }>;
    rows.forEach((row) => {
      const alterId = Number(row.alter_id || 0);
      if (alterId > 0) found.add(alterId);
    });
  }
  return found;
}

function recordCoverage(
  runId: number,
  input: StagedSyncInput,
  entityType: string,
  status: "success" | "failed",
  recordCount: number,
  error = ""
): void {
  const now = nowIso();
  getDb().prepare(`
    INSERT INTO sync_coverage (company_name, entity_type, from_date, to_date, status, last_run_id, record_count, error_message, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(company_name, entity_type, from_date, to_date) DO UPDATE SET
      status = excluded.status, last_run_id = excluded.last_run_id, record_count = excluded.record_count,
      error_message = excluded.error_message, updated_at = excluded.updated_at
  `).run(input.companyName, entityType, input.fromDate, input.toDate, status, runId, recordCount, error, now, now);
}

function hasCompleteReportCoverage(companyName: string, fromDate: string, toDate: string): boolean {
  const rows = getDb().prepare(`
    SELECT entity_type
    FROM sync_coverage
    WHERE company_name = ? AND from_date = ? AND to_date = ? AND status = 'success'
      AND entity_type IN ('ledger_period_reports', 'trial_balance', 'stock_summary')
  `).all(companyName, fromDate, toDate) as Array<{ entity_type: string }>;
  return new Set(rows.map((row) => row.entity_type)).size === 3;
}

function tryWriteValidationReport(input: StagedSyncInput, runId: number): void {
  try {
    writeSyncValidationReport(getDb(), input.companyName, input.fromDate, input.toDate, runId);
  } catch {
    // Validation output is diagnostic. A report write failure must not change
    // the already-computed database sync status or ALTERID checkpoint decision.
  }
}

// Ends an office-hours pass. Every voucher saved so far stays saved and is not
// asked for again; no checkpoint moves and nothing is removed.
export const TALLY_REST_MARK = "Tally is left alone for a while";
function stopIfStrained(strain: TallyStrain): void {
  if (strain.reason()) throw new Error(`${TALLY_REST_MARK}: ${strain.reason()} The rest comes with the next sync.`);
}

export type VoucherPlan = { range: { fromDate: string; toDate: string }; changedAlterIds: number[] };

// Vouchers that changed in Tally while this fetch ran: ALTERIDs that vanished
// (edited or deleted), the new ALTERIDs fetched in their place, and every
// ALTERID on the month lists read again -- the reconciliation must treat those
// as seen, or it would delete the versions it has just saved.
export type VoucherChangesDuringSync = { vanishedAlterIds: number[]; addedAlterIds: number[]; freshAlterIds: number[] };

export type VoucherFetchTiming = BatchTiming & { requests: number; indexWriteMs: number; paceMs: number };

// Fetches and saves every changed voucher in the plans.
//
// Each request is sized from what the previous answers cost -- see
// voucherBatchSizer.ts for the evidence -- and the size is decided again before
// every request, not once per month. Exported so the sizing and the timeout
// recovery can be exercised against a fake Tally.
export async function syncChangedVoucherPlans(
  runId: number,
  input: StagedSyncInput,
  plans: VoucherPlan[],
  onProgress: (progress: { attempted: number; total: number; saved: number; requests: number }) => void = () => {}
): Promise<{ batches: BatchResult[]; savedVouchers: number; timing: VoucherFetchTiming; changedDuringSync: VoucherChangesDuringSync }> {
  const sizer = new VoucherBatchSizer(input.voucherCeiling || input.batchSize || DEFAULT_ALTER_ID_RANGE);
  let total = plans.reduce((sum, plan) => sum + new Set(plan.changedAlterIds).size, 0);
  const driftRechecks = new Map<string, number>();
  const strain = new TallyStrain(input);
  const changedDuringSync: VoucherChangesDuringSync = { vanishedAlterIds: [], addedAlterIds: [], freshAlterIds: [] };
  const batches: BatchResult[] = [];
  const timing: VoucherFetchTiming = { vouchers: 0, responseBytes: 0, tallyMs: 0, parseMs: 0, extractMs: 0, writeMs: 0, debugMs: 0, waitedForTallyMs: 0, requests: 0, indexWriteMs: 0, paceMs: 0 };
  let attempted = 0;
  let saved = 0;
  for (const { range, changedAlterIds } of plans) {
    let remaining = [...new Set(changedAlterIds)].filter((id) => Number.isFinite(id) && id > 0).sort((a, b) => a - b);
    const planned = new Set(remaining);
    while (remaining.length) {
      throwIfStopped("between voucher batches");
      const take = takeAlterIdBatch(remaining, sizer.next(), MAX_VOUCHER_ALTER_ID_RANGE);
      remaining = remaining.slice(take.length);
      const bundle = await runVoucherAlterRangeAdaptive(runId, input, range.fromDate, range.toDate, take, 0, sizer, driftRechecks, strain);
      batches.push(...bundle.batches);
      for (const batch of bundle.batches) {
        if (batch.entityType !== "vouchers" || !batch.timing) continue;
        timing.requests += 1;
        timing.vouchers += batch.timing.vouchers;
        timing.responseBytes += batch.timing.responseBytes;
        timing.tallyMs += batch.timing.tallyMs;
        timing.parseMs += batch.timing.parseMs;
        timing.extractMs += batch.timing.extractMs;
        timing.writeMs += batch.timing.writeMs;
        timing.debugMs += batch.timing.debugMs;
        timing.waitedForTallyMs += batch.timing.waitedForTallyMs;
      }
      if (batchesSucceeded(bundle.batches)) {
        const indexStarted = Date.now();
        upsertIndex("tally_voucher_index", input.companyName, bundle.voucherRecords, "voucher");
        upsertIndex("tally_sales_order_index", input.companyName, bundle.salesOrderRecords, "sales_order");
        timing.indexWriteMs += Date.now() - indexStarted;
        saved += bundle.voucherRecords.length;
      }
      if (bundle.changedDuringSync) {
        // Versions that appeared in Tally after this month was listed are
        // fetched now, in this run, not left for the next one.
        const fresh = bundle.changedDuringSync.freshAlterIds;
        const alreadySaved = existingVoucherAlterIds(input.companyName, fresh);
        const added = fresh.filter((id) => !planned.has(id) && !alreadySaved.has(id));
        added.forEach((id) => planned.add(id));
        changedDuringSync.vanishedAlterIds.push(...bundle.changedDuringSync.vanishedAlterIds);
        changedDuringSync.addedAlterIds.push(...added);
        changedDuringSync.freshAlterIds.push(...fresh);
        if (added.length) {
          remaining = [...new Set([...remaining, ...added])].sort((a, b) => a - b);
          total += added.length;
        }
      }
      attempted += take.length;
      onProgress({ attempted, total, saved, requests: timing.requests });
      stopIfStrained(strain);
      const paceStarted = Date.now();
      await pace(input.voucherPaceMs ?? 750);
      timing.paceMs += Date.now() - paceStarted;
    }
  }
  return { batches, savedVouchers: saved, timing, changedDuringSync };
}

export type StagedSyncOptions = {
  // Continue INTO the open database -- a fresh-sync candidate that was stopped
  // or interrupted -- instead of clearing it first. Everything already saved
  // is skipped by the voucher fetch, and validation still runs in full.
  resumeCandidate?: boolean;
  // Told when the fetch is complete and when validation starts, so the
  // candidate's manifest records how far the run got.
  onLifecycle?: (stage: "fetched" | "validating") => void;
  // The caller hands the new database over afterwards, so "finished" is said by it.
  handoverFollows?: boolean;
};

export async function runStagedSync(
  input: StagedSyncInput,
  mode: "master" | "transactions" | "reports" | "full" | "incremental" = "full",
  onProgress?: (progress: SyncProgress) => void,
  options: StagedSyncOptions = {}
): Promise<StagedSyncResult> {
  assertValidSyncRange(input);
  if (syncLocked) throw new Error("Another sync is already running. Manual and automatic sync cannot overlap.");
  await assertCompanyOpenInTally(input);
  if (syncLocked) throw new Error("Another sync is already running. Manual and automatic sync cannot overlap.");
  syncLocked = true;
  const runId = createRun(input.companyName, `staged-${mode}`);
  const batches: BatchResult[] = [];
  const phaseTimings: PhaseTimings = {};
  const phase = (name: string) => {
    const started = Date.now();
    return () => {
      phaseTimings[name] = (phaseTimings[name] || 0) + (Date.now() - started);
    };
  };
  let voucherFetchTiming: VoucherFetchTiming | undefined;
  let endVoucherReconciliation: (() => void) | null = null;
  let lastProgress: SyncProgress | null = null;
  const reportProgress = (stage: string, entityType: string, step: number, totalSteps: number, percent: number, message: string, status: SyncProgress["status"] = "running") => {
    lastProgress = { stage, entityType, step, totalSteps, percent, message, status };
    onProgress?.(lastProgress);
  };
  reportTallyWait = (waiting, why) => {
    const current = lastProgress;
    if (!current) return;
    if (waiting) {
      onProgress?.({
        ...current,
        stage: "Waiting for Tally",
        entityType: "waiting-for-tally",
        message: `Tally is still busy ${why}. Nothing more is sent until it answers a small check again; everything already saved is kept.`
      });
    } else {
      onProgress?.(current);
    }
  };
  let shouldRefreshReports = mode !== "incremental" || !hasCompleteReportCoverage(input.companyName, input.fromDate, input.toDate);
  try {
    // Do not let a failed or power-interrupted run leak temporary checkpoints into
    // this run. Only a fully successful run can promote its checkpoints.
    resetTemporaryAlterIds(input.companyName);
    reportProgress("Preparing sync", "setup", 0, 4, 0, "Preparing a read-only Tally sync.");
    if (mode === "full" && !options.resumeCandidate) {
      clearCompanyMirrorForMode(input, mode);
    }
    // Once per mirror: the index that keeps the voucher reads after the Tally
    // work off the fat rows (db/voucherReadIndex.ts). No Tally request here.
    const endReadIndex = phase("voucherReadIndex");
    ensureVoucherReadIndex(getDb(), () => reportProgress("Preparing sync", LONG_STEP_ENTITY, 0, 4, 1, "Building a faster voucher index (once for this company; a few minutes on a slow disk). Tally is not asked anything meanwhile."));
    endReadIndex();

    if (mode === "master" || mode === "full" || mode === "incremental") {
      reportProgress("Checking master changes", "masters", 1, 4, 8, "Reading master indexes from Tally.");
      const endMasters = phase("masters");
      const ledgerGroups = await runRequest(runId, input, "ledger_groups", "ledger_groups", "INDEX", buildLedgerGroupIndexXml(input.companyName), { save: true, requireNonEmpty: true });
      batches.push(ledgerGroups.batch);
      if (ledgerGroups.batch.status === "success") {
        upsertIndex("tally_ledger_group_index", input.companyName, ledgerGroups.records, "master");
        reconcileCompleteMasterSnapshot(input.companyName, "ledger_groups", "group_name", ledgerGroups.records);
        reconcileCompleteMasterSnapshot(input.companyName, "tally_ledger_group_index", "name", ledgerGroups.records);
      }
      refreshLedgerGroupHierarchy(getDb(), input.companyName);

      const voucherTypes = await runRequest(runId, input, "voucher_types", "voucher_types", "INDEX", buildVoucherTypeIndexXml(input.companyName), { save: true, requireNonEmpty: true });
      batches.push(voucherTypes.batch);
      if (voucherTypes.batch.status === "success") reconcileCompleteMasterSnapshot(input.companyName, "voucher_types", "voucher_type_name", voucherTypes.records);

      const ledgersIndex = await runRequest(runId, input, "ledgers", "ledgers", "INDEX", buildLedgerIndexXml(input.companyName), { save: false, requireNonEmpty: true });
      batches.push(ledgersIndex.batch);
      const changedLedgers = ledgersIndex.batch.status === "success"
        ? changedByAlter(input.companyName, "ledgers", ledgersIndex.records)
        : [];
      const ledgerDetailBatches: BatchResult[] = [];
      if (changedLedgers.length) {
        const ledgerAlterIds = changedLedgers.map((record) => Number(record.alter_id || 0)).filter((id) => Number.isFinite(id) && id > 0).sort((a, b) => a - b);
        const ledgerRanges = alterIdRanges(ledgerAlterIds, input.batchSize || DEFAULT_ALTER_ID_RANGE);
        if (ledgerRanges.length) {
          for (const [rangeIndex, range] of ledgerRanges.entries()) {
            reportProgress(
              "Checking master changes",
              "masters",
              1,
              4,
              8,
              `Reading ${changedLedgers.length.toLocaleString("en-IN")} changed ledgers from Tally: request ${rangeIndex + 1} of ${ledgerRanges.length}.`
            );
            const rangeBatches = await runLedgerRangeAdaptive(runId, input, range.start, range.end);
            batches.push(...rangeBatches);
            ledgerDetailBatches.push(...rangeBatches);
            await sleep(750);
          }
        } else {
          // Legacy records without an ALTERID are rare. Fetching the collection is
          // the only safe way to keep them complete; normal incremental changes use
          // the narrow ALTERID path above.
          const detail = (await runRequest(runId, input, "ledgers", "ledgers", "BASIC", buildLedgerDeepXml(input.companyName, 0), { save: true, requireNonEmpty: true })).batch;
          batches.push(detail);
          ledgerDetailBatches.push(detail);
        }
      }
      const ledgerDetailsComplete = !changedLedgers.length || batchesSucceeded(ledgerDetailBatches);
      if (ledgersIndex.batch.status === "success" && ledgerDetailsComplete) {
        upsertIndex("tally_ledger_index", input.companyName, ledgersIndex.records, "master");
        reconcileCompleteMasterSnapshot(input.companyName, "tally_ledger_index", "name", ledgersIndex.records);
        reconcileMasterDeletionSnapshot(input.companyName, "tally_ledger_index", "ledgers", "ledger_name", ledgersIndex.records);
        if (changedLedgers.length) shouldRefreshReports = true;
      }

      reportProgress("Checking master changes", "masters", 1, 4, 10, "Reading stock groups, categories, units, godowns, cost centres, currencies and budgets from Tally.");
      const stockGroups = await runRequest(runId, input, "stock_groups", "stock_groups", "INDEX", buildStockGroupIndexXml(input.companyName), { save: true, requireNonEmpty: true });
      batches.push(stockGroups.batch);
      if (stockGroups.batch.status === "success") {
        upsertIndex("tally_stock_group_index", input.companyName, stockGroups.records, "master");
        reconcileCompleteMasterSnapshot(input.companyName, "stock_groups", "group_name", stockGroups.records);
        reconcileCompleteMasterSnapshot(input.companyName, "tally_stock_group_index", "name", stockGroups.records);
      }
      const stockCategories = await runRequest(runId, input, "stock_categories", "stock_categories", "INDEX", buildStockCategoryIndexXml(input.companyName), { save: true });
      batches.push(stockCategories.batch);
      if (stockCategories.batch.status === "success") reconcileCompleteMasterSnapshot(input.companyName, "stock_categories", "category_name", stockCategories.records);
      const units = await runRequest(runId, input, "units", "units", "INDEX", buildUnitsIndexXml(input.companyName), { save: true, requireNonEmpty: true });
      batches.push(units.batch);
      if (units.batch.status === "success") reconcileCompleteMasterSnapshot(input.companyName, "units", "unit_name", units.records);
      const godowns = await runRequest(runId, input, "godowns", "godowns", "INDEX", buildGodownIndexXml(input.companyName), { save: true });
      batches.push(godowns.batch);
      if (godowns.batch.status === "success") reconcileCompleteMasterSnapshot(input.companyName, "godowns", "godown_name", godowns.records);
      // These requests are small read-only master collections. They run in the
      // sync worker and are isolated individually so an unsupported master on a
      // particular Tally edition is diagnosed without taking down the UI or
      // preventing the remaining mirror from completing.
      const optionalMasters: Array<{
        entity: "cost_categories" | "cost_centres" | "currencies" | "budgets";
        xml: string;
      }> = [
        { entity: "cost_categories", xml: buildCostCategoryIndexXml(input.companyName) },
        { entity: "cost_centres", xml: buildCostCentreIndexXml(input.companyName) },
        { entity: "currencies", xml: buildCurrencyIndexXml(input.companyName) },
        { entity: "budgets", xml: buildBudgetIndexXml(input.companyName) }
      ];
      for (const optional of optionalMasters) {
        const priorUnsupported = mode === "incremental"
          ? previouslyUnsupportedOptionalObject(input.companyName, optional.entity)
          : "";
        if (priorUnsupported) {
          batches.push(recordSkippedBatch(
            runId,
            input,
            optional.entity,
            `${priorUnsupported} Reprobe skipped during incremental sync; Fresh Full Sync will test this object again.`
          ));
          continue;
        }
        const result = await runRequest(
          runId,
          input,
          optional.entity,
          optional.entity,
          "INDEX",
          optional.xml,
          { save: true }
        );
        if (isUnsupportedOptionalObject(result.batch)) {
          result.batch = {
            ...result.batch,
            failedCount: 0,
            status: "skipped",
            error: `This Tally edition/company does not expose optional ${optional.entity}: ${result.batch.error || "unsupported object"}`
          };
          if (result.batch.batchId) updateBatch(result.batch.batchId, result.batch);
        }
        batches.push(result.batch);
        await sleep(1500);
      }

      reportProgress("Checking master changes", "masters", 1, 4, 11, "Reading the stock item list from Tally to find what changed.");
      const stockIndex = await runRequest(runId, input, "stock_items", "stock_items", "INDEX", buildStockItemIndexXml(input.companyName), { save: false, requireNonEmpty: true });
      batches.push(stockIndex.batch);
      const changedStock = stockIndex.batch.status === "success"
        ? changedByAlter(input.companyName, "stock_items", stockIndex.records)
        : [];
      const stockDetailBatches: BatchResult[] = [];
      if (changedStock.length) {
        const stockAlterIds = changedStock.map((record) => Number(record.alter_id || 0)).filter((id) => Number.isFinite(id) && id > 0).sort((a, b) => a - b);
        const stockRanges = alterIdRanges(stockAlterIds, input.batchSize || DEFAULT_ALTER_ID_RANGE);
        if (stockRanges.length) {
          for (const [rangeIndex, range] of stockRanges.entries()) {
            reportProgress(
              "Checking master changes",
              "masters",
              1,
              4,
              12 + Math.round((rangeIndex / stockRanges.length) * 22),
              `Reading ${changedStock.length.toLocaleString("en-IN")} changed stock items from Tally: request ${rangeIndex + 1} of ${stockRanges.length}.`
            );
            const stockBatches = await runStockRangeAdaptive(runId, input, range.start, range.end);
            batches.push(...stockBatches);
            stockDetailBatches.push(...stockBatches);
            await sleep(1000);
          }
        } else {
          const detail = (await runRequest(runId, input, "stock_items", "stock_items", "BASIC", buildStockItemDeepXml(input.companyName, 0), { save: true })).batch;
          batches.push(detail);
          stockDetailBatches.push(detail);
        }
      }
      const stockDetailsComplete = !changedStock.length || batchesSucceeded(stockDetailBatches);
      if (stockIndex.batch.status === "success" && stockDetailsComplete) {
        upsertIndex("tally_stock_item_index", input.companyName, stockIndex.records, "stock_item");
        reconcileCompleteMasterSnapshot(input.companyName, "tally_stock_item_index", "name", stockIndex.records);
        reconcileMasterDeletionSnapshot(input.companyName, "tally_stock_item_index", "stock_items", "item_name", stockIndex.records);
        if (changedStock.length) shouldRefreshReports = true;
      }
      batches.push(recordDerivedPriceLevels(runId, input));
      reportProgress("Master changes checked", "masters", 1, 4, 35, "Master index scan is complete.");
      endMasters();
    }

    if (mode === "transactions" || mode === "full" || mode === "incremental") {
      const voucherPhaseStart = batches.length;
      reportProgress("Scanning voucher changes", "vouchers", 2, 4, 40, "Reading monthly voucher ALTERID indexes.");
      const endVoucherIndex = phase("voucherIndexScan");
      const monthlyAlterLists: Array<{ range: { fromDate: string; toDate: string }; alterIds: number[] }> = [];
      const listStrain = new TallyStrain(input);
      const listRanges = input.voucherListDays
        ? gentleRanges(input.fromDate, input.toDate, input.voucherListDays, toTallyDate(new Date()))
        : monthRanges(input.fromDate, input.toDate);
      for (const range of listRanges) {
        const askedAt = Date.now();
        const alterList = await runAlterIdRequest(
          runId,
          input,
          "vouchers_alter_ids",
          "VOUCHER",
          buildAllVoucherAlterIdListXml(input.companyName, range.fromDate, range.toDate),
          { dateFrom: range.fromDate, dateTo: range.toDate }
        );
        batches.push(alterList.batch);
        monthlyAlterLists.push({ range, alterIds: alterList.alterIds });
        listStrain.observe(Date.now() - askedAt, alterList.batch.status === "success");
        stopIfStrained(listStrain);
        if (input.voucherListDays) await pace(500);
      }
      const plans = monthlyAlterLists.map(({ range, alterIds }) => {
        const stateEntity = voucherCheckpointKey(range);
        const locallySaved = existingVoucherAlterIds(input.companyName, alterIds);
        const changedAlterIds = alterIds.filter((alterId) => !locallySaved.has(alterId));
        const observedMax = alterIds.length ? Math.max(...alterIds) : 0;
        if (observedMax > 0) setTempAlterId(input.companyName, stateEntity, observedMax);
        return { range, changedAlterIds };
      });
      endVoucherIndex();
      const observedVoucherAlterIds = new Set(monthlyAlterLists.flatMap(({ alterIds }) => alterIds));
      const endVoucherFetch = phase("voucherFetch");
      const fetched = await syncChangedVoucherPlans(runId, input, plans, ({ attempted, total, saved, requests }) => {
        const percent = total ? 40 + Math.round((attempted / total) * 45) : 85;
        reportProgress(
          "Syncing changed vouchers",
          "vouchers",
          attempted,
          Math.max(1, total),
          percent,
          `Saved ${saved} of ${total} changed vouchers in ${requests} Tally requests.`
        );
      });
      batches.push(...fetched.batches);
      // A voucher edited during this run was fetched under its NEW ALTERID, which
      // the month scans above never saw. Without this the reconciliation below
      // would call that freshly saved row stale and delete it.
      for (const alterId of fetched.changedDuringSync.freshAlterIds) observedVoucherAlterIds.add(alterId);
      endVoucherFetch();
      voucherFetchTiming = fetched.timing;
      endVoucherReconciliation = phase("voucherReconciliation");
      const changedVoucherCount = fetched.savedVouchers;
      if (changedVoucherCount) shouldRefreshReports = true;
      let voucherPhaseBatches = batches.slice(voucherPhaseStart);
      let voucherPhaseSucceeded = voucherPhaseBatches.length > 0 && voucherPhaseBatches.every((batch) => batch.status === "success");
      if (voucherPhaseSucceeded) {
        const localRows = getDb().prepare(`
          SELECT external_key, voucher_number, voucher_type, voucher_date, tally_guid, CAST(COALESCE(alter_id, '0') AS INTEGER) AS alter_id
          FROM vouchers
          WHERE company_name = ? AND voucher_date BETWEEN ? AND ? AND COALESCE(is_deleted, 0) = 0
        `).all(input.companyName, input.fromDate, input.toDate) as Array<SavedVoucherIdentity & { alter_id: number }>;
        const reconciliationBatchId = insertBatch(runId, input, {
          entityType: "voucher_snapshot_reconciliation",
          fetchDepth: "INDEX",
          dateFrom: input.fromDate,
          dateTo: input.toDate
        });
        const suspiciousEmptySnapshot = localRows.length > 0 && observedVoucherAlterIds.size === 0;
        const staleRows = suspiciousEmptySnapshot
          ? []
          : localRows.filter((row) => row.alter_id > 0 && !observedVoucherAlterIds.has(row.alter_id));
        const deleted = suspiciousEmptySnapshot ? 0 : deleteSavedVoucherBundles(input.companyName, staleRows);
        const reconciliationBatch: BatchResult = {
          batchId: reconciliationBatchId,
          entityType: "voucher_snapshot_reconciliation",
          fetchDepth: "INDEX",
          dateFrom: input.fromDate,
          dateTo: input.toDate,
          responseSizeMb: 0,
          rawCount: observedVoucherAlterIds.size,
          parsedCount: observedVoucherAlterIds.size,
          normalizedCount: localRows.length,
          savedCount: deleted,
          failedCount: suspiciousEmptySnapshot ? localRows.length : 0,
          splitCount: 0,
          retryCount: 0,
          status: suspiciousEmptySnapshot ? "partial" : "success",
          error: suspiciousEmptySnapshot
            ? `Tally returned an empty voucher index for a period that already contains ${localRows.length} saved voucher(s). No mass deletion was performed.`
            : staleRows.length ? `Removed ${deleted} stale voucher bundle(s) no longer present in Tally's authoritative date snapshot.` : ""
        };
        updateBatch(reconciliationBatchId, reconciliationBatch);
        batches.push(reconciliationBatch);
        voucherPhaseBatches = batches.slice(voucherPhaseStart);
        voucherPhaseSucceeded = voucherPhaseBatches.every((batch) => batch.status === "success");
      }
      const voucherCount = Number((getDb().prepare(`
        SELECT COUNT(*) AS count FROM vouchers
        WHERE company_name = ? AND voucher_date BETWEEN ? AND ? AND COALESCE(is_deleted, 0) = 0
      `).get(input.companyName, input.fromDate, input.toDate) as { count?: number } | undefined)?.count || 0);
      recordCoverage(
        runId,
        input,
        "vouchers",
        voucherPhaseSucceeded ? "success" : "failed",
        voucherCount,
        voucherPhaseSucceeded ? "" : "At least one voucher index or atomic detail batch did not complete."
      );
    }

    endVoucherReconciliation?.();
    options.onLifecycle?.("fetched");
    if (mode === "master" || mode === "reports" || mode === "full" || (mode === "incremental" && shouldRefreshReports)) {
      throwIfStopped("before refreshing balances");
      reportProgress("Refreshing balances", "reports", 3, 4, 88, "Refreshing period balances and stock totals.");
      const endBalances = phase("balances");
      const ledgerReportBatches = await runLedgerPeriodReports(runId, input);
      batches.push(...ledgerReportBatches);
      const ledgerReportsSucceeded = ledgerReportBatches.every((batch) => batch.status === "success");
      recordCoverage(
        runId,
        input,
        "ledger_period_reports",
        ledgerReportsSucceeded ? "success" : "failed",
        ledgerReportBatches.reduce((total, batch) => total + batch.savedCount, 0),
        ledgerReportsSucceeded ? "" : ledgerReportBatches.filter((batch) => batch.status !== "success").map((batch) => batch.error || batch.entityType).join("; ")
      );
      const trialBalance = await runRequest(runId, input, "trial_balance", "trial_balance", "BASIC", buildTrialBalanceXml(input.companyName, input.fromDate, input.toDate), { dateFrom: input.fromDate, dateTo: input.toDate, save: true, replace: true, requireNonEmpty: true });
      batches.push(trialBalance.batch);
      recordCoverage(runId, input, "trial_balance", trialBalance.batch.status === "success" ? "success" : "failed", trialBalance.batch.savedCount, trialBalance.batch.error || "");
      const stockSummary = await runRequest(runId, input, "stock_summary", "stock_summary", "BASIC", buildStockSummaryXml(input.companyName, input.fromDate, input.toDate), { dateFrom: input.fromDate, dateTo: input.toDate, save: true, replace: true, requireNonEmpty: true });
      batches.push(stockSummary.batch);
      recordCoverage(runId, input, "stock_summary", stockSummary.batch.status === "success" ? "success" : "failed", stockSummary.batch.savedCount, stockSummary.batch.error || "");
      rebuildLedgerGroupBalances(getDb(), input.companyName, input.fromDate, input.toDate);
      endBalances();
    }

    if (mode === "reports" || mode === "full" || mode === "incremental") {
      throwIfStopped("before validating the mirror");
      options.onLifecycle?.("validating");
      const endValidation = phase("validation");
      reportProgress("Validating mirror", "reconciliation", 4, 4, 96, "Validating saved local rows against this sync run.");
      const reconciliation = validateMirrorReconciliation(
        getDb(),
        input.companyName,
        input.fromDate,
        input.toDate,
        (where) => {
          throwIfStopped(`while validating the mirror, ${where}`);
          reportProgress("Validating mirror", "reconciliation", 4, 4, 96, `Validating saved local rows (${where}).`);
        }
      );
      latestRunValidation = { runId, result: reconciliation };
      endValidation();
      const batchId = insertBatch(runId, input, { entityType: "mirror_reconciliation", fetchDepth: "BASIC", dateFrom: input.fromDate, dateTo: input.toDate });
      const reconciliationBatch: BatchResult = {
        entityType: "mirror_reconciliation",
        fetchDepth: "BASIC",
        dateFrom: input.fromDate,
        dateTo: input.toDate,
        responseSizeMb: 0,
        rawCount: reconciliation.ledgerCount,
        parsedCount: reconciliation.reportBalanceCount,
        normalizedCount: reconciliation.groupBalanceCount,
        savedCount: reconciliation.groupBalanceCount,
        failedCount: reconciliation.blockingWarnings.length,
        splitCount: 0,
        retryCount: 0,
        status: reconciliation.valid ? "success" : "partial",
        error: reconciliation.valid && reconciliation.advisories.length
          ? `Advisory: ${reconciliation.advisories.join(" ")}`
          : reconciliation.warnings.join(" ")
      };
      updateBatch(batchId, reconciliationBatch);
      batches.push(reconciliationBatch);
    }

    const failed = batches.some((batch) => batch.status === "failed" || batch.status === "partial" || batch.status === "heavy");
    if (failed) {
      markFailedState(input.companyName);
      finishRun(runId, "partial", "One or more staged batches failed.");
      const result: StagedSyncResult = { runId, companyName: input.companyName, status: "partial", batches, phaseTimings, voucherFetch: voucherFetchTiming };
      await saveSyncReport(input, result);
      tryWriteValidationReport(input, runId);
      reportProgress("Sync finished with review items", "complete", 4, 4, 100, "One or more batches need review.", "partial");
      return result;
    }
    commitAlterIds(input.companyName);
    finishRun(runId, "success");
    const result: StagedSyncResult = { runId, companyName: input.companyName, status: "success", batches, phaseTimings, voucherFetch: voucherFetchTiming };
    await saveSyncReport(input, result);
    tryWriteValidationReport(input, runId);
    if (options.handoverFollows) {
      // Not finished yet: the handover to the live mirror comes next, and the
      // window must not say "complete" before it has happened.
      reportProgress("Validated", "validated", 4, 4, 97, "Fetched and validated. Handing the new mirror over next.", "running");
    } else {
      reportProgress("Sync finished", "complete", 4, 4, 100, "Read-only incremental sync completed.", "success");
    }
    return result;
  } catch (error) {
    if (isSyncStopped(error)) {
      finishRun(runId, "partial", "Stopped at the user's request.");
      const result: StagedSyncResult = { runId, companyName: input.companyName, status: "partial", batches, stopped: true, phaseTimings, voucherFetch: voucherFetchTiming };
      await saveSyncReport(input, result);
      reportProgress("Sync stopped", "complete", 4, 4, 100, "Stopped. Everything already saved is kept; run it again whenever you like.", "partial");
      return result;
    }
    markFailedState(input.companyName);
    finishRun(runId, "failed", errorText(error));
    await saveSyncReport(input, { runId, companyName: input.companyName, status: "failed", batches, phaseTimings, voucherFetch: voucherFetchTiming });
    tryWriteValidationReport(input, runId);
    reportProgress("Sync failed", "failed", 4, 4, 100, errorText(error), "failed");
    throw error;
  } finally {
    reportTallyWait = null;
    syncLocked = false;
  }
}

export async function runStockSummaryRefresh(input: StagedSyncInput): Promise<{ status: "success" | "failed"; saved: number; error: string }> {
  assertValidSyncRange(input);
  if (syncLocked) throw new Error("Another sync is already running. The stock totals cannot be refreshed alongside it.");
  await assertCompanyOpenInTally(input);
  if (syncLocked) throw new Error("Another sync is already running. The stock totals cannot be refreshed alongside it.");
  syncLocked = true;
  const runId = createRun(input.companyName, "stock-summary");
  try {
    const { batch } = await runRequest(runId, input, "stock_summary", "stock_summary", "BASIC", buildStockSummaryXml(input.companyName, input.fromDate, input.toDate), { dateFrom: input.fromDate, dateTo: input.toDate, save: true, replace: true, requireNonEmpty: true });
    const ok = batch.status === "success";
    recordCoverage(runId, input, "stock_summary", ok ? "success" : "failed", batch.savedCount, batch.error || "");
    finishRun(runId, ok ? "success" : "failed", batch.error || "");
    return { status: ok ? "success" : "failed", saved: batch.savedCount, error: batch.error || "" };
  } catch (error) {
    finishRun(runId, "failed", errorText(error));
    return { status: "failed", saved: 0, error: errorText(error) };
  } finally {
    syncLocked = false;
  }
}

export async function runVoucherDateRangeSync(input: VoucherDateRangeSyncInput): Promise<StagedSyncResult> {
  assertValidSyncRange(input);
  if (syncLocked) throw new Error("Another sync is already running. Voucher repair cannot overlap it.");
  await assertCompanyOpenInTally(input);
  if (syncLocked) throw new Error("Another sync is already running. Voucher repair cannot overlap it.");
  syncLocked = true;
  const runId = createRun(input.companyName, "voucher-date-range");
  const batches: BatchResult[] = [];
  try {
    const returnedKeys = new Set<string>();
    for (const range of dayRanges(input.fromDate, input.toDate)) {
      const ids = new Set<number>();
      const types = (input.voucherTypes || []).map((value) => value.trim()).filter(Boolean);
      if (types.length) {
        for (const voucherType of types) {
          const list = await runAlterIdRequest(runId, input, "vouchers_alter_ids", "VOUCHER", buildVoucherAlterIdListXml(input.companyName, range.fromDate, range.toDate, voucherType), { dateFrom: range.fromDate, dateTo: range.toDate, voucherType });
          batches.push(list.batch);
          list.alterIds.forEach((id) => ids.add(id));
        }
      } else {
        const list = await runAlterIdRequest(runId, input, "vouchers_alter_ids", "VOUCHER", buildAllVoucherAlterIdListXml(input.companyName, range.fromDate, range.toDate), { dateFrom: range.fromDate, dateTo: range.toDate });
        batches.push(list.batch);
        list.alterIds.forEach((id) => ids.add(id));
      }
      const alterIds = [...ids].sort((a, b) => a - b);
      for (const alterRange of voucherAlterIdRanges(alterIds, input.batchSize || DEFAULT_ALTER_ID_RANGE)) {
        const selected = alterIds.filter((id) => id >= alterRange.start && id <= alterRange.end);
        const bundle = await runVoucherAlterRangeAdaptive(runId, input, range.fromDate, range.toDate, selected);
        batches.push(...bundle.batches);
        if (batchesSucceeded(bundle.batches)) {
          bundle.voucherRecords.forEach((record) => returnedKeys.add(voucherRecordExternalKey(input.companyName, record)));
          upsertIndex("tally_voucher_index", input.companyName, bundle.voucherRecords, "voucher");
          upsertIndex("tally_sales_order_index", input.companyName, bundle.salesOrderRecords, "sales_order");
        }
        await sleep(1500);
      }
    }
    const failed = batches.some((batch) => ["failed", "partial", "heavy"].includes(batch.status));
    if (!failed && input.forceResync) {
      const db = getDb();
      const wantedTypes = (input.voucherTypes || []).map(normalizedVoucherType).filter(Boolean);
      const periodRows = db.prepare(`
        SELECT external_key, voucher_number, voucher_type, voucher_date, tally_guid, CAST(COALESCE(alter_id, '0') AS INTEGER) AS alter_id
        FROM vouchers
        WHERE company_name = ? AND voucher_date BETWEEN ? AND ?
      `).all(input.companyName, input.fromDate, input.toDate) as SavedVoucherIdentity[];
      const rows = wantedTypes.length
        ? periodRows.filter((row) => wantedTypes.some((wanted) => isExactVoucherType(row.voucher_type, wanted)))
        : periodRows;
      const stale = rows.map((row) => row.external_key).filter((key) => !returnedKeys.has(key));
      const staleRows = rows.filter((row) => stale.includes(row.external_key));
      deleteSavedVoucherBundles(input.companyName, staleRows);
    }
    const status = failed ? "partial" : "success";
    if (failed) markFailedState(input.companyName);
    finishRun(runId, status, failed ? "One or more bounded date batches failed; ALTERID was not advanced." : undefined);
    const result: StagedSyncResult = { runId, companyName: input.companyName, status, batches };
    await saveSyncReport(input, result);
    tryWriteValidationReport(input, runId);
    return result;
  } catch (error) {
    markFailedState(input.companyName);
    finishRun(runId, "failed", errorText(error));
    tryWriteValidationReport(input, runId);
    throw error;
  } finally {
    syncLocked = false;
  }
}
