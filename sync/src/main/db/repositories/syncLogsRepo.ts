import type Database from "better-sqlite3";
import { nowIso } from "./repoUtils";

export type SyncLogInput = {
  companyName: string;
  syncType: string;
  entityType: string;
  status: string;
  startedAt?: string;
  finishedAt?: string;
  recordsFetched?: number;
  recordsInserted?: number;
  recordsUpdated?: number;
  recordsFailed?: number;
  errorMessage?: string;
  details?: unknown;
};

export function addSyncLog(db: Database.Database, input: SyncLogInput): void {
  db.prepare(`
    INSERT INTO sync_logs (
      company_name, sync_type, entity_type, status, started_at, finished_at,
      records_fetched, records_inserted, records_updated, records_failed, error_message, details_json
    ) VALUES (
      @companyName, @syncType, @entityType, @status, @startedAt, @finishedAt,
      @recordsFetched, @recordsInserted, @recordsUpdated, @recordsFailed, @errorMessage, @detailsJson
    )
  `).run({
    companyName: input.companyName,
    syncType: input.syncType,
    entityType: input.entityType,
    status: input.status,
    startedAt: input.startedAt || nowIso(),
    finishedAt: input.finishedAt || nowIso(),
    recordsFetched: input.recordsFetched || 0,
    recordsInserted: input.recordsInserted || 0,
    recordsUpdated: input.recordsUpdated || 0,
    recordsFailed: input.recordsFailed || 0,
    errorMessage: input.errorMessage || "",
    detailsJson: JSON.stringify(input.details || {})
  });
}
