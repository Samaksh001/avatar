import type { Company, Ledger, LedgerGroup, StockItem, Voucher } from "./tallyTypes";

function asArray<T>(value: T | T[] | undefined | null): T[] {
  if (value === undefined || value === null) {
    return [];
  }
  return Array.isArray(value) ? value : [value];
}

function textValue(value: unknown): string {
  if (value === undefined || value === null) {
    return "";
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value).trim();
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    return textValue(record["#text"] ?? record._ ?? record.NAME ?? record.name);
  }
  return "";
}

function findValuesByKey(root: unknown, wantedKeys: string[]): string[] {
  const results: string[] = [];
  const wanted = new Set(wantedKeys.map((key) => key.toUpperCase()));

  function walk(node: unknown): void {
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (!node || typeof node !== "object") {
      return;
    }

    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      if (wanted.has(key.toUpperCase())) {
        const values = asArray(value).map(textValue).filter(Boolean);
        results.push(...values);
      }
      walk(value);
    }
  }

  walk(root);
  return [...new Set(results)];
}

function findObjects(root: unknown, objectKeys: string[]): Record<string, unknown>[] {
  const matches: Record<string, unknown>[] = [];
  const wanted = new Set(objectKeys.map((key) => key.toUpperCase()));

  function walk(node: unknown): void {
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (!node || typeof node !== "object") {
      return;
    }

    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      if (wanted.has(key.toUpperCase())) {
        asArray(value).forEach((item) => {
          if (item && typeof item === "object") {
            matches.push(item as Record<string, unknown>);
          }
        });
      }
      walk(value);
    }
  }

  walk(root);
  return matches;
}

function pick(record: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = record[key] ?? record[key.toUpperCase()] ?? record[key.toLowerCase()];
    const text = textValue(value);
    if (text) {
      return text;
    }
  }
  return "";
}

export function parseCompanies(parsedXml: unknown): Company[] {
  const objectCompanies = findObjects(parsedXml, ["COMPANY"]).map((company) => ({
    name: pick(company, ["NAME", "Name", "@_NAME"]),
    altVchId: pick(company, ["ALTVCHID", "AltVchID", "AltVchId"]),
    altMstId: pick(company, ["ALTMSTID", "AltMstID", "AltMstId"])
  }));

  const fieldCompanies = findValuesByKey(parsedXml, ["AVATARCOMPANYNAME", "DSPDISPNAME", "NAME"]).map((name) => ({ name }));
  const companies = [...objectCompanies, ...fieldCompanies].filter((company) => company.name);
  return dedupeByName(companies);
}

export function parseLedgers(parsedXml: unknown): Ledger[] {
  const records = findObjects(parsedXml, ["LEDGER"]);
  const fromObjects = records.map((ledger) => ({
    name: pick(ledger, ["NAME", "Name", "@_NAME"]),
    parent: pick(ledger, ["PARENT", "Parent"]),
    mailingName: pick(ledger, ["MAILINGNAME", "MailingName"]),
    address: pick(ledger, ["ADDRESS", "Address", "ADDRESS.LIST"]),
    state: pick(ledger, ["STATENAME", "StateName"]),
    country: pick(ledger, ["COUNTRYNAME", "CountryName"]),
    gstin: pick(ledger, ["GSTREGISTRATIONNUMBER", "GSTIN", "GSTRegistrationNumber"]),
    mobile: pick(ledger, ["LEDMOBILE", "MOBILE", "LedMobile"]),
    phone: pick(ledger, ["PHONE", "Phone"]),
    email: pick(ledger, ["EMAIL", "Email"]),
    openingBalance: pick(ledger, ["OPENINGBALANCE", "OpeningBalance"]),
    closingBalance: pick(ledger, ["CLOSINGBALANCE", "ClosingBalance"]),
    creditLimit: pick(ledger, ["CREDITLIMIT", "CreditLimit"]),
    creditPeriod: pick(ledger, ["CREDITPERIOD", "CreditPeriod"]),
    guid: pick(ledger, ["GUID", "Guid"]),
    masterId: pick(ledger, ["MASTERID", "MasterID", "MasterId"])
  }));

  const names = findValuesByKey(parsedXml, ["AVATARLEDGERNAME"]);
  const fallback = names.map((name) => ({ name }));
  return dedupeByName([...fromObjects, ...fallback].filter((ledger) => ledger.name));
}

