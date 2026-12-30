import fs from "node:fs";
import { getDb, openStandaloneDatabase } from "../db/database";
import { companyStorage, useCompanyDatabase } from "./companyStorage";

export type Coverage = { fromDate: string; toDate: string };

// Is this company ready to be synced automatically at all -- one completed
// full sync, and voucher coverage recorded against it? useCompanyDatabase also
// checks that the file holds no other company's rows, as before every sync.
export function readCoverage(companyName: string): Coverage | null {
  if (!fs.existsSync(companyStorage(companyName).dbPath)) return null;
  useCompanyDatabase(companyName);
  const db = getDb();
  // This handle is read-only, so it creates nothing: a file that was never
  // synced has no tables yet, which is "not ready", not a failure.
  const tables = db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name IN ('sync_runs', 'sync_coverage')").get() as { n: number };
  if (tables.n < 2) return null;
  const hasSuccessfulFull = Boolean(db.prepare(`
    SELECT 1 AS found FROM sync_runs
    WHERE company_name = ? AND sync_type = 'staged-full' AND status = 'success'
    ORDER BY id DESC LIMIT 1
  `).get(companyName));
  if (!hasSuccessfulFull) return null;
  const row = db.prepare(`
    SELECT MIN(from_date) AS from_date, MAX(to_date) AS to_date
    FROM sync_coverage
    WHERE company_name = ? AND entity_type = 'vouchers' AND status = 'success'
  `).get(companyName) as { from_date?: string | null; to_date?: string | null } | undefined;
  if (!row?.from_date || !row.to_date) return null;
  return { fromDate: row.from_date, toDate: row.to_date };
}

// When a mirror_meta value was saved, and whether it holds the given text.
export function readMetaStamp(input: { companyName: string; key: string; holds: string }): { updatedAt: string; holds: boolean } | null {
  const dbPath = companyStorage(input.companyName).dbPath;
  if (!fs.existsSync(dbPath)) return null;
  const db = openStandaloneDatabase(dbPath, { readonly: true, fileMustExist: true });
  try {
    db.pragma("busy_timeout = 5000");
    const row = db.prepare("SELECT updated_at, instr(value, ?) AS current FROM mirror_meta WHERE key = ?").get(input.holds, input.key) as { updated_at?: string; current?: number } | undefined;
    return { updatedAt: row?.updated_at || "", holds: Boolean(row?.current) };
  } finally {
    db.close();
  }
}

export type PersistedRun = {
  id: number;
  company_name: string;
  sync_type: string;
  status: string;
  started_at: string;
  finished_at: string;
  error_message: string;
  batch_count: number;
  successful_batches: number;
  partial_batches: number;
  failed_batches: number;
  skipped_batches: number;
  saved_rows_in_run: number;
  date_from: string;
  date_to: string;
};

export function readSyncRuns(input: { companyName: string; limit: number }): PersistedRun[] {
  const dbPath = companyStorage(input.companyName).dbPath;
  if (!fs.existsSync(dbPath)) return [];
  const db = openStandaloneDatabase(dbPath, { readonly: true, fileMustExist: true });
  try {
    db.pragma("busy_timeout = 5000");
    return db.prepare(`
    SELECT r.id, r.company_name, r.sync_type, r.status, r.started_at,
           COALESCE(r.finished_at, '') AS finished_at,
           COALESCE(r.error_message, '') AS error_message,
           COUNT(b.id) AS batch_count,
           SUM(CASE WHEN b.status = 'success' THEN 1 ELSE 0 END) AS successful_batches,
           SUM(CASE WHEN b.status IN ('partial', 'heavy') THEN 1 ELSE 0 END) AS partial_batches,
           SUM(CASE WHEN b.status = 'failed' THEN 1 ELSE 0 END) AS failed_batches,
           SUM(CASE WHEN b.status = 'skipped' THEN 1 ELSE 0 END) AS skipped_batches,
           COALESCE(SUM(b.saved_count), 0) AS saved_rows_in_run,
           COALESCE(MIN(NULLIF(b.date_from, '')), '') AS date_from,
           COALESCE(MAX(NULLIF(b.date_to, '')), '') AS date_to
    FROM sync_runs r
    LEFT JOIN sync_batches b ON b.run_id = r.id
    WHERE r.company_name = ?
    GROUP BY r.id
    ORDER BY r.id DESC
    LIMIT ?
  `).all(input.companyName, input.limit) as PersistedRun[];
  } finally {
    db.close();
  }
}
