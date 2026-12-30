import type Database from "better-sqlite3";
import type { EntityName } from "./entityXml";
import { voucherRecordExternalKey, type NormalizedRecord } from "./entityExtractors";
import { normalizeName, nowIso } from "../db/repositories/repoUtils";

export type SaveStats = { savedCount: number; failedCount: number; errors: string[] };

export type SaveContext = {
  fromDate?: string;
  toDate?: string;
  batchSize?: number;
  replace?: boolean;
  strict?: boolean;
};

function value(record: NormalizedRecord, key: string): string {
  return String(record[key] ?? "");
}

function yesFlag(record: NormalizedRecord, key: string): number {
  return /^(yes|true|1)$/i.test(value(record, key).trim()) ? 1 : 0;
}

function stableId(record: NormalizedRecord): string {
  return value(record, "guid") || value(record, "master_id") || value(record, "name") || value(record, "external_key_seed") || value(record, "alter_id");
}

function masterKey(companyName: string, entityType: string, record: NormalizedRecord): string {
  return `${companyName}:${entityType.toUpperCase()}:${stableId(record) || JSON.stringify(record.raw).slice(0, 120)}`;
}

function voucherKey(companyName: string, record: NormalizedRecord): string {
  return voucherRecordExternalKey(companyName, record);
}

function runBatched<T>(rows: T[], batchSize: number, run: (batch: T[]) => void): void {
  for (let index = 0; index < rows.length; index += batchSize) {
    run(rows.slice(index, index + batchSize));
  }
}

export function saveEntityRecords(
  db: Database.Database,
  entity: EntityName,
  companyId: number,
  companyName: string,
  records: NormalizedRecord[],
  context: SaveContext = {}
): SaveStats {
  const batchSize = context.batchSize || 2000;
  const now = nowIso();
  const stats: SaveStats = { savedCount: 0, failedCount: 0, errors: [] };

  const tx = db.transaction((rows: NormalizedRecord[]) => {
    if (context.replace !== false) {
      deleteExisting(db, entity, companyId, companyName);
    }
    runBatched(rows, batchSize, (batch) => {
      for (const record of batch) {
        try {
          saveOne(db, entity, companyId, companyName, record, now, context);
          stats.savedCount += 1;
        } catch (error) {
          if (context.strict) {
            const message = error instanceof Error ? error.message : String(error);
            throw new Error(`${entity} row could not be saved: ${message}`);
          }
          stats.failedCount += 1;
          if (stats.errors.length < 20) {
            stats.errors.push(error instanceof Error ? error.message : String(error));
          }
        }
      }
    });
  });
  tx(records);
  return stats;
}

function deleteExisting(db: Database.Database, entity: EntityName, companyId: number, companyName: string): void {
  const byCompanyId: Partial<Record<EntityName, string>> = {
    ledger_groups: "ledger_groups",
    ledgers: "ledgers",
    stock_groups: "stock_groups",
    stock_categories: "stock_categories",
    units: "units",
    godowns: "godowns",
    voucher_types: "voucher_types",
    price_levels: "price_levels",
    cost_categories: "cost_categories",
    cost_centres: "cost_centres",
    currencies: "currencies",
    budgets: "budgets",
    stock_items: "stock_items",
    ledger_report_balances: "ledger_report_balances",
    receivables: "receivables",
    payables: "payables",
    vouchers: "vouchers",
    voucher_items: "voucher_items",
    bill_references: "bill_references",
    stock_batches: "stock_batches",
    trial_balance: "trial_balance_lines",
    stock_summary: "stock_summary_lines",
    sales_orders: "sales_orders",
    purchase_orders: "purchase_orders",
    purchase_order_items: "purchase_order_items"
  };
  const table = byCompanyId[entity];
  if (entity === "companies") {
    return;
  }
  if (entity === "vouchers") {
    db.prepare("DELETE FROM voucher_items WHERE company_id = ?").run(companyId);
  }
  if (entity === "sales_orders") {
    db.prepare("DELETE FROM sales_order_items WHERE company_id = ?").run(companyId);
  }
  if (entity === "purchase_orders") {
    db.prepare("DELETE FROM purchase_order_items WHERE company_id = ?").run(companyId);
  }
  if (table) {
    db.prepare(`DELETE FROM ${table} WHERE company_id = ? OR company_name = ?`).run(companyId, companyName);
  }
}

