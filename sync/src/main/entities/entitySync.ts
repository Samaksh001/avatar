import fs from "node:fs/promises";
import path from "node:path";
import { getDb } from "../db/database";
import { upsertCompany } from "../db/repositories/companiesRepo";
import { postTallyXml } from "../tally/tallyClient";
import {
  buildCompaniesXml,
  buildBudgetsXml,
  buildCostCategoriesXml,
  buildCostCentresXml,
  buildCurrenciesXml,
  buildGodownsXml,
  buildLedgerGroupsXml,
  buildLedgerReportBalancesXml,
  buildLedgersXml,
  buildPriceLevelsXml,
  buildPurchaseOrdersXml,
  buildSalesOrdersXml,
  buildSalesVouchersXml,
  buildStockCategoriesXml,
  buildStockGroupsXml,
  buildStockItemsXml,
  buildStockSummaryXml,
  buildTrialBalanceXml,
  buildUnitsXml,
  buildVoucherTypesXml,
  buildVoucherItemsXml,
  type EntityName
} from "./entityXml";
import { entityExtractors } from "./entityExtractors";
import { saveEntityRecords } from "./entityStore";

export type EntitySyncInput = {
  ip: string;
  port: number;
  companyName: string;
  fromDate?: string;
  toDate?: string;
  batchSize?: number;
};

export type EntityDebugSummary = {
  entityType: EntityName;
  entity: EntityName;
  company: string;
  companyName: string;
  requestUrl: string;
  requestSent: boolean;
  responseReceived: boolean;
  responseBytes: number;
  rawXmlReceived: boolean;
  parsedSuccessfully: boolean;
  parsedXmlSuccess: boolean;
  parsedTopLevelKeys: string[];
  normalPathCount: number;
  fallbackPathCount: number;
  foundPaths: string[];
  normalizedCount: number;
  savedCount: number;
  failedCount: number;
  sampleRecords: unknown[];
  errors: string[];
  error: string | null;
  foundPath: string;
  warnings: string[];
  debugDir: string;
};

const builders: Record<EntityName, (input: EntitySyncInput) => string> = {
  companies: () => buildCompaniesXml(),
  ledger_groups: (input) => buildLedgerGroupsXml(input.companyName),
  ledgers: (input) => buildLedgersXml(input.companyName),
  stock_groups: (input) => buildStockGroupsXml(input.companyName),
  stock_categories: (input) => buildStockCategoriesXml(input.companyName),
  units: (input) => buildUnitsXml(input.companyName),
  godowns: (input) => buildGodownsXml(input.companyName),
  voucher_types: (input) => buildVoucherTypesXml(input.companyName),
  price_levels: (input) => buildPriceLevelsXml(input.companyName),
  cost_categories: (input) => buildCostCategoriesXml(input.companyName),
  cost_centres: (input) => buildCostCentresXml(input.companyName),
  currencies: (input) => buildCurrenciesXml(input.companyName),
  budgets: (input) => buildBudgetsXml(input.companyName),
  stock_items: (input) => buildStockItemsXml(input.companyName),
  ledger_report_balances: (input) => buildLedgerReportBalancesXml(input.companyName, requiredDate(input.fromDate, "fromDate"), requiredDate(input.toDate, "toDate")),
  receivables: (input) => buildLedgerReportBalancesXml(input.companyName, requiredDate(input.fromDate, "fromDate"), requiredDate(input.toDate, "toDate")),
  payables: (input) => buildLedgerReportBalancesXml(input.companyName, requiredDate(input.fromDate, "fromDate"), requiredDate(input.toDate, "toDate")),
  vouchers: (input) => buildSalesVouchersXml(input.companyName, requiredDate(input.fromDate, "fromDate"), requiredDate(input.toDate, "toDate")),
  voucher_items: (input) => buildVoucherItemsXml(input.companyName, requiredDate(input.fromDate, "fromDate"), requiredDate(input.toDate, "toDate")),
  bill_references: (input) => buildSalesVouchersXml(input.companyName, requiredDate(input.fromDate, "fromDate"), requiredDate(input.toDate, "toDate")),
  stock_batches: (input) => buildSalesVouchersXml(input.companyName, requiredDate(input.fromDate, "fromDate"), requiredDate(input.toDate, "toDate")),
  trial_balance: (input) => buildTrialBalanceXml(input.companyName, requiredDate(input.fromDate, "fromDate"), requiredDate(input.toDate, "toDate")),
  stock_summary: (input) => buildStockSummaryXml(input.companyName, input.fromDate, input.toDate),
  sales_orders: (input) => buildSalesOrdersXml(input.companyName, requiredDate(input.fromDate, "fromDate"), requiredDate(input.toDate, "toDate")),
  purchase_orders: (input) => buildPurchaseOrdersXml(input.companyName, requiredDate(input.fromDate, "fromDate"), requiredDate(input.toDate, "toDate")),
  purchase_order_items: (input) => buildPurchaseOrdersXml(input.companyName, requiredDate(input.fromDate, "fromDate"), requiredDate(input.toDate, "toDate"))
};

