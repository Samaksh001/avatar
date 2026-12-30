import { closeDb, getDb } from "../db/database";
import { listCompanyStorages, readMirrorGeneration, recoverCompanyStorageArtifacts, useCompanyDatabase } from "../storage/companyStorage";
import { protectedCandidateIds, recoverCandidatesAtStartup } from "../storage/syncCandidate";

export type SyncRecoverySummary = {
  companiesChecked: number;
  runsRecovered: number;
  batchesRecovered: number;
  orphanFilesRemoved: number;
  orphanBytesRemoved: number;
  lastGoodDatabasesRestored: number;
  candidatesInterrupted: number;
  candidatesKept: number;
  errors: string[];
};

export function recoverInterruptedSyncs(): SyncRecoverySummary {
  const summary: SyncRecoverySummary = {
    companiesChecked: 0,
    runsRecovered: 0,
    batchesRecovered: 0,
    orphanFilesRemoved: 0,
    orphanBytesRemoved: 0,
    lastGoodDatabasesRestored: 0,
    candidatesInterrupted: 0,
    candidatesKept: 0,
    errors: []
  };
  const now = new Date().toISOString();
  const reason = "The app or computer stopped before this sync finished. The run was recovered at startup and its temporary ALTERID checkpoint was discarded.";

  for (const storage of listCompanyStorages()) {
    summary.companiesChecked += 1;
    try {
      // Candidates first: deciding an interrupted handover needs the live
      // mirror's generation marker before anything else touches the folder.
      const candidates = recoverCandidatesAtStartup(storage.companyName, readMirrorGeneration(storage.dbPath));
      summary.candidatesInterrupted += candidates.interrupted;
      summary.candidatesKept += candidates.kept;
      const fileRecovery = recoverCompanyStorageArtifacts(storage.companyName, protectedCandidateIds(storage.companyName));
      summary.orphanFilesRemoved += fileRecovery.orphanFilesRemoved;
      summary.orphanBytesRemoved += fileRecovery.orphanBytesRemoved;
      summary.lastGoodDatabasesRestored += fileRecovery.restoredLastGoodDatabase ? 1 : 0;
      useCompanyDatabase(storage.companyName);
      const db = getDb();
      db.transaction(() => {
        summary.batchesRecovered += db.prepare(`
          UPDATE sync_batches
          SET status = 'failed', request_finished_at = COALESCE(NULLIF(request_finished_at, ''), ?),
            failed_count = CASE WHEN failed_count > 0 THEN failed_count ELSE 1 END,
            error_message = CASE WHEN COALESCE(error_message, '') = '' THEN ? ELSE error_message END,
            updated_at = ?
          WHERE status = 'running'
        `).run(now, reason, now).changes;
        summary.runsRecovered += db.prepare(`
          UPDATE sync_runs
          SET status = 'failed', finished_at = COALESCE(NULLIF(finished_at, ''), ?),
            error_message = CASE WHEN COALESCE(error_message, '') = '' THEN ? ELSE error_message END
          WHERE status = 'running'
        `).run(now, reason).changes;
        db.prepare(`
          UPDATE sync_state
          SET temp_alter_id = last_committed_alter_id, updated_at = ?
          WHERE temp_alter_id <> last_committed_alter_id
        `).run(now);
      })();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      summary.errors.push(`${storage.companyName}: ${message}`);
    } finally {
      closeDb();
    }
  }
  return summary;
}
