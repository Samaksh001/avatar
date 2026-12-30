import type Database from "better-sqlite3";
import type { StockItem } from "../../tally/tallyTypes";
import { masterExternalKey, normalizeName, nowIso, type UpsertStats } from "./repoUtils";

export function upsertStockItems(db: Database.Database, companyId: number, companyName: string, items: StockItem[]): UpsertStats {
  const existing = db.prepare("SELECT id FROM stock_items WHERE external_key = ?");
  const stmt = db.prepare(`
    INSERT INTO stock_items (
      company_id, company_name, item_name, normalized_name, parent_group, stock_category, base_unit, alternate_unit,
      hsn_code, gst_rate, opening_balance_qty, closing_balance_qty, standard_rate, last_sales_rate, last_purchase_rate,
      tally_guid, tally_master_id, external_key, raw_json, needs_review, last_synced_at, created_at, updated_at
    ) VALUES (
      @companyId, @companyName, @itemName, @normalizedName, @parentGroup, @stockCategory, @baseUnit, @alternateUnit,
      @hsnCode, @gstRate, @openingBalanceQty, @closingBalanceQty, @standardRate, @lastSalesRate, @lastPurchaseRate,
      @tallyGuid, @tallyMasterId, @externalKey, @rawJson, @needsReview, @now, @now, @now
    )
    ON CONFLICT(external_key) DO UPDATE SET
      item_name = excluded.item_name,
      normalized_name = excluded.normalized_name,
      parent_group = excluded.parent_group,
      stock_category = excluded.stock_category,
      base_unit = excluded.base_unit,
      alternate_unit = excluded.alternate_unit,
      hsn_code = excluded.hsn_code,
      gst_rate = excluded.gst_rate,
      opening_balance_qty = excluded.opening_balance_qty,
      closing_balance_qty = excluded.closing_balance_qty,
      standard_rate = excluded.standard_rate,
      last_sales_rate = excluded.last_sales_rate,
      last_purchase_rate = excluded.last_purchase_rate,
      raw_json = excluded.raw_json,
      needs_review = excluded.needs_review,
      last_synced_at = excluded.last_synced_at,
      updated_at = excluded.updated_at
  `);
  const stats: UpsertStats = { inserted: 0, updated: 0, failed: 0 };
  db.transaction((rows: StockItem[]) => {
    for (const item of rows) {
      if (!item.name) {
        stats.failed += 1;
        continue;
      }
      const externalKey = masterExternalKey(companyName, item.name, item.guid, item.masterId);
      const wasExisting = Boolean(existing.get(externalKey));
      stmt.run({
        companyId,
        companyName,
        itemName: item.name,
        normalizedName: normalizeName(item.name),
        parentGroup: item.parent || "",
        stockCategory: item.stockCategory || "",
        baseUnit: item.baseUnits || "",
        alternateUnit: item.alternateUnit || "",
        hsnCode: item.hsnCode || "",
        gstRate: item.gstRate || "",
        openingBalanceQty: item.openingBalance || "",
        closingBalanceQty: item.closingBalance || "",
        standardRate: item.standardRate || "",
        lastSalesRate: item.lastSalesRate || "",
        lastPurchaseRate: item.lastPurchaseRate || "",
        tallyGuid: item.guid || "",
        tallyMasterId: item.masterId || "",
        externalKey,
        rawJson: JSON.stringify(item),
        needsReview: item.baseUnits ? 0 : 1,
        now: nowIso()
      });
      if (wasExisting) stats.updated += 1;
      else stats.inserted += 1;
    }
  })(items);
  return stats;
}

export function replaceStockItems(db: Database.Database, companyId: number, companyName: string, items: StockItem[]): UpsertStats {
  return db.transaction((rows: StockItem[]) => {
    db.prepare("DELETE FROM stock_items WHERE company_id = ?").run(companyId);
    return upsertStockItems(db, companyId, companyName, rows);
  })(items) as UpsertStats;
}