function saveOne(
  db: Database.Database,
  entity: EntityName,
  companyId: number,
  companyName: string,
  record: NormalizedRecord,
  now: string,
  context: SaveContext
): void {
  if (entity === "companies") {
    const name = value(record, "name");
    if (!name) throw new Error("Missing company name.");
    const externalKey = `COMPANY:${name}`;
    db.prepare(`
      INSERT INTO companies (company_name, normalized_name, tally_guid, tally_master_id, alter_id, external_key, is_connected, raw_json, last_synced_at, created_at, updated_at)
      VALUES (@name, @normalized, @guid, @masterId, @alterId, @externalKey, 1, @rawJson, @now, @now, @now)
      ON CONFLICT(external_key) DO UPDATE SET raw_json = excluded.raw_json, last_synced_at = excluded.last_synced_at, updated_at = excluded.updated_at
    `).run({ name, normalized: normalizeName(name), guid: value(record, "guid"), masterId: value(record, "master_id"), alterId: value(record, "alter_id"), externalKey, rawJson: JSON.stringify(record.raw), now });
    return;
  }

  if (entity === "ledger_groups") {
    const name = value(record, "name");
    if (!name) throw new Error("Missing group name.");
    db.prepare(`
      INSERT INTO ledger_groups (
        company_id, company_name, entity_type, group_name, normalized_name, parent_group, primary_group, reserved_name,
        is_revenue, is_deemed_positive, affects_gross_profit, is_addable, tally_guid, tally_master_id, alter_id,
        external_key, raw_json, last_synced_at, created_at, updated_at
      ) VALUES (
        @companyId, @companyName, 'ledger_groups', @name, @normalized, @parent, @primaryGroup, @reservedName,
        @isRevenue, @isDeemedPositive, @affectsGrossProfit, @isAddable, @guid, @masterId, @alterId,
        @externalKey, @rawJson, @now, @now, @now
      )
      ON CONFLICT(external_key) DO UPDATE SET
        group_name = excluded.group_name, normalized_name = excluded.normalized_name, parent_group = excluded.parent_group,
        primary_group = excluded.primary_group, reserved_name = excluded.reserved_name, is_revenue = excluded.is_revenue,
        is_deemed_positive = excluded.is_deemed_positive, affects_gross_profit = excluded.affects_gross_profit,
        is_addable = excluded.is_addable, tally_guid = excluded.tally_guid, tally_master_id = excluded.tally_master_id,
        alter_id = excluded.alter_id, raw_json = excluded.raw_json, updated_at = excluded.updated_at,
        last_synced_at = excluded.last_synced_at
    `).run({
      ...base({ companyId, companyName, record, name, externalKey: masterKey(companyName, "GROUP", record), now, parent: value(record, "parent_group") }),
      primaryGroup: value(record, "primary_group"),
      reservedName: value(record, "reserved_name"),
      isRevenue: value(record, "is_revenue"),
      isDeemedPositive: value(record, "is_deemed_positive"),
      affectsGrossProfit: value(record, "affects_gross_profit"),
      isAddable: value(record, "is_addable")
    });
    return;
  }

  if (entity === "ledgers") {
    const name = value(record, "name");
    if (!name) throw new Error("Missing ledger name.");
    db.prepare(`
      INSERT INTO ledgers (company_id, company_name, entity_type, ledger_name, normalized_name, aliases, alias_count, parent_group, mailing_name, address, state, country, gstin, mobile, phone, email, opening_balance, opening_balance_display, closing_balance, closing_balance_display, master_opening_balance, master_closing_balance, is_deleted, price_level, credit_limit, credit_period, tally_guid, tally_master_id, alter_id, external_key, raw_json, needs_review, last_synced_at, created_at, updated_at)
      VALUES (@companyId, @companyName, 'ledgers', @name, @normalized, @aliases, @aliasCount, @parent, @mailingName, @address, @state, @country, @gstin, @mobile, @phone, @email, @openingBalance, @openingBalanceDisplay, @closingBalance, @closingBalanceDisplay, @openingBalance, @closingBalance, @isDeleted, @priceLevel, @creditLimit, @creditPeriod, @guid, @masterId, @alterId, @externalKey, @rawJson, 0, @now, @now, @now)
      ON CONFLICT(external_key) DO UPDATE SET ledger_name = excluded.ledger_name, normalized_name = excluded.normalized_name,
        parent_group = excluded.parent_group, mailing_name = excluded.mailing_name, address = excluded.address,
        state = excluded.state, country = excluded.country, gstin = excluded.gstin, mobile = excluded.mobile, phone = excluded.phone,
        email = excluded.email, aliases = excluded.aliases, alias_count = excluded.alias_count,
        opening_balance = CASE WHEN COALESCE(ledgers.balance_from_date, '') = '' THEN excluded.opening_balance ELSE ledgers.opening_balance END,
        opening_balance_display = CASE WHEN COALESCE(ledgers.balance_from_date, '') = '' THEN excluded.opening_balance_display ELSE ledgers.opening_balance_display END,
        closing_balance = CASE WHEN COALESCE(ledgers.balance_to_date, '') = '' THEN excluded.closing_balance ELSE ledgers.closing_balance END,
        closing_balance_display = CASE WHEN COALESCE(ledgers.balance_to_date, '') = '' THEN excluded.closing_balance_display ELSE ledgers.closing_balance_display END,
        master_opening_balance = excluded.master_opening_balance, master_closing_balance = excluded.master_closing_balance,
        is_deleted = excluded.is_deleted, tally_guid = excluded.tally_guid, tally_master_id = excluded.tally_master_id, alter_id = excluded.alter_id,
        price_level = excluded.price_level, credit_limit = excluded.credit_limit, credit_period = excluded.credit_period, raw_json = excluded.raw_json,
        updated_at = excluded.updated_at, last_synced_at = excluded.last_synced_at
    `).run({
      ...base({ companyId, companyName, record, name, externalKey: masterKey(companyName, "LEDGER", record), now, parent: value(record, "parent_group") }),
      aliases: value(record, "aliases"),
      aliasCount: Number(record.alias_count || 0),
      mailingName: value(record, "mailing_name"),
      address: value(record, "address"),
      state: value(record, "state"),
      country: value(record, "country"),
      gstin: value(record, "gstin"),
      mobile: value(record, "mobile"),
      phone: value(record, "phone"),
      email: value(record, "email"),
      openingBalance: value(record, "opening_balance"),
      openingBalanceDisplay: balanceDisplay(value(record, "opening_balance")),
      closingBalance: value(record, "closing_balance"),
      closingBalanceDisplay: balanceDisplay(value(record, "closing_balance")),
      priceLevel: value(record, "price_level"),
      creditLimit: value(record, "credit_limit"),
      creditPeriod: value(record, "credit_period"),
      isDeleted: yesFlag(record, "is_deleted")
    });
    return;
  }

  if (entity === "stock_items") {
    const name = value(record, "name");
    if (!name) throw new Error("Missing item name.");
    db.prepare(`
      INSERT INTO stock_items (company_id, company_name, entity_type, item_name, normalized_name, aliases, alias_count, parent_group, stock_category, base_unit, alternate_unit, hsn_code, gst_rate, opening_balance_qty, closing_balance_qty, standard_rate, description, is_deleted, tally_guid, tally_master_id, alter_id, external_key, raw_json, needs_review, last_synced_at, created_at, updated_at)
      VALUES (@companyId, @companyName, 'stock_items', @name, @normalized, @aliases, @aliasCount, @parent, @stockCategory, @baseUnit, @alternateUnit, @hsnCode, @gstRate, @openingBalance, @closingBalance, @standardRate, @description, @isDeleted, @guid, @masterId, @alterId, @externalKey, @rawJson, 0, @now, @now, @now)
      ON CONFLICT(external_key) DO UPDATE SET item_name = excluded.item_name, normalized_name = excluded.normalized_name,
        parent_group = excluded.parent_group, stock_category = excluded.stock_category, base_unit = excluded.base_unit,
        aliases = excluded.aliases, alias_count = excluded.alias_count,
        alternate_unit = excluded.alternate_unit, hsn_code = excluded.hsn_code, gst_rate = excluded.gst_rate,
        opening_balance_qty = excluded.opening_balance_qty, closing_balance_qty = excluded.closing_balance_qty,
        standard_rate = excluded.standard_rate, description = excluded.description, is_deleted = excluded.is_deleted,
        tally_guid = excluded.tally_guid, tally_master_id = excluded.tally_master_id, alter_id = excluded.alter_id,
        raw_json = excluded.raw_json, updated_at = excluded.updated_at,
        last_synced_at = excluded.last_synced_at
    `).run({ ...base({ companyId, companyName, record, name, externalKey: masterKey(companyName, "STOCKITEM", record), now, parent: value(record, "parent_group") }), aliases: value(record, "aliases"), aliasCount: Number(record.alias_count || 0), stockCategory: value(record, "stock_category"), baseUnit: value(record, "base_unit"), alternateUnit: value(record, "alternate_unit"), hsnCode: value(record, "hsn_code"), gstRate: value(record, "gst_rate"), openingBalance: value(record, "opening_balance"), closingBalance: value(record, "closing_balance"), standardRate: value(record, "standard_rate"), description: value(record, "description"), isDeleted: yesFlag(record, "is_deleted") });
    return;
  }

  if (entity === "ledger_report_balances") {
    const name = value(record, "name");
    if (!name) throw new Error("Missing report ledger name.");
    db.prepare(`
      INSERT INTO ledger_report_balances (company_id, company_name, ledger_name, normalized_name, parent_group, from_date, to_date, opening_balance, opening_balance_display, closing_balance, closing_balance_display, tally_guid, alter_id, external_key, raw_json, last_synced_at, created_at, updated_at)
      VALUES (@companyId, @companyName, @name, @normalized, @parent, @fromDate, @toDate, @openingBalance, @openingBalanceDisplay, @closingBalance, @closingBalanceDisplay, @guid, @alterId, @externalKey, @rawJson, @now, @now, @now)
      ON CONFLICT(external_key) DO UPDATE SET ledger_name = excluded.ledger_name, normalized_name = excluded.normalized_name,
        parent_group = excluded.parent_group, from_date = excluded.from_date, to_date = excluded.to_date,
        opening_balance = excluded.opening_balance, opening_balance_display = excluded.opening_balance_display,
        closing_balance = excluded.closing_balance, closing_balance_display = excluded.closing_balance_display,
        tally_guid = excluded.tally_guid, alter_id = excluded.alter_id, raw_json = excluded.raw_json,
        updated_at = excluded.updated_at, last_synced_at = excluded.last_synced_at
    `).run({
      ...base({ companyId, companyName, record, name, externalKey: `${companyName}:LEDGERREPORT:${value(record, "from_date")}:${value(record, "to_date")}:${normalizeName(name)}`, now, parent: value(record, "parent_group") }),
      fromDate: value(record, "from_date"),
      toDate: value(record, "to_date"),
      openingBalance: value(record, "opening_balance"),
      openingBalanceDisplay: balanceDisplay(value(record, "opening_balance")),
      closingBalance: value(record, "closing_balance"),
      closingBalanceDisplay: balanceDisplay(value(record, "closing_balance"))
    });
    return;
  }

  if (entity === "stock_groups" || entity === "stock_categories" || entity === "units" || entity === "godowns" || entity === "voucher_types" || entity === "price_levels" || entity === "cost_categories" || entity === "cost_centres" || entity === "currencies" || entity === "budgets") {
    saveSimpleMaster(db, entity, companyId, companyName, record, now);
    return;
  }

  if (entity === "vouchers" || entity === "sales_orders" || entity === "purchase_orders") {
    saveVoucherLike(db, entity, companyId, companyName, record, now);
    return;
  }

  if (entity === "purchase_order_items") {
    savePurchaseOrderItem(db, companyId, companyName, record, now);
    return;
  }

  if (entity === "voucher_items") {
    saveVoucherItem(db, companyId, companyName, record, now);
    return;
  }

  if (entity === "bill_references") {
    saveBillReference(db, companyId, companyName, record, now);
    return;
  }

  if (entity === "stock_batches") {
    saveStockBatch(db, companyId, companyName, record, now);
    return;
  }

  if (entity === "receivables" || entity === "payables") {
    savePartyBalance(db, entity, companyId, companyName, record, now);
    return;
  }

  if (entity === "trial_balance" || entity === "stock_summary") {
    saveReportLine(db, entity, companyId, companyName, record, now, context);
  }
}

