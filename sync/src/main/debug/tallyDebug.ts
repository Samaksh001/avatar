import fs from "node:fs/promises";
import path from "node:path";
import { getDb } from "../db/database";
import { postTallyXml } from "../tally/tallyClient";
import { companiesXmlRequest, ledgersXmlRequest, stockItemsXmlRequest, vouchersXmlRequest } from "../tally/tallyXmlRequests";
import { parseCompanies, parseLedgers, parseStockItems, parseVouchers } from "../tally/tallyParsers";

type DebugEntity = "companies" | "ledgers" | "stock_items" | "vouchers" | "voucher_items" | "stock_summary";

export type TallyDebugInput = {
  ip: string;
  port: number;
  companyName: string;
  fromDate?: string;
  toDate?: string;
  batchSize?: number;
};

export type TallyDebugLayer = {
  entity: DebugEntity;
  requestXml: string;
  rawXmlPreview: string;
  parsedJsonPreview: unknown;
  normalizedPreview: unknown[];
  sqliteSavedCount: number;
  rawRecordCount: number;
  parsedRecordCount: number;
  normalizedRecordCount: number;
  failedParseCount: number;
  warnings: string[];
  files: Record<string, string>;
};

function safePathName(value: string): string {
  return value.replace(/[<>:"/\\|?*\u0000-\u001F]/g, "_").trim() || "unknown-company";
}

function timestamp(): string {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

function previewText(value: string, length = 6000): string {
  return value.length > length ? `${value.slice(0, length)}\n...truncated preview...` : value;
}

function previewJson(value: unknown): unknown {
  const text = JSON.stringify(value, null, 2);
  if (text.length > 8000) {
    return { preview: `${text.slice(0, 8000)}\n...truncated preview...` };
  }
  return JSON.parse(text);
}

function countRawTags(rawXml: string, tagName: string): number {
  const regex = new RegExp(`<${tagName}(\\s|>)`, "gi");
  return rawXml.match(regex)?.length || 0;
}

function countParsedObjects(parsed: unknown, tagName: string): number {
  let count = 0;
  const wanted = tagName.toUpperCase();
  function walk(node: unknown): void {
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (!node || typeof node !== "object") return;
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      if (key.toUpperCase() === wanted) count += Array.isArray(value) ? value.length : 1;
      walk(value);
    }
  }
  walk(parsed);
  return count;
}

function sqliteCount(entity: DebugEntity, companyName: string): number {
  const db = getDb();
  const tableByEntity: Record<DebugEntity, string> = {
    companies: "companies",
    ledgers: "ledgers",
    stock_items: "stock_items",
    vouchers: "vouchers",
    voucher_items: "voucher_items",
    stock_summary: "stock_snapshots"
  };
  const table = tableByEntity[entity];
  const row = db.prepare(`SELECT COUNT(*) AS count FROM ${table} WHERE company_name = ?`).get(companyName) as { count: number };
  return row.count;
}

async function writeDebugFiles(
  companyName: string,
  stamp: string,
  entity: DebugEntity,
  requestXml: string,
  rawXml: string,
  parsedJson: unknown,
  normalized: unknown[]
): Promise<Record<string, string>> {
  const dir = path.join(process.cwd(), "debug", safePathName(companyName), stamp);
  await fs.mkdir(dir, { recursive: true });
  const prefix = entity;
  const files = {
    request: path.join(dir, `${prefix}-request.xml`),
    response: path.join(dir, `${prefix}-response.xml`),
    parsed: path.join(dir, `${prefix}-parsed.json`),
    normalized: path.join(dir, `${prefix}-normalized.json`)
  };
  await Promise.all([
    fs.writeFile(files.request, requestXml, "utf8"),
    fs.writeFile(files.response, rawXml, "utf8"),
    fs.writeFile(files.parsed, JSON.stringify(parsedJson, null, 2), "utf8"),
    fs.writeFile(files.normalized, JSON.stringify(normalized, null, 2), "utf8")
  ]);
  return files;
}

function saveSnapshot(
  companyName: string,
  entity: DebugEntity,
  capturedAt: string,
  requestXml: string,
  rawXml: string,
  parsedJson: unknown,
  normalized: unknown[],
  rawCount: number,
  parsedCount: number,
  normalizedCount: number,
  sqliteCount: number,
  warnings: string[]
): void {
  getDb().prepare(`
    INSERT INTO tally_entity_snapshots (
      company_name, entity_type, captured_at, request_xml, raw_xml, parsed_json, normalized_json,
      raw_count, parsed_count, normalized_count, sqlite_count, warnings_json
    ) VALUES (
      @companyName, @entity, @capturedAt, @requestXml, @rawXml, @parsedJson, @normalizedJson,
      @rawCount, @parsedCount, @normalizedCount, @sqliteCount, @warningsJson
    )
  `).run({
    companyName,
    entity,
    capturedAt,
    requestXml,
    rawXml,
    parsedJson: JSON.stringify(parsedJson),
    normalizedJson: JSON.stringify(normalized),
    rawCount,
    parsedCount,
    normalizedCount,
    sqliteCount,
    warningsJson: JSON.stringify(warnings)
  });
}

async function debugEntity(input: TallyDebugInput, stamp: string, entity: DebugEntity): Promise<TallyDebugLayer> {
  if (entity === "stock_summary" || entity === "voucher_items") {
    const files = await writeDebugFiles(input.companyName, stamp, entity, "", "", {}, []);
    const warning =
      entity === "stock_summary"
        ? "Stock summary XML is not implemented yet, so this layer is intentionally empty."
        : "Voucher item XML is not enabled yet because voucher inventory detail previously made Tally unstable.";
    return {
      entity,
      requestXml: "",
      rawXmlPreview: "",
      parsedJsonPreview: {},
      normalizedPreview: [],
      sqliteSavedCount: sqliteCount(entity, input.companyName),
      rawRecordCount: 0,
      parsedRecordCount: 0,
      normalizedRecordCount: 0,
      failedParseCount: 0,
      warnings: [warning],
      files
    };
  }

  const config = {
    companies: {
      tag: "COMPANY",
      request: companiesXmlRequest(),
      normalize: parseCompanies
    },
    ledgers: {
      tag: "LEDGER",
      request: ledgersXmlRequest(input.companyName, { limit: input.batchSize }),
      normalize: parseLedgers
    },
    stock_items: {
      tag: "STOCKITEM",
      request: stockItemsXmlRequest(input.companyName, { limit: input.batchSize }),
      normalize: parseStockItems
    },
    vouchers: {
      tag: "VOUCHER",
      request: vouchersXmlRequest(input.companyName, input.fromDate, input.toDate, input.batchSize),
      normalize: parseVouchers
    }
  }[entity];

  const warnings: string[] = [];
  let rawXml = "";
  let parsedXml: unknown = {};
  let normalized: unknown[] = [];
  let failedParseCount = 0;

  try {
    const response = await postTallyXml(input.ip, input.port, config.request);
    rawXml = response.rawXml;
    parsedXml = response.parsedXml;
    normalized = config.normalize(response.parsedXml);
  } catch (error) {
    failedParseCount = 1;
    warnings.push(error instanceof Error ? error.message : "Unknown Tally debug failure.");
  }

  const rawRecordCount = rawXml ? countRawTags(rawXml, config.tag) : 0;
  const parsedRecordCount = countParsedObjects(parsedXml, config.tag);
  const normalizedRecordCount = normalized.length;
  const sqliteSavedCount = sqliteCount(entity, input.companyName);

  if (rawRecordCount !== parsedRecordCount) warnings.push(`Raw count ${rawRecordCount} differs from parsed count ${parsedRecordCount}.`);
  if (parsedRecordCount !== normalizedRecordCount) warnings.push(`Parsed count ${parsedRecordCount} differs from normalized count ${normalizedRecordCount}.`);
  if (sqliteSavedCount < normalizedRecordCount) warnings.push(`SQLite saved rows ${sqliteSavedCount} is lower than normalized count ${normalizedRecordCount}.`);

  const files = await writeDebugFiles(input.companyName, stamp, entity, config.request, rawXml, parsedXml, normalized);
  saveSnapshot(
    input.companyName,
    entity,
    stamp,
    config.request,
    rawXml,
    parsedXml,
    normalized,
    rawRecordCount,
    parsedRecordCount,
    normalizedRecordCount,
    sqliteSavedCount,
    warnings
  );

  return {
    entity,
    requestXml: config.request,
    rawXmlPreview: previewText(rawXml),
    parsedJsonPreview: previewJson(parsedXml),
    normalizedPreview: normalized.slice(0, 50),
    sqliteSavedCount,
    rawRecordCount,
    parsedRecordCount,
    normalizedRecordCount,
    failedParseCount,
    warnings,
    files
  };
}

export async function runTallyDebug(input: TallyDebugInput): Promise<{ timestamp: string; layers: TallyDebugLayer[] }> {
  const stamp = timestamp();
  const layers = [];
  for (const entity of ["companies", "ledgers", "stock_items", "vouchers", "voucher_items", "stock_summary"] as DebugEntity[]) {
    layers.push(await debugEntity(input, stamp, entity));
  }
  return { timestamp: stamp, layers };
}
