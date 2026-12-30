import fs from "node:fs";
import path from "node:path";
import { closeDb, getDb, openStandaloneDatabase, setDbPathOverride } from "../db/database";
import { safeCompanyName, avatarDataRoot } from "./dataRoot";
import {
  VALIDATED_STATES,
  candidateDbPath,
  recordPromotionAttempt,
  removeCandidate,
  transitionCandidate,
  type CandidateManifest
} from "./syncCandidate";

export type CompanyStorageInfo = {
  companyName: string;
  safeName: string;
  companyDir: string;
  dbPath: string;
  debugDir: string;
  exportsDir: string;
  reportsDir: string;
};

export type CompanySyncCandidate = {
  companyName: string;
  liveDbPath: string;
  candidateDbPath: string;
};

export type CompanyStorageRecovery = {
  companyName: string;
  restoredLastGoodDatabase: boolean;
  orphanFilesRemoved: number;
  orphanBytesRemoved: number;
};

export { safeCompanyName, avatarDataRoot } from "./dataRoot";

export function companyStorage(companyName: string): CompanyStorageInfo {
  const safeName = safeCompanyName(companyName);
  const companyDir = path.join(avatarDataRoot(), "companies", safeName);
  return {
    companyName,
    safeName,
    companyDir,
    dbPath: path.join(companyDir, "avatar-sync.db"),
    debugDir: path.join(companyDir, "debug"),
    exportsDir: path.join(companyDir, "exports"),
    reportsDir: path.join(avatarDataRoot(), "reports", safeName)
  };
}

export function ensureCompanyStorage(companyName: string): CompanyStorageInfo {
  const info = companyStorage(companyName);
  fs.mkdirSync(info.companyDir, { recursive: true });
  fs.mkdirSync(info.debugDir, { recursive: true });
  fs.mkdirSync(info.exportsDir, { recursive: true });
  fs.mkdirSync(info.reportsDir, { recursive: true });
  fs.writeFileSync(path.join(info.companyDir, "company.json"), JSON.stringify({ companyName, safeName: info.safeName, updatedAt: new Date().toISOString() }, null, 2), "utf8");
  return info;
}

function removeIfExists(targetPath: string): void {
  if (fs.existsSync(targetPath)) {
    fs.rmSync(targetPath, { recursive: true, force: true });
  }
}

function waitForFileHandleRelease(milliseconds: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

function removeDatabaseFile(targetPath: string): void {
  const attempts = 12;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      removeIfExists(targetPath);
      return;
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
      if (!(["EBUSY", "EPERM", "EACCES"].includes(code)) || attempt === attempts) {
        throw error;
      }
      waitForFileHandleRelease(250);
    }
  }
}

function databaseFiles(dbPath: string): string[] {
  return [dbPath, `${dbPath}-wal`, `${dbPath}-shm`];
}

// Tidies what an interrupted sync can leave in a company folder.
export function recoverCompanyStorageArtifacts(companyName: string, protectedCandidateIds: Set<string> = new Set()): CompanyStorageRecovery {
  const info = ensureCompanyStorage(companyName);
  closeDb();
  const entries = fs.readdirSync(info.companyDir, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const filePath = path.join(info.companyDir, entry.name);
      const stat = fs.statSync(filePath);
      return { name: entry.name, filePath, bytes: stat.size, modifiedAt: stat.mtimeMs };
    });
  const candidates = entries.filter((entry) => /^\.fresh-sync-.*\.db(?:-wal|-shm)?$/i.test(entry.name));
  const isProtectedBackup = (name: string) => [...protectedCandidateIds].some((id) => name.replace(/-(?:wal|shm)$/i, "").endsWith(`.last-good-${id}`));
  const backups = entries
    .filter((entry) => /^avatar-sync\.db\.last-good-/i.test(entry.name) && !isProtectedBackup(entry.name))
    .sort((left, right) => right.modifiedAt - left.modifiedAt);
  let restoredLastGoodDatabase = false;
  let orphanFilesRemoved = 0;
  let orphanBytesRemoved = 0;

  if (!fs.existsSync(info.dbPath)) {
    const restorable = backups.find((entry) => !/(?:-wal|-shm)$/i.test(entry.name));
    if (restorable) {
      fs.renameSync(restorable.filePath, info.dbPath);
      restoredLastGoodDatabase = true;
    }
  }

  for (const entry of [...candidates, ...backups]) {
    if (!fs.existsSync(entry.filePath)) continue;
    removeDatabaseFile(entry.filePath);
    orphanFilesRemoved += 1;
    orphanBytesRemoved += entry.bytes;
  }

  return { companyName, restoredLastGoodDatabase, orphanFilesRemoved, orphanBytesRemoved };
}