function base(input: { companyId: number; companyName: string; record: NormalizedRecord; name: string; externalKey: string; now: string; parent?: string }): Record<string, unknown> {
  return {
    companyId: input.companyId,
    companyName: input.companyName,
    name: input.name,
    normalized: normalizeName(input.name),
    parent: input.parent || "",
    guid: value(input.record, "guid"),
    masterId: value(input.record, "master_id"),
    alterId: value(input.record, "alter_id"),
    externalKey: input.externalKey,
    rawJson: JSON.stringify(input.record.raw),
    now: input.now
  };
}

function balanceDisplay(valueText: string): string {
  const source = valueText.replace(/,/g, "").trim();
  const sideFromText = /\bdr\b/i.test(source) ? -1 : /\bcr\b/i.test(source) ? 1 : 0;
  const cleaned = source.replace(/\b(?:dr|cr)\b/gi, "").replace(/[^0-9.+-]/g, "");
  const numeric = Number(cleaned);
  const parsed = sideFromText && Number.isFinite(numeric) ? Math.abs(numeric) * sideFromText : numeric;
  if (!Number.isFinite(parsed) || parsed === 0) return valueText || "";
  const side = parsed < 0 ? "Dr" : "Cr";
  return `${Math.abs(parsed).toFixed(2)} ${side}`;
}

function saveSimpleMaster(db: Database.Database, entity: EntityName, companyId: number, companyName: string, record: NormalizedRecord, now: string): void {
  if (entity === "units") {
    saveUnit(db, companyId, companyName, record, now);
    return;
  }
  if (entity === "godowns") {
    saveGodown(db, companyId, companyName, record, now);
    return;
  }
  if (entity === "voucher_types") {
    saveVoucherType(db, companyId, companyName, record, now);
    return;
  }
  if (entity === "price_levels") {
    savePriceLevel(db, companyId, companyName, record, now);
    return;
  }
  if (entity === "cost_categories") {
    saveCostCategory(db, companyId, companyName, record, now);
    return;
  }
  if (entity === "cost_centres") {
    saveCostCentre(db, companyId, companyName, record, now);
    return;
  }
  if (entity === "currencies") {
    saveCurrency(db, companyId, companyName, record, now);
    return;
  }
  if (entity === "budgets") {
    saveBudget(db, companyId, companyName, record, now);
    return;
  }
  const table = entity;
  const nameColumn = entity === "stock_categories" ? "category_name" : "group_name";
  const name = value(record, "name");
  if (!name) throw new Error(`Missing ${entity} name.`);
  const keyType = entity === "stock_groups" ? "STOCKGROUP" : entity === "stock_categories" ? "STOCKCATEGORY" : entity;
  db.prepare(`
    INSERT INTO ${table} (company_id, company_name, entity_type, ${nameColumn}, normalized_name, parent_group, tally_guid, tally_master_id, alter_id, external_key, raw_json, last_synced_at, created_at, updated_at)
    VALUES (@companyId, @companyName, @entity, @name, @normalized, @parent, @guid, @masterId, @alterId, @externalKey, @rawJson, @now, @now, @now)
    ON CONFLICT(external_key) DO UPDATE SET ${nameColumn} = excluded.${nameColumn}, normalized_name = excluded.normalized_name,
      parent_group = excluded.parent_group, tally_guid = excluded.tally_guid, tally_master_id = excluded.tally_master_id,
      alter_id = excluded.alter_id, raw_json = excluded.raw_json, updated_at = excluded.updated_at, last_synced_at = excluded.last_synced_at
  `).run({ ...base({ companyId, companyName, record, name, externalKey: masterKey(companyName, keyType, record), now, parent: value(record, "parent_group") }), entity });
}

