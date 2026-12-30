import { ipcMain } from "electron";
import type { AppLogger } from "../logs/logger";
import {
  dryRunSalesOrderExport,
  getSalesOrderExportCapabilities,
  getSalesOrderExportLogs,
  pushSalesOrderExport
} from "../export/salesOrderExport";

export function registerSalesOrderExportHandlers(logger: AppLogger): void {
  ipcMain.handle("salesOrderExport:capabilities", () => getSalesOrderExportCapabilities());
  ipcMain.handle("salesOrderExport:logs", (_event, companyName?: string) => getSalesOrderExportLogs(companyName));
  ipcMain.handle("salesOrderExport:dryRun", (_event, input: unknown) => {
    logger.info("Sales Order export dry-run requested.");
    return dryRunSalesOrderExport(input);
  });
  ipcMain.handle("salesOrderExport:push", async (_event, input: unknown) => {
    logger.info("Sales Order export push requested.");
    return pushSalesOrderExport(input);
  });
}
