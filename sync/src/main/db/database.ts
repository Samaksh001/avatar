import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import type Database from "better-sqlite3";
import type { app as ElectronApp } from "electron";
import { runMigrations } from "./migrations";

type BetterSqlite3Constructor = new (filename: string) => Database.Database;

const requireNative = createRequire(__filename);
let db: Database.Database | null = null;
let dbPathOverride: string | null = null;
let betterSqlite3: BetterSqlite3Constructor | null = null;
let dbAccessSuspendedReason = "";

function getBetterSqlite3(): BetterSqlite3Constructor {
  if (!betterSqlite3) {
    betterSqlite3 = requireNative("better-sqlite3") as BetterSqlite3Constructor;
  }
  return betterSqlite3;
}

export function setDbPathOverride(dbPath: string): void {
  dbPathOverride = dbPath;
}

export function getDbPath(): string {
  if (dbPathOverride) {
    return dbPathOverride;
  }
  // No company selected. Every real caller sets an override first --
  // useCompanyDatabase() does, the sync worker does, the CLI does -- so
  // reaching here means something asked for "the database" without saying
  // whose, and whatever it writes will belong to no company and be read by
  // nothing.
  //
  // Pointing the fallback at its own obviously-named file makes the old one
  // unreferenced by construction, and makes anything that does land here
  // visible as the mistake it is instead of hidden inside a real-looking
  // database. Deliberately still a working path: throwing here would turn a
  // latent mistake into an outage.
  //
  // Lazy require on purpose: this module is also loaded inside a
  // worker_threads.Worker, where "electron" is not resolvable. The worker
  // always sets an override first, so this line only runs on the main process.
  const { app } = require("electron") as { app: typeof ElectronApp };
  return path.join(app.getPath("userData"), "no-company-selected.db");
}

export function setDbAccessSuspended(reason?: string): void {
  dbAccessSuspendedReason = reason?.trim() || "";
}

export function dbAccessSuspendedMessage(): string {
  return dbAccessSuspendedReason;
}

// The window's reads run in their own thread (workers/readWorker.ts) and only
// ever read: that thread opens each mirror read-only, never migrates it and
// never checkpoints it, so it cannot get in the way of the sync writing.
let readOnly = false;
export function useReadOnlyDatabases(): void {
  readOnly = true;
}

export function getDb(): Database.Database {
  if (dbAccessSuspendedReason) {
    throw new Error(dbAccessSuspendedReason);
  }
  if (!db && readOnly) {
    db = openStandaloneDatabase(getDbPath(), { readonly: true, fileMustExist: true });
    db.pragma("busy_timeout = 5000");
  }
  if (!db) {
    const DatabaseConstructor = getBetterSqlite3();
    fs.mkdirSync(path.dirname(getDbPath()), { recursive: true });
    db = new DatabaseConstructor(getDbPath());
    db.pragma("busy_timeout = 30000");
    db.pragma("journal_mode = WAL");
    db.pragma("foreign_keys = ON");
    runMigrations(db);
  }
  return db;
}

// Some jobs have to open a database that is not "the" current one: promoting a
// validated fresh-sync candidate copies pages out of it, and restoring the
// previous mirror copies pages back. They need the same native constructor
// without disturbing the module-level handle, so they ask for it here rather
// than requiring better-sqlite3 a second time.
export function openStandaloneDatabase(
  filePath: string,
  options?: { readonly?: boolean; fileMustExist?: boolean }
): Database.Database {
  const DatabaseConstructor = getBetterSqlite3() as unknown as new (
    filename: string,
    options?: unknown
  ) => Database.Database;
  return new DatabaseConstructor(filePath, options);
}

export function closeDb(): void {
  if (!db) return;

  const openDb = db;
  db = null;
  if (readOnly) {
    if (openDb.open) openDb.close();
    return;
  }
  try {
    if (openDb.open) {
      openDb.pragma("busy_timeout = 1000");
      openDb.pragma("wal_checkpoint(TRUNCATE)");
      openDb.close();
    }
  } catch (error) {
    if (openDb.open) {
      try {
        openDb.close();
      } catch {
        // Preserve the original close/checkpoint error.
      }
    }
    throw error;
  }
}
