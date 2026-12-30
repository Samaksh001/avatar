import type { EntityName } from "./entityXml";

export type NormalizedRecord = Record<string, unknown> & {
  external_key_seed?: string;
  raw: Record<string, unknown>;
};

export type ExtractionResult = {
  entity: EntityName;
  normalPathCount: number;
  fallbackPathCount: number;
  normalizedCount: number;
  failedCount: number;
  foundPath: string;
  topLevelKeys: string[];
  warnings: string[];
  records: NormalizedRecord[];
};

type Extractor = (parsedXml: unknown, context: { companyName: string; fromDate?: string; toDate?: string }) => ExtractionResult;

function asArray<T>(value: T | T[] | undefined | null): T[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function textValue(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value).trim();
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    return textValue(record["#text"] ?? record._ ?? record.NAME ?? record["@_NAME"] ?? record.name);
  }
  return "";
}

function pick(record: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = record[key] ?? record[key.toUpperCase()] ?? record[key.toLowerCase()];
    const text = textValue(value);
    if (text) return text;
  }
  return "";
}

function pickDeep(record: Record<string, unknown>, keys: string[]): string {
  const wanted = new Set(keys.map((key) => key.toUpperCase()));
  let result = "";
  function walk(node: unknown): void {
    if (result || !node) return;
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (typeof node !== "object") return;
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      if (wanted.has(key.toUpperCase())) {
        const text = textValue(value);
        if (text) {
          result = text;
          return;
        }
      }
      walk(value);
      if (result) return;
    }
  }
  walk(record);
  return result;
}

function tallyAmount(value: unknown): number {
  const source = textValue(value).replace(/,/g, "").trim();
  if (!source) return 0;
  const side = /\bdr\b/i.test(source) ? -1 : /\bcr\b/i.test(source) ? 1 : 0;
  const parenthesized = /^\(.*\)$/.test(source);
  const parsed = Number(source.replace(/\b(?:dr|cr)\b/gi, "").replace(/[^0-9.+-]/g, ""));
  if (!Number.isFinite(parsed)) return 0;
  if (side) return Math.abs(parsed) * side;
  return parenthesized ? -Math.abs(parsed) : parsed;
}

function joinedListText(record: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = record[key] ?? record[key.toUpperCase()] ?? record[key.toLowerCase()];
    const values = collectTextValues(value);
    if (values.length) return [...new Set(values)].join(", ");
  }
  return "";
}

function collectTextValues(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (Array.isArray(value)) return value.flatMap(collectTextValues);
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    const text = String(value).trim();
    return text ? [text] : [];
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const direct = record["#text"] ?? record._ ?? record.NAME ?? record["@_NAME"] ?? record.name;
    if (direct !== undefined) return collectTextValues(direct);
    return Object.entries(record)
      .filter(([key]) => !key.startsWith("@_"))
      .flatMap(([, nested]) => collectTextValues(nested));
  }
  return [];
}

function collectNameListValues(root: unknown): string[] {
  const values: string[] = [];
  function walk(node: unknown): void {
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (!node || typeof node !== "object") return;
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      if (key.toUpperCase() === "NAME.LIST") {
        values.push(...collectTextValues((value as Record<string, unknown>)?.NAME ?? value));
      }
      walk(value);
    }
  }
  walk(root);
  return values;
}

function aliasList(raw: Record<string, unknown>, primaryName: string): string[] {
  const primary = primaryName.trim().toLowerCase();
  const seen = new Set<string>();
  const aliases: string[] = [];
  for (const name of collectNameListValues(raw)) {
    const normalized = name.trim().toLowerCase();
    if (!normalized || normalized === primary || seen.has(normalized)) continue;
    seen.add(normalized);
    aliases.push(name.trim());
  }
  return aliases;
}

function getPath(root: unknown, path: string[]): unknown {
  let node = root;
  for (const key of path) {
    if (!node || typeof node !== "object") return undefined;
    node = (node as Record<string, unknown>)[key];
  }
  return node;
}

function normalCollectionObjects(parsedXml: unknown, objectKey: string): { path: string; records: Record<string, unknown>[] } {
  const collectionPaths = [
    ["ENVELOPE", "BODY", "DATA", "COLLECTION", objectKey],
    ["ENVELOPE", "BODY", "DATA", objectKey],
    ["ENVELOPE", "BODY", objectKey],
    ["COLLECTION", objectKey],
    [objectKey]
  ];
  for (const path of collectionPaths) {
    const value = getPath(parsedXml, path);
    const records = asArray(value).filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"));
    if (records.length) return { path: path.join("."), records };
  }
  return { path: "", records: [] };
}

function recursiveObjects(root: unknown, objectKeys: string[]): { path: string; records: Record<string, unknown>[] } {
  const wanted = new Set(objectKeys.map((key) => key.toUpperCase()));
  const matches: Record<string, unknown>[] = [];
  let foundPath = "";

  function walk(node: unknown, path: string[]): void {
    if (Array.isArray(node)) {
      node.forEach((item, index) => walk(item, [...path, String(index)]));
      return;
    }
    if (!node || typeof node !== "object") return;
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      if (wanted.has(key.toUpperCase())) {
        const rows = asArray(value).filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"));
        if (rows.length && !foundPath) foundPath = [...path, key].join(".");
        matches.push(...rows);
      }
      walk(value, [...path, key]);
    }
  }

  walk(root, []);
  return { path: foundPath, records: matches };
}