function recreateDir(targetPath: string): void {
  removeIfExists(targetPath);
  fs.mkdirSync(targetPath, { recursive: true });
}

function quoteIdentifier(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

function assertCompanyDatabaseIsolation(info: CompanyStorageInfo): void {
  const db = getDb();
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>;
  for (const { name } of tables) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) continue;
    const columns = db.prepare(`PRAGMA table_info(${quoteIdentifier(name)})`).all() as Array<{ name: string }>;
    if (!columns.some((column) => column.name === "company_name")) continue;
    const table = quoteIdentifier(name);
    const foreign = (db.prepare(`SELECT company_name FROM ${table} WHERE company_name < ? LIMIT 1`).get(info.companyName)
      || db.prepare(`SELECT company_name FROM ${table} WHERE company_name > ? LIMIT 1`).get(info.companyName)) as { company_name?: string } | undefined;
    if (foreign?.company_name) {
      throw new Error(`Company storage isolation check failed for ${info.companyName}: ${name} contains a row for another company. Restore or repair this company database before continuing.`);
    }
  }
}

export function useCompanyDatabase(companyName: string): CompanyStorageInfo {
  const info = ensureCompanyStorage(companyName);
  closeDb();
  setDbPathOverride(info.dbPath);
  getDb();
  assertCompanyDatabaseIsolation(info);
  return info;
}

export function selectCompanyDatabase(companyName: string): void {
  closeDb();
  setDbPathOverride(companyStorage(companyName).dbPath);
}

export function resetCompanyGeneratedFiles(companyName: string): CompanyStorageInfo {
  const info = ensureCompanyStorage(companyName);
  recreateDir(info.debugDir);
  recreateDir(info.exportsDir);
  recreateDir(info.reportsDir);
  removeIfExists(path.join(process.cwd(), "debug", info.safeName));
  removeIfExists(path.join(process.cwd(), "exports", info.safeName));
  return ensureCompanyStorage(companyName);
}

export function resetCompanyDatabase(companyName: string): CompanyStorageInfo {
  const info = ensureCompanyStorage(companyName);
  closeDb();
  for (const filePath of [info.dbPath, `${info.dbPath}-wal`, `${info.dbPath}-shm`]) {
    try {
      removeDatabaseFile(filePath);
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? String(error.code) : "unknown";
      throw new Error(
        `Cannot reset ${info.companyName} because its database is still locked (${code}). ` +
          "Close any other Avatar Sync window, then try Fresh Full Sync again. Existing data was not deleted."
      );
    }
  }
  setDbPathOverride(info.dbPath);
  getDb();
  return ensureCompanyStorage(companyName);
}

// HANDING A VALIDATED CANDIDATE OVER TO THE LIVE MIRROR
//
// A handover that fails leaves the candidate validated and on disk, in state
// promotion_failed, to be handed over again without asking Tally for anything.
// A handover that already committed -- say before a crash -- is recognised by
// the live mirror's generation marker and only verified and tidied, never
// copied twice.

const GENERATION_KEY = "candidate_id";

// What a handover compares between the candidate and the live mirror after
// copying, beyond the generation marker.
export const PROMOTION_COUNT_TABLES = [
  "vouchers",
  "voucher_items",
  "voucher_ledger_entries",
  "bill_references",
  "stock_batches",
  "ledgers",
  "stock_items",
  "sales_orders",
  "sales_order_items",
  "tally_voucher_index"
] as const;

type OpenDatabase = ReturnType<typeof openStandaloneDatabase>;

