import fs from "node:fs";
import path from "node:path";
import { XMLParser } from "fast-xml-parser";
import { z } from "zod";
import { getSettings } from "../config/settingsStore";
import { getDb, openStandaloneDatabase } from "../db/database";
import { normalizeName, nowIso } from "../db/repositories/repoUtils";
import { companyStorage, useCompanyDatabase } from "../storage/companyStorage";
import { parseXml, postTallyImportXml, testTallyConnection } from "../tally/tallyClient";
import { mayAskTally } from "../tally/tallyGuard";
import { runPriorityMainProcessTallyTask } from "../workers/runWorker";

const tallyResponseParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  textNodeName: "#text",
  trimValues: true,
  parseTagValue: false
});

const itemSchema = z.object({
  stockItemName: z.string().trim().optional(),
  tallyStockItemName: z.string().trim().optional(),
  description: z.string().trim().optional(),
  quantity: z.coerce.number().positive(),
  unit: z.string().trim().min(1),
  rate: z.coerce.number(),
  amount: z.coerce.number(),
  godown: z.string().trim().optional(),
  dueDate: z.string().trim().regex(/^\d{8}$/).optional(),
  orderLineId: z.string().trim().optional()
});

export const salesOrderPayloadSchema = z.object({
  sourceOrderId: z.string().trim().min(1),
  firm: z.string().trim().min(1),
  tallyCompanyName: z.string().trim().min(1),
  voucherType: z.string().trim().min(1).default("Sales Order"),
  voucherTypeExact: z.boolean().default(false),
  // With voucherTypeExact: names tried in order after voucherType (the same
  // type under an older name).
  voucherTypeAlternates: z.array(z.string().trim().min(1)).max(5).default([]),
  voucherNumber: z.string().trim().optional(),
  optional: z.boolean().default(true),
  orderDate: z.string().trim().regex(/^\d{8}$/),
  effectiveDate: z.string().trim().regex(/^\d{8}$/).optional(),
  partyLedgerName: z.string().trim().min(1),
  buyerName: z.string().trim().optional(),
  salesLedgerName: z.string().trim().default(""),
  buyerAddress: z.array(z.string()).default([]),
  placeOfSupply: z.string().trim().optional(),
  stateName: z.string().trim().optional(),
  gstNumber: z.string().trim().optional(),
  priceLevel: z.string().trim().optional(),
  reference: z.string().trim().optional(),
  narration: z.string().trim().optional(),
  items: z.array(itemSchema).min(1),
  terms: z.string().trim().optional(),
  createdBy: z.string().trim().optional(),
  approvedBy: z.string().trim().optional(),
  metadata: z.record(z.unknown()).default({}),
  approved: z.boolean().optional(),
  forceReExport: z.boolean().default(false),
  forceReason: z.string().trim().optional()
});

export type SalesOrderPayload = z.infer<typeof salesOrderPayloadSchema>;

export type SalesOrderDryRunResult = {
  ok: boolean;
  canPush: boolean;
  errors: string[];
  warnings: string[];
  resolvedVoucherType: string;
  resolvedVoucherNumber: string;
  resolvedReference: string;
  resolvedLedger: string;
  resolvedItems: Array<{ input: string; resolved: string; unit: string; ok: boolean }>;
  totalQty: number;
  totalAmount: number;
  xmlPreviewPath: string;
  xmlPreview: string;
  optionalField: string;
};

export type SalesOrderPushResult = SalesOrderDryRunResult & {
  sourceOrderId: string;
  tallyVoucherNumber?: string;
  tallyResponse?: string;
  requestXmlPath?: string;
  responseXmlPath?: string;
  status: "dry-run" | "exported" | "failed";
};

type MasterRow = {
  name: string;
  normalized_name: string;
  aliases?: string;
  base_unit?: string;
  alternate_unit?: string;
  parent_group?: string;
  numbering_method?: string;
  raw_json?: string;
};

function escapeXml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function tag(name: string, value: unknown): string {
  return `<${name}>${escapeXml(value)}</${name}>`;
}