function saveGodown(db: Database.Database, companyId: number, companyName: string, record: NormalizedRecord, now: string): void {
  const name = value(record, "name");
  if (!name) throw new Error("Missing godown name.");
  db.prepare(`
    INSERT INTO godowns (company_id, company_name, entity_type, godown_name, normalized_name, parent_group, address, state, country, pincode, tally_guid, tally_master_id, alter_id, external_key, raw_json, last_synced_at, created_at, updated_at)
    VALUES (@companyId, @companyName, 'godowns', @name, @normalized, @parent, @address, @state, @country, @pincode, @guid, @masterId, @alterId, @externalKey, @rawJson, @now, @now, @now)
    ON CONFLICT(external_key) DO UPDATE SET godown_name = excluded.godown_name, normalized_name = excluded.normalized_name,
      parent_group = excluded.parent_group, address = excluded.address, state = excluded.state,
      country = excluded.country, pincode = excluded.pincode, tally_guid = excluded.tally_guid,
      tally_master_id = excluded.tally_master_id, alter_id = excluded.alter_id,
      raw_json = excluded.raw_json, updated_at = excluded.updated_at, last_synced_at = excluded.last_synced_at
  `).run({
    ...base({ companyId, companyName, record, name, externalKey: masterKey(companyName, "GODOWN", record), now, parent: value(record, "parent_group") }),
    address: value(record, "address"),
    state: value(record, "state"),
    country: value(record, "country"),
    pincode: value(record, "pincode")
  });
}

function saveVoucherType(db: Database.Database, companyId: number, companyName: string, record: NormalizedRecord, now: string): void {
  const name = value(record, "name");
  if (!name) throw new Error("Missing voucher type name.");
  db.prepare(`
    INSERT INTO voucher_types (company_id, company_name, entity_type, voucher_type_name, normalized_name, parent_group, numbering_method, tally_guid, tally_master_id, alter_id, external_key, raw_json, last_synced_at, created_at, updated_at)
    VALUES (@companyId, @companyName, 'voucher_types', @name, @normalized, @parent, @numberingMethod, @guid, @masterId, @alterId, @externalKey, @rawJson, @now, @now, @now)
    ON CONFLICT(external_key) DO UPDATE SET voucher_type_name = excluded.voucher_type_name,
      normalized_name = excluded.normalized_name, parent_group = excluded.parent_group,
      numbering_method = excluded.numbering_method, tally_guid = excluded.tally_guid,
      tally_master_id = excluded.tally_master_id, alter_id = excluded.alter_id,
      raw_json = excluded.raw_json, updated_at = excluded.updated_at, last_synced_at = excluded.last_synced_at
  `).run({
    ...base({ companyId, companyName, record, name, externalKey: masterKey(companyName, "VOUCHERTYPE", record), now, parent: value(record, "parent_group") }),
    numberingMethod: value(record, "numbering_method")
  });
}

function savePriceLevel(db: Database.Database, companyId: number, companyName: string, record: NormalizedRecord, now: string): void {
  const name = value(record, "name");
  if (!name) throw new Error("Missing price level name.");
  db.prepare(`
    INSERT INTO price_levels (company_id, company_name, entity_type, price_level_name, normalized_name, tally_guid, tally_master_id, alter_id, external_key, raw_json, last_synced_at, created_at, updated_at)
    VALUES (@companyId, @companyName, 'price_levels', @name, @normalized, @guid, @masterId, @alterId, @externalKey, @rawJson, @now, @now, @now)
    ON CONFLICT(external_key) DO UPDATE SET raw_json = excluded.raw_json, updated_at = excluded.updated_at, last_synced_at = excluded.last_synced_at
  `).run(base({ companyId, companyName, record, name, externalKey: masterKey(companyName, "PRICELEVEL", record), now }));
}

function saveCostCategory(db: Database.Database, companyId: number, companyName: string, record: NormalizedRecord, now: string): void {
  const name = value(record, "name");
  if (!name) throw new Error("Missing cost category name.");
  db.prepare(`
    INSERT INTO cost_categories (company_id, company_name, entity_type, category_name, normalized_name, allocated_in, revenue_led_for_opbal, tally_guid, tally_master_id, alter_id, external_key, raw_json, last_synced_at, created_at, updated_at)
    VALUES (@companyId, @companyName, 'cost_categories', @name, @normalized, @allocatedIn, @revenueLedForOpbal, @guid, @masterId, @alterId, @externalKey, @rawJson, @now, @now, @now)
    ON CONFLICT(external_key) DO UPDATE SET allocated_in = excluded.allocated_in, revenue_led_for_opbal = excluded.revenue_led_for_opbal, raw_json = excluded.raw_json, updated_at = excluded.updated_at, last_synced_at = excluded.last_synced_at
  `).run({
    ...base({ companyId, companyName, record, name, externalKey: masterKey(companyName, "COSTCATEGORY", record), now }),
    allocatedIn: value(record, "allocated_in"),
    revenueLedForOpbal: value(record, "revenue_led_for_opbal")
  });
}

function saveCostCentre(db: Database.Database, companyId: number, companyName: string, record: NormalizedRecord, now: string): void {
  const name = value(record, "name");
  if (!name) throw new Error("Missing cost centre name.");
  db.prepare(`
    INSERT INTO cost_centres (company_id, company_name, entity_type, cost_centre_name, normalized_name, parent_group, category, tally_guid, tally_master_id, alter_id, external_key, raw_json, last_synced_at, created_at, updated_at)
    VALUES (@companyId, @companyName, 'cost_centres', @name, @normalized, @parent, @category, @guid, @masterId, @alterId, @externalKey, @rawJson, @now, @now, @now)
    ON CONFLICT(external_key) DO UPDATE SET parent_group = excluded.parent_group, category = excluded.category, raw_json = excluded.raw_json, updated_at = excluded.updated_at, last_synced_at = excluded.last_synced_at
  `).run({
    ...base({ companyId, companyName, record, name, externalKey: masterKey(companyName, "COSTCENTRE", record), now, parent: value(record, "parent_group") }),
    category: value(record, "category")
  });
}

