import { ipcMain } from "electron";
import { z } from "zod";
import { fetchCompanies, fetchLedgers, fetchStockItems, fetchVouchers, testTallyConnection } from "./tally/tallyClient";
import { getSettings, saveSettings } from "./config/settingsStore";
import type { AppLogger } from "./logs/logger";
import type { BasicDataResult } from "./tally/tallyTypes";
import { registerSyncHandlers } from "./ipc/syncHandlers";
import { registerDbQueryHandlers } from "./ipc/dbQueryHandlers";
import { registerDebugHandlers } from "./ipc/debugHandlers";
import { registerStagedSyncHandlers } from "./ipc/stagedSyncHandlers";
import { registerSalesOrderExportHandlers } from "./ipc/salesOrderExportHandlers";
import { registerSetupHandlers } from "./ipc/setupHandlers";
import { requestStopWorkerTask, runExclusiveMainProcessTallyTask } from "./workers/runWorker";
import { automaticSyncStatus, syncCompanyNow } from "./sync/automaticSyncScheduler";
import { quickSettings } from "./sync/quickStatus";

const connectionSchema = z.object({
  ip: z.string().trim().min(1).default("localhost"),
  port: z.coerce.number().int().positive().default(9000)
});

const basicDataSchema = connectionSchema.extend({
  companyName: z.string().trim().min(1, "Select a company before fetching data."),
  fromDate: z.string().optional(),
  toDate: z.string().optional()
});

export function registerIpcHandlers(logger: AppLogger): void {
  registerSyncHandlers(logger);
  registerDbQueryHandlers(logger);
  registerDebugHandlers(logger);
  registerStagedSyncHandlers(logger);
  registerSalesOrderExportHandlers(logger);
  registerSetupHandlers(logger);

  // Stop a running sync. Answers at once; the sync itself stops between
  // batches, because a Tally request cannot be cancelled once sent.
  ipcMain.handle("sync:stop", () => {
    const outcome = requestStopWorkerTask();
    logger.info(`Stop requested: ${outcome.reason}`);
    return outcome;
  });

  ipcMain.handle("home:status", () => {
    const settings = quickSettings();
    return { ...automaticSyncStatus(), ip: settings.ip, port: settings.port };
  });
  ipcMain.handle("home:syncNow", (_event, companyName: unknown) => syncCompanyNow(String(companyName || ""), logger));

  ipcMain.handle("settings:get", () => getSettings());

  ipcMain.handle("settings:save", (_event, settings: unknown) => {
    return saveSettings(settings);
  });

  ipcMain.handle("tally:testConnection", async (_event, input: unknown) => {
    const params = connectionSchema.parse(input);
    return runExclusiveMainProcessTallyTask("Tally connection test", async () => {
      logger.info(`Testing Tally connection at ${params.ip}:${params.port}`);
      const result = await testTallyConnection(params.ip, params.port);
      logger.info(result.connected ? "Tally connection successful" : `Tally connection failed: ${result.message}`);
      return result;
    });
  });

  ipcMain.handle("tally:fetchCompanies", async (_event, input: unknown) => {
    const params = connectionSchema.parse(input);
    return runExclusiveMainProcessTallyTask("Tally company refresh", () => fetchCompanies(params.ip, params.port));
  });

  ipcMain.handle("tally:fetchBasicData", async (_event, input: unknown): Promise<BasicDataResult> => {
    const params = basicDataSchema.parse(input);
    return runExclusiveMainProcessTallyTask("basic Tally preview", async () => {
      logger.info(`Fetching read-only basic data for company ${params.companyName}`);

      const companies = await fetchCompanies(params.ip, params.port);
      const ledgers = await fetchLedgers(params.ip, params.port, params.companyName);
      const stockItems = await fetchStockItems(params.ip, params.port, params.companyName);
      const vouchers = await fetchVouchers(params.ip, params.port, params.companyName, params.fromDate, params.toDate);

      const result: BasicDataResult = {
        companyName: params.companyName,
        fetchedAt: new Date().toISOString(),
        companies,
        ledgers,
        stockItems,
        vouchers
      };

      saveSettings({
        ip: params.ip,
        port: params.port,
        selectedCompany: params.companyName,
        lastSyncTime: result.fetchedAt
      });
      logger.info(`Fetched in-memory basic preview for ${params.companyName}; the SQLite mirror remains the only persisted data source.`);

      return result;
    });
  });
}