function firstList(raw: Record<string, unknown>, keys: string[]): Record<string, unknown>[] {
  for (const key of keys) {
    const rows = asArray(raw[key]).filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"));
    if (rows.length) return rows;
  }
  return [];
}

export function findEntitiesDeep(parsedJson: unknown, entityKey: string): { records: Record<string, unknown>[]; foundPaths: string[] } {
  const wanted = entityKey.toUpperCase();
  const records: Record<string, unknown>[] = [];
  const foundPaths = new Set<string>();

  function walk(node: unknown, path: string[]): void {
    if (Array.isArray(node)) {
      node.forEach((item, index) => walk(item, [...path, String(index)]));
      return;
    }
    if (!node || typeof node !== "object") return;
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      if (key.toUpperCase() === wanted) {
        const rows = asArray(value).filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"));
        records.push(...rows);
        if (rows.length) foundPaths.add([...path, key].join("."));
      }
      walk(value, [...path, key]);
    }
  }

  walk(parsedJson, []);
  return { records, foundPaths: [...foundPaths] };
}

function topLevelKeys(parsedXml: unknown): string[] {
  return parsedXml && typeof parsedXml === "object" ? Object.keys(parsedXml as Record<string, unknown>) : [];
}

function dedupe(records: NormalizedRecord[], keyFor: (record: NormalizedRecord) => string): NormalizedRecord[] {
  const seen = new Set<string>();
  return records.filter((record) => {
    const key = keyFor(record).toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function fromObjectKey(
  entity: EntityName,
  parsedXml: unknown,
  objectKey: string,
  normalize: (record: Record<string, unknown>, index: number) => NormalizedRecord | null,
  dedupeKey: (record: NormalizedRecord) => string = (record) => String(record.name || record.ledger_name || record.item_name || record.voucher_number || record.external_key_seed || "")
): ExtractionResult {
  const normal = normalCollectionObjects(parsedXml, objectKey);
  const fallback = normal.records.length ? { path: "", records: [] } : recursiveObjects(parsedXml, [objectKey]);
  const source = normal.records.length ? normal.records : fallback.records;
  const warnings: string[] = [];
  const records: NormalizedRecord[] = [];
  let failedCount = 0;
  source.forEach((record, index) => {
    const normalized = normalize(record, index);
    if (normalized) records.push(normalized);
    else failedCount += 1;
  });
  if (!source.length) warnings.push(`Zero ${objectKey} records found.`);
  const deduped = dedupe(records, dedupeKey);
  return {
    entity,
    normalPathCount: normal.records.length,
    fallbackPathCount: fallback.records.length,
    normalizedCount: deduped.length,
    failedCount,
    foundPath: normal.path || fallback.path || "",
    topLevelKeys: topLevelKeys(parsedXml),
    warnings,
    records: deduped
  };
}

export const extractCompaniesFromParsedXml: Extractor = (parsedXml) =>
  fromObjectKey("companies", parsedXml, "COMPANY", (raw) => {
    const name = pick(raw, ["NAME", "@_NAME"]);
    return name ? { name, guid: pick(raw, ["GUID"]), master_id: pick(raw, ["MASTERID"]), alter_id: pick(raw, ["ALTERID"]), raw } : null;
  });

export const extractLedgerGroupsFromParsedXml: Extractor = (parsedXml) =>
  fromObjectKey("ledger_groups", parsedXml, "GROUP", (raw) => {
    const name = pick(raw, ["NAME", "@_NAME"]);
    return name
      ? {
          name,
          parent_group: pick(raw, ["PARENT"]),
          primary_group: pick(raw, ["RESERVEDNAME"]),
          reserved_name: pick(raw, ["RESERVEDNAME"]),
          is_revenue: pick(raw, ["ISREVENUE"]),
          is_deemed_positive: pick(raw, ["ISDEEMEDPOSITIVE"]),
          affects_gross_profit: pick(raw, ["AFFECTSGROSSPROFIT"]),
          is_addable: pick(raw, ["ISADDABLE"]),
          guid: pick(raw, ["GUID"]),
          master_id: pick(raw, ["MASTERID"]),
          alter_id: pick(raw, ["ALTERID"]),
          raw
        }
      : null;
  });

export const extractLedgersFromParsedXml: Extractor = (parsedXml) =>
  fromObjectKey("ledgers", parsedXml, "LEDGER", (raw) => {
    const name = pick(raw, ["NAME", "@_NAME"]);
    const aliases = aliasList(raw, name);
    return name
      ? {
          name,
          aliases: aliases.join(" | "),
          alias_count: aliases.length,
          parent_group: pick(raw, ["PARENT"]),
          mailing_name: pick(raw, ["MAILINGNAME"]),
          address: joinedListText(raw, ["ADDRESS.LIST", "ADDRESS"]),
          state: pick(raw, ["STATENAME", "PRIORSTATENAME"]) || pickDeep(raw, ["STATENAME", "PRIORSTATENAME"]),
          country: pick(raw, ["COUNTRYNAME", "COUNTRYOFRESIDENCE"]) || pickDeep(raw, ["COUNTRYNAME", "COUNTRYOFRESIDENCE"]),
          gstin: pick(raw, ["PARTYGSTIN", "GSTIN", "GSTREGISTRATIONNUMBER"]) || pickDeep(raw, ["PARTYGSTIN", "GSTIN", "GSTREGISTRATIONNUMBER"]),
          mobile: pick(raw, ["LEDGERMOBILE", "LEDMOBILE", "MOBILE"]) || pickDeep(raw, ["LEDGERMOBILE", "LEDMOBILE", "MOBILE"]),
          phone: pick(raw, ["LEDGERPHONE", "PHONE"]) || pickDeep(raw, ["LEDGERPHONE", "PHONE"]),
          email: pick(raw, ["EMAIL"]) || pickDeep(raw, ["EMAIL"]),
          opening_balance: pick(raw, ["OPENINGBALANCE"]),
          closing_balance: pick(raw, ["CLOSINGBALANCE"]),
          price_level: pick(raw, ["PRICELEVEL"]),
          credit_limit: pick(raw, ["CREDITLIMIT"]),
          credit_period: pick(raw, ["BILLCREDITPERIOD", "CREDITPERIOD"]),
          guid: pick(raw, ["GUID"]),
          master_id: pick(raw, ["MASTERID"]),
          alter_id: pick(raw, ["ALTERID"]),
          is_deleted: pick(raw, ["ISDELETED"]),
          raw
        }
      : null;
  });

export const extractStockItemsFromParsedXml: Extractor = (parsedXml) =>
  fromObjectKey("stock_items", parsedXml, "STOCKITEM", (raw) => {
    const name = pick(raw, ["NAME", "@_NAME"]);
    const aliases = aliasList(raw, name);
    return name
      ? {
          name,
          aliases: aliases.join(" | "),
          alias_count: aliases.length,
          parent_group: pick(raw, ["PARENT"]),
          stock_category: pick(raw, ["CATEGORY"]),
          base_unit: pick(raw, ["BASEUNITS"]),
          alternate_unit: pick(raw, ["ADDITIONALUNITS"]),
          hsn_code: pick(raw, ["HSNCODE", "HSN"]) || pickDeep(raw, ["HSNCODE", "HSN"]),
          gst_rate: pick(raw, ["GSTRATE", "RATEOFTAXCALCULATION"]) || pickDeep(raw, ["GSTRATE", "RATEOFTAXCALCULATION"]),
          opening_balance: pick(raw, ["OPENINGBALANCE"]),
          closing_balance: pick(raw, ["CLOSINGBALANCE"]),
          standard_rate: pick(raw, ["RATE", "STANDARDPRICE"]),
          description: pick(raw, ["DESCRIPTION"]),
          guid: pick(raw, ["GUID"]),
          master_id: pick(raw, ["MASTERID"]),
          alter_id: pick(raw, ["ALTERID"]),
          is_deleted: pick(raw, ["ISDELETED"]),
          raw
        }
      : null;
  });

export const extractLedgerReportBalancesFromParsedXml: Extractor = (parsedXml, context) =>
  fromObjectKey("ledger_report_balances", parsedXml, "LEDGER", (raw) => {
    const name = pick(raw, ["NAME", "@_NAME"]);
    return name
      ? {
          name,
          parent_group: pick(raw, ["PARENT"]),
          opening_balance: pick(raw, ["OPENINGBALANCE"]),
          closing_balance: pick(raw, ["CLOSINGBALANCE"]),
          guid: pick(raw, ["GUID"]),
          alter_id: pick(raw, ["ALTERID"]),
          from_date: context.fromDate || "",
          to_date: context.toDate || "",
          raw
        }
      : null;
  });

export const extractStockGroupsFromParsedXml: Extractor = (parsedXml) =>
  fromObjectKey("stock_groups", parsedXml, "STOCKGROUP", (raw) => {
    const name = pick(raw, ["NAME", "@_NAME"]);
    return name ? { name, parent_group: pick(raw, ["PARENT"]), guid: pick(raw, ["GUID"]), master_id: pick(raw, ["MASTERID"]), alter_id: pick(raw, ["ALTERID"]), raw } : null;
  });

export const extractStockCategoriesFromParsedXml: Extractor = (parsedXml) =>
  fromObjectKey("stock_categories", parsedXml, "STOCKCATEGORY", (raw) => {
    const name = pick(raw, ["NAME", "@_NAME"]);
    return name ? { name, parent_group: pick(raw, ["PARENT"]), guid: pick(raw, ["GUID"]), master_id: pick(raw, ["MASTERID"]), alter_id: pick(raw, ["ALTERID"]), raw } : null;
  });

export const extractUnitsFromParsedXml: Extractor = (parsedXml) =>
  fromObjectKey("units", parsedXml, "UNIT", (raw) => {
    const name = pick(raw, ["NAME", "@_NAME", "SYMBOL"]);
    return name ? { name, symbol: pick(raw, ["SYMBOL"]), formal_name: pick(raw, ["FORMALNAME"]), guid: pick(raw, ["GUID"]), master_id: pick(raw, ["MASTERID"]), alter_id: pick(raw, ["ALTERID"]), raw } : null;
  });

export const extractGodownsFromParsedXml: Extractor = (parsedXml) =>
  fromObjectKey("godowns", parsedXml, "GODOWN", (raw) => {
    const name = pick(raw, ["NAME", "@_NAME"]);
    return name
      ? {
          name,
          parent_group: pick(raw, ["PARENT"]),
          address: joinedListText(raw, ["ADDRESS.LIST", "ADDRESS"]),
          state: pick(raw, ["STATENAME"]),
          country: pick(raw, ["COUNTRYNAME", "COUNTRYOFRESIDENCE"]),
          pincode: pick(raw, ["PINCODE"]),
          guid: pick(raw, ["GUID"]),
          master_id: pick(raw, ["MASTERID"]),
          alter_id: pick(raw, ["ALTERID"]),
          raw
        }
      : null;
  });

export const extractVoucherTypesFromParsedXml: Extractor = (parsedXml) =>
  fromObjectKey("voucher_types", parsedXml, "VOUCHERTYPE", (raw) => {
    const name = pick(raw, ["NAME", "@_NAME"]);
    return name
      ? {
          name,
          parent_group: pick(raw, ["PARENT"]),
          numbering_method: pick(raw, ["NUMBERINGMETHOD"]),
          guid: pick(raw, ["GUID"]),
          master_id: pick(raw, ["MASTERID"]),
          alter_id: pick(raw, ["ALTERID"]),
          raw
        }
      : null;
  });

export const extractPriceLevelsFromParsedXml: Extractor = (parsedXml) =>
  fromObjectKey("price_levels", parsedXml, "PRICELEVEL", (raw) => {
    const name = pick(raw, ["NAME", "@_NAME"]);
    return name ? { name, guid: pick(raw, ["GUID"]), master_id: pick(raw, ["MASTERID"]), alter_id: pick(raw, ["ALTERID"]), raw } : null;
  });

export const extractCostCategoriesFromParsedXml: Extractor = (parsedXml) =>
  fromObjectKey("cost_categories", parsedXml, "COSTCATEGORY", (raw) => {
    const name = pick(raw, ["NAME", "@_NAME"]);
    return name
      ? {
          name,
          allocated_in: pick(raw, ["ALLOCATEDIN"]),
          revenue_led_for_opbal: pick(raw, ["REVENUELEDFOROPBAL"]),
          guid: pick(raw, ["GUID"]),
          master_id: pick(raw, ["MASTERID"]),
          alter_id: pick(raw, ["ALTERID"]),
          raw
        }
      : null;
  });

export const extractCostCentresFromParsedXml: Extractor = (parsedXml) =>
  fromObjectKey("cost_centres", parsedXml, "COSTCENTRE", (raw) => {
    const name = pick(raw, ["NAME", "@_NAME"]);
    return name
      ? {
          name,
          parent_group: pick(raw, ["PARENT"]),
          category: pick(raw, ["CATEGORY"]),
          guid: pick(raw, ["GUID"]),
          master_id: pick(raw, ["MASTERID"]),
          alter_id: pick(raw, ["ALTERID"]),
          raw
        }
      : null;
  });

export const extractCurrenciesFromParsedXml: Extractor = (parsedXml) =>
  fromObjectKey("currencies", parsedXml, "CURRENCY", (raw) => {
    const name = pick(raw, ["NAME", "@_NAME", "ORIGINALNAME", "MAILINGNAME"]);
    return name
      ? {
          name,
          formal_name: pick(raw, ["FORMALNAME", "MAILINGNAME"]),
          original_name: pick(raw, ["ORIGINALNAME"]),
          decimal_places: pick(raw, ["DECIMALPLACES"]),
          is_symbol_suffixed: pick(raw, ["ISSYMBOLSUFFIXED"]),
          guid: pick(raw, ["GUID"]),
          master_id: pick(raw, ["MASTERID"]),
          alter_id: pick(raw, ["ALTERID"]),
          raw
        }
      : null;
  });

export const extractBudgetsFromParsedXml: Extractor = (parsedXml) =>
  fromObjectKey("budgets", parsedXml, "BUDGET", (raw) => {
    const name = pick(raw, ["NAME", "@_NAME"]);
    return name
      ? {
          name,
          parent_group: pick(raw, ["PARENT"]),
          period: pick(raw, ["PERIOD"]),
          guid: pick(raw, ["GUID"]),
          master_id: pick(raw, ["MASTERID"]),
          alter_id: pick(raw, ["ALTERID"]),
          raw
        }
      : null;
  });

function isSalesVoucher(record: NormalizedRecord): boolean {
  const type = String(record.voucher_type || "").toLowerCase();
  return type.includes("sales") && !type.includes("order");
}

function isSalesOrder(record: NormalizedRecord): boolean {
  return String(record.voucher_type || "").toLowerCase().includes("sales order");
}

function isPurchaseOrder(record: NormalizedRecord): boolean {
  return String(record.voucher_type || "").toLowerCase().includes("purchase order");
}

function normalizeVoucher(raw: Record<string, unknown>): NormalizedRecord | null {
  const deleted = /^(yes|true|1)$/i.test(pick(raw, ["ISDELETED"]));
  const stableIdentity = pick(raw, ["GUID", "MASTERID", "VOUCHERKEY", "VOUCHERRETAINKEY", "ALTERID"]);
  const voucherType = pick(raw, ["VOUCHERTYPENAME"]) || (deleted && stableIdentity ? "Deleted Voucher" : "");
  const voucherNumber = pick(raw, ["VOUCHERNUMBER"]) || pick(raw, ["REFERENCE"]) || pick(raw, ["GUID"]) || (deleted ? stableIdentity : "");
  const date = pick(raw, ["DATE"]) || (deleted && stableIdentity ? "00000000" : "");
  if (!voucherType || !date || !voucherNumber) return null;
  const partyName = pick(raw, ["PARTYLEDGERNAME", "PARTYNAME", "BASICBASEPARTYNAME"]);
  const partyLine = ledgerLists(raw).find((line) => pick(line, ["LEDGERNAME", "NAME", "@_NAME"]).toLowerCase() === partyName.toLowerCase());
  const ledgerAmounts = ledgerLists(raw).map((line) => pick(line, ["AMOUNT"])).filter(Boolean);
  const amount = pick(raw, ["AMOUNT"]) || (partyLine ? pick(partyLine, ["AMOUNT"]) : "") || ledgerAmounts[0] || "";
  return {
    voucher_type: voucherType,
    voucher_number: voucherNumber,
    date,
    party_name: partyName,
    amount,
    is_optional: pick(raw, ["ISOPTIONAL"]),
    is_cancelled: pick(raw, ["ISCANCELLED"]),
    narration: pick(raw, ["NARRATION"]),
    reference: pick(raw, ["REFERENCE", "BASICORDERREF", "ORDERNO"]),
    guid: pick(raw, ["GUID"]),
    master_id: pick(raw, ["MASTERID"]),
    voucher_key: pick(raw, ["VOUCHERKEY"]),
    voucher_retain_key: pick(raw, ["VOUCHERRETAINKEY"]),
    alter_id: pick(raw, ["ALTERID"]),
    is_deleted: pick(raw, ["ISDELETED"]),
    raw
  };
}

function voucherIdentityKey(record: NormalizedRecord): string {
  const stableIdentity = String(record.guid || record.master_id || record.voucher_key || record.voucher_retain_key || "").trim();
  if (stableIdentity) return stableIdentity;
  return `${record.voucher_type}:${record.voucher_number}:${record.date}:${record.alter_id || ""}`;
}

export function voucherRecordExternalKey(companyName: string, record: NormalizedRecord): string {
  const stableIdentity = String(record.guid || record.master_id || record.voucher_key || record.voucher_retain_key || "").trim();
  if (stableIdentity) return `${companyName}:VOUCHER:ID:${stableIdentity}`;
  return [
    companyName,
    "VOUCHER",
    String(record.voucher_type || ""),
    String(record.voucher_number || ""),
    String(record.date || record.voucher_date || ""),
    String(record.alter_id || "")
  ].join(":");
}

export const extractVouchersFromParsedXml: Extractor = (parsedXml) => {
  const extracted = fromObjectKey("vouchers", parsedXml, "VOUCHER", normalizeVoucher, voucherIdentityKey);
  if (!extracted.records.length) extracted.warnings.push("No vouchers found.");
  return extracted;
};

function inventoryLists(raw: Record<string, unknown>): Record<string, unknown>[] {
  return firstList(raw, ["ALLINVENTORYENTRIES.LIST", "INVENTORYENTRIES.LIST"]);
}

function ledgerLists(raw: Record<string, unknown>): Record<string, unknown>[] {
  return firstList(raw, ["ALLLEDGERENTRIES.LIST", "LEDGERENTRIES.LIST"]);
}

export const extractVoucherItemsFromParsedXml: Extractor = (parsedXml, context) => {
  const vouchers = fromObjectKey("vouchers", parsedXml, "VOUCHER", normalizeVoucher, voucherIdentityKey).records;
  const records: NormalizedRecord[] = [];
  vouchers.filter((voucher) => !/^(yes|true|1)$/i.test(String(voucher.is_deleted || "").trim())).forEach((voucher) => {
    const voucherExternalKey = voucherRecordExternalKey(context.companyName, voucher);
    inventoryLists(voucher.raw).forEach((line, index) => {
      const itemName = pick(line, ["STOCKITEMNAME", "LEDGERNAME", "NAME", "@_NAME"]);
      records.push({
        voucher_number: voucher.voucher_number,
        voucher_type: voucher.voucher_type,
        voucher_date: voucher.date,
        voucher_external_key: voucherExternalKey,
        item_name: itemName,
        quantity: pick(line, ["ACTUALQTY", "BILLEDQTY", "QTY"]),
        unit: pick(line, ["UNIT"]) || pick(line, ["ACTUALQTY", "BILLEDQTY", "QTY"]).replace(/^[-+]?\s*[\d,.]+\s*/, "").trim(),
        rate: pick(line, ["RATE"]),
        amount: pick(line, ["AMOUNT"]),
        line_index: index,
        external_key_seed: `${voucher.voucher_type}:${voucher.voucher_number}:${voucher.date}:${itemName}:${index}`,
        raw: line
      });
    });
  });
  return {
    entity: "voucher_items",
    normalPathCount: vouchers.length,
    fallbackPathCount: 0,
    normalizedCount: records.length,
    failedCount: 0,
    foundPath: "VOUCHER.INVENTORYENTRIES.LIST|ALLINVENTORYENTRIES.LIST|ACCOUNTINGALLOCATIONS.LIST",
    topLevelKeys: topLevelKeys(parsedXml),
    warnings: records.length ? [] : [`No voucher line items found for ${context.companyName}.`],
    records
  };
};

export const extractBillReferencesFromParsedXml: Extractor = (parsedXml, context) => {
  const vouchers = fromObjectKey("vouchers", parsedXml, "VOUCHER", normalizeVoucher, voucherIdentityKey).records;
  const records: NormalizedRecord[] = [];
  vouchers.filter((voucher) => !/^(yes|true|1)$/i.test(String(voucher.is_deleted || "").trim())).forEach((voucher) => {
    const voucherExternalKey = voucherRecordExternalKey(context.companyName, voucher);
    ledgerLists(voucher.raw).forEach((ledgerLine, ledgerIndex) => {
      firstList(ledgerLine, ["BILLALLOCATIONS.LIST", "BILLALLOCATIONS"]).forEach((bill, billIndex) => {
        const billName = pick(bill, ["NAME", "BILLNAME", "@_NAME"]);
        records.push({
          voucher_number: voucher.voucher_number,
          voucher_type: voucher.voucher_type,
          voucher_date: voucher.date,
          voucher_external_key: voucherExternalKey,
          party_name: voucher.party_name,
          ledger_name: pick(ledgerLine, ["LEDGERNAME", "NAME", "@_NAME"]),
          bill_name: billName,
          bill_type: pick(bill, ["BILLTYPE"]),
          amount: pick(bill, ["AMOUNT"]),
          credit_period: pick(bill, ["BILLCREDITPERIOD", "CREDITPERIOD"]),
          due_date: pick(bill, ["DUEDATE", "BILLDUE"]),
          external_key_seed: `${voucherExternalKey}:BILL:${ledgerIndex}:${billIndex}:${billName}`,
          raw: bill
        });
      });
    });
  });
  return {
    entity: "bill_references",
    normalPathCount: vouchers.length,
    fallbackPathCount: 0,
    normalizedCount: records.length,
    failedCount: 0,
    foundPath: "VOUCHER.LEDGERENTRIES.LIST.BILLALLOCATIONS.LIST|ALLLEDGERENTRIES.LIST.BILLALLOCATIONS.LIST",
    topLevelKeys: topLevelKeys(parsedXml),
    warnings: records.length ? [] : [`No bill allocations found for ${context.companyName}.`],
    records
  };
};

export const extractStockBatchesFromParsedXml: Extractor = (parsedXml, context) => {
  const vouchers = fromObjectKey("vouchers", parsedXml, "VOUCHER", normalizeVoucher, voucherIdentityKey).records;
  const records: NormalizedRecord[] = [];
  vouchers.filter((voucher) => !/^(yes|true|1)$/i.test(String(voucher.is_deleted || "").trim())).forEach((voucher) => {
    const voucherExternalKey = voucherRecordExternalKey(context.companyName, voucher);
    inventoryLists(voucher.raw).forEach((line, lineIndex) => {
      const itemName = pick(line, ["STOCKITEMNAME", "LEDGERNAME", "NAME", "@_NAME"]);
      const allocations: Record<string, unknown>[] = [];
      const seen = new Set<string>();
      const addAllocation = (allocation: Record<string, unknown>, inheritedGodown = "") => {
        const merged = inheritedGodown && !pick(allocation, ["GODOWNNAME", "GODOWN", "LOCATION"])
          ? { ...allocation, GODOWNNAME: inheritedGodown }
          : allocation;
        const signature = JSON.stringify([
          pick(merged, ["GODOWNNAME", "GODOWN", "LOCATION"]),
          pick(merged, ["BATCHNAME", "NAME", "@_NAME"]),
          pick(merged, ["ORDERNO", "TRACKINGNUMBER"]),
          pick(merged, ["ACTUALQTY", "BILLEDQTY", "QTY"]),
          pick(merged, ["AMOUNT"])
        ]);
        if (!seen.has(signature)) {
          seen.add(signature);
          allocations.push(merged);
        }
      };
      firstList(line, ["BATCHALLOCATIONS.LIST", "BATCHALLOCATIONS"]).forEach((batch) => addAllocation(batch));
      firstList(line, ["GODOWNALLOCATIONS.LIST", "GODOWNALLOCATIONS"]).forEach((godown) => {
        const godownName = pick(godown, ["GODOWNNAME", "GODOWN", "LOCATION", "NAME", "@_NAME"]);
        const nested = firstList(godown, ["BATCHALLOCATIONS.LIST", "BATCHALLOCATIONS"]);
        if (nested.length) nested.forEach((batch) => addAllocation(batch, godownName));
        else addAllocation(godown, godownName);
      });
      allocations.forEach((batch, batchIndex) => {
        const batchName = pick(batch, ["BATCHNAME", "NAME", "@_NAME"]);
        records.push({
          voucher_number: voucher.voucher_number,
          voucher_type: voucher.voucher_type,
          voucher_date: voucher.date,
          voucher_external_key: voucherExternalKey,
          item_name: itemName,
          godown_name: pick(batch, ["GODOWNNAME", "GODOWN", "LOCATION"]),
          batch_name: batchName,
          order_number: pick(batch, ["ORDERNO", "TRACKINGNUMBER"]),
          quantity: pick(batch, ["ACTUALQTY", "BILLEDQTY", "QTY"]),
          rate: pick(batch, ["RATE"]),
          amount: pick(batch, ["AMOUNT"]),
          external_key_seed: `${voucherExternalKey}:BATCH:${lineIndex}:${batchIndex}:${itemName}:${batchName}`,
          raw: batch
        });
      });
    });
  });
  return {
    entity: "stock_batches",
    normalPathCount: vouchers.length,
    fallbackPathCount: 0,
    normalizedCount: records.length,
    failedCount: 0,
    foundPath: "VOUCHER.INVENTORYENTRIES.LIST.BATCHALLOCATIONS.LIST|GODOWNALLOCATIONS.LIST",
    topLevelKeys: topLevelKeys(parsedXml),
    warnings: records.length ? [] : [`No batch/godown allocations found for ${context.companyName}.`],
    records
  };
};

export const extractSalesOrdersFromParsedXml: Extractor = (parsedXml) => {
  const extracted = fromObjectKey("sales_orders", parsedXml, "VOUCHER", normalizeVoucher, voucherIdentityKey);
  extracted.records = extracted.records.filter(isSalesOrder);
  extracted.normalizedCount = extracted.records.length;
  if (!extracted.records.length) extracted.warnings.push("No Sales Order vouchers found after voucher type filtering.");
  return extracted;
};

export const extractPurchaseOrdersFromParsedXml: Extractor = (parsedXml) => {
  const extracted = fromObjectKey("purchase_orders", parsedXml, "VOUCHER", normalizeVoucher, voucherIdentityKey);
  extracted.records = extracted.records.filter(isPurchaseOrder);
  extracted.normalizedCount = extracted.records.length;
  if (!extracted.records.length) extracted.warnings.push("No Purchase Order vouchers found after voucher type filtering.");
  return extracted;
};

export const extractPurchaseOrderItemsFromParsedXml: Extractor = (parsedXml, context) => {
  const purchaseOrders = fromObjectKey("purchase_orders", parsedXml, "VOUCHER", normalizeVoucher, voucherIdentityKey).records.filter(isPurchaseOrder);
  const records: NormalizedRecord[] = [];
  purchaseOrders.forEach((order) => {
    const stableIdentity = String(order.guid || order.master_id || order.voucher_key || order.voucher_retain_key || "").trim();
    const purchaseOrderExternalKey = stableIdentity
      ? `${context.companyName}:PURCHASEORDER:ID:${stableIdentity}`
      : [context.companyName, "PURCHASEORDER", String(order.voucher_number || ""), String(order.date || ""), String(order.alter_id || "")].join(":");
    inventoryLists(order.raw).forEach((line, index) => {
      const itemName = pick(line, ["STOCKITEMNAME", "LEDGERNAME", "NAME", "@_NAME"]);
      records.push({
        purchase_order_number: order.voucher_number,
        order_number: order.voucher_number,
        voucher_type: order.voucher_type,
        order_date: order.date,
        party_name: order.party_name,
        purchase_order_external_key: purchaseOrderExternalKey,
        item_name: itemName,
        quantity: pick(line, ["ACTUALQTY", "BILLEDQTY", "QTY"]),
        unit: pick(line, ["UNIT"]),
        rate: pick(line, ["RATE"]),
        amount: pick(line, ["AMOUNT"]),
        line_index: index,
        external_key_seed: `${purchaseOrderExternalKey}:ITEM:${itemName}:${index}`,
        raw: line
      });
    });
  });
  return {
    entity: "purchase_order_items",
    normalPathCount: purchaseOrders.length,
    fallbackPathCount: 0,
    normalizedCount: records.length,
    failedCount: 0,
    foundPath: "PURCHASEORDER.INVENTORYENTRIES.LIST|ALLINVENTORYENTRIES.LIST",
    topLevelKeys: topLevelKeys(parsedXml),
    warnings: records.length ? [] : [`No purchase order line items found for ${context.companyName}.`],
    records
  };
};

function ledgerReportByGroup(entity: "receivables" | "payables", groupNeedles: string[]): Extractor {
  return (parsedXml, context) => {
    const extracted = fromObjectKey(entity, parsedXml, "LEDGER", (raw) => {
      const name = pick(raw, ["NAME", "@_NAME"]);
      const parent = pick(raw, ["PARENT"]);
      const parentLower = parent.toLowerCase();
      if (!name || !groupNeedles.some((needle) => parentLower.includes(needle))) return null;
      return {
        name,
        ledger_name: name,
        parent_group: parent,
        opening_balance: pick(raw, ["OPENINGBALANCE"]),
        closing_balance: pick(raw, ["CLOSINGBALANCE"]),
        guid: pick(raw, ["GUID"]),
        alter_id: pick(raw, ["ALTERID"]),
        from_date: context.fromDate || "",
        to_date: context.toDate || "",
        raw
      };
    });
    const filteredOut = extracted.failedCount;
    extracted.failedCount = 0;
    if (!extracted.records.length) extracted.warnings.push(`${entity} filter found no matching Sundry ledger rows.`);
    if (filteredOut) extracted.warnings.push(`${filteredOut} non-${entity} ledger rows were filtered out intentionally.`);
    return extracted;
  };
}

export const extractReceivablesFromParsedXml: Extractor = ledgerReportByGroup("receivables", ["sundry debtor", "debtor"]);
export const extractPayablesFromParsedXml: Extractor = ledgerReportByGroup("payables", ["sundry creditor", "creditor"]);

export const extractTrialBalanceFromParsedXml: Extractor = (parsedXml, context) => {
  const envelope = getPath(parsedXml, ["ENVELOPE"]);
  const root = envelope && typeof envelope === "object" ? (envelope as Record<string, unknown>) : {};
  const names = asArray(root.DSPACCNAME).filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"));
  const infos = asArray(root.DSPACCINFO).filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"));
  const records: NormalizedRecord[] = [];
  const count = Math.max(names.length, infos.length);
  for (let index = 0; index < count; index += 1) {
    const nameRaw = names[index] || {};
    const infoRaw = infos[index] || {};
    const name = pick(nameRaw, ["DSPDISPNAME", "DSPACCNAME", "NAME", "@_NAME"]);
    if (!name) continue;
    const debitContainer = infoRaw.DSPCLDRAMT;
    const creditContainer = infoRaw.DSPCLCRAMT;
    const debit = debitContainer && typeof debitContainer === "object"
      ? pick(debitContainer as Record<string, unknown>, ["DSPCLDRAMTA", "DSPCLDRAMT", "DEBIT", "DEBITAMOUNT"])
      : textValue(debitContainer);
    const credit = creditContainer && typeof creditContainer === "object"
      ? pick(creditContainer as Record<string, unknown>, ["DSPCLCRAMTA", "DSPCLCRAMT", "CREDIT", "CREDITAMOUNT"])
      : textValue(creditContainer);
    const debitNumber = Math.abs(tallyAmount(debit));
    const creditNumber = Math.abs(tallyAmount(credit));
    records.push({
      ledger_name: name,
      parent_group: "Primary",
      debit_amount: debitNumber.toFixed(2),
      credit_amount: creditNumber.toFixed(2),
      closing_balance: (creditNumber - debitNumber).toFixed(2),
      from_date: context.fromDate || "",
      to_date: context.toDate || "",
      raw: { name: nameRaw, amounts: infoRaw }
    });
  }
  return {
    entity: "trial_balance",
    normalPathCount: records.length,
    fallbackPathCount: 0,
    normalizedCount: records.length,
    failedCount: Math.abs(names.length - infos.length),
    foundPath: "ENVELOPE.DSPACCNAME + ENVELOPE.DSPACCINFO (paired by report row order)",
    topLevelKeys: topLevelKeys(parsedXml),
    warnings: [
      ...(records.length ? [] : ["Trial Balance report returned no recognizable lines."]),
      ...(names.length === infos.length ? [] : [`Trial Balance returned ${names.length} names but ${infos.length} amount rows.`])
    ],
    records
  };
};

export const extractStockSummaryFromParsedXml: Extractor = (parsedXml) => {
  const normal = normalCollectionObjects(parsedXml, "STOCKITEM");
  const fallback = normal.records.length ? { path: "", records: [] } : recursiveObjects(parsedXml, ["DSPSTKINFO"]);
  const source = normal.records.length ? normal.records : fallback.records;
  const records = source.map((raw) => ({
    item_name: pick(raw, ["DSPDISPNAME", "STOCKITEMNAME", "NAME", "@_NAME"]),
    parent_group: pick(raw, ["PARENT"]),
    opening_qty: pick(raw, ["DSPOPQTY", "OPENINGBALANCE"]),
    opening_value: pick(raw, ["DSPOPVAL", "OPENINGVALUE"]),
    inward_qty: pick(raw, ["DSPINQTY"]),
    inward_value: pick(raw, ["DSPINVAL"]),
    outward_qty: pick(raw, ["DSPOUTQTY"]),
    outward_value: pick(raw, ["DSPOUTVAL"]),
    closing_qty: pick(raw, ["DSPCLQTY", "CLOSINGBALANCE"]),
    closing_value: pick(raw, ["DSPCLVAL", "CLOSINGVALUE"]),
    rate: pick(raw, ["RATE"]),
    raw
  })).filter((record) => Boolean(record.item_name));
  return {
    entity: "stock_summary",
    normalPathCount: normal.records.length,
    fallbackPathCount: fallback.records.length,
    normalizedCount: records.length,
    failedCount: source.length - records.length,
    foundPath: normal.path || fallback.path,
    topLevelKeys: topLevelKeys(parsedXml),
    warnings: [
      ...(records.length ? [] : ["Stock Summary report returned no recognizable lines."]),
      ...(source.length === records.length ? [] : [`${source.length - records.length} stock summary rows had no item identity and were rejected.`])
    ],
    records
  };
};

export const entityExtractors: Record<EntityName, Extractor> = {
  companies: extractCompaniesFromParsedXml,
  ledger_groups: extractLedgerGroupsFromParsedXml,
  ledgers: extractLedgersFromParsedXml,
  stock_groups: extractStockGroupsFromParsedXml,
  stock_categories: extractStockCategoriesFromParsedXml,
  units: extractUnitsFromParsedXml,
  godowns: extractGodownsFromParsedXml,
  voucher_types: extractVoucherTypesFromParsedXml,
  price_levels: extractPriceLevelsFromParsedXml,
  cost_categories: extractCostCategoriesFromParsedXml,
  cost_centres: extractCostCentresFromParsedXml,
  currencies: extractCurrenciesFromParsedXml,
  budgets: extractBudgetsFromParsedXml,
  stock_items: extractStockItemsFromParsedXml,
  ledger_report_balances: extractLedgerReportBalancesFromParsedXml,
  receivables: extractReceivablesFromParsedXml,
  payables: extractPayablesFromParsedXml,
  vouchers: extractVouchersFromParsedXml,
  voucher_items: extractVoucherItemsFromParsedXml,
  bill_references: extractBillReferencesFromParsedXml,
  stock_batches: extractStockBatchesFromParsedXml,
  trial_balance: extractTrialBalanceFromParsedXml,
  stock_summary: extractStockSummaryFromParsedXml,
  sales_orders: extractSalesOrdersFromParsedXml,
  purchase_orders: extractPurchaseOrdersFromParsedXml,
  purchase_order_items: extractPurchaseOrderItemsFromParsedXml
};