function saveCurrency(db: Database.Database, companyId: number, companyName: string, record: NormalizedRecord, now: string): void {
  const name = value(record, "name");
  if (!name) throw new Error("Missing currency name.");
  db.prepare(`
    INSERT INTO currencies (company_id, company_name, entity_type, currency_name, normalized_name, formal_name, original_name, decimal_places, is_symbol_suffixed, tally_guid, tally_master_id, alter_id, external_key, raw_json, last_synced_at, created_at, updated_at)
    VALUES (@companyId, @companyName, 'currencies', @name, @normalized, @formalName, @originalName, @decimalPlaces, @isSymbolSuffixed, @guid, @masterId, @alterId, @externalKey, @rawJson, @now, @now, @now)
    ON CONFLICT(external_key) DO UPDATE SET formal_name = excluded.formal_name, original_name = excluded.original_name, decimal_places = excluded.decimal_places, is_symbol_suffixed = excluded.is_symbol_suffixed, raw_json = excluded.raw_json, updated_at = excluded.updated_at, last_synced_at = excluded.last_synced_at
  `).run({
    ...base({ companyId, companyName, record, name, externalKey: masterKey(companyName, "CURRENCY", record), now }),
    formalName: value(record, "formal_name"),
    originalName: value(record, "original_name"),
    decimalPlaces: value(record, "decimal_places"),
    isSymbolSuffixed: value(record, "is_symbol_suffixed")
  });
}

function saveBudget(db: Database.Database, companyId: number, companyName: string, record: NormalizedRecord, now: string): void {
  const name = value(record, "name");
  if (!name) throw new Error("Missing budget name.");
  db.prepare(`
    INSERT INTO budgets (company_id, company_name, entity_type, budget_name, normalized_name, parent_group, period, tally_guid, tally_master_id, alter_id, external_key, raw_json, last_synced_at, created_at, updated_at)
    VALUES (@companyId, @companyName, 'budgets', @name, @normalized, @parent, @period, @guid, @masterId, @alterId, @externalKey, @rawJson, @now, @now, @now)
    ON CONFLICT(external_key) DO UPDATE SET parent_group = excluded.parent_group, period = excluded.period, raw_json = excluded.raw_json, updated_at = excluded.updated_at, last_synced_at = excluded.last_synced_at
  `).run({
    ...base({ companyId, companyName, record, name, externalKey: masterKey(companyName, "BUDGET", record), now, parent: value(record, "parent_group") }),
    period: value(record, "period")
  });
}

function saveUnit(db: Database.Database, companyId: number, companyName: string, record: NormalizedRecord, now: string): void {
  const name = value(record, "name");
  if (!name) throw new Error("Missing unit name.");
  const externalKey = `${companyName}:UNIT:${normalizeName(name)}`;
  db.prepare(`
    INSERT INTO units (company_id, company_name, entity_type, unit_name, normalized_name, symbol, formal_name, tally_guid, tally_master_id, alter_id, external_key, raw_json, last_synced_at, created_at, updated_at)
    VALUES (@companyId, @companyName, 'units', @name, @normalized, @symbol, @formalName, @guid, @masterId, @alterId, @externalKey, @rawJson, @now, @now, @now)
    ON CONFLICT(external_key) DO UPDATE SET unit_name = excluded.unit_name, normalized_name = excluded.normalized_name,
      symbol = excluded.symbol, formal_name = excluded.formal_name, tally_guid = excluded.tally_guid,
      tally_master_id = excluded.tally_master_id, alter_id = excluded.alter_id, raw_json = excluded.raw_json,
      updated_at = excluded.updated_at, last_synced_at = excluded.last_synced_at
  `).run({
    companyId,
    companyName,
    name,
    normalized: normalizeName(name),
    symbol: value(record, "symbol"),
    formalName: value(record, "formal_name"),
    guid: value(record, "guid"),
    masterId: value(record, "master_id"),
    alterId: value(record, "alter_id"),
    externalKey,
    rawJson: JSON.stringify(record.raw),
    now
  });
}

