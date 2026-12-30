import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { getDb, getDbPath } from "../db/database";
import { getSettings } from "../config/settingsStore";
import type { AppLogger } from "../logs/logger";
import { companyStorage, listCompanyStorages, resetCompanyFreshSlate, avatarDataRoot, useCompanyDatabase } from "../storage/companyStorage";
import { assertWorkerTaskIdle } from "../workers/runWorker";
import { readCoverage, readMetaStamp, readSyncRuns } from "../storage/shortReads";
import { readInBackground } from "../workers/readWorkerClient";
import { countMirrorTotals } from "../storage/mirrorTotals";

const tableMap = {
  companies: "companies",
  ledgers: "ledgers",
  ledgerGroupMasters: "ledger_groups",
  ledgerGroupBalances: "ledger_group_balances",
  stockGroups: "stock_groups",
  stockCategories: "stock_categories",
  units: "units",
  godowns: "godowns",
  voucherTypes: "voucher_types",
  priceLevels: "price_levels",
  costCategories: "cost_categories",
  costCentres: "cost_centres",
  currencies: "currencies",
  budgets: "budgets",
  stockItems: "stock_items",
  ledgerReportBalances: "ledger_report_balances",
  receivables: "receivables",
  payables: "payables",
  vouchers: "vouchers",
  voucherItems: "voucher_items",
  billReferences: "bill_references",
  stockBatches: "stock_batches",
  trialBalance: "trial_balance_lines",
  stockSummary: "stock_summary_lines",
  salesOrders: "sales_orders",
  salesOrderItems: "sales_order_items",
  purchaseOrders: "purchase_orders",
  purchaseOrderItems: "purchase_order_items",
  syncErrors: "sync_errors",
  rawTallyResponses: "raw_tally_responses",
  rawTallyObjects: "raw_tally_objects",
  entityDebugRuns: "entity_debug_runs",
  syncRuns: "sync_runs",
  syncBatches: "sync_batches",
  syncState: "sync_state",
  ledgerIndex: "tally_ledger_index",
  stockItemIndex: "tally_stock_item_index",
  voucherIndex: "tally_voucher_index",
  salesOrderIndex: "tally_sales_order_index",
  stockGroupIndex: "tally_stock_group_index",
  ledgerGroupIndex: "tally_ledger_group_index",
  voucherLedgerEntries: "voucher_ledger_entries",
  stockSnapshots: "stock_snapshots",
  syncLogs: "sync_logs"
} as const;

const searchColumns: Record<keyof typeof tableMap, string[]> = {
  companies: ["company_name", "normalized_name"],
  ledgers: ["company_name", "ledger_name", "aliases", "parent_group", "gstin", "mobile", "raw_json"],
  ledgerGroupMasters: ["company_name", "group_name", "parent_group", "primary_group", "raw_json"],
  ledgerGroupBalances: ["company_name", "group_name", "parent_group", "primary_group"],
  stockGroups: ["company_name", "group_name", "parent_group", "raw_json"],
  stockCategories: ["company_name", "category_name", "parent_group", "raw_json"],
  units: ["company_name", "unit_name", "symbol", "formal_name", "raw_json"],
  godowns: ["company_name", "godown_name", "parent_group", "state", "raw_json"],
  voucherTypes: ["company_name", "voucher_type_name", "parent_group", "numbering_method", "raw_json"],
  priceLevels: ["company_name", "price_level_name", "raw_json"],
  costCategories: ["company_name", "category_name", "allocated_in", "raw_json"],
  costCentres: ["company_name", "cost_centre_name", "parent_group", "category", "raw_json"],
  currencies: ["company_name", "currency_name", "formal_name", "original_name", "raw_json"],
  budgets: ["company_name", "budget_name", "parent_group", "period", "raw_json"],
  stockItems: ["company_name", "item_name", "aliases", "parent_group", "base_unit", "raw_json"],
  ledgerReportBalances: ["company_name", "ledger_name", "parent_group", "raw_json"],
  receivables: ["company_name", "ledger_name", "parent_group", "raw_json"],
  payables: ["company_name", "ledger_name", "parent_group", "raw_json"],
  vouchers: ["company_name", "voucher_number", "voucher_type", "party_ledger_name", "raw_json"],
  voucherItems: ["company_name", "voucher_number", "item_name", "raw_json"],
  billReferences: ["company_name", "voucher_number", "voucher_type", "party_name", "ledger_name", "bill_name", "raw_json"],
  stockBatches: ["company_name", "voucher_number", "voucher_type", "item_name", "godown_name", "batch_name", "raw_json"],
  trialBalance: ["company_name", "ledger_name", "parent_group", "raw_json"],
  stockSummary: ["company_name", "item_name", "parent_group", "raw_json"],
  salesOrders: ["company_name", "order_number", "party_ledger_name", "raw_json"],
  salesOrderItems: ["company_name", "order_number", "item_name", "raw_json"],
  purchaseOrders: ["company_name", "order_number", "party_ledger_name", "raw_json"],
  purchaseOrderItems: ["company_name", "order_number", "item_name", "raw_json"],
  syncErrors: ["company_name", "entity_type", "error_message", "details_json"],
  rawTallyResponses: ["company_name", "entity_type", "summary_json"],
  rawTallyObjects: ["company_name", "entity_type", "raw_json"],
  entityDebugRuns: ["company_name", "entity_type", "debug_dir", "errors_json"],
  syncRuns: ["company_name", "sync_type", "status", "error_message", "details_json"],
  syncBatches: ["company_name", "entity_type", "fetch_depth", "voucher_type", "error_message"],
  syncState: ["company_name", "entity_type"],
  ledgerIndex: ["company_name", "name", "parent", "changed_status"],
  stockItemIndex: ["company_name", "name", "parent", "base_units", "changed_status"],
  voucherIndex: ["company_name", "voucher_type", "voucher_number", "party_ledger_name", "changed_status"],
  salesOrderIndex: ["company_name", "voucher_number", "party_ledger_name", "changed_status"],
  stockGroupIndex: ["company_name", "name", "parent", "changed_status"],
  ledgerGroupIndex: ["company_name", "name", "parent", "changed_status"],
  voucherLedgerEntries: ["company_name", "voucher_number", "ledger_name", "raw_json"],
  stockSnapshots: ["company_name", "item_name", "raw_json"],
  syncLogs: ["company_name", "sync_type", "entity_type", "status", "error_message", "details_json"]
};