function yyyymmddToTally(value: string): string {
  return value.replace(/-/g, "");
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function financialYearSuffix(yyyymmdd: string): string {
  const year = Number(yyyymmdd.slice(0, 4));
  const month = Number(yyyymmdd.slice(4, 6));
  const startYear = month >= 4 ? year : year - 1;
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, "0")}`;
}

function salesOrderPrefix(voucherTypeName: string): string {
  const match = String(voucherTypeName || "").match(/\b(SO|S\.O\.|SALES\s*ORDER)\b/i);
  return match && /^so$/i.test(match[1].replace(/\./g, "")) ? "So" : "So";
}

function compactName(value: unknown): string {
  return normalizeName(String(value || "")).replace(/[^a-z0-9]/g, "");
}

function parseSeriesNumber(value: unknown): number {
  const text = String(value || "").trim();
  const match = text.match(/^(?:So|SO|S\/O)\s*\/\s*(\d{1,6})$/i);
  return match ? Number(match[1]) : 0;
}

function exportRoot(companyName: string): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  return path.join(companyStorage(companyName).reportsDir, "sales-order-export", stamp);
}

function findByNameOrAlias(rows: MasterRow[], inputName: string): MasterRow | null {
  const wanted = normalizeName(inputName);
  const exact = rows.find((row) => normalizeName(row.name) === wanted || row.normalized_name === wanted);
  if (exact) return exact;
  return rows.find((row) => {
    if (!row.aliases) return false;
    try {
      const aliases = JSON.parse(row.aliases) as string[];
      return aliases.some((alias) => normalizeName(alias) === wanted);
    } catch {
      return false;
    }
  }) ?? null;
}

function loadMasters(companyName: string): { ledgers: MasterRow[]; stockItems: MasterRow[]; voucherTypes: MasterRow[] } {
  useCompanyDatabase(companyName);
  const db = getDb();
  return {
    ledgers: db.prepare("SELECT ledger_name AS name, normalized_name, aliases FROM ledgers WHERE company_name = ? AND is_deleted = 0").all(companyName) as MasterRow[],
    stockItems: db
      .prepare("SELECT item_name AS name, normalized_name, aliases, base_unit, alternate_unit FROM stock_items WHERE company_name = ? AND is_deleted = 0")
      .all(companyName) as MasterRow[],
    voucherTypes: db
      .prepare("SELECT voucher_type_name AS name, normalized_name, parent_group, numbering_method, raw_json FROM voucher_types WHERE company_name = ?")
      .all(companyName) as MasterRow[]
  };
}

function isSalesOrderVoucherType(row: MasterRow): boolean {
  const name = normalizeName(row.name);
  const parent = normalizeName(row.parent_group || "");
  return name.includes("sales") && name.includes("order") || parent.includes("sales") && parent.includes("order");
}

function isGenericSalesOrderType(row: MasterRow): boolean {
  const name = compactName(row.name);
  return name === "salesorder" || name === "salesorderclosed" || name.endsWith("closed");
}

function resolveSalesOrderVoucherType(rows: MasterRow[], requested: string, orderDate: string): MasterRow | null {
  const fy = financialYearSuffix(orderDate);
  const salesOrderTypes = rows.filter(isSalesOrderVoucherType);
  const exact = findByNameOrAlias(rows, requested);
  const concreteForYear = salesOrderTypes.find((row) => {
    const name = normalizeName(row.name);
    return name.includes(normalizeName(fy)) && !isGenericSalesOrderType(row);
  });
  const concreteAnyYear = salesOrderTypes.find((row) => !isGenericSalesOrderType(row));

  if (exact && isSalesOrderVoucherType(exact) && !isGenericSalesOrderType(exact)) return exact;
  if (concreteForYear) return concreteForYear;
  if (concreteAnyYear) return concreteAnyYear;
  if (exact) return exact;
  return salesOrderTypes[0] ?? null;
}

// The sales ledger this company bills with most: the one named on the most
// sales vouchers, among the ledgers under Sales Accounts.
export function usualSalesLedger(companyName: string): string {
  useCompanyDatabase(companyName);
  const db = getDb();
  const groups = db.prepare("SELECT group_name AS name, parent_group AS parent, primary_group AS top FROM ledger_groups WHERE company_name = ?").all(companyName) as Array<{ name: string; parent?: string; top?: string }>;
  const under = new Set(["sales accounts"]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const group of groups) {
      const name = normalizeName(group.name);
      if (under.has(name) || !(under.has(normalizeName(group.parent || "")) || normalizeName(group.top || "") === "sales accounts")) continue;
      under.add(name);
      grew = true;
    }
  }
  const ledgers = (db.prepare("SELECT ledger_name AS name, parent_group AS parent FROM ledgers WHERE company_name = ? AND is_deleted = 0").all(companyName) as Array<{ name: string; parent?: string }>)
    .filter((ledger) => under.has(normalizeName(ledger.parent || "")));
  if (ledgers.length < 2) return ledgers[0]?.name || "";
  const bills = db.prepare("SELECT raw_json AS raw FROM vouchers WHERE company_name = ? AND LOWER(voucher_type) LIKE '%sales%' AND LOWER(voucher_type) NOT LIKE '%order%' ORDER BY voucher_date DESC LIMIT 200").all(companyName) as Array<{ raw?: string }>;
  let best = { name: "", used: 0 };
  for (const { name } of ledgers) {
    const quoted = JSON.stringify(name);
    const used = bills.filter((bill) => bill.raw?.includes(quoted)).length;
    if (used > best.used) best = { name, used };
  }
  return best.name;
}

function alreadyExported(sourceOrderId: string): boolean {
  const db = getDb();
  const row = db.prepare("SELECT id FROM sales_order_export_logs WHERE sourceOrderId = ? AND status = 'exported'").get(sourceOrderId);
  return Boolean(row);
}

function nextSalesOrderVoucherNumber(companyName: string, resolvedVoucherType: string, requested?: string): string {
  if (requested?.trim()) return requested.trim();
  useCompanyDatabase(companyName);
  const db = getDb();
  const prefix = salesOrderPrefix(resolvedVoucherType);
  const orderRows = db.prepare(`
    SELECT order_number AS value FROM sales_orders WHERE company_name = ?
    UNION ALL
    SELECT voucher_number AS value FROM vouchers WHERE company_name = ? AND LOWER(voucher_type) LIKE '%sales%order%'
    UNION ALL
    SELECT tallyVoucherNumber AS value FROM sales_order_export_logs WHERE tallyCompanyName = ? AND status = 'exported'
  `).all(companyName, companyName, companyName) as Array<{ value?: string }>;
  const maxSeen = orderRows.reduce((max, row) => Math.max(max, parseSeriesNumber(row.value)), 0);
  return `${prefix}/${maxSeen + 1}`;
}

function referenceFromVoucherNumber(voucherNumber: string, fallback: string): string {
  const serial = parseSeriesNumber(voucherNumber);
  return serial ? String(serial) : fallback;
}

function resolveReference(payload: SalesOrderPayload, voucherNumber: string): string {
  const manual = String(payload.reference || "").trim();
  if (manual && !/^AVATAR-ORDER-/i.test(manual)) return manual;
  return referenceFromVoucherNumber(voucherNumber, payload.sourceOrderId);
}

function buildSalesOrderXml(
  payload: SalesOrderPayload,
  resolvedVoucherType: string,
  resolvedVoucherNumber: string,
  resolvedReference: string,
  resolvedLedger: string,
  resolvedSalesLedger: string,
  resolvedItems: SalesOrderDryRunResult["resolvedItems"]
): string {
  const date = yyyymmddToTally(payload.orderDate);
  const effectiveDate = yyyymmddToTally(payload.effectiveDate || payload.orderDate);
  const totalAmount = round2(payload.items.reduce((sum, item) => sum + item.amount, 0));
  const narration = [
    payload.narration,
    `Avatar source order: ${payload.sourceOrderId}`,
    payload.createdBy ? `Created by: ${payload.createdBy}` : "",
    payload.approvedBy ? `Approved by: ${payload.approvedBy}` : "",
    payload.terms ? `Terms: ${payload.terms}` : ""
  ].filter(Boolean).join(" | ");

  const addressLines = (payload.buyerAddress || []).map((line) => tag("BASICBUYERADDRESS", line)).join("");
  const inventoryXml = payload.items.map((item, index) => {
    const resolved = resolvedItems[index]?.resolved || item.tallyStockItemName || item.stockItemName || "";
    const dueDate = yyyymmddToTally(item.dueDate || payload.effectiveDate || payload.orderDate);
    return `
        <ALLINVENTORYENTRIES.LIST>
          ${tag("STOCKITEMNAME", resolved)}
          ${tag("ISDEEMEDPOSITIVE", "No")}
          ${tag("ACTUALQTY", `${item.quantity} ${item.unit}`)}
          ${tag("BILLEDQTY", `${item.quantity} ${item.unit}`)}
          ${tag("RATE", `${item.rate}/${item.unit}`)}
          ${tag("AMOUNT", round2(item.amount))}
          ${item.description ? tag("BASICUSERDESCRIPTION", item.description) : ""}
          <BATCHALLOCATIONS.LIST>
            ${tag("GODOWNNAME", item.godown || "Main Location")}
            ${tag("BATCHNAME", "Primary Batch")}
            ${tag("ORDERNO", resolvedReference)}
            ${tag("ORDERDUEDATE", dueDate)}
            ${tag("AMOUNT", round2(item.amount))}
            ${tag("ACTUALQTY", `${item.quantity} ${item.unit}`)}
            ${tag("BILLEDQTY", `${item.quantity} ${item.unit}`)}
          </BATCHALLOCATIONS.LIST>
          <ACCOUNTINGALLOCATIONS.LIST>
            ${tag("LEDGERNAME", resolvedSalesLedger)}
            ${tag("ISDEEMEDPOSITIVE", "No")}
            ${tag("LEDGERFROMITEM", "No")}
            ${tag("REMOVEZEROENTRIES", "No")}
            ${tag("ISPARTYLEDGER", "No")}
            ${tag("AMOUNT", round2(item.amount))}
          </ACCOUNTINGALLOCATIONS.LIST>
        </ALLINVENTORYENTRIES.LIST>`;
  }).join("");
  const partyLedgerXml = `
          <LEDGERENTRIES.LIST>
            ${tag("LEDGERNAME", resolvedLedger)}
            ${tag("ISDEEMEDPOSITIVE", "Yes")}
            ${tag("ISLASTDEEMEDPOSITIVE", "Yes")}
            ${tag("AMOUNT", -Math.abs(totalAmount))}
            <BILLALLOCATIONS.LIST>
              ${tag("BILLTYPE", "On Account")}
              ${tag("AMOUNT", -Math.abs(totalAmount))}
            </BILLALLOCATIONS.LIST>
          </LEDGERENTRIES.LIST>`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<ENVELOPE>
  <HEADER>
    <TALLYREQUEST>Import Data</TALLYREQUEST>
  </HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>Vouchers</REPORTNAME>
        <STATICVARIABLES>
          ${tag("SVCURRENTCOMPANY", payload.tallyCompanyName)}
        </STATICVARIABLES>
      </REQUESTDESC>
      <REQUESTDATA>
        <TALLYMESSAGE xmlns:UDF="TallyUDF">
          <VOUCHER REMOTEID="${escapeXml(`AVATAR-${payload.sourceOrderId}`)}" VCHTYPE="${escapeXml(resolvedVoucherType)}" ACTION="Create" OBJVIEW="Invoice Voucher View">
            ${tag("DATE", date)}
            ${tag("EFFECTIVEDATE", effectiveDate)}
            ${tag("VOUCHERTYPENAME", resolvedVoucherType)}
            ${tag("VOUCHERNUMBER", resolvedVoucherNumber)}
            ${tag("NUMBERINGSTYLE", "Auto Retain")}
            ${tag("VOUCHERNUMBERSERIES", "Default")}
            ${tag("PERSISTEDVIEW", "Invoice Voucher View")}
            ${tag("ISDEEMEDPOSITIVE", "Yes")}
            ${tag("ISOPTIONAL", payload.optional ? "Yes" : "No")}
            ${tag("ISINVOICE", "No")}
            ${tag("ASORIGINAL", "No")}
            ${tag("PARTYLEDGERNAME", resolvedLedger)}
            ${tag("PARTYNAME", resolvedLedger)}
            ${tag("REFERENCE", resolvedReference)}
            ${tag("BASICBUYERNAME", payload.buyerName || resolvedLedger)}
            ${tag("BASICBASEPARTYNAME", resolvedLedger)}
            ${tag("PARTYMAILINGNAME", payload.buyerName || resolvedLedger)}
            ${addressLines}
            ${payload.placeOfSupply ? tag("PLACEOFSUPPLY", payload.placeOfSupply) : ""}
            ${payload.stateName ? tag("STATENAME", payload.stateName) : ""}
            ${payload.gstNumber ? tag("PARTYGSTIN", payload.gstNumber) : ""}
            ${payload.priceLevel ? tag("PRICELEVEL", payload.priceLevel) : ""}
            ${tag("AMOUNT", -Math.abs(totalAmount))}
            ${tag("NARRATION", narration)}
            ${inventoryXml}
            ${partyLedgerXml}
          </VOUCHER>
        </TALLYMESSAGE>
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>`;
}