// The handover tests shrink the copy steps and the stall guard; nothing else
// sets these.
function tunedNumber(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function stampCandidateGeneration(db: OpenDatabase, candidateId: string): void {
  db.prepare(`
    INSERT INTO mirror_meta (key, value, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(GENERATION_KEY, candidateId, new Date().toISOString());
}

export function readMirrorGeneration(dbPath: string): string {
  if (!fs.existsSync(dbPath)) return "";
  const db = openStandaloneDatabase(dbPath, { readonly: true, fileMustExist: true });
  try {
    db.pragma("busy_timeout = 30000");
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'mirror_meta'").get()) return "";
    return String((db.prepare("SELECT value FROM mirror_meta WHERE key = ?").get(GENERATION_KEY) as { value?: string } | undefined)?.value || "");
  } finally {
    db.close();
  }
}

export function mirrorCounts(dbPath: string, companyName: string): Record<string, number> {
  const db = openStandaloneDatabase(dbPath, { readonly: true, fileMustExist: true });
  try {
    db.pragma("busy_timeout = 30000");
    const tables = new Set((db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map((row) => row.name));
    return Object.fromEntries(
      PROMOTION_COUNT_TABLES.filter((table) => tables.has(table)).map((table) => [
        table,
        Number((db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE company_name = ?`).get(companyName) as { n: number }).n)
      ])
    );
  } finally {
    db.close();
  }
}

// True only while the candidate file is the one whose quick_check passed --
// same size, same modification time -- and that check is recent. A retry the
// same day skips a ten-minute re-read of the disk; a candidate that has sat
// for longer, or whose file changed in any way, is checked again.
export const INTEGRITY_CHECK_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export function integrityStillValid(
  integrity: CandidateManifest["integrity"],
  file: { size: number; mtimeMs: number } | null,
  now = Date.now()
): boolean {
  const checkedAt = Date.parse(integrity?.checkedAt || "");
  return Boolean(
    integrity &&
    integrity.result === "ok" &&
    file &&
    integrity.sizeBytes === file.size &&
    Math.abs(integrity.mtimeMs - file.mtimeMs) < 1 &&
    Number.isFinite(checkedAt) &&
    now - checkedAt >= 0 &&
    now - checkedAt < INTEGRITY_CHECK_MAX_AGE_MS
  );
}

export function candidateFileStat(dbPath: string): { size: number; mtimeMs: number } | null {
  try {
    const stat = fs.statSync(dbPath);
    return { size: stat.size, mtimeMs: stat.mtimeMs };
  } catch {
    return null;
  }
}

export function quickCheck(dbPath: string): string {
  const db = openStandaloneDatabase(dbPath, { readonly: true, fileMustExist: true });
  try {
    db.pragma("busy_timeout = 30000");
    const rows = (db.pragma("quick_check") as Array<Record<string, unknown>>).map((row) => String(Object.values(row)[0]));
    return rows.length === 1 && rows[0] === "ok" ? "ok" : rows.slice(0, 5).join("; ");
  } finally {
    db.close();
  }
}

// Folds the handover's WAL frames into the live file, so a reader that watches
// the file's timestamp (the BI server does) notices the new data promptly.
// Readers may hold part of the WAL; whatever they hold, the next writer folds.
function checkpointQuietly(dbPath: string): void {
  let db: OpenDatabase | null = null;
  try {
    db = openStandaloneDatabase(dbPath, { fileMustExist: true });
    db.pragma("busy_timeout = 5000");
    db.pragma("wal_checkpoint(PASSIVE)");
    db.pragma("wal_checkpoint(TRUNCATE)");
  } catch {
    // Not a failure of the handover: the data is committed either way.
  } finally {
    try {
      db?.close();
    } catch {
      // Closing is best-effort here for the same reason.
    }
  }
}

// SQLite's online backup, written to the destination as one transaction.
//
// better-sqlite3 retries a busy destination forever. A writer that never lets
// go of the live mirror must fail the handover -- and roll it back -- rather
// than hang it, hence the stall guard.
async function copyDatabaseThroughSqlite(sourcePath: string, destinationPath: string, injectFailure = false): Promise<void> {
  const pagesPerStep = tunedNumber("AVATAR_SYNC_BACKUP_PAGES_PER_STEP", 16_384);
  const stallMs = tunedNumber("AVATAR_SYNC_BACKUP_STALL_MS", 120_000);
  const source = openStandaloneDatabase(sourcePath, { readonly: true, fileMustExist: true });
  let lastRemaining = Number.POSITIVE_INFINITY;
  let lastProgressAt = Date.now();
  try {
    await source.backup(destinationPath, {
      progress: ({ totalPages, remainingPages }) => {
        if (injectFailure && remainingPages > 0 && remainingPages < totalPages) {
          throw new Error("Injected failure part-way through copying into the live mirror (test only).");
        }
        if (remainingPages < lastRemaining) {
          lastRemaining = remainingPages;
          lastProgressAt = Date.now();
        } else if (Date.now() - lastProgressAt > stallMs) {
          throw new Error(`Another program kept the live mirror locked for ${Math.round(stallMs / 1000)} s, so the handover was abandoned and rolled back.`);
        }
        return pagesPerStep;
      }
    });
  } finally {
    source.close();
  }
}

