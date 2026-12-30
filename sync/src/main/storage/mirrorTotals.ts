import fs from "node:fs";
import { openStandaloneDatabase } from "../db/database";
import { companyStorage } from "./companyStorage";

export const mirrorTables = {
  companies: { table: "companies" },
  ledgers: { table: "ledgers", activeOnly: true },
  ledgerGroups: { table: "ledger_groups" },
  stockItems: { table: "stock_items", activeOnly: true },
  stockGroups: { table: "stock_groups" },
  stockCategories: { table: "stock_categories" },
  units: { table: "units" },
  godowns: { table: "godowns" },
  voucherTypes: { table: "voucher_types" },
  priceLevels: { table: "price_levels" },
  vouchers: { table: "vouchers", activeOnly: true },
  voucherItems: { table: "voucher_items" },
  voucherLedgerEntries: { table: "voucher_ledger_entries" },
  billReferences: { table: "bill_references" },
  stockBatches: { table: "stock_batches" },
  salesOrders: { table: "sales_orders" },
  salesOrderItems: { table: "sales_order_items" },
  purchaseOrders: { table: "purchase_orders" },
  purchaseOrderItems: { table: "purchase_order_items" },
  receivables: { table: "receivables" },
  payables: { table: "payables" },
  trialBalance: { table: "trial_balance_lines" },
  stockSummary: { table: "stock_summary_lines" }
} as const;

export function countMirrorTotals(companyName: string): Record<string, number> {
  const empty = Object.fromEntries(Object.keys(mirrorTables).map((key) => [key, 0]));
  const dbPath = companyStorage(companyName).dbPath;
  if (!fs.existsSync(dbPath)) return empty;
  const db = openStandaloneDatabase(dbPath, { readonly: true, fileMustExist: true });
  try {
    db.pragma("busy_timeout = 5000");
    const existingTables = new Set(
      (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map((row) => row.name)
    );
    const totals: Record<string, number> = {};
    for (const [key, definition] of Object.entries(mirrorTables)) {
      if (!existingTables.has(definition.table)) {
        totals[key] = 0;
        continue;
      }
      const activeSql = "activeOnly" in definition && definition.activeOnly ? " AND COALESCE(is_deleted, 0) = 0" : "";
      const row = db.prepare(
        `SELECT COUNT(*) AS count FROM ${definition.table} WHERE company_name = ?${activeSql}`
      ).get(companyName) as { count?: number } | undefined;
      totals[key] = Number(row?.count || 0);
    }
    return totals;
  } finally {
    db.close();
  }
}
