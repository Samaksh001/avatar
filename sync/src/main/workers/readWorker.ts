// Here they can take as long as the disk needs. Mirrors are opened read-only
// (no migration, no checkpoint -- the sync writing them is never in the way)
// and closed after every request, so a fresh sync can always swap a company's
// file; see readWorkerClient.ts for how a handover stops this thread first.
import { parentPort } from "node:worker_threads";
import { closeDb, useReadOnlyDatabases } from "../db/database";
import { runDbRead, type DbReadOp } from "../ipc/dbQueryHandlers";

useReadOnlyDatabases();

type Request = { id: number; op: DbReadOp; input: unknown };

parentPort?.on("message", (request: Request) => {
  try {
    const result = runDbRead(request.op, request.input);
    parentPort?.postMessage({ id: request.id, ok: true, result });
  } catch (error) {
    parentPort?.postMessage({ id: request.id, ok: false, error: error instanceof Error ? error.message : String(error) });
  } finally {
    try {
      closeDb();
    } catch {
      // A read-only close cannot lose anything.
    }
  }
});