function requiredDate(value: string | undefined, label: string): string {
  if (!value) throw new Error(`${label} is required for this entity.`);
  return value;
}

function safePath(value: string): string {
  return (value || "unknown").replace(/[<>:"/\\|?*\u0000-\u001F]/g, "_").slice(0, 120);
}

function requestUrl(input: EntitySyncInput): string {
  return `http://${input.ip || "localhost"}:${input.port || 9000}`;
}

export async function syncSingleEntity(entity: EntityName, input: EntitySyncInput): Promise<EntityDebugSummary> {
  const companyName = input.companyName || "Tally";
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const debugDir = path.join(process.cwd(), "debug", safePath(companyName), entity, timestamp);
  await fs.mkdir(debugDir, { recursive: true });

  let requestXml = "";
  let rawXml = "";
  let parsedXml: unknown = null;
  let normalized: unknown[] = [];
  let summary: EntityDebugSummary = {
    entityType: entity,
    entity,
    company: companyName,
    companyName,
    requestUrl: requestUrl(input),
    requestSent: false,
    responseReceived: false,
    responseBytes: 0,
    rawXmlReceived: false,
    parsedSuccessfully: false,
    parsedXmlSuccess: false,
    parsedTopLevelKeys: [],
    normalPathCount: 0,
    fallbackPathCount: 0,
    foundPaths: [],
    normalizedCount: 0,
    savedCount: 0,
    failedCount: 0,
    sampleRecords: [],
    errors: [],
    error: null,
    foundPath: "",
    warnings: [],
    debugDir
  };

  try {
    if (entity === "price_levels" || entity === "cost_categories" || entity === "cost_centres" || entity === "currencies" || entity === "budgets") {
      const message = `${entity} standalone Tally object request is disabled. These are derived from safe parent/master fields during staged sync because this Tally setup returned Incorrect Object Type or reset the XML connection for standalone object requests.`;
      summary.error = message;
      summary.warnings = [message];
      await fs.writeFile(path.join(debugDir, "summary.json"), JSON.stringify(summary, null, 2), "utf8");
      return summary;
    }
    requestXml = builders[entity](input);
    summary.requestSent = true;
    await fs.writeFile(path.join(debugDir, "request.xml"), requestXml, "utf8");
    const response = await postTallyXml(input.ip, input.port, requestXml);
    rawXml = response.rawXml;
    parsedXml = response.parsedXml;
    summary.responseReceived = Boolean(rawXml.trim());
    summary.rawXmlReceived = Boolean(rawXml.trim());
    summary.parsedSuccessfully = true;
    summary.parsedXmlSuccess = true;
    summary.responseBytes = Buffer.byteLength(rawXml, "utf8");

    const extracted = entityExtractors[entity](parsedXml, input);
    normalized = extracted.records;
    const company = upsertCompany(getDb(), companyName, true);
    if (entity === "voucher_items") {
      const voucherRecords = entityExtractors.vouchers(parsedXml, input).records;
      saveEntityRecords(getDb(), "vouchers", company.id, companyName, voucherRecords, {
        fromDate: input.fromDate,
        toDate: input.toDate,
        batchSize: input.batchSize || 2000
      });
    }
    const saveStats = saveEntityRecords(getDb(), entity, company.id, companyName, extracted.records, {
      fromDate: input.fromDate,
      toDate: input.toDate,
      batchSize: input.batchSize || 2000
    });
    summary = {
      ...summary,
      parsedTopLevelKeys: extracted.topLevelKeys,
      normalPathCount: extracted.normalPathCount,
      fallbackPathCount: extracted.fallbackPathCount,
      normalizedCount: extracted.records.length,
      sampleRecords: extracted.records.slice(0, 5),
      savedCount: saveStats.savedCount,
      failedCount: extracted.failedCount + saveStats.failedCount,
      foundPath: extracted.foundPath,
      foundPaths: extracted.foundPath ? [extracted.foundPath] : [],
      warnings: extracted.warnings
    };
  } catch (error) {
    summary.error = error instanceof Error ? error.message : "Unknown entity sync error.";
    summary.errors = [summary.error];
    summary.failedCount = summary.failedCount || 1;
    logSyncError(companyName, entity, summary.error, summary);
  } finally {
    await fs.writeFile(path.join(debugDir, "response.xml"), rawXml, "utf8");
    await fs.writeFile(path.join(debugDir, "parsed.json"), JSON.stringify(parsedXml, null, 2), "utf8");
    await fs.writeFile(path.join(debugDir, "normalized.json"), JSON.stringify(normalized, null, 2), "utf8");
    await fs.writeFile(path.join(debugDir, "summary.json"), JSON.stringify(summary, null, 2), "utf8");
    saveRawTallyResponse(companyName, entity, requestUrl(input), requestXml, rawXml, parsedXml, normalized, summary);
    saveEntityDebugRun(summary);
  }

  return summary;
}

export async function syncEntities(entities: EntityName[], input: EntitySyncInput): Promise<EntityDebugSummary[]> {
  const results: EntityDebugSummary[] = [];
  for (const entity of entities) {
    results.push(await syncSingleEntity(entity, input));
  }
  return results;
}

function saveRawTallyResponse(
  companyName: string,
  entity: EntityName,
  url: string,
  requestXml: string,
  rawXml: string,
  parsedXml: unknown,
  normalized: unknown[],
  summary: EntityDebugSummary
): void {
  getDb().prepare(`
    INSERT INTO raw_tally_responses (company_name, entity_type, request_url, request_xml, response_xml, response_bytes, parsed_json, normalized_json, summary_json, captured_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    companyName,
    entity,
    url,
    requestXml,
    rawXml,
    Buffer.byteLength(rawXml || "", "utf8"),
    JSON.stringify(parsedXml),
    JSON.stringify(normalized),
    JSON.stringify(summary),
    new Date().toISOString()
  );
  const now = new Date().toISOString();
  for (const record of normalized) {
    const row = record as Record<string, unknown>;
    getDb().prepare(`
      INSERT INTO raw_tally_objects (company_name, entity_type, external_key, tally_guid, tally_master_id, alter_id, raw_json, captured_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      companyName,
      entity,
      String(row.external_key_seed || ""),
      String(row.guid || ""),
      String(row.master_id || ""),
      String(row.alter_id || ""),
      JSON.stringify((row.raw as unknown) || row),
      now
    );
  }
}

function saveEntityDebugRun(summary: EntityDebugSummary): void {
  getDb().prepare(`
    INSERT INTO entity_debug_runs (
      company_name, entity_type, debug_dir, request_sent, response_received, response_bytes, parsed_successfully,
      normal_path_count, fallback_path_count, found_paths_json, normalized_count, saved_count, failed_count,
      sample_records_json, errors_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    summary.companyName,
    summary.entity,
    summary.debugDir,
    summary.requestSent ? 1 : 0,
    summary.responseReceived ? 1 : 0,
    summary.responseBytes,
    summary.parsedSuccessfully ? 1 : 0,
    summary.normalPathCount,
    summary.fallbackPathCount,
    JSON.stringify(summary.foundPaths),
    summary.normalizedCount,
    summary.savedCount,
    summary.failedCount,
    JSON.stringify(summary.sampleRecords),
    JSON.stringify(summary.errors),
    new Date().toISOString()
  );
}

function logSyncError(companyName: string, entity: EntityName, errorMessage: string, details: unknown): void {
  getDb().prepare("INSERT INTO sync_errors (company_name, entity_type, error_message, details_json, created_at) VALUES (?, ?, ?, ?, ?)").run(
    companyName,
    entity,
    errorMessage,
    JSON.stringify(details),
    new Date().toISOString()
  );
}

export const coreEntities: EntityName[] = ["companies", "ledger_groups", "ledgers", "stock_groups", "stock_categories", "units", "godowns", "voucher_types", "price_levels", "cost_categories", "cost_centres", "currencies", "budgets", "stock_items"];
export const transactionEntities: EntityName[] = ["vouchers", "voucher_items", "bill_references", "stock_batches", "sales_orders", "purchase_orders", "purchase_order_items"];
export const reportEntities: EntityName[] = ["ledger_report_balances", "receivables", "payables", "trial_balance", "stock_summary"];