function writeText(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, "utf8");
}

function insertLog(payload: SalesOrderPayload, result: Partial<SalesOrderPushResult>, status: string, errorMessage = ""): void {
  useCompanyDatabase(payload.tallyCompanyName);
  const db = getDb();
  const now = nowIso();
  db.prepare(`
    INSERT INTO sales_order_export_logs (
      sourceOrderId, firm, tallyCompanyName, partyLedgerName, orderDate, itemCount, totalQty, totalAmount, status,
      dryRunOk, pushedAt, requestXmlPath, responseXmlPath, tallyVoucherNumber, tallyResponseSummary,
      createdBy, approvedBy, errorMessage, forceReason, createdAt, updatedAt
    ) VALUES (
      @sourceOrderId, @firm, @tallyCompanyName, @partyLedgerName, @orderDate, @itemCount, @totalQty, @totalAmount, @status,
      @dryRunOk, @pushedAt, @requestXmlPath, @responseXmlPath, @tallyVoucherNumber, @tallyResponseSummary,
      @createdBy, @approvedBy, @errorMessage, @forceReason, @createdAt, @updatedAt
    )
  `).run({
    sourceOrderId: payload.sourceOrderId,
    firm: payload.firm,
    tallyCompanyName: payload.tallyCompanyName,
    partyLedgerName: payload.partyLedgerName,
    orderDate: payload.orderDate,
    itemCount: payload.items.length,
    totalQty: result.totalQty || 0,
    totalAmount: result.totalAmount || 0,
    status,
    dryRunOk: result.ok ? 1 : 0,
    pushedAt: status === "exported" ? now : null,
    requestXmlPath: result.requestXmlPath || result.xmlPreviewPath || "",
    responseXmlPath: result.responseXmlPath || "",
    tallyVoucherNumber: result.tallyVoucherNumber || "",
    tallyResponseSummary: result.tallyResponse ? String(result.tallyResponse).slice(0, 1000) : "",
    createdBy: payload.createdBy || "",
    approvedBy: payload.approvedBy || "",
    errorMessage,
    forceReason: payload.forceReason || "",
    createdAt: now,
    updatedAt: now
  });
}

