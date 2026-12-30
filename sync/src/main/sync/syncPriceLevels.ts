import type Database from "better-sqlite3";
import type { SyncEntityResult } from "../tally/tallyTypes";
import { normalizeName, nowIso } from "../db/repositories/repoUtils";

function textValue(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value).trim();
  if (Array.isArray(value)) return value.map(textValue).filter(Boolean).join(" | ");
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    return textValue(record["#text"] ?? record._ ?? record.NAME ?? record["@_NAME"] ?? record.name);
  }
  return String(value).trim();
}

function collectPriceLevels(node: unknown, names: Map<string, Set<string>>, source: string): void {
  if (Array.isArray(node)) {
    node.forEach((item) => collectPriceLevels(item, names, source));
    return;
  }
  if (!node || typeof node !== "object") return;
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (key.toUpperCase() === "PRICELEVEL") {
      const name = textValue(value);
      if (name && name !== "Not Applicable") {
        if (!names.has(name)) names.set(name, new Set());
        names.get(name)?.add(source);
      }
    }
    collectPriceLevels(value, names, source);
  }
}

export function syncPriceLevels(db: Database.Database, companyId: number, companyName: string): SyncEntityResult {
  const startedAt = nowIso();
  const names = new Map<string, Set<string>>();
  const stockRows = db.prepare(`
    SELECT raw_json
    FROM stock_items
    WHERE company_id = ? AND raw_json LIKE '%PRICELEVEL%'
  `).all(companyId) as Array<{ raw_json: string }>;

  for (const row of stockRows) {
    try {
      const parsed = JSON.parse(row.raw_json);
      collectPriceLevels(parsed, names, "stock_items.raw_json PRICELEVEL/FULLPRICELIST");
      if (Array.isArray(parsed.priceLevels)) {
        for (const value of parsed.priceLevels) {
          const name = textValue(value);
          if (name && name !== "Not Applicable") {
            if (!names.has(name)) names.set(name, new Set());
            names.get(name)?.add("stock_items.raw_json priceLevels[]");
          }
        }
      }
    } catch {
      // Ignore malformed local raw JSON rows; the source stock item row remains available for inspection.
    }
  }

  const ledgerRows = db.prepare(`
    SELECT raw_json
    FROM ledgers
    WHERE company_id = ? AND raw_json LIKE '%PRICELEVEL%'
  `).all(companyId) as Array<{ raw_json: string }>;

  for (const row of ledgerRows) {
    try {
      collectPriceLevels(JSON.parse(row.raw_json), names, "ledgers.raw_json PRICELEVEL");
    } catch {
      // Ignore malformed local raw JSON rows; the source ledger row remains available for inspection.
    }
  }

  const records = [...names.entries()].sort(([a], [b]) => a.localeCompare(b));
  const now = nowIso();
  db.transaction(() => {
    db.prepare("DELETE FROM price_levels WHERE company_id = ?").run(companyId);
    const stmt = db.prepare(`
      INSERT INTO price_levels (
        company_id, company_name, entity_type, price_level_name, normalized_name,
        tally_guid, tally_master_id, alter_id, external_key, raw_json, last_synced_at, created_at, updated_at
      ) VALUES (
        @companyId, @companyName, 'price_levels', @name, @normalized,
        '', '', '', @externalKey, @rawJson, @now, @now, @now
      )
    `);
    for (const [name, sources] of records) {
      stmt.run({
        companyId,
        companyName,
        name,
        normalized: normalizeName(name),
        externalKey: `${companyName}:PRICELEVEL:${normalizeName(name)}`,
        rawJson: JSON.stringify({
          source: [...sources].sort().join(", "),
          note: "Derived from safe Ledger/Stock Item PRICELEVEL fields. No standalone Price Level Tally object request was sent.",
          derivedAt: startedAt
        }),
        now
      });
    }
  })();

  return {
    entityType: "price_levels",
    fetched: records.length,
    inserted: records.length,
    updated: 0,
    unchanged: 0,
    failed: 0,
    status: "success",
    message: `Derived ${records.length} price levels from safe ledger and stock item price-list fields.`,
    details: {
      priceLevels: records.map(([name, sources]) => ({ name, sources: [...sources].sort() }))
    }
  };
}