function saveVoucherLike(db: Database.Database, entity: EntityName, companyId: number, companyName: string, record: NormalizedRecord, now: string): void {
  const isOrder = entity === "sales_orders";
  const isPurchaseOrder = entity === "purchase_orders";
  const table = isOrder ? "sales_orders" : isPurchaseOrder ? "purchase_orders" : "vouchers";
  const number = value(record, "voucher_number");
  if (!number) throw new Error(`Missing ${entity} number.`);
  const stableIdentity = value(record, "guid") || value(record, "master_id") || value(record, "voucher_key") || value(record, "voucher_retain_key");
  const externalKey = isOrder
    ? stableIdentity
      ? `${companyName}:SALESORDER:ID:${stableIdentity}`
      : `${companyName}:SALESORDER:${number}:${value(record, "date")}:${value(record, "alter_id")}`
    : isPurchaseOrder
      ? stableIdentity
        ? `${companyName}:PURCHASEORDER:ID:${stableIdentity}`
        : `${companyName}:PURCHASEORDER:${number}:${value(record, "date")}:${value(record, "alter_id")}`
      : voucherKey(companyName, record);
  const guid = value(record, "guid");
  const masterId = value(record, "master_id");
  const isDeleted = yesFlag(record, "is_deleted");
  if (stableIdentity) {
    const staleKeys = new Set<string>();
    const collectStale = (column: "tally_guid" | "tally_master_id", identity: string) => {
      if (!identity) return;
      const rows = db.prepare(`SELECT external_key FROM ${table} WHERE company_name = ? AND ${column} = ? AND external_key <> ?`)
        .all(companyName, identity, externalKey) as Array<{ external_key: string }>;
      for (const row of rows) staleKeys.add(row.external_key);
    };
    collectStale("tally_guid", guid);
    collectStale("tally_master_id", masterId);
    for (const staleKey of staleKeys) {
      if (table === "vouchers") {
        db.prepare("DELETE FROM voucher_items WHERE company_name = ? AND voucher_external_key = ?").run(companyName, staleKey);
        db.prepare("DELETE FROM voucher_ledger_entries WHERE company_name = ? AND voucher_external_key = ?").run(companyName, staleKey);
        db.prepare("DELETE FROM bill_references WHERE company_name = ? AND voucher_external_key = ?").run(companyName, staleKey);
        db.prepare("DELETE FROM stock_batches WHERE company_name = ? AND voucher_external_key = ?").run(companyName, staleKey);
      } else if (table === "sales_orders") {
        db.prepare("DELETE FROM sales_order_items WHERE company_name = ? AND sales_order_external_key = ?").run(companyName, staleKey);
      } else {
        db.prepare("DELETE FROM purchase_order_items WHERE company_name = ? AND purchase_order_external_key = ?").run(companyName, staleKey);
      }
      db.prepare(`DELETE FROM ${table} WHERE company_name = ? AND external_key = ?`).run(companyName, staleKey);
    }
  }
  if (table === "vouchers" && isDeleted) {
    db.prepare("DELETE FROM voucher_items WHERE company_name = ? AND voucher_external_key = ?").run(companyName, externalKey);
    db.prepare("DELETE FROM voucher_ledger_entries WHERE company_name = ? AND voucher_external_key = ?").run(companyName, externalKey);
    db.prepare("DELETE FROM bill_references WHERE company_name = ? AND voucher_external_key = ?").run(companyName, externalKey);
    db.prepare("DELETE FROM stock_batches WHERE company_name = ? AND voucher_external_key = ?").run(companyName, externalKey);
    if (guid || masterId) {
      for (const orderTable of ["sales_orders", "purchase_orders"] as const) {
        db.prepare(`DELETE FROM ${orderTable} WHERE company_name = @companyName AND ((@guid <> '' AND tally_guid = @guid) OR (@masterId <> '' AND tally_master_id = @masterId))`)
          .run({ companyName, guid, masterId });
      }
    }
  }
  const sql = isOrder
    ? `INSERT INTO sales_orders (company_id, company_name, entity_type, order_number, order_date, party_ledger_name, amount, narration, tally_guid, tally_master_id, alter_id, external_key, raw_json, last_synced_at, created_at, updated_at)
       VALUES (@companyId, @companyName, 'sales_orders', @number, @date, @party, @amount, @narration, @guid, @masterId, @alterId, @externalKey, @rawJson, @now, @now, @now)
       ON CONFLICT(external_key) DO UPDATE SET order_number = excluded.order_number, order_date = excluded.order_date,
         party_ledger_name = excluded.party_ledger_name, amount = excluded.amount, narration = excluded.narration,
         tally_guid = excluded.tally_guid, tally_master_id = excluded.tally_master_id, alter_id = excluded.alter_id,
         raw_json = excluded.raw_json, updated_at = excluded.updated_at, last_synced_at = excluded.last_synced_at`
    : isPurchaseOrder
      ? `INSERT INTO purchase_orders (company_id, company_name, entity_type, order_number, order_date, party_ledger_name, amount, narration, is_optional, is_cancelled, tally_guid, tally_master_id, alter_id, external_key, raw_json, last_synced_at, created_at, updated_at)
         VALUES (@companyId, @companyName, 'purchase_orders', @number, @date, @party, @amount, @narration, @isOptional, @isCancelled, @guid, @masterId, @alterId, @externalKey, @rawJson, @now, @now, @now)
         ON CONFLICT(external_key) DO UPDATE SET order_number = excluded.order_number, order_date = excluded.order_date,
           party_ledger_name = excluded.party_ledger_name, amount = excluded.amount, narration = excluded.narration,
           is_optional = excluded.is_optional, is_cancelled = excluded.is_cancelled, tally_guid = excluded.tally_guid,
           tally_master_id = excluded.tally_master_id, alter_id = excluded.alter_id, raw_json = excluded.raw_json,
           updated_at = excluded.updated_at, last_synced_at = excluded.last_synced_at`
    : `INSERT INTO vouchers (company_id, company_name, entity_type, voucher_number, voucher_type, voucher_date, party_ledger_name, normalized_party_ledger_name, amount, is_optional, is_cancelled, is_deleted, narration, reference_number, tally_guid, tally_master_id, alter_id, external_key, raw_json, last_synced_at, created_at, updated_at)
       VALUES (@companyId, @companyName, 'vouchers', @number, @type, @date, @party, @normalizedParty, @amount, @isOptional, @isCancelled, @isDeleted, @narration, @reference, @guid, @masterId, @alterId, @externalKey, @rawJson, @now, @now, @now)
       ON CONFLICT(external_key) DO UPDATE SET
         voucher_number = CASE WHEN excluded.is_deleted = 1 THEN vouchers.voucher_number ELSE excluded.voucher_number END,
         voucher_type = CASE WHEN excluded.is_deleted = 1 THEN vouchers.voucher_type ELSE excluded.voucher_type END,
         voucher_date = CASE WHEN excluded.is_deleted = 1 THEN vouchers.voucher_date ELSE excluded.voucher_date END,
         party_ledger_name = CASE WHEN excluded.is_deleted = 1 THEN vouchers.party_ledger_name ELSE excluded.party_ledger_name END,
         normalized_party_ledger_name = CASE WHEN excluded.is_deleted = 1 THEN vouchers.normalized_party_ledger_name ELSE excluded.normalized_party_ledger_name END,
         amount = CASE WHEN excluded.is_deleted = 1 THEN vouchers.amount ELSE excluded.amount END,
         is_optional = excluded.is_optional, is_cancelled = excluded.is_cancelled, is_deleted = excluded.is_deleted,
         narration = CASE WHEN excluded.is_deleted = 1 THEN vouchers.narration ELSE excluded.narration END,
         reference_number = CASE WHEN excluded.is_deleted = 1 THEN vouchers.reference_number ELSE excluded.reference_number END,
         tally_guid = excluded.tally_guid,
         tally_master_id = excluded.tally_master_id, alter_id = excluded.alter_id, raw_json = excluded.raw_json,
         updated_at = excluded.updated_at, last_synced_at = excluded.last_synced_at`;
  db.prepare(sql).run({
    companyId,
    companyName,
    number,
    type: value(record, "voucher_type"),
    date: value(record, "date"),
    party: value(record, "party_name"),
    normalizedParty: normalizeName(value(record, "party_name")),
    amount: value(record, "amount"),
    isOptional: value(record, "is_optional"),
    isCancelled: value(record, "is_cancelled"),
    isDeleted,
    narration: value(record, "narration"),
    reference: value(record, "reference"),
    guid,
    masterId,
    alterId: value(record, "alter_id"),
    externalKey,
    rawJson: JSON.stringify(record.raw),
    now
  });
  void table;
}