export function dryRunSalesOrderExport(input: unknown): SalesOrderDryRunResult {
  const payload = salesOrderPayloadSchema.parse(input);
  const errors: string[] = [];
  const warnings: string[] = [];
  const settings = getSettings();

  if (!settings.allowedCompanies?.some((company) => normalizeName(company) === normalizeName(payload.tallyCompanyName) || normalizeName(company) === normalizeName(payload.firm))) {
    errors.push(`Company ${payload.tallyCompanyName} has not been copied by Avatar Sync on this PC yet. Copy it once, then send the order again.`);
  }
  if (settings.requireApprovalBeforePush !== false && !payload.approvedBy && payload.approved !== true) {
    errors.push("Order is not approved. Provide approvedBy or approved=true.");
  }
  if (!payload.optional) errors.push("Sales Order export must create an Optional voucher.");

  const masters = loadMasters(payload.tallyCompanyName);
  const voucherType = payload.voucherTypeExact
    ? [payload.voucherType, ...payload.voucherTypeAlternates].map((name) => findByNameOrAlias(masters.voucherTypes, name)).find(Boolean) ?? null
    : resolveSalesOrderVoucherType(masters.voucherTypes, payload.voucherType, payload.orderDate);
  if (payload.voucherTypeExact) {
    if (!voucherType) {
      const others = payload.voucherTypeAlternates.length ? ` (nor ${payload.voucherTypeAlternates.map((name) => `'${name}'`).join(' or ')})` : '';
      errors.push(`Tally has no voucher type '${payload.voucherType}'${others}. Create or rename it in Tally, then resend.`);
    }
  } else if (!voucherType) {
    const available = masters.voucherTypes.map((row) => row.name).filter(Boolean).slice(0, 30).join(", ");
    errors.push(`Sales Order voucher type not found in synced Tally voucher types. Requested '${payload.voucherType}'. Available examples: ${available || "none"}`);
  } else if (isGenericSalesOrderType(voucherType) && !masters.voucherTypes.some((row) => isSalesOrderVoucherType(row) && !isGenericSalesOrderType(row))) {
    warnings.push(`Using '${voucherType.name}', this company's only Sales Order voucher type.`);
  } else if (isGenericSalesOrderType(voucherType)) {
    const available = masters.voucherTypes
      .filter(isSalesOrderVoucherType)
      .map((row) => row.name)
      .filter(Boolean)
      .join(", ");
    errors.push(`Resolved voucher type '${voucherType.name}' is a generic/closed parent type. Select the real year voucher type, for example Sales Order 2026-27. Available Sales Order types: ${available || "none"}`);
  }
  const ledger = findByNameOrAlias(masters.ledgers, payload.partyLedgerName);
  if (!ledger) errors.push(`Party ledger not found in synced Tally ledgers: ${payload.partyLedgerName}`);

  const resolvedItems = payload.items.map((item) => {
    const inputName = item.tallyStockItemName || item.stockItemName || "";
    const stockItem = inputName ? findByNameOrAlias(masters.stockItems, inputName) : null;
    if (!inputName) errors.push(`Blank stock item name on line ${item.orderLineId || "unknown"}.`);
    if (!stockItem) errors.push(`Stock item not found in synced Tally stock items: ${inputName}`);
    const expected = round2(item.quantity * item.rate);
    if (Math.abs(expected - round2(item.amount)) > 0.05) {
      errors.push(`Amount mismatch for ${inputName}: quantity x rate is ${expected}, payload amount is ${item.amount}.`);
    }
    const tallyUnits = [stockItem?.base_unit, stockItem?.alternate_unit].filter(Boolean).map((unit) => normalizeName(unit));
    if (stockItem && tallyUnits.length && !tallyUnits.includes(normalizeName(item.unit))) {
      warnings.push(`Unit ${item.unit} does not exactly match synced unit for ${stockItem.name} (${tallyUnits.join(", ")}).`);
    }
    return { input: inputName, resolved: stockItem?.name || "", unit: item.unit, ok: Boolean(stockItem) };
  });

  useCompanyDatabase(payload.tallyCompanyName);
  if (settings.preventDuplicateSourceOrderId !== false && !payload.forceReExport && alreadyExported(payload.sourceOrderId)) {
    errors.push(`Source order ${payload.sourceOrderId} was already exported successfully.`);
  }
  if (payload.forceReExport && !payload.forceReason) {
    errors.push("Force re-export requires forceReason.");
  }

  const totalQty = round2(payload.items.reduce((sum, item) => sum + item.quantity, 0));
  const totalAmount = round2(payload.items.reduce((sum, item) => sum + item.amount, 0));
  const wantedSalesLedger = payload.salesLedgerName || usualSalesLedger(payload.tallyCompanyName);
  const salesLedger = wantedSalesLedger ? findByNameOrAlias(masters.ledgers, wantedSalesLedger) : null;
  if (!wantedSalesLedger) errors.push("No sales ledger is known for this company. Choose one in Avatar: Company settings, Tally orders.");
  else if (!salesLedger) errors.push(`Sales ledger not found in Tally: ${wantedSalesLedger}`);
  const resolvedVoucherType = voucherType?.name || payload.voucherType;
  const resolvedVoucherNumber = nextSalesOrderVoucherNumber(payload.tallyCompanyName, resolvedVoucherType, payload.voucherNumber);
  const resolvedReference = resolveReference(payload, resolvedVoucherNumber);
  const xmlPreview = buildSalesOrderXml(payload, resolvedVoucherType, resolvedVoucherNumber, resolvedReference, ledger?.name || payload.partyLedgerName, salesLedger?.name || wantedSalesLedger, resolvedItems);
  const previewDir = exportRoot(payload.tallyCompanyName);
  const xmlPreviewPath = path.join(previewDir, `${payload.sourceOrderId}-dry-run.xml`);
  writeText(xmlPreviewPath, xmlPreview);

  const result = {
    ok: errors.length === 0,
    canPush: errors.length === 0 && settings.allowSalesOrderExport === true && settings.tallyPushMode === "enabled",
    errors,
    warnings,
    resolvedVoucherType,
    resolvedVoucherNumber,
    resolvedReference,
    resolvedLedger: ledger?.name || "",
    resolvedItems,
    totalQty,
    totalAmount,
    xmlPreviewPath,
    xmlPreview,
    optionalField: "<ISOPTIONAL>Yes</ISOPTIONAL>"
  };
  insertLog(payload, { ...result, status: "dry-run" }, "dry-run", errors.join("; "));
  return result;
}