const querySchema = z.object({
  table: z.enum([
    "companies",
    "ledgers",
    "ledgerGroupMasters",
    "ledgerGroupBalances",
    "stockGroups",
    "stockCategories",
    "units",
    "godowns",
    "voucherTypes",
    "priceLevels",
    "costCategories",
    "costCentres",
    "currencies",
    "budgets",
    "stockItems",
    "ledgerReportBalances",
    "receivables",
    "payables",
    "vouchers",
    "voucherItems",
    "billReferences",
    "stockBatches",
    "trialBalance",
    "stockSummary",
    "salesOrders",
    "salesOrderItems",
    "purchaseOrders",
    "purchaseOrderItems",
    "stockSnapshots",
    "syncLogs",
    "syncErrors",
    "rawTallyResponses",
    "rawTallyObjects",
    "entityDebugRuns",
    "syncRuns",
    "syncBatches",
    "syncState",
    "ledgerIndex",
    "stockItemIndex",
    "voucherIndex",
    "salesOrderIndex",
    "stockGroupIndex",
    "ledgerGroupIndex",
    "voucherLedgerEntries"
  ]),
  companyName: z.string().optional(),
  search: z.string().optional().default(""),
  limit: z.coerce.number().int().min(1).max(10000).default(50),
  offset: z.coerce.number().int().min(0).default(0)
});

const ledgerGroupsSchema = z.object({
  companyName: z.string().min(1),
  search: z.string().optional().default(""),
  limit: z.coerce.number().int().min(1).max(10000).default(50),
  offset: z.coerce.number().int().min(0).default(0)
});

const ledgerBalancesSchema = z.object({
  companyName: z.string().min(1),
  fromDate: z.string().regex(/^\d{8}$/),
  toDate: z.string().regex(/^\d{8}$/),
  search: z.string().optional().default(""),
  limit: z.coerce.number().int().min(1).max(10000).default(50),
  offset: z.coerce.number().int().min(0).default(0)
});

const rowSchema = z.object({
  table: querySchema.shape.table,
  companyName: z.string().trim().min(1).optional(),
  id: z.coerce.number().int().positive()
});

const cleanupSchema = z.object({
  target: z.enum(["debug", "exports", "all"]),
  companyName: z.string().trim().optional()
});

const cleanSlateSchema = z.object({
  companyName: z.string().trim().min(1)
});