function saveVoucherItem(db: Database.Database, companyId: number, companyName: string, record: NormalizedRecord, now: string): void {
  const voucherNumber = value(record, "voucher_number");
  const parentExternalKey = value(record, "voucher_external_key");
  const voucher = db.prepare("SELECT id, external_key FROM vouchers WHERE company_id = ? AND external_key = ? LIMIT 1").get(companyId, parentExternalKey) as { id: number; external_key: string } | undefined;
  if (!voucher) throw new Error(`Voucher not saved before item: ${voucherNumber}`);
  const itemName = value(record, "item_name") || "Line Item";
  const externalKey = `${voucher.external_key}:ITEM:${value(record, "line_index")}:${normalizeName(itemName)}`;
  db.prepare(`
    INSERT INTO voucher_items (voucher_id, company_id, company_name, entity_type, voucher_number, voucher_external_key, voucher_type, voucher_date, item_name, normalized_item_name, quantity, unit, rate, amount, raw_json, external_key, last_synced_at, created_at, updated_at)
    VALUES (@voucherId, @companyId, @companyName, 'voucher_items', @voucherNumber, @voucherExternalKey, @voucherType, @voucherDate, @itemName, @normalizedItem, @quantity, @unit, @rate, @amount, @rawJson, @externalKey, @now, @now, @now)
    ON CONFLICT(external_key) DO UPDATE SET voucher_id = excluded.voucher_id, voucher_external_key = excluded.voucher_external_key,
      voucher_number = excluded.voucher_number, voucher_type = excluded.voucher_type, voucher_date = excluded.voucher_date,
      item_name = excluded.item_name, normalized_item_name = excluded.normalized_item_name, raw_json = excluded.raw_json,
      quantity = excluded.quantity, unit = excluded.unit, rate = excluded.rate, amount = excluded.amount,
      updated_at = excluded.updated_at, last_synced_at = excluded.last_synced_at
  `).run({ voucherId: voucher.id, companyId, companyName, voucherNumber, voucherExternalKey: parentExternalKey, voucherType: value(record, "voucher_type"), voucherDate: value(record, "voucher_date"), itemName, normalizedItem: normalizeName(itemName), quantity: value(record, "quantity"), unit: value(record, "unit"), rate: value(record, "rate"), amount: value(record, "amount"), rawJson: JSON.stringify(record.raw), externalKey, now });
}

function savePurchaseOrderItem(db: Database.Database, companyId: number, companyName: string, record: NormalizedRecord, now: string): void {
  const orderNumber = value(record, "order_number") || value(record, "purchase_order_number");
  const itemName = value(record, "item_name") || "Line Item";
  const externalKey = `${companyName}:PURCHASEORDERITEM:${value(record, "external_key_seed") || `${orderNumber}:${value(record, "line_index")}:${normalizeName(itemName)}`}`;
  db.prepare(`
    INSERT INTO purchase_order_items (company_id, company_name, entity_type, purchase_order_external_key, order_number, item_name, quantity, unit, rate, amount, line_index, external_key, raw_json, last_synced_at, created_at, updated_at)
    VALUES (@companyId, @companyName, 'purchase_order_items', @purchaseOrderExternalKey, @orderNumber, @itemName, @quantity, @unit, @rate, @amount, @lineIndex, @externalKey, @rawJson, @now, @now, @now)
    ON CONFLICT(external_key) DO UPDATE SET purchase_order_external_key = excluded.purchase_order_external_key,
      order_number = excluded.order_number, item_name = excluded.item_name, line_index = excluded.line_index,
      quantity = excluded.quantity, unit = excluded.unit, rate = excluded.rate, amount = excluded.amount,
      raw_json = excluded.raw_json, last_synced_at = excluded.last_synced_at, updated_at = excluded.updated_at
  `).run({
    companyId,
    companyName,
    purchaseOrderExternalKey: value(record, "purchase_order_external_key"),
    orderNumber,
    itemName,
    quantity: value(record, "quantity"),
    unit: value(record, "unit"),
    rate: value(record, "rate"),
    amount: value(record, "amount"),
    lineIndex: Number(record.line_index || 0),
    externalKey,
    rawJson: JSON.stringify(record.raw),
    now
  });
}

function saveBillReference(db: Database.Database, companyId: number, companyName: string, record: NormalizedRecord, now: string): void {
  const billName = value(record, "bill_name") || "Bill Reference";
  const externalKey = `${companyName}:BILL:${value(record, "external_key_seed") || `${value(record, "voucher_number")}:${billName}`}`;
  db.prepare(`
    INSERT INTO bill_references (company_id, company_name, entity_type, voucher_number, voucher_type, voucher_date, voucher_external_key, party_name, ledger_name, bill_name, bill_type, amount, credit_period, due_date, external_key, raw_json, last_synced_at, created_at, updated_at)
    VALUES (@companyId, @companyName, 'bill_references', @voucherNumber, @voucherType, @voucherDate, @voucherExternalKey, @partyName, @ledgerName, @billName, @billType, @amount, @creditPeriod, @dueDate, @externalKey, @rawJson, @now, @now, @now)
    ON CONFLICT(external_key) DO UPDATE SET voucher_number = excluded.voucher_number, voucher_type = excluded.voucher_type,
      voucher_date = excluded.voucher_date, voucher_external_key = excluded.voucher_external_key,
      party_name = excluded.party_name, ledger_name = excluded.ledger_name, bill_name = excluded.bill_name,
      bill_type = excluded.bill_type, amount = excluded.amount, credit_period = excluded.credit_period, due_date = excluded.due_date,
      raw_json = excluded.raw_json, updated_at = excluded.updated_at, last_synced_at = excluded.last_synced_at
  `).run({
    companyId,
    companyName,
    voucherNumber: value(record, "voucher_number"),
    voucherType: value(record, "voucher_type"),
    voucherDate: value(record, "voucher_date"),
    voucherExternalKey: value(record, "voucher_external_key"),
    partyName: value(record, "party_name"),
    ledgerName: value(record, "ledger_name"),
    billName,
    billType: value(record, "bill_type"),
    amount: value(record, "amount"),
    creditPeriod: value(record, "credit_period"),
    dueDate: value(record, "due_date"),
    externalKey,
    rawJson: JSON.stringify(record.raw),
    now
  });
}

function saveStockBatch(db: Database.Database, companyId: number, companyName: string, record: NormalizedRecord, now: string): void {
  const itemName = value(record, "item_name") || "Stock Item";
  const externalKey = `${companyName}:STOCKBATCH:${value(record, "external_key_seed") || `${value(record, "voucher_number")}:${itemName}:${value(record, "batch_name")}`}`;
  db.prepare(`
    INSERT INTO stock_batches (company_id, company_name, entity_type, voucher_number, voucher_type, voucher_date, voucher_external_key, item_name, normalized_item_name, godown_name, batch_name, order_number, quantity, rate, amount, external_key, raw_json, last_synced_at, created_at, updated_at)
    VALUES (@companyId, @companyName, 'stock_batches', @voucherNumber, @voucherType, @voucherDate, @voucherExternalKey, @itemName, @normalizedItemName, @godownName, @batchName, @orderNumber, @quantity, @rate, @amount, @externalKey, @rawJson, @now, @now, @now)
    ON CONFLICT(external_key) DO UPDATE SET voucher_number = excluded.voucher_number, voucher_type = excluded.voucher_type,
      voucher_date = excluded.voucher_date, voucher_external_key = excluded.voucher_external_key,
      item_name = excluded.item_name, normalized_item_name = excluded.normalized_item_name,
      quantity = excluded.quantity, rate = excluded.rate, amount = excluded.amount,
      godown_name = excluded.godown_name, batch_name = excluded.batch_name, raw_json = excluded.raw_json,
      updated_at = excluded.updated_at, last_synced_at = excluded.last_synced_at
  `).run({
    companyId,
    companyName,
    voucherNumber: value(record, "voucher_number"),
    voucherType: value(record, "voucher_type"),
    voucherDate: value(record, "voucher_date"),
    voucherExternalKey: value(record, "voucher_external_key"),
    itemName,
    normalizedItemName: normalizeName(itemName),
    godownName: value(record, "godown_name"),
    batchName: value(record, "batch_name"),
    orderNumber: value(record, "order_number"),
    quantity: value(record, "quantity"),
    rate: value(record, "rate"),
    amount: value(record, "amount"),
    externalKey,
    rawJson: JSON.stringify(record.raw),
    now
  });
}