export function parseLedgerGroups(parsedXml: unknown): LedgerGroup[] {
  const records = findObjects(parsedXml, ["GROUP"]);
  const fromObjects = records.map((group) => ({
    name: pick(group, ["NAME", "Name", "@_NAME"]),
    parent: pick(group, ["PARENT", "Parent"]),
    primaryGroup: pick(group, ["PRIMARYGROUP", "PrimaryGroup", "RESERVEDNAME", "ReservedName"]),
    guid: pick(group, ["GUID", "Guid"]),
    masterId: pick(group, ["MASTERID", "MasterID", "MasterId"])
  }));

  const names = findValuesByKey(parsedXml, ["AVATARGROUPNAME"]);
  const fallback = names.map((name) => ({ name }));
  return dedupeByName([...fromObjects, ...fallback].filter((group) => group.name));
}

export function parseStockItems(parsedXml: unknown): StockItem[] {
  const records = findObjects(parsedXml, ["STOCKITEM"]);
  function collectPriceLevels(node: unknown, output: Set<string>): void {
    if (Array.isArray(node)) {
      node.forEach((item) => collectPriceLevels(item, output));
      return;
    }
    if (!node || typeof node !== "object") return;
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      if (key.toUpperCase() === "PRICELEVEL") {
        const name = textValue(value);
        if (name && name !== "Not Applicable") output.add(name);
      }
      collectPriceLevels(value, output);
    }
  }
  const fromObjects = records.map((item) => ({
    name: pick(item, ["NAME", "Name", "@_NAME"]),
    parent: pick(item, ["PARENT", "Parent"]),
    stockCategory: pick(item, ["CATEGORY", "STOCKCATEGORY", "Category"]),
    baseUnits: pick(item, ["BASEUNITS", "BaseUnits"]),
    alternateUnit: pick(item, ["ADDITIONALUNITS", "AdditionalUnits"]),
    hsnCode: pick(item, ["HSNCODE", "HSNCode"]),
    gstRate: pick(item, ["GSTRATE", "GstRate", "GSTRate"]),
    openingBalance: pick(item, ["OPENINGBALANCE", "OpeningBalance"]),
    closingBalance: pick(item, ["CLOSINGBALANCE", "ClosingBalance"]),
    standardRate: pick(item, ["STANDARDPRICE", "STANDARDCOST", "StandardPrice"]),
    lastSalesRate: pick(item, ["LASTSALESRATE", "LastSalesRate"]),
    lastPurchaseRate: pick(item, ["LASTPURCRATE", "LASTPURCHASERATE", "LastPurchaseRate"]),
    priceLevels: (() => {
      const levels = new Set<string>();
      collectPriceLevels(item, levels);
      return [...levels].sort((a, b) => a.localeCompare(b));
    })(),
    guid: pick(item, ["GUID", "Guid"]),
    masterId: pick(item, ["MASTERID", "MasterID", "MasterId"])
  }));

  const names = findValuesByKey(parsedXml, ["AVATARSTOCKNAME"]);
  const fallback = names.map((name) => ({ name }));
  return dedupeByName([...fromObjects, ...fallback].filter((item) => item.name));
}

export function parseVouchers(parsedXml: unknown): Voucher[] {
  const records = findObjects(parsedXml, ["VOUCHER"]);
  const fromObjects = records.map((voucher) => ({
    voucherNumber: pick(voucher, ["VOUCHERNUMBER", "VoucherNumber"]),
    voucherType: pick(voucher, ["VOUCHERTYPENAME", "VoucherTypeName"]),
    date: pick(voucher, ["DATE", "Date"]),
    partyName: pick(voucher, ["PARTYLEDGERNAME", "PartyLedgerName"]),
    amount: pick(voucher, ["AMOUNT", "Amount"]),
    narration: pick(voucher, ["NARRATION", "Narration"]),
    referenceNumber: pick(voucher, ["REFERENCE", "Reference"]),
    guid: pick(voucher, ["GUID", "Guid"]),
    masterId: pick(voucher, ["MASTERID", "MasterID", "MasterId"])
  }));

  const voucherNumbers = findValuesByKey(parsedXml, ["AVATARVOUCHERNUMBER"]);
  const fallback = voucherNumbers.map((voucherNumber) => ({ voucherNumber }));
  return [...fromObjects, ...fallback]
    .filter((voucher) => Object.values(voucher).some(Boolean));
}

function dedupeByName<T extends { name: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = item.name.toLowerCase();
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}