function safePathName(value: string): string {
  return value.replace(/[<>:"/\\|?*\u0000-\u001F]/g, "_").slice(0, 120);
}

function normalizedName(value: unknown): string {
  return String(value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

function selectableNameStats(dbTable: "ledgers" | "stock_items", companyName?: string): { aliases: number; selectable: number } {
  const nameColumn = dbTable === "ledgers" ? "ledger_name" : "item_name";
  const companySql = companyName ? "AND company_name = @companyName" : "";
  const rows = getDb()
    .prepare(`SELECT ${nameColumn} AS name, aliases FROM ${dbTable} WHERE COALESCE(is_deleted, 0) = 0 ${companySql}`)
    .all(companyName ? { companyName } : {}) as Array<{ name?: string; aliases?: string }>;
  const masterNames = new Set(rows.map((row) => normalizedName(row.name)).filter(Boolean));
  const aliasNames = new Set<string>();
  for (const row of rows) {
    for (const alias of String(row.aliases || "").split(" | ")) {
      const normalized = normalizedName(alias);
      if (normalized && !masterNames.has(normalized)) aliasNames.add(normalized);
    }
  }
  return { aliases: aliasNames.size, selectable: masterNames.size + aliasNames.size };
}

function savedTableTotals(companyName?: string): Record<string, number> {
  const db = getDb();
  const activeOnly = new Set<keyof typeof tableMap>(["ledgers", "stockItems", "vouchers", "ledgerIndex", "stockItemIndex", "voucherIndex"]);
  const totals: Record<string, number> = {};

  for (const [key, table] of Object.entries(tableMap) as Array<[keyof typeof tableMap, string]>) {
    const where: string[] = [];
    if (companyName) where.push("company_name = @companyName");
    if (activeOnly.has(key)) where.push("COALESCE(is_deleted, 0) = 0");
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const row = companyName
      ? (db.prepare(`SELECT COUNT(*) AS count FROM ${table} ${whereSql}`).get({ companyName }) as { count: number })
      : (db.prepare(`SELECT COUNT(*) AS count FROM ${table} ${whereSql}`).get() as { count: number });
    totals[key] = Number(row.count || 0);
  }

  return totals;
}

async function removeInsideWorkspace(targetPath: string, label: string): Promise<{ deleted?: string; skipped?: string }> {
  const workspace = path.resolve(process.cwd());
  const dataRoot = path.resolve(avatarDataRoot());
  const resolved = path.resolve(targetPath);
  if (!resolved.startsWith(workspace + path.sep) && !resolved.startsWith(dataRoot + path.sep)) return { skipped: `${label}: outside allowed storage` };
  try {
    await fs.rm(resolved, { recursive: true, force: true });
    await fs.mkdir(resolved, { recursive: true });
    return { deleted: label };
  } catch (error) {
    return { skipped: `${label}: ${error instanceof Error ? error.message : String(error)}` };
  }
}

function queryLedgerGroups(input: z.infer<typeof ledgerGroupsSchema>): { rows: Record<string, unknown>[]; total: number } {
  useCompanyDatabase(input.companyName);
  const db = getDb();
  const params: Record<string, unknown> = { companyName: input.companyName };
  const where = ["company_name = @companyName", "COALESCE(is_deleted, 0) = 0"];
  if (input.search) {
    params.search = `%${input.search.toLowerCase()}%`;
    where.push("(LOWER(COALESCE(parent_group, '')) LIKE @search OR LOWER(COALESCE(ledger_name, '')) LIKE @search OR LOWER(COALESCE(aliases, '')) LIKE @search OR LOWER(COALESCE(raw_json, '')) LIKE @search)");
  }
  const total = (db.prepare(`SELECT COUNT(*) AS count FROM ledgers WHERE ${where.join(" AND ")}`).get(params) as { count: number }).count;
  const ledgers = db
    .prepare(
      `SELECT id, company_name, ledger_name, normalized_name, aliases, alias_count, parent_group, mailing_name, address, state, country, gstin, mobile, phone, email, opening_balance, opening_balance_display, closing_balance, closing_balance_display, master_opening_balance, master_closing_balance, balance_from_date, balance_to_date, credit_limit, credit_period, tally_guid, tally_master_id, alter_id, external_key, last_synced_at, created_at, updated_at
       FROM ledgers WHERE ${where.join(" AND ")} ORDER BY COALESCE(parent_group, ''), ledger_name LIMIT @limit OFFSET @offset`
    )
    .all({ ...params, limit: input.limit, offset: input.offset }) as Record<string, unknown>[];
  const directCounts = db
    .prepare(
      `SELECT LOWER(TRIM(COALESCE(parent_group, ''))) AS group_key, COUNT(*) AS count
       FROM ledgers WHERE company_name = ? AND COALESCE(is_deleted, 0) = 0
       GROUP BY LOWER(TRIM(COALESCE(parent_group, '')))`
    )
    .all(input.companyName) as Array<{ group_key: string; count: number }>;
  const directCountByGroup = new Map(directCounts.map((row) => [normalizedName(row.group_key), Number(row.count || 0)]));
  const latestPeriod = db
    .prepare(
      `SELECT from_date, to_date FROM ledger_group_balances
       WHERE company_name = ? ORDER BY to_date DESC, from_date DESC, updated_at DESC LIMIT 1`
    )
    .get(input.companyName) as { from_date?: string; to_date?: string } | undefined;
  const groupBalances = latestPeriod
    ? (db
        .prepare(
          `SELECT normalized_name, direct_ledger_count, descendant_ledger_count, opening_balance, closing_balance,
                  direct_closing_balance, tally_trial_balance, from_date, to_date, hierarchy_depth,
                  reconciliation_variance, is_reconciled
           FROM ledger_group_balances WHERE company_name = ? AND from_date = ? AND to_date = ?`
        )
        .all(input.companyName, latestPeriod.from_date, latestPeriod.to_date) as Record<string, unknown>[])
    : [];
  const balanceByGroup = new Map(groupBalances.map((row) => [normalizedName(row.normalized_name), row]));
  const groups = new Map<string, Record<string, unknown>[]>();
  for (const ledger of ledgers) {
    const groupName = String(ledger.parent_group || "(No parent group)");
    groups.set(groupName, [...(groups.get(groupName) || []), ledger]);
  }
  const rows = [...groups.entries()]
    .map(([groupName, children]) => {
      const key = normalizedName(groupName === "(No parent group)" ? "" : groupName);
      const balance = balanceByGroup.get(key) || {};
      const hasTallyComparison = balance.tally_trial_balance !== undefined && balance.tally_trial_balance !== "" &&
        balance.reconciliation_variance !== undefined && balance.reconciliation_variance !== "";
      const tallyClosing = Number(balance.tally_trial_balance);
      const variance = Number(balance.reconciliation_variance);
      const computedRollup = hasTallyComparison && Number.isFinite(tallyClosing) && Number.isFinite(variance)
        ? tallyClosing + variance
        : Number(balance.closing_balance);
      return {
        group_name: groupName,
        ledger_count: directCountByGroup.get(key) || 0,
        descendant_ledger_count: Number(balance.descendant_ledger_count || 0),
        shown_ledger_count: children.length,
        balance_from_date: balance.from_date || "",
        balance_to_date: balance.to_date || "",
        opening_balance: balance.opening_balance || "",
        closing_balance: balance.closing_balance || "",
        direct_ledger_closing_balance: balance.direct_closing_balance || "",
        computed_hierarchy_closing_balance: Number.isFinite(computedRollup) ? computedRollup.toFixed(2) : "",
        tally_trial_balance: balance.tally_trial_balance || "",
        reconciliation_variance: balance.reconciliation_variance ?? "",
        is_reconciled: balance.is_reconciled ?? "",
        ledgers: children
      };
    })
    .sort((a, b) => String(a.group_name).localeCompare(String(b.group_name)));
  return { rows, total };
}

function parseTallyAmount(value: unknown): number {
  const source = String(value ?? "").replace(/,/g, "").trim();
  if (!source) return 0;
  const side = /\bdr\b/i.test(source) ? -1 : /\bcr\b/i.test(source) ? 1 : 0;
  const parenthesized = /^\(.*\)$/.test(source);
  const cleaned = source.replace(/\b(?:dr|cr)\b/gi, "").replace(/[^0-9.+-]/g, "");
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed)) return 0;
  if (side) return Math.abs(parsed) * side;
  return parenthesized ? -Math.abs(parsed) : parsed;
}

function amountDisplay(value: number): string {
  if (!Number.isFinite(value) || value === 0) return "0.00";
  const side = value < 0 ? "Dr" : "Cr";
  return `${Math.abs(value).toFixed(2)} ${side}`;
}

function financialYearStart(dateText: string): string {
  const year = Number(dateText.slice(0, 4));
  const month = Number(dateText.slice(4, 6));
  return `${month >= 4 ? year : year - 1}0401`;
}

function queryLedgerBalances(input: z.infer<typeof ledgerBalancesSchema>): { rows: Record<string, unknown>[]; total: number } {
  useCompanyDatabase(input.companyName);
  const db = getDb();
  const params: Record<string, unknown> = { companyName: input.companyName };
  const where = ["company_name = @companyName", "COALESCE(is_deleted, 0) = 0"];
  if (input.search) {
    params.search = `%${input.search.toLowerCase()}%`;
    where.push("(LOWER(COALESCE(ledger_name, '')) LIKE @search OR LOWER(COALESCE(aliases, '')) LIKE @search OR LOWER(COALESCE(parent_group, '')) LIKE @search)");
  }
  const whereSql = `WHERE ${where.join(" AND ")}`;
  const total = (db.prepare(`SELECT COUNT(*) AS count FROM ledgers ${whereSql}`).get(params) as { count: number }).count;
  const ledgers = db
    .prepare(`SELECT * FROM ledgers ${whereSql} ORDER BY ledger_name LIMIT @limit OFFSET @offset`)
    .all({ ...params, limit: input.limit, offset: input.offset }) as Record<string, unknown>[];

  const fyStart = financialYearStart(input.fromDate);
  const entryStmt = db.prepare(`
    SELECT e.amount, v.voucher_date, COALESCE(v.is_optional, '') AS is_optional, COALESCE(v.is_cancelled, '') AS is_cancelled
    FROM voucher_ledger_entries e
    LEFT JOIN vouchers v ON v.external_key = e.voucher_external_key
    WHERE e.company_name = ? AND e.ledger_name = ?
  `);
  const reportStmt = db.prepare(`
    SELECT opening_balance, opening_balance_display, closing_balance, closing_balance_display
    FROM ledger_report_balances
    WHERE company_name = ? AND normalized_name = ? AND from_date = ? AND to_date = ?
    ORDER BY id DESC LIMIT 1
  `);

  const rows = ledgers.map((ledger) => {
    const entries = entryStmt.all(input.companyName, String(ledger.ledger_name || "")) as Array<{
      amount: string;
      voucher_date?: string;
      is_optional?: string;
      is_cancelled?: string;
    }>;
    let priorNet = 0;
    let periodDebit = 0;
    let periodCredit = 0;
    let optionalCount = 0;
    let cancelledCount = 0;
    let voucherCount = 0;
    for (const entry of entries) {
      const date = String(entry.voucher_date || "");
      if (!date) continue;
      const amount = parseTallyAmount(entry.amount);
      const isOptional = /yes/i.test(String(entry.is_optional || ""));
      const isCancelled = /yes/i.test(String(entry.is_cancelled || ""));
      if (isOptional) optionalCount += 1;
      if (isCancelled) cancelledCount += 1;
      if (isOptional || isCancelled) continue;
      if (date >= fyStart && date < input.fromDate) priorNet += amount;
      if (date >= input.fromDate && date <= input.toDate) {
        voucherCount += 1;
        if (amount < 0) periodDebit += Math.abs(amount);
        if (amount > 0) periodCredit += amount;
      }
    }
    const masterOpening = parseTallyAmount(ledger.master_opening_balance ?? ledger.opening_balance);
    const computedOpening = masterOpening + priorNet;
    const periodNet = periodCredit - periodDebit;
    const computedClosing = computedOpening + periodNet;
    const masterClosing = parseTallyAmount(ledger.master_closing_balance ?? ledger.closing_balance);
    const report = reportStmt.get(input.companyName, String(ledger.normalized_name || ""), input.fromDate, input.toDate) as {
      opening_balance?: string;
      opening_balance_display?: string;
      closing_balance?: string;
      closing_balance_display?: string;
    } | undefined;
    const tallyReportOpening = parseTallyAmount(report?.opening_balance);
    const tallyReportClosing = parseTallyAmount(report?.closing_balance);
    return {
      ledger_name: ledger.ledger_name,
      aliases: ledger.aliases,
      parent_group: ledger.parent_group,
      period_from: input.fromDate,
      period_to: input.toDate,
      computed_opening_balance: computedOpening.toFixed(2),
      computed_opening_display: amountDisplay(computedOpening),
      tally_report_opening_balance: report?.opening_balance || "",
      tally_report_opening_display: report?.opening_balance_display || "",
      difference_vs_tally_report_opening: report ? (computedOpening - tallyReportOpening).toFixed(2) : "",
      period_debit: periodDebit.toFixed(2),
      period_credit: periodCredit.toFixed(2),
      computed_closing_balance: computedClosing.toFixed(2),
      computed_closing_display: amountDisplay(computedClosing),
      tally_report_closing_balance: report?.closing_balance || "",
      tally_report_closing_display: report?.closing_balance_display || "",
      difference_vs_tally_report_closing: report ? (computedClosing - tallyReportClosing).toFixed(2) : "",
      master_opening_balance: ledger.master_opening_balance ?? ledger.opening_balance,
      master_closing_balance: ledger.master_closing_balance ?? ledger.closing_balance,
      master_closing_display: amountDisplay(masterClosing),
      difference_vs_master_closing: (computedClosing - masterClosing).toFixed(2),
      voucher_ledger_entry_count: voucherCount,
      optional_entry_count: optionalCount,
      cancelled_entry_count: cancelledCount,
      note: report ? "Tally report balance is captured from a date-bounded Ledger collection. Computed value comes from saved voucher ledger entries." : "No Tally report balance captured for this date range yet; run fresh full sync through reports."
    };
  });
  return { rows, total };
}

function queryTableActiveDb(input: z.infer<typeof querySchema>): { rows: Record<string, unknown>[]; total: number } {
  if (input.table === "companies" && !input.companyName) {
    const rows = listCompanyStorages().map((info, index) => ({
      id: index + 1,
      company_name: info.companyName,
      normalized_name: info.companyName.toLowerCase(),
      data_folder: info.companyDir,
      db_path: info.dbPath,
      reports_folder: info.reportsDir
    }));
    return { rows: rows.slice(input.offset, input.offset + input.limit), total: rows.length };
  }
  if (input.companyName) {
    useCompanyDatabase(input.companyName);
  }
  const db = getDb();
  db.pragma("busy_timeout = 750");
  const table = tableMap[input.table];
  const where: string[] = [];
  const params: Record<string, unknown> = {};

  if (input.companyName && table !== "companies") {
    where.push("company_name = @companyName");
    params.companyName = input.companyName;
  }
  if (input.table === "ledgers" || input.table === "stockItems" || input.table === "vouchers" || input.table === "ledgerIndex" || input.table === "stockItemIndex" || input.table === "voucherIndex") {
    where.push("COALESCE(is_deleted, 0) = 0");
  }
  if (input.search) {
    where.push(`(${searchColumns[input.table].map((column) => `LOWER(COALESCE(CAST(${column} AS TEXT), '')) LIKE @search`).join(" OR ")})`);
    params.search = `%${input.search.toLowerCase()}%`;
  }

  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const total = (db.prepare(`SELECT COUNT(*) AS count FROM ${table} ${whereSql}`).get(params) as { count: number }).count;
  const rows = db
    .prepare(`SELECT * FROM ${table} ${whereSql} ORDER BY id DESC LIMIT @limit OFFSET @offset`)
    .all({ ...params, limit: input.limit, offset: input.offset }) as Record<string, unknown>[];
  return { rows: rows.map(previewRow), total };
}

function queryTable(input: z.infer<typeof querySchema>): { rows: Record<string, unknown>[]; total: number } {
  if (!input.companyName && input.table !== "companies") {
    const storages = listCompanyStorages();
    let total = 0;
    let offset = input.offset;
    let remaining = input.limit;
    const rows: Record<string, unknown>[] = [];
    for (const info of storages) {
      useCompanyDatabase(info.companyName);
      const local = queryTableActiveDb({ ...input, companyName: info.companyName, offset: 0, limit: Math.max(1, input.limit + input.offset) });
      total += local.total;
      if (offset >= local.total) {
        offset -= local.total;
        continue;
      }
      const take = local.rows.slice(offset, offset + remaining).map((row) => ({ source_company: info.companyName, ...row }));
      rows.push(...take);
      remaining -= take.length;
      offset = 0;
      if (remaining <= 0) break;
    }
    return { rows, total };
  }
  return queryTableActiveDb(input);
}

function queryRow(input: z.infer<typeof rowSchema>): Record<string, unknown> | null {
  if (input.companyName) useCompanyDatabase(input.companyName);
  const db = getDb();
  db.pragma("busy_timeout = 750");
  const table = tableMap[input.table];
  const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(input.id) as Record<string, unknown> | undefined;
  return row || null;
}

function previewRow(row: Record<string, unknown>): Record<string, unknown> {
  const next: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (typeof value === "string" && value.length > 2000) {
      next[key] = `${value.slice(0, 2000)}... [truncated in UI preview; full value is in SQLite/export]`;
    } else {
      next[key] = value;
    }
  }
  return next;
}

function dashboard(companyName?: string): Record<string, unknown> {
  if (!companyName) {
    const storages = listCompanyStorages();
    if (storages.length) {
      const summaries = storages.map((info) => dashboard(info.companyName));
      const sum = (key: string) => summaries.reduce((total, item) => total + Number(item[key] || 0), 0);
      const tableTotals = Object.fromEntries(
        Object.keys(tableMap).map((key) => [
          key,
          summaries.reduce((total, item) => {
            const counts = (item.tableTotals || {}) as Record<string, unknown>;
            return total + Number(counts[key] || 0);
          }, 0)
        ])
      );
      return {
        selectedCompany: "All companies",
        dbPath: avatarDataRoot(),
        settings: getSettings(),
        companies: storages.length,
        ledgers: sum("ledgers"),
        deletedLedgers: sum("deletedLedgers"),
        stockItems: sum("stockItems"),
        deletedStockItems: sum("deletedStockItems"),
        stockItemAliases: sum("stockItemAliases"),
        stockItemSelectableNames: sum("stockItemSelectableNames"),
        godowns: sum("godowns"),
        stockBatches: sum("stockBatches"),
        billReferences: sum("billReferences"),
        receivables: sum("receivables"),
        payables: sum("payables"),
        costCentres: sum("costCentres"),
        budgets: sum("budgets"),
        vouchers: sum("vouchers"),
        deletedVouchers: sum("deletedVouchers"),
        voucherItems: sum("voucherItems"),
        salesOrders: sum("salesOrders"),
        salesOrderItems: sum("salesOrderItems"),
        purchaseOrders: sum("purchaseOrders"),
        purchaseOrderItems: sum("purchaseOrderItems"),
        ledgerAliases: sum("ledgerAliases"),
        ledgerSelectableNames: sum("ledgerSelectableNames"),
        tableTotals,
        lastSyncStatus: "See All Sync",
        lastSyncTime: summaries.map((item) => String(item.lastSyncTime || "")).filter(Boolean).sort().pop() || ""
      };
    }
  }
  if (companyName) {
    useCompanyDatabase(companyName);
  }
  const db = getDb();
  db.pragma("busy_timeout = 750");
  const companyFilter = companyName ? "WHERE company_name = @companyName" : "";
  const activeCompanyFilter = companyName ? "WHERE company_name = @companyName AND COALESCE(is_deleted, 0) = 0" : "WHERE COALESCE(is_deleted, 0) = 0";
  const params = { companyName };
  const scalar = (sql: string) => (companyName ? (db.prepare(sql).get(params) as { count?: number; value?: string | null }) : (db.prepare(sql).get() as { count?: number; value?: string | null })) || {};
  const ledgerNames = selectableNameStats("ledgers", companyName);
  const stockNames = selectableNameStats("stock_items", companyName);
  const tableTotals = savedTableTotals(companyName);
  return {
    selectedCompany: companyName || "",
    dbPath: getDbPath(),
    settings: getSettings(),
    companies: scalar("SELECT COUNT(*) AS count FROM companies").count || 0,
    ledgers: scalar(`SELECT COUNT(*) AS count FROM ledgers ${activeCompanyFilter}`).count || 0,
    deletedLedgers: scalar(`SELECT COUNT(*) AS count FROM ledgers ${companyName ? "WHERE company_name = @companyName AND is_deleted = 1" : "WHERE is_deleted = 1"}`).count || 0,
    stockItems: scalar(`SELECT COUNT(*) AS count FROM stock_items ${activeCompanyFilter}`).count || 0,
    deletedStockItems: scalar(`SELECT COUNT(*) AS count FROM stock_items ${companyName ? "WHERE company_name = @companyName AND is_deleted = 1" : "WHERE is_deleted = 1"}`).count || 0,
    stockItemAliases: stockNames.aliases,
    stockItemSelectableNames: stockNames.selectable,
    godowns: scalar(`SELECT COUNT(*) AS count FROM godowns ${companyFilter}`).count || 0,
    stockBatches: scalar(`SELECT COUNT(*) AS count FROM stock_batches ${companyFilter}`).count || 0,
    billReferences: scalar(`SELECT COUNT(*) AS count FROM bill_references ${companyFilter}`).count || 0,
    receivables: scalar(`SELECT COUNT(*) AS count FROM receivables ${companyFilter}`).count || 0,
    payables: scalar(`SELECT COUNT(*) AS count FROM payables ${companyFilter}`).count || 0,
    costCentres: scalar(`SELECT COUNT(*) AS count FROM cost_centres ${companyFilter}`).count || 0,
    budgets: scalar(`SELECT COUNT(*) AS count FROM budgets ${companyFilter}`).count || 0,
    vouchers: scalar(`SELECT COUNT(*) AS count FROM vouchers ${activeCompanyFilter}`).count || 0,
    deletedVouchers: scalar(`SELECT COUNT(*) AS count FROM vouchers ${companyName ? "WHERE company_name = @companyName AND is_deleted = 1" : "WHERE is_deleted = 1"}`).count || 0,
    voucherItems: scalar(`SELECT COUNT(*) AS count FROM voucher_items ${companyFilter}`).count || 0,
    salesOrders: scalar(`SELECT COUNT(*) AS count FROM sales_orders ${companyFilter}`).count || 0,
    salesOrderItems: scalar(`SELECT COUNT(*) AS count FROM sales_order_items ${companyFilter}`).count || 0,
    purchaseOrders: scalar(`SELECT COUNT(*) AS count FROM purchase_orders ${companyFilter}`).count || 0,
    purchaseOrderItems: scalar(`SELECT COUNT(*) AS count FROM purchase_order_items ${companyFilter}`).count || 0,
    ledgerAliases: ledgerNames.aliases,
    ledgerSelectableNames: ledgerNames.selectable,
    tableTotals,
    lastSyncStatus: companyName
      ? (db.prepare("SELECT status AS value FROM sync_runs WHERE company_name = @companyName ORDER BY started_at DESC LIMIT 1").get(params) as { value?: string })?.value || ""
      : "",
    lastSyncTime: companyName
      ? (db.prepare("SELECT COALESCE(finished_at, started_at) AS value FROM sync_runs WHERE company_name = @companyName ORDER BY started_at DESC LIMIT 1").get(params) as { value?: string })?.value || ""
      : ""
  };
}

async function exportTable(companyName: string, table: keyof typeof tableMap): Promise<string> {
  useCompanyDatabase(companyName);
  const db = getDb();
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outDir = path.join(companyStorage(companyName).exportsDir, timestamp);
  await fs.mkdir(outDir, { recursive: true });
  const tables = table === "companies" ? ["companies"] : [tableMap[table]];
  for (const actualTable of tables) {
    const rows = db.prepare(`SELECT * FROM ${actualTable} WHERE company_name = ?`).all(companyName);
    await fs.writeFile(path.join(outDir, `${actualTable}.json`), JSON.stringify(rows, null, 2), "utf8");
  }
  return outDir;
}

async function exportAll(companyName: string): Promise<string> {
  useCompanyDatabase(companyName);
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outDir = path.join(companyStorage(companyName).exportsDir, timestamp);
  await fs.mkdir(outDir, { recursive: true });
  const db = getDb();
  for (const table of Object.values(tableMap)) {
    const where = table === "companies" ? "company_name = ?" : "company_name = ?";
    const rows = db.prepare(`SELECT * FROM ${table} WHERE ${where}`).all(companyName);
    await fs.writeFile(path.join(outDir, `${table}.json`), JSON.stringify(rows, null, 2), "utf8");
  }
  return outDir;
}

async function cleanupGeneratedFiles(input: z.infer<typeof cleanupSchema>): Promise<{ deleted: string[]; skipped: string[] }> {
  const deleted: string[] = [];
  const skipped: string[] = [];
  const targets: Array<{ path: string; label: string }> = [];

  if (input.target === "debug" || input.target === "all") {
    if (input.companyName) {
      targets.push({ path: companyStorage(input.companyName).debugDir, label: `debug/${input.companyName}` });
      targets.push({ path: path.join(process.cwd(), "debug", safePathName(input.companyName)), label: `legacy-debug/${input.companyName}` });
    } else {
      for (const info of listCompanyStorages()) targets.push({ path: info.debugDir, label: `debug/${info.companyName}` });
      targets.push({ path: path.join(process.cwd(), "debug"), label: "legacy-debug" });
    }
  }
  if (input.target === "exports" || input.target === "all") {
    if (input.companyName) {
      targets.push({ path: companyStorage(input.companyName).exportsDir, label: `exports/${input.companyName}` });
      targets.push({ path: path.join(process.cwd(), "exports", safePathName(input.companyName)), label: `legacy-exports/${input.companyName}` });
    } else {
      for (const info of listCompanyStorages()) targets.push({ path: info.exportsDir, label: `exports/${info.companyName}` });
      targets.push({ path: path.join(process.cwd(), "exports"), label: "legacy-exports" });
    }
  }

  for (const target of targets) {
    const result = await removeInsideWorkspace(target.path, target.label);
    if (result.deleted) deleted.push(result.deleted);
    if (result.skipped) skipped.push(result.skipped);
  }
  return { deleted, skipped };
}

function tableColumns(table: string): Set<string> {
  const rows = getDb().prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return new Set(rows.map((row) => row.name));
}

function deleteCompanyRows(companyName: string): number {
  useCompanyDatabase(companyName);
  const db = getDb();
  const company = db.prepare("SELECT id FROM companies WHERE company_name = ?").get(companyName) as { id?: number } | undefined;
  const companyId = Number(company?.id || 0);
  let deletedRows = 0;
  const tables = [...new Set(Object.values(tableMap))].filter((table) => table !== "companies");

  db.transaction(() => {
    for (const table of tables) {
      const columns = tableColumns(table);
      if (columns.has("company_id") && companyId) {
        deletedRows += db.prepare(`DELETE FROM ${table} WHERE company_id = ?`).run(companyId).changes;
      }
      if (columns.has("company_name")) {
        deletedRows += db.prepare(`DELETE FROM ${table} WHERE company_name = ?`).run(companyName).changes;
      }
    }
  })();
  return deletedRows;
}

async function cleanSelectedCompanySlate(input: z.infer<typeof cleanSlateSchema>): Promise<{ companyName: string; deletedRows: number; deletedFiles: string[]; skipped: string[]; vacuumed: boolean }> {
  const deletedRows = deleteCompanyRows(input.companyName);
  const fileCleanup = await cleanupGeneratedFiles({ target: "all", companyName: input.companyName });
  let vacuumed = false;
  try {
    resetCompanyFreshSlate(input.companyName);
    vacuumed = true;
  } catch (error) {
    fileCleanup.skipped.push(`SQLite reset: ${error instanceof Error ? error.message : String(error)}`);
  }
  return {
    companyName: input.companyName,
    deletedRows,
    deletedFiles: fileCleanup.deleted,
    skipped: fileCleanup.skipped,
    vacuumed
  };
}

export type DbReadOp = "dashboard" | "query" | "getRow" | "ledgerGroups" | "ledgerBalances" | "mirrorTotals" | "coverage" | "metaStamp" | "syncRuns";
export function runDbRead(op: DbReadOp, input: unknown): unknown {
  switch (op) {
    case "dashboard": return dashboard(typeof input === "string" && input ? input : undefined);
    case "query": return queryTable(querySchema.parse(input));
    case "getRow": return queryRow(rowSchema.parse(input));
    case "ledgerGroups": return queryLedgerGroups(ledgerGroupsSchema.parse(input));
    case "ledgerBalances": return queryLedgerBalances(ledgerBalancesSchema.parse(input));
    case "mirrorTotals": return countMirrorTotals(String(input || ""));
    case "coverage": return readCoverage(String(input || ""));
    case "metaStamp": return readMetaStamp(input as Parameters<typeof readMetaStamp>[0]);
    case "syncRuns": return readSyncRuns(input as Parameters<typeof readSyncRuns>[0]);
    default: throw new Error(`Unknown read: ${String(op)}`);
  }
}

export function registerDbQueryHandlers(_logger: AppLogger): void {
  // Required here, not at the top: the read thread loads this file too, and
  // "electron" does not resolve inside a worker thread.
  const { ipcMain } = require("electron") as typeof import("electron");
  ipcMain.handle("db:dashboard", (_event, companyName?: string) => readInBackground("dashboard", companyName || ""));
  ipcMain.handle("db:query", (_event, input: unknown) => readInBackground("query", input));
  ipcMain.handle("db:getRow", (_event, input: unknown) => readInBackground("getRow", input));
  ipcMain.handle("db:ledgerGroups", (_event, input: unknown) => readInBackground("ledgerGroups", input));
  ipcMain.handle("db:ledgerBalances", (_event, input: unknown) => readInBackground("ledgerBalances", input));
  ipcMain.handle("db:diagnostics", () => ({
    dbPath: getDbPath(),
    dataRoot: avatarDataRoot(),
    exportFolder: path.join(avatarDataRoot(), "companies"),
    reportsFolder: path.join(avatarDataRoot(), "reports"),
    settings: getSettings()
  }));
  ipcMain.handle("db:export", async (_event, input: unknown) => {
    assertWorkerTaskIdle("export SQLite data");
    const parsed = z.object({
      companyName: z.string().min(1),
      table: z.enum(["ledgers", "stockItems", "vouchers", "all"])
    }).parse(input);
    if (parsed.table === "all") {
      return exportAll(parsed.companyName);
    }
    return exportTable(parsed.companyName, parsed.table);
  });
  ipcMain.handle("db:cleanupGeneratedFiles", async (_event, input: unknown) => {
    assertWorkerTaskIdle("clean generated files");
    return cleanupGeneratedFiles(cleanupSchema.parse(input));
  });
  ipcMain.handle("db:cleanSelectedCompanySlate", async (_event, input: unknown) => {
    assertWorkerTaskIdle("wipe company data");
    return cleanSelectedCompanySlate(cleanSlateSchema.parse(input));
  });
}
