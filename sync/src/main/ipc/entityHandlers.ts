import { ipcMain, shell } from "electron";
import { z } from "zod";
import { coreEntities, reportEntities, syncEntities, syncSingleEntity, transactionEntities } from "../entities/entitySync";
import type { EntityName } from "../entities/entityXml";
import type { AppLogger } from "../logs/logger";
import { assertWorkerTaskIdle } from "../workers/runWorker";

const entitySchema = z.enum([
  "companies",
  "ledger_groups",
  "ledgers",
  "stock_groups",
  "stock_categories",
  "units",
  "godowns",
  "voucher_types",
  "price_levels",
  "cost_categories",
  "cost_centres",
  "currencies",
  "budgets",
  "stock_items",
  "ledger_report_balances",
  "receivables",
  "payables",
  "vouchers",
  "voucher_items",
  "bill_references",
  "stock_batches",
  "trial_balance",
  "stock_summary",
  "sales_orders",
  "purchase_orders",
  "purchase_order_items"
]);

const inputSchema = z.object({
  entity: entitySchema.optional(),
  ip: z.string().trim().min(1).default("localhost"),
  port: z.coerce.number().int().positive().default(9000),
  companyName: z.string().trim().default(""),
  fromDate: z.string().optional(),
  toDate: z.string().optional(),
  batchSize: z.coerce.number().int().min(1).max(5000).default(2000)
});

export function registerEntityHandlers(logger: AppLogger): void {
  const registerTallyGetter = (channel: string, entity: EntityName) => {
    ipcMain.handle(channel, async (_event, input: unknown) => {
      assertWorkerTaskIdle(`run ${channel}`);
      const params = inputSchema.parse(input);
      logger.info(`${channel} for ${params.companyName}`);
      return syncSingleEntity(entity, params);
    });
  };

  ipcMain.handle("entity:test", async (_event, input: unknown) => {
    assertWorkerTaskIdle("test an entity request");
    const params = inputSchema.extend({ entity: entitySchema }).parse(input);
    logger.info(`Testing entity ${params.entity} for ${params.companyName}`);
    return syncSingleEntity(params.entity as EntityName, params);
  });

  ipcMain.handle("entity:syncCore", async (_event, input: unknown) => {
    assertWorkerTaskIdle("run legacy core entity sync");
    const params = inputSchema.parse(input);
    logger.info(`Syncing core entities for ${params.companyName}`);
    return syncEntities(coreEntities, params);
  });

  ipcMain.handle("entity:syncTransactions", async (_event, input: unknown) => {
    assertWorkerTaskIdle("run legacy transaction entity sync");
    const params = inputSchema.parse(input);
    logger.info(`Syncing transaction entities for ${params.companyName}`);
    return syncEntities(transactionEntities, params);
  });

  ipcMain.handle("entity:syncReports", async (_event, input: unknown) => {
    assertWorkerTaskIdle("run legacy report entity sync");
    const params = inputSchema.parse(input);
    logger.info(`Syncing report entities for ${params.companyName}`);
    return syncEntities(reportEntities, params);
  });

  ipcMain.handle("diagnostics:openDebugFolder", async (_event, debugDir: unknown) => {
    const parsed = z.string().min(1).parse(debugDir);
    return shell.openPath(parsed);
  });

  registerTallyGetter("tally:getCompanies", "companies");
  registerTallyGetter("tally:getLedgers", "ledgers");
  registerTallyGetter("tally:getLedgerGroups", "ledger_groups");
  registerTallyGetter("tally:getStockItems", "stock_items");
  registerTallyGetter("tally:getStockGroups", "stock_groups");
  registerTallyGetter("tally:getStockCategories", "stock_categories");
  registerTallyGetter("tally:getUnits", "units");
  registerTallyGetter("tally:getVouchers", "vouchers");
  registerTallyGetter("tally:getVoucherAlterIds", "vouchers");
  registerTallyGetter("tally:getVoucherAlterIdsAfter", "vouchers");
  registerTallyGetter("tally:getVoucherStockItems", "voucher_items");
  registerTallyGetter("tally:getVoucherCustomers", "vouchers");
  registerTallyGetter("tally:getTrialBalance", "trial_balance");
  registerTallyGetter("tally:getStockSummary", "stock_summary");
  registerTallyGetter("tally:getSalesOrders", "sales_orders");
  registerTallyGetter("tally:getInvoices", "vouchers");
  registerTallyGetter("tally:getTallySalesOrderVoucher", "sales_orders");
  registerTallyGetter("tally:getTallyVoucherCustomers", "vouchers");
}
