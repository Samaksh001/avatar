import { ipcMain, type IpcMainInvokeEvent } from "electron";
import { z } from "zod";
import type { StagedSyncResult } from "../staged/stagedSync";
import type { AppLogger } from "../logs/logger";
import { useCompanyDatabase } from "../storage/companyStorage";
import { closeDb } from "../db/database";
import { runWorkerTask } from "../workers/runWorker";
import { isValidTallyDate } from "../staged/syncSafety";
import { saveSettings } from "../config/settingsStore";
import { discardBridgeCandidate, listBridgeCandidates } from "../export/localSyncControl";

const tallyDateSchema = z.string().trim().refine(isValidTallyDate, "Date must be a real calendar date in YYYYMMDD format.");

const stagedInputSchema = z.object({
  ip: z.string().trim().min(1).default("localhost"),
  port: z.coerce.number().int().positive().default(9000),
  companyName: z.string().trim().min(1),
  fromDate: tallyDateSchema,
  toDate: tallyDateSchema,
  batchSize: z.coerce.number().int().min(1).max(10000).default(500)
}).refine((value) => value.fromDate <= value.toDate, {
  message: "From date must be on or before To date.",
  path: ["toDate"]
});

const voucherDateRangeSchema = z.intersection(stagedInputSchema, z.object({
  voucherTypes: z.array(z.string().trim().min(1)).default([]),
  forceResync: z.boolean().default(false)
}));

const candidateSchema = z.object({
  companyName: z.string().trim().min(1),
  candidateId: z.string().trim().min(1)
});

export function registerStagedSyncHandlers(logger: AppLogger): void {
  const runInWorker = async (
    event: IpcMainInvokeEvent,
    params: z.infer<typeof stagedInputSchema>,
    mode: "master" | "transactions" | "reports" | "full" | "incremental",
    freshReset = false
  ): Promise<StagedSyncResult> => {
    closeDb();
    try {
      const result = await runWorkerTask<StagedSyncResult>("staged-sync", { input: params, mode, freshReset }, (progress) => {
        if (!event.sender.isDestroyed()) event.sender.send("sync:progress", progress);
      });
      if (result.status === "success") {
        saveSettings({
          ip: params.ip,
          port: params.port,
          selectedCompany: params.companyName,
          lastSyncTime: new Date().toISOString()
        });
      }
      return result;
    } finally {
      useCompanyDatabase(params.companyName);
    }
  };

  ipcMain.handle("staged:syncMaster", async (event, input: unknown) => {
    const params = stagedInputSchema.parse(input);
    useCompanyDatabase(params.companyName);
    logger.info(`Starting staged master sync for ${params.companyName}`);
    return runInWorker(event, params, "master");
  });

  ipcMain.handle("staged:syncTransactions", async (event, input: unknown) => {
    const params = stagedInputSchema.parse(input);
    useCompanyDatabase(params.companyName);
    logger.info(`Starting staged transaction sync for ${params.companyName}`);
    return runInWorker(event, params, "transactions");
  });

  ipcMain.handle("staged:syncReports", async (event, input: unknown) => {
    const params = stagedInputSchema.parse(input);
    useCompanyDatabase(params.companyName);
    logger.info(`Starting staged report sync for ${params.companyName}`);
    return runInWorker(event, params, "reports");
  });

  ipcMain.handle("staged:syncFull", async (event, input: unknown) => {
    const params = stagedInputSchema.parse(input);
    useCompanyDatabase(params.companyName);
    logger.info(`Starting staged full sync worker for ${params.companyName} through a recorded candidate database`);
    return runInWorker(event, params, "full", true);
  });

  ipcMain.handle("staged:syncIncremental", async (event, input: unknown) => {
    const params = stagedInputSchema.parse(input);
    useCompanyDatabase(params.companyName);
    logger.info(`Starting staged incremental sync for ${params.companyName}`);
    return runInWorker(event, params, "incremental");
  });

  ipcMain.handle("staged:syncVoucherDateRange", async (_event, input: unknown) => {
    const params = voucherDateRangeSchema.parse(input);
    useCompanyDatabase(params.companyName);
    logger.info(`Starting bounded voucher date-range sync for ${params.companyName}: ${params.fromDate}-${params.toDate}`);
    closeDb();
    try {
      return await runWorkerTask<StagedSyncResult>("voucher-date-range", params);
    } finally {
      useCompanyDatabase(params.companyName);
    }
  });

  // Full-sync candidates kept on disk (storage/syncCandidate.ts): what exists,
  // handing a validated one over without Tally, and discarding one when a
  // person asks to.
  ipcMain.handle("staged:listCandidates", (_event, companyName: unknown) => {
    const name = z.string().trim().min(1).parse(companyName);
    return listBridgeCandidates(name).payload;
  });

  ipcMain.handle("staged:handOverCandidate", async (event, input: unknown) => {
    const params = candidateSchema.parse(input);
    useCompanyDatabase(params.companyName);
    logger.info(`Handing over validated candidate ${params.candidateId} for ${params.companyName}`);
    closeDb();
    try {
      return await runWorkerTask<{ state: string; promotionMs: number }>("promote-candidate", params, (progress) => {
        if (!event.sender.isDestroyed()) event.sender.send("sync:progress", progress);
      });
    } finally {
      useCompanyDatabase(params.companyName);
    }
  });

  ipcMain.handle("staged:discardCandidate", (_event, input: unknown) => {
    const params = candidateSchema.parse(input);
    logger.info(`Discarding candidate ${params.candidateId} for ${params.companyName} at the user's request`);
    return discardBridgeCandidate({ ...params, confirm: true }).payload;
  });
}