export class PromotionFailedError extends Error {
  readonly manifest: CandidateManifest;
  constructor(message: string, manifest: CandidateManifest) {
    super(message);
    this.name = "PromotionFailedError";
    this.manifest = manifest;
  }
}

export type PromotionStage =
  | "verifying-candidate"
  | "saving-previous-mirror"
  | "copying"
  | "verifying-live"
  | "restoring-previous"
  | "cleaning-up";

export async function promoteValidatedCandidate(
  manifest: CandidateManifest,
  hooks: { onStage?: (stage: PromotionStage) => void; injectFailure?: "copy" | "verify" } = {}
): Promise<CandidateManifest> {
  closeDb();
  const started = Date.now();
  const liveDbPath = ensureCompanyStorage(manifest.companyName).dbPath;
  const sourcePath = candidateDbPath(manifest);
  const safetyCopy = `${liveDbPath}.last-good-${manifest.candidateId}`;
  const removeSafetyCopy = () => {
    for (const suffix of ["", "-wal", "-shm"]) removeIfExists(`${safetyCopy}${suffix}`);
  };
  if (!VALIDATED_STATES.includes(manifest.state)) {
    throw new Error(`Candidate ${manifest.candidateId} is ${manifest.state}; only a validated candidate can be handed over.`);
  }
  if (!fs.existsSync(sourcePath)) {
    throw new Error(`Candidate database ${manifest.dbFile} is missing, so there is nothing to hand over.`);
  }

  let current = manifest.state === "promoting" ? manifest : transitionCandidate(manifest, "promoting", { note: "handover started" });
  let previousMirrorAtRisk = false;
  try {
    hooks.onStage?.("verifying-candidate");
    if (!integrityStillValid(manifest.integrity, candidateFileStat(sourcePath))) {
      const candidateCheck = quickCheck(sourcePath);
      if (candidateCheck !== "ok") throw new Error(`The candidate failed SQLite's quick check: ${candidateCheck}`);
    }
    if (readMirrorGeneration(sourcePath) !== manifest.candidateId) {
      throw new Error("The candidate database does not carry its own generation marker.");
    }
    const expected = mirrorCounts(sourcePath, manifest.companyName);
    for (const [table, count] of Object.entries(manifest.validatedCounts || {})) {
      if (expected[table] !== count) {
        throw new Error(`The candidate's ${table} changed after validation: ${count} validated, ${expected[table]} now.`);
      }
    }

    const liveExisted = fs.existsSync(liveDbPath);
    const previousGeneration = liveExisted ? readMirrorGeneration(liveDbPath) : "";
    const previousCounts = liveExisted ? mirrorCounts(liveDbPath, manifest.companyName) : {};
    if (previousGeneration !== manifest.candidateId) {
      if (liveExisted) {
        hooks.onStage?.("saving-previous-mirror");
        removeSafetyCopy();
        await copyDatabaseThroughSqlite(liveDbPath, safetyCopy);
      }
      hooks.onStage?.("copying");
      await copyDatabaseThroughSqlite(sourcePath, liveDbPath, hooks.injectFailure === "copy");
      checkpointQuietly(liveDbPath);
    }

    hooks.onStage?.("verifying-live");
    const liveGeneration = readMirrorGeneration(liveDbPath);
    const actual = mirrorCounts(liveDbPath, manifest.companyName);
    const sameCounts = (left: Record<string, number>, right: Record<string, number>) =>
      [...new Set([...Object.keys(left), ...Object.keys(right)])].every((table) => left[table] === right[table]);
    if (liveGeneration !== manifest.candidateId || !sameCounts(expected, actual) || hooks.injectFailure === "verify") {
      const unchanged = liveExisted && hooks.injectFailure !== "verify" && liveGeneration === previousGeneration && sameCounts(previousCounts, actual);
      if (unchanged) {
        throw new Error("The copy did not commit -- another program was holding the live mirror's write lock -- so the live mirror is unchanged.");
      }
      const why = liveGeneration !== manifest.candidateId
        ? `it carries generation ${liveGeneration || "none"}`
        : hooks.injectFailure === "verify" ? "verification was forced to fail (test only)" : "its row counts differ";
      if (fs.existsSync(safetyCopy)) {
        hooks.onStage?.("restoring-previous");
        try {
          await copyDatabaseThroughSqlite(safetyCopy, liveDbPath);
          checkpointQuietly(liveDbPath);
        } catch (restoreError) {
          previousMirrorAtRisk = true;
          throw new Error(`The live mirror did not match the candidate after the handover (${why}), and putting the previous mirror back failed: ${errorMessage(restoreError)}. The previous mirror is still saved as ${path.basename(safetyCopy)}.`);
        }
        const restoredGeneration = readMirrorGeneration(liveDbPath);
        if (restoredGeneration !== previousGeneration || !sameCounts(previousCounts, mirrorCounts(liveDbPath, manifest.companyName))) {
          previousMirrorAtRisk = true;
          throw new Error(`The live mirror did not match the candidate after the handover (${why}), and putting the previous mirror back could not be confirmed. The previous mirror is still saved as ${path.basename(safetyCopy)}.`);
        }
      }
      throw new Error(`The live mirror did not match the candidate after the handover (${why}); the previous mirror was put back and confirmed.`);
    }

    hooks.onStage?.("cleaning-up");
    current = recordPromotionAttempt(current, { ok: true, durationMs: Date.now() - started });
    current = transitionCandidate(current, "promoted", { note: "live mirror verified against the candidate", validatedCounts: actual });
    removeSafetyCopy();
    removeCandidate(current, "verified-promotion");
    return current;
  } catch (error) {
    const message = errorMessage(error);
    current = recordPromotionAttempt(current, { ok: false, durationMs: Date.now() - started, error: message });
    current = transitionCandidate(current, "promotion_failed", { lastError: message, note: "handover failed; candidate kept for retry" });
    // The saved previous mirror goes only when the live mirror is known to be
    // the previous one again. If the handover committed and could not be
    // verified, or putting it back failed, it stays.
    let liveIsPrevious = false;
    try {
      liveIsPrevious = readMirrorGeneration(liveDbPath) !== manifest.candidateId;
    } catch {
      liveIsPrevious = false;
    }
    if (liveIsPrevious && !previousMirrorAtRisk) removeSafetyCopy();
    throw new PromotionFailedError(`The validated candidate was kept and can be handed over again without syncing. ${message}`, current);
  }
}