function savePartyBalance(db: Database.Database, entity: EntityName, companyId: number, companyName: string, record: NormalizedRecord, now: string): void {
  const ledgerName = value(record, "ledger_name") || value(record, "name");
  if (!ledgerName) throw new Error(`Missing ${entity} ledger name.`);
  const table = entity;
  const externalKey = `${companyName}:${entity.toUpperCase()}:${value(record, "from_date")}:${value(record, "to_date")}:${normalizeName(ledgerName)}`;
  db.prepare(`
    INSERT INTO ${table} (company_id, company_name, entity_type, ledger_name, normalized_name, parent_group, from_date, to_date, opening_balance, opening_balance_display, closing_balance, closing_balance_display, tally_guid, alter_id, external_key, raw_json, last_synced_at, created_at, updated_at)
    VALUES (@companyId, @companyName, @entity, @ledgerName, @normalizedName, @parentGroup, @fromDate, @toDate, @openingBalance, @openingBalanceDisplay, @closingBalance, @closingBalanceDisplay, @guid, @alterId, @externalKey, @rawJson, @now, @now, @now)
    ON CONFLICT(external_key) DO UPDATE SET parent_group = excluded.parent_group, opening_balance = excluded.opening_balance,
      opening_balance_display = excluded.opening_balance_display, closing_balance = excluded.closing_balance,
      closing_balance_display = excluded.closing_balance_display, raw_json = excluded.raw_json, updated_at = excluded.updated_at,
      last_synced_at = excluded.last_synced_at
  `).run({
    companyId,
    companyName,
    entity,
    ledgerName,
    normalizedName: normalizeName(ledgerName),
    parentGroup: value(record, "parent_group"),
    fromDate: value(record, "from_date"),
    toDate: value(record, "to_date"),
    openingBalance: value(record, "opening_balance"),
    openingBalanceDisplay: balanceDisplay(value(record, "opening_balance")),
    closingBalance: value(record, "closing_balance"),
    closingBalanceDisplay: balanceDisplay(value(record, "closing_balance")),
    guid: value(record, "guid"),
    alterId: value(record, "alter_id"),
    externalKey,
    rawJson: JSON.stringify(record.raw),
    now
  });
}

function saveReportLine(db: Database.Database, entity: EntityName, companyId: number, companyName: string, record: NormalizedRecord, now: string, context: { fromDate?: string; toDate?: string }): void {
  if (entity === "trial_balance") {
    const ledgerName = value(record, "ledger_name");
    if (!ledgerName) throw new Error("Missing trial balance ledger name.");
    db.prepare(`
      INSERT INTO trial_balance_lines (company_id, company_name, entity_type, ledger_name, parent_group, debit_amount, credit_amount, closing_balance, from_date, to_date, external_key, raw_json, last_synced_at, created_at, updated_at)
      VALUES (@companyId, @companyName, 'trial_balance', @ledgerName, @parent, @debit, @credit, @closing, @fromDate, @toDate, @externalKey, @rawJson, @now, @now, @now)
      ON CONFLICT(external_key) DO UPDATE SET ledger_name = excluded.ledger_name, parent_group = excluded.parent_group,
        debit_amount = excluded.debit_amount, credit_amount = excluded.credit_amount,
        closing_balance = excluded.closing_balance, from_date = excluded.from_date, to_date = excluded.to_date,
        raw_json = excluded.raw_json, updated_at = excluded.updated_at, last_synced_at = excluded.last_synced_at
    `).run({ companyId, companyName, ledgerName, parent: value(record, "parent_group"), debit: value(record, "debit_amount"), credit: value(record, "credit_amount"), closing: value(record, "closing_balance"), fromDate: context.fromDate || "", toDate: context.toDate || "", externalKey: `${companyName}:TRIALBALANCE:${context.fromDate || ""}-${context.toDate || ""}:${normalizeName(ledgerName)}`, rawJson: JSON.stringify(record.raw), now });
    return;
  }
  const itemName = value(record, "item_name");
  if (!itemName) throw new Error("Missing stock summary item name.");
  db.prepare(`
    INSERT INTO stock_summary_lines (company_id, company_name, entity_type, item_name, parent_group, opening_qty, opening_value, inward_qty, inward_value, outward_qty, outward_value, closing_qty, closing_value, rate, snapshot_date, external_key, raw_json, last_synced_at, created_at, updated_at)
    VALUES (@companyId, @companyName, 'stock_summary', @itemName, @parent, @openingQty, @openingValue, @inwardQty, @inwardValue, @outwardQty, @outwardValue, @closingQty, @closingValue, @rate, @snapshotDate, @externalKey, @rawJson, @now, @now, @now)
    ON CONFLICT(external_key) DO UPDATE SET item_name = excluded.item_name, parent_group = excluded.parent_group,
      opening_qty = excluded.opening_qty, opening_value = excluded.opening_value,
      inward_qty = excluded.inward_qty, inward_value = excluded.inward_value,
      outward_qty = excluded.outward_qty, outward_value = excluded.outward_value,
      closing_qty = excluded.closing_qty, closing_value = excluded.closing_value,
      rate = excluded.rate, snapshot_date = excluded.snapshot_date,
      raw_json = excluded.raw_json, updated_at = excluded.updated_at, last_synced_at = excluded.last_synced_at
  `).run({ companyId, companyName, itemName, parent: value(record, "parent_group"), openingQty: value(record, "opening_qty"), openingValue: value(record, "opening_value"), inwardQty: value(record, "inward_qty"), inwardValue: value(record, "inward_value"), outwardQty: value(record, "outward_qty"), outwardValue: value(record, "outward_value"), closingQty: value(record, "closing_qty"), closingValue: value(record, "closing_value"), rate: value(record, "rate"), snapshotDate: context.toDate || now.slice(0, 10), externalKey: `${companyName}:STOCKSUMMARY:${context.toDate || now.slice(0, 10)}:${normalizeName(itemName)}`, rawJson: JSON.stringify(record.raw), now });
}