function tallyImportSucceeded(rawXml: string): { ok: boolean; summary: string; voucherNumber?: string } {
  try {
    const parsed = tallyResponseParser.parse(rawXml) as Record<string, unknown>;
    const text = JSON.stringify(parsed);
    const createdMatch = text.match(/"CREATED"\s*:\s*"?(\d+)/i);
    const alteredMatch = text.match(/"ALTERED"\s*:\s*"?(\d+)/i);
    const errorsMatch = text.match(/"ERRORS"\s*:\s*"?(\d+)/i);
    const created = Number(createdMatch?.[1] || 0);
    const altered = Number(alteredMatch?.[1] || 0);
    const errors = Number(errorsMatch?.[1] || 0);
    return { ok: errors === 0 && (created > 0 || altered > 0 || /<CREATED>1<\/CREATED>/i.test(rawXml)), summary: text.slice(0, 1000) };
  } catch {
    return { ok: /<CREATED>1<\/CREATED>/i.test(rawXml) && !/<ERRORS>[1-9]/i.test(rawXml), summary: rawXml.slice(0, 1000) };
  }
}

async function keepLog(payload: SalesOrderPayload, result: SalesOrderPushResult): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      insertLog(payload, result, result.status, result.errors.join("; "));
      return;
    } catch (error) {
      if (attempt >= 5) {
        result.warnings = [...(result.warnings || []), `The order's own record could not be saved: ${error instanceof Error ? error.message : String(error)}`];
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
    }
  }
}

const ORDERS_OFF = 'Sending orders to Tally is switched off. Open Avatar Sync and tick "Send approved orders to Tally".';

async function pushSalesOrderExportNow(input: unknown): Promise<SalesOrderPushResult> {
  const payload = salesOrderPayloadSchema.parse(input);
  const settings = getSettings();
  const dryRun = dryRunSalesOrderExport(payload);
  if (!dryRun.ok) {
    return { ...dryRun, sourceOrderId: payload.sourceOrderId, status: "failed" };
  }
  if (!settings.allowSalesOrderExport || settings.tallyPushMode !== "enabled") {
    const message = ORDERS_OFF;
    insertLog(payload, dryRun, "failed", message);
    return { ...dryRun, sourceOrderId: payload.sourceOrderId, status: "failed", errors: [...dryRun.errors, message] };
  }

  const wait = await mayAskTally();
  if (wait) {
    const message = `Not sent yet. ${wait.message}`;
    insertLog(payload, dryRun, "failed", message);
    return { ...dryRun, sourceOrderId: payload.sourceOrderId, status: "failed", errors: [...dryRun.errors, message] };
  }

  const connection = await testTallyConnection(settings.ip, settings.port);
  if (!connection.connected) {
    const message = `Tally is disconnected: ${connection.message}`;
    insertLog(payload, dryRun, "failed", message);
    return { ...dryRun, sourceOrderId: payload.sourceOrderId, status: "failed", errors: [...dryRun.errors, message] };
  }

  const requestXmlPath = dryRun.xmlPreviewPath.replace("-dry-run.xml", "-request.xml");
  writeText(requestXmlPath, dryRun.xmlPreview);
  let responseXmlPath = requestXmlPath.replace("-request.xml", "-response.xml");
  let rawResponse = "";
  try {
    rawResponse = await postTallyImportXml(settings.ip, settings.port, dryRun.xmlPreview, { timeoutMs: 120000, retryOnTimeout: false, gapMs: 100 });
    writeText(responseXmlPath, rawResponse);
    const parsedResponse = await parseXml(rawResponse);
    const outcome = tallyImportSucceeded(rawResponse);
    const result: SalesOrderPushResult = {
      ...dryRun,
      sourceOrderId: payload.sourceOrderId,
      tallyVoucherNumber: dryRun.resolvedVoucherNumber,
      tallyResponse: JSON.stringify(parsedResponse),
      requestXmlPath,
      responseXmlPath,
      status: outcome.ok ? "exported" : "failed",
      ok: outcome.ok,
      canPush: false,
      errors: outcome.ok ? [] : [`Tally import did not report success. ${outcome.summary}`]
    };
    // It is in Tally now. The note of that is what stops a second copy, and a
    // sync may be writing to the same file at this moment: try until it is kept,
    // and never call an order that went in "failed" because of the note.
    await keepLog(payload, result);
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    responseXmlPath = responseXmlPath || "";
    if (rawResponse) writeText(responseXmlPath, rawResponse);
    const result: SalesOrderPushResult = {
      ...dryRun,
      sourceOrderId: payload.sourceOrderId,
      tallyResponse: rawResponse,
      requestXmlPath,
      responseXmlPath,
      status: "failed",
      ok: false,
      canPush: false,
      errors: [...dryRun.errors, message]
    };
    insertLog(payload, result, "failed", message);
    return result;
  }
}

export async function pushSalesOrderExport(input: unknown): Promise<SalesOrderPushResult> {
  return runPriorityMainProcessTallyTask("sales order Tally push", () => pushSalesOrderExportNow(input));
}

export function getSalesOrderExportLogs(companyName?: string): unknown[] {
  const settings = getSettings();
  const targetCompany = companyName || settings.selectedCompany;
  const sql = targetCompany
    ? "SELECT * FROM sales_order_export_logs WHERE tallyCompanyName = ? ORDER BY id DESC LIMIT 200"
    : "SELECT * FROM sales_order_export_logs ORDER BY id DESC LIMIT 200";
  if (targetCompany) {
    const dbPath = companyStorage(targetCompany).dbPath;
    if (!fs.existsSync(dbPath)) return [];
    const ro = openStandaloneDatabase(dbPath, { readonly: true, fileMustExist: true });
    try {
      ro.pragma("busy_timeout = 750");
      return ro.prepare(sql).all(targetCompany);
    } catch {
      return [];
    } finally {
      ro.close();
    }
  }
  return getDb().prepare(sql).all();
}

export type SalesOrderExportStatus = {
  ok: boolean;
  sourceOrderId: string;
  company: string;
  exported: boolean;
  tallyVoucherNumber: string;
  pushedAt: string;
  logs: unknown[];
  tally: SalesOrderTallyEvidence | null;
};

export type SalesOrderTallyEvidence = {
  voucherType: string;
  voucherDate: string;
  optional: boolean | null;
  created: number;
  altered: number;
  errors: number;
  masterId: string;
  confirmedAt: string;
  seen: { voucherNumber: string; voucherType: string; date: string; masterId: string; lastSeenAt: string; lastSyncedAt: string } | null;
  indexCheckedAt: string;
};

function readSmallText(filePath: unknown): string {
  try {
    const file = String(filePath || "");
    if (!file || !fs.existsSync(file) || fs.statSync(file).size > 2_000_000) return "";
    return fs.readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

function xmlTag(xml: string, name: string): string {
  const match = xml.match(new RegExp(`<${name}>([^<]*)</${name}>`, "i"));
  return match ? match[1].trim() : "";
}

function tallyEvidence(db: ReturnType<typeof openStandaloneDatabase>, company: string, row: Record<string, unknown>): SalesOrderTallyEvidence {
  const request = readSmallText(row.requestXmlPath);
  const response = readSmallText(row.responseXmlPath) || String(row.tallyResponseSummary || "");
  // The response is Tally's XML, or (summary fallback) its parsed JSON.
  const count = (name: string): number => {
    const xml = xmlTag(response, name);
    if (xml) return Number(xml) || 0;
    const json = response.match(new RegExp(`"${name}"\\s*:\\s*"?(\\d+)`, "i"));
    return json ? Number(json[1]) || 0 : 0;
  };
  const masterId = xmlTag(response, "LASTVCHID") || (response.match(/"LASTVCHID"\s*:\s*"?(\d+)/i)?.[1] ?? "");
  const vchType = request.match(/VCHTYPE="([^"]*)"/i)?.[1] || xmlTag(request, "VOUCHERTYPENAME");
  const optionalTag = xmlTag(request, "ISOPTIONAL");
  let seen: SalesOrderTallyEvidence["seen"] = null;
  let indexCheckedAt = "";
  try {
    if (masterId && masterId !== "0") {
      const hit = db
        .prepare("SELECT voucher_number, voucher_type, date, master_id, last_seen_at, last_synced_at FROM tally_sales_order_index WHERE company_name = ? AND master_id = ? ORDER BY id DESC LIMIT 1")
        .get(company, masterId) as Record<string, unknown> | undefined;
      if (hit) {
        seen = {
          voucherNumber: String(hit.voucher_number || ""),
          voucherType: String(hit.voucher_type || ""),
          date: String(hit.date || ""),
          masterId: String(hit.master_id || ""),
          lastSeenAt: String(hit.last_seen_at || ""),
          lastSyncedAt: String(hit.last_synced_at || "")
        };
      }
    }
    const checked = db.prepare("SELECT MAX(last_synced_at) AS at FROM tally_sales_order_index WHERE company_name = ?").get(company) as { at?: string } | undefined;
    indexCheckedAt = String(checked?.at || "");
  } catch {
    // An older mirror without the index: the export log alone answers.
  }
  return {
    voucherType: vchType.replace(/&amp;/g, "&"),
    voucherDate: xmlTag(request, "DATE") || String(row.orderDate || ""),
    optional: optionalTag ? /^yes$/i.test(optionalTag) : null,
    created: count("CREATED"),
    altered: count("ALTERED"),
    errors: count("ERRORS"),
    masterId,
    confirmedAt: String(row.pushedAt || ""),
    seen,
    indexCheckedAt
  };
}

export function getSalesOrderExportStatus(sourceOrderId: string, companyName?: string): SalesOrderExportStatus {
  const settings = getSettings();
  const company = String(companyName || settings.selectedCompany || "");
  const empty: SalesOrderExportStatus = { ok: true, sourceOrderId, company, exported: false, tallyVoucherNumber: "", pushedAt: "", logs: [], tally: null };
  if (!company || !sourceOrderId) return empty;
  const dbPath = companyStorage(company).dbPath;
  if (!fs.existsSync(dbPath)) return empty;
  const db = openStandaloneDatabase(dbPath, { readonly: true, fileMustExist: true });
  try {
    db.pragma("busy_timeout = 750");
    const logs = db
      .prepare("SELECT * FROM sales_order_export_logs WHERE sourceOrderId = ? ORDER BY id DESC LIMIT 50")
      .all(sourceOrderId) as Array<Record<string, unknown>>;
    const exported = logs.find((row) => row.status === "exported");
    return {
      ...empty,
      exported: Boolean(exported),
      tallyVoucherNumber: exported ? String(exported.tallyVoucherNumber || "") : "",
      pushedAt: exported ? String(exported.pushedAt || "") : "",
      logs,
      tally: exported ? tallyEvidence(db, company, exported) : null
    };
  } finally {
    db.close();
  }
}

export function getSalesOrderExportCapabilities(activePort?: number): unknown {
  const settings = getSettings();
  const baseUrl = `http://127.0.0.1:${activePort || "{active-port}"}`;
  return {
    apiPort: activePort || 0,
    baseUrl,
    dryRunEndpoint: `POST ${baseUrl}/api/tally-export/sales-order/dry-run`,
    pushEndpoint: `POST ${baseUrl}/api/tally-export/sales-order/push`,
    allowSalesOrderExport: settings.allowSalesOrderExport === true,
    tallyPushMode: settings.tallyPushMode || "dryRunOnly",
    optionalVoucherField: "<ISOPTIONAL>Yes</ISOPTIONAL>",
    supportedVoucherType: "Sales Order",
    writesAllowed: settings.allowSalesOrderExport === true && settings.tallyPushMode === "enabled"
  };
}
