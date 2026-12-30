import { ipcMain } from "electron";
import { z } from "zod";
import type { AppLogger } from "../logs/logger";
import { runWorkerTask } from "../workers/runWorker";
import type { StagedSyncResult } from "../staged/stagedSync";
import { closeDb } from "../db/database";
import { useCompanyDatabase } from "../storage/companyStorage";
import { isValidTallyDate } from "../staged/syncSafety";
import { saveSettings } from "../config/settingsStore";

const syncInputSchema = z.object({
  ip: z.string().trim().min(1).default("localhost"),
  port: z.coerce.number().int().positive().default(9000),
  companyName: z.string().trim().min(1),
  fromDate: z.string().trim().refine(isValidTallyDate, "From date must be YYYYMMDD."),
  toDate: z.string().trim().refine(isValidTallyDate, "To date must be YYYYMMDD."),
  batchSize: z.coerce.number().int().min(1).max(5000).default(2000)
}).refine((value) => value.fromDate <= value.toDate, { message: "From date must be on or before To date.", path: ["toDate"] });

export function registerSyncHandlers(logger: AppLogger): void {
  ipcMain.handle("sync:full", async (event, input: unknown) => {
    const params = syncInputSchema.parse(input);
    useCompanyDatabase(params.companyName);
    closeDb();
    logger.info(`Routing legacy full sync request through the staged atomic full-sync engine for ${params.companyName}`);
    try {
      const result = await runWorkerTask<StagedSyncResult>("staged-sync", { input: params, mode: "full", freshReset: true }, (progress) => {
        if (!event.sender.isDestroyed()) event.sender.send("sync:progress", progress);
      });
      if (result.status === "success") saveSettings({ ...params, selectedCompany: params.companyName, lastSyncTime: new Date().toISOString() });
      return result;
    } finally {
      useCompanyDatabase(params.companyName);
    }
  });

  ipcMain.handle("sync:incremental", async (event, input: unknown) => {
    const params = syncInputSchema.parse(input);
    useCompanyDatabase(params.companyName);
    closeDb();
    logger.info(`Routing legacy incremental request through the staged checkpoint engine for ${params.companyName}`);
    try {
      const result = await runWorkerTask<StagedSyncResult>("staged-sync", { input: params, mode: "incremental", freshReset: false }, (progress) => {
        if (!event.sender.isDestroyed()) event.sender.send("sync:progress", progress);
      });
      if (result.status === "success") saveSettings({ ...params, selectedCompany: params.companyName, lastSyncTime: new Date().toISOString() });
      return result;
    } finally {
      useCompanyDatabase(params.companyName);
    }
  });
}