export function resetCompanyFreshSlate(companyName: string): CompanyStorageInfo {
  const info = resetCompanyDatabase(companyName);
  resetCompanyGeneratedFiles(companyName);
  return info;
}

export function resetCompanyFreshSlateInPlace(companyName: string): { info: CompanyStorageInfo; deletedRows: number; vacuumed: boolean } {
  const info = useCompanyDatabase(companyName);
  const db = getDb();
  let deletedRows = 0;
  const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as Array<{ name: string }>)
    .map((row) => row.name)
    .filter((name) => name !== "companies");

  db.transaction(() => {
    // Company-owned mirror tables use ON DELETE CASCADE. Tables used for sync
    // diagnostics/indexes are then cleared explicitly by company_name.
    deletedRows += db.prepare("DELETE FROM companies WHERE company_name = ?").run(companyName).changes;
    for (const table of tables) {
      const columns = new Set((db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((column) => column.name));
      if (columns.has("company_name")) {
        deletedRows += db.prepare(`DELETE FROM ${table} WHERE company_name = ?`).run(companyName).changes;
      }
    }
  })();

  let vacuumed = false;
  try {
    db.pragma("wal_checkpoint(TRUNCATE)");
    db.exec("VACUUM");
    vacuumed = true;
  } catch {
    // Deleted pages remain reusable by the new full sync even when an external
    // read-only process prevents immediate file compaction.
  }
  resetCompanyGeneratedFiles(companyName);
  return { info: ensureCompanyStorage(companyName), deletedRows, vacuumed };
}

export function listCompanyStorages(): CompanyStorageInfo[] {
  const companiesDir = path.join(avatarDataRoot(), "companies");
  if (!fs.existsSync(companiesDir)) return [];
  return fs
    .readdirSync(companiesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const companyDir = path.join(companiesDir, entry.name);
      const metadataPath = path.join(companyDir, "company.json");
      let companyName = entry.name;
      try {
        companyName = JSON.parse(fs.readFileSync(metadataPath, "utf8")).companyName || companyName;
      } catch {
        // Folder name is a safe fallback for older company folders.
      }
      return companyStorage(companyName);
    });
}
