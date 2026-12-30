import type Database from "better-sqlite3";
import type { NormalizedRecord } from "../entities/entityExtractors";
import { normalizeName, nowIso } from "../db/repositories/repoUtils";

type GroupRow = {
  id: number;
  group_name: string;
  normalized_name: string;
  parent_group: string | null;
  primary_group: string | null;
};

export type ReconciliationResult = {
  valid: boolean;
  warnings: string[];
  blockingWarnings: string[];
  advisories: string[];
  groupCount: number;
  ledgerCount: number;
  reportBalanceCount: number;
  trialBalanceCount: number;
  groupBalanceCount: number;
  unreconciledRootCount: number;
  ledgerIndexCount: number;
  stockItemIndexCount: number;
  stockItemCount: number;
  voucherIndexCount: number;
  voucherCount: number;
  orphanChildCount: number;
  duplicateIdentityCount: number;
  ledgerAliasCount: number;
  ledgerSelectableNameCount: number;
  stockItemAliasCount: number;
  stockItemSelectableNameCount: number;
  ledgerIdentityMismatchCount: number;
  stockItemIdentityMismatchCount: number;
  voucherIdentityMismatchCount: number;
  periodBalanceIdentityMismatchCount: number;
};

function amount(value: unknown): number {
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

function money(value: number): string {
  return (Math.round((value + Number.EPSILON) * 100) / 100).toFixed(2);
}

function tallyDateDayBefore(value: string): string {
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(4, 6));
  const day = Number(value.slice(6, 8));
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() - 1);
  return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`;
}

export function periodOpeningSnapshotDate(fromDate: string): string {
  return tallyDateDayBefore(fromDate);
}

export function refreshLedgerGroupHierarchy(db: Database.Database, companyName: string): string[] {
  const groups = db.prepare(`
    SELECT id, group_name, normalized_name, parent_group, primary_group
    FROM ledger_groups WHERE company_name = ? ORDER BY id
  `).all(companyName) as GroupRow[];
  const byName = new Map(groups.map((group) => [normalizeName(group.group_name), group]));
  const warnings: string[] = [];
  const update = db.prepare(`
    UPDATE ledger_groups SET primary_group = ?, hierarchy_depth = ?, hierarchy_path = ?, updated_at = ? WHERE id = ?
  `);

  db.transaction(() => {
    for (const group of groups) {
      const path = [group.group_name];
      const seen = new Set([group.normalized_name]);
      let current = group;
      let root = group.group_name;
      let depth = 0;
      while (current.parent_group && normalizeName(current.parent_group) !== "primary") {
        const parent = byName.get(normalizeName(current.parent_group));
        if (!parent) {
          warnings.push(`Group '${current.group_name}' references missing parent '${current.parent_group}'.`);
          break;
        }
        if (seen.has(parent.normalized_name)) {
          warnings.push(`Group hierarchy cycle detected at '${parent.group_name}'.`);
          break;
        }
        seen.add(parent.normalized_name);
        path.unshift(parent.group_name);
        root = parent.group_name;
        current = parent;
        depth += 1;
      }
      const storedPrimary = String(group.primary_group || "").trim();
      const primaryGroup = /^(yes|no|true|false|not applicable)$/i.test(storedPrimary) ? root : storedPrimary || root;
      update.run(primaryGroup, depth, path.join(" > "), nowIso(), group.id);
    }
  })();
  return [...new Set(warnings)];
}

export function applyPeriodOpeningSnapshot(
  db: Database.Database,
  companyName: string,
  fromDate: string,
  toDate: string,
  snapshot: NormalizedRecord[]
): number {
  const update = db.prepare(`
    UPDATE ledger_report_balances
    SET opening_balance = @openingBalance,
        opening_balance_display = @openingDisplay,
        updated_at = @now
    WHERE company_name = @companyName AND from_date = @fromDate AND to_date = @toDate
      AND ((@guid <> '' AND tally_guid = @guid) OR normalized_name = @normalizedName)
  `);
  const display = (numeric: number) => numeric === 0 ? "0.00" : `${Math.abs(numeric).toFixed(2)} ${numeric < 0 ? "Dr" : "Cr"}`;
  const now = nowIso();
  let appliedCount = 0;
  db.transaction(() => {
    for (const record of snapshot) {
      const name = String(record.name || "").trim();
      if (!name) continue;
      const opening = amount(record.closing_balance);
      appliedCount += update.run({
        companyName,
        fromDate,
        toDate,
        guid: String(record.guid || "").trim(),
        normalizedName: normalizeName(name),
        openingBalance: money(opening),
        openingDisplay: display(opening),
        now
      }).changes;
    }
    for (const table of ["receivables", "payables"]) {
      db.prepare(`
        UPDATE ${table}
        SET opening_balance = COALESCE((
              SELECT r.opening_balance FROM ledger_report_balances r
              WHERE r.company_name = ${table}.company_name AND r.from_date = ${table}.from_date
                AND r.to_date = ${table}.to_date AND r.normalized_name = ${table}.normalized_name
            ), opening_balance),
            opening_balance_display = COALESCE((
              SELECT r.opening_balance_display FROM ledger_report_balances r
              WHERE r.company_name = ${table}.company_name AND r.from_date = ${table}.from_date
                AND r.to_date = ${table}.to_date AND r.normalized_name = ${table}.normalized_name
            ), opening_balance_display),
            updated_at = ?
        WHERE company_name = ? AND from_date = ? AND to_date = ?
      `).run(now, companyName, fromDate, toDate);
    }
  })();
  return appliedCount;
}

export function applyAuthoritativeLedgerPeriodBalances(
  db: Database.Database,
  companyName: string,
  fromDate: string,
  toDate: string
): number {
  const result = db.prepare(`
    UPDATE ledgers
    SET opening_balance = COALESCE((
          SELECT r.opening_balance FROM ledger_report_balances r
          WHERE r.company_name = ledgers.company_name AND (
              (COALESCE(ledgers.tally_guid, '') <> '' AND r.tally_guid = ledgers.tally_guid) OR
              r.normalized_name = ledgers.normalized_name
            )
            AND r.from_date = @fromDate AND r.to_date = @toDate
        ), opening_balance),
        opening_balance_display = COALESCE((
          SELECT r.opening_balance_display FROM ledger_report_balances r
          WHERE r.company_name = ledgers.company_name AND (
              (COALESCE(ledgers.tally_guid, '') <> '' AND r.tally_guid = ledgers.tally_guid) OR
              r.normalized_name = ledgers.normalized_name
            )
            AND r.from_date = @fromDate AND r.to_date = @toDate
        ), opening_balance_display),
        closing_balance = COALESCE((
          SELECT r.closing_balance FROM ledger_report_balances r
          WHERE r.company_name = ledgers.company_name AND (
              (COALESCE(ledgers.tally_guid, '') <> '' AND r.tally_guid = ledgers.tally_guid) OR
              r.normalized_name = ledgers.normalized_name
            )
            AND r.from_date = @fromDate AND r.to_date = @toDate
        ), closing_balance),
        closing_balance_display = COALESCE((
          SELECT r.closing_balance_display FROM ledger_report_balances r
          WHERE r.company_name = ledgers.company_name AND (
              (COALESCE(ledgers.tally_guid, '') <> '' AND r.tally_guid = ledgers.tally_guid) OR
              r.normalized_name = ledgers.normalized_name
            )
            AND r.from_date = @fromDate AND r.to_date = @toDate
        ), closing_balance_display),
        balance_from_date = @fromDate,
        balance_to_date = @toDate,
        updated_at = @now
    WHERE company_name = @companyName AND EXISTS (
      SELECT 1 FROM ledger_report_balances r
      WHERE r.company_name = ledgers.company_name AND (
          (COALESCE(ledgers.tally_guid, '') <> '' AND r.tally_guid = ledgers.tally_guid) OR
          r.normalized_name = ledgers.normalized_name
        )
        AND r.from_date = @fromDate AND r.to_date = @toDate
    )
  `).run({ companyName, fromDate, toDate, now: nowIso() });
  return result.changes;
}

export function rebuildPartyBalancesFromHierarchy(
  db: Database.Database,
  companyName: string,
  fromDate: string,
  toDate: string
): { receivables: number; payables: number; warnings: string[] } {
  const company = db.prepare("SELECT id FROM companies WHERE company_name = ? ORDER BY id LIMIT 1").get(companyName) as { id: number } | undefined;
  if (!company) return { receivables: 0, payables: 0, warnings: [`Company '${companyName}' is missing from SQLite.`] };
  const groups = db.prepare(`
    SELECT group_name, normalized_name, parent_group, primary_group, reserved_name
    FROM ledger_groups WHERE company_name = ?
  `).all(companyName) as Array<{ group_name: string; normalized_name: string; parent_group: string; primary_group: string; reserved_name: string }>;
  const reports = db.prepare(`
    SELECT ledger_name, normalized_name, parent_group, opening_balance, opening_balance_display,
      closing_balance, closing_balance_display, tally_guid, alter_id, raw_json
    FROM ledger_report_balances WHERE company_name = ? AND from_date = ? AND to_date = ?
  `).all(companyName, fromDate, toDate) as Array<Record<string, string>>;
  const byName = new Map(groups.map((group) => [group.normalized_name, group]));
  const classify = (parentName: string): "receivables" | "payables" | "" => {
    let current = byName.get(normalizeName(parentName));
    const seen = new Set<string>();
    while (current && !seen.has(current.normalized_name)) {
      seen.add(current.normalized_name);
      const labels = [current.group_name, current.primary_group, current.reserved_name].map(normalizeName);
      if (labels.some((label) => label.includes("sundry debtor"))) return "receivables";
      if (labels.some((label) => label.includes("sundry creditor"))) return "payables";
      current = byName.get(normalizeName(current.parent_group || ""));
    }
    return "";
  };
  const insert = (table: "receivables" | "payables") => db.prepare(`
    INSERT INTO ${table} (company_id, company_name, entity_type, ledger_name, normalized_name, parent_group,
      from_date, to_date, opening_balance, opening_balance_display, closing_balance, closing_balance_display,
      tally_guid, alter_id, external_key, raw_json, last_synced_at, created_at, updated_at)
    VALUES (@companyId, @companyName, @entityType, @ledgerName, @normalizedName, @parentGroup,
      @fromDate, @toDate, @openingBalance, @openingDisplay, @closingBalance, @closingDisplay,
      @guid, @alterId, @externalKey, @rawJson, @now, @now, @now)
  `);
  const inserts = { receivables: insert("receivables"), payables: insert("payables") };
  const counts = { receivables: 0, payables: 0 };
  const unresolved: string[] = [];
  db.transaction(() => {
    db.prepare("DELETE FROM receivables WHERE company_name = ? AND from_date = ? AND to_date = ?").run(companyName, fromDate, toDate);
    db.prepare("DELETE FROM payables WHERE company_name = ? AND from_date = ? AND to_date = ?").run(companyName, fromDate, toDate);
    for (const row of reports) {
      const entity = classify(row.parent_group || "");
      if (!entity) {
        if (!byName.has(normalizeName(row.parent_group || ""))) unresolved.push(row.parent_group || "(blank)");
        continue;
      }
      const now = nowIso();
      inserts[entity].run({
        companyId: company.id,
        companyName,
        entityType: entity,
        ledgerName: row.ledger_name,
        normalizedName: row.normalized_name,
        parentGroup: row.parent_group,
        fromDate,
        toDate,
        openingBalance: row.opening_balance,
        openingDisplay: row.opening_balance_display,
        closingBalance: row.closing_balance,
        closingDisplay: row.closing_balance_display,
        guid: row.tally_guid,
        alterId: row.alter_id,
        externalKey: `${companyName}:${entity.toUpperCase()}:${fromDate}:${toDate}:${row.normalized_name}`,
        rawJson: row.raw_json,
        now
      });
      counts[entity] += 1;
    }
  })();
  const warnings = [...new Set(unresolved)].map((parent) => `Ledger report row references missing group '${parent}'.`);
  return { ...counts, warnings };
}

export function rebuildLedgerGroupBalances(db: Database.Database, companyName: string, fromDate: string, toDate: string): string[] {
  const company = db.prepare("SELECT id FROM companies WHERE company_name = ? ORDER BY id LIMIT 1").get(companyName) as { id: number } | undefined;
  if (!company) return [`Company '${companyName}' is missing from SQLite.`];
  const groups = db.prepare(`
    SELECT id, group_name, normalized_name, parent_group, primary_group, hierarchy_depth
    FROM ledger_groups WHERE company_name = ?
  `).all(companyName) as Array<GroupRow & { hierarchy_depth: number }>;
  const ledgers = db.prepare(`
    SELECT parent_group, opening_balance, closing_balance
    FROM ledger_report_balances WHERE company_name = ? AND from_date = ? AND to_date = ?
  `).all(companyName, fromDate, toDate) as Array<{ parent_group: string; opening_balance: string; closing_balance: string }>;
  const trials = db.prepare(`
    SELECT ledger_name, closing_balance FROM trial_balance_lines
    WHERE company_name = ? AND from_date = ? AND to_date = ?
  `).all(companyName, fromDate, toDate) as Array<{ ledger_name: string; closing_balance: string }>;
  const byName = new Map(groups.map((group) => [group.normalized_name, group]));
  const children = new Map<string, string[]>();
  for (const group of groups) {
    const parent = normalizeName(group.parent_group || "");
    if (parent && parent !== "primary") children.set(parent, [...(children.get(parent) || []), group.normalized_name]);
  }
  const direct = new Map<string, { count: number; opening: number; closing: number }>();
  const warnings: string[] = [];
  for (const ledger of ledgers) {
    const parent = normalizeName(ledger.parent_group || "");
    if (!byName.has(parent)) {
      warnings.push(`Ledger report row references missing group '${ledger.parent_group}'.`);
      continue;
    }
    const totals = direct.get(parent) || { count: 0, opening: 0, closing: 0 };
    totals.count += 1;
    totals.opening += amount(ledger.opening_balance);
    totals.closing += amount(ledger.closing_balance);
    direct.set(parent, totals);
  }
  const memo = new Map<string, { count: number; opening: number; closing: number }>();
  const visiting = new Set<string>();
  const rollup = (key: string): { count: number; opening: number; closing: number } => {
    const cached = memo.get(key);
    if (cached) return cached;
    if (visiting.has(key)) return { count: 0, opening: 0, closing: 0 };
    visiting.add(key);
    const own = direct.get(key) || { count: 0, opening: 0, closing: 0 };
    const total = { ...own };
    for (const child of children.get(key) || []) {
      const childTotal = rollup(child);
      total.count += childTotal.count;
      total.opening += childTotal.opening;
      total.closing += childTotal.closing;
    }
    visiting.delete(key);
    memo.set(key, total);
    return total;
  };
  const trialByName = new Map(trials.map((row) => [normalizeName(row.ledger_name), amount(row.closing_balance)]));
  const now = nowIso();
  const insert = db.prepare(`
    INSERT INTO ledger_group_balances (
      company_id, company_name, group_name, normalized_name, parent_group, primary_group, hierarchy_depth,
      from_date, to_date, direct_ledger_count, descendant_ledger_count, direct_opening_balance, opening_balance,
      direct_closing_balance, closing_balance, tally_trial_balance, reconciliation_variance, is_reconciled,
      external_key, last_synced_at, created_at, updated_at
    ) VALUES (
      @companyId, @companyName, @groupName, @normalizedName, @parentGroup, @primaryGroup, @hierarchyDepth,
      @fromDate, @toDate, @directLedgerCount, @descendantLedgerCount, @directOpeningBalance, @openingBalance,
      @directClosingBalance, @closingBalance, @tallyTrialBalance, @variance, @isReconciled,
      @externalKey, @now, @now, @now
    )
  `);
  db.transaction(() => {
    db.prepare("DELETE FROM ledger_group_balances WHERE company_name = ? AND from_date = ? AND to_date = ?").run(companyName, fromDate, toDate);
    for (const group of groups) {
      const own = direct.get(group.normalized_name) || { count: 0, opening: 0, closing: 0 };
      const total = rollup(group.normalized_name);
      const isRoot = normalizeName(group.parent_group || "") === "primary";
      const tallyValue = isRoot ? trialByName.get(group.normalized_name) : undefined;
      const variance = tallyValue === undefined ? null : total.closing - tallyValue;
      // Root rows in Tally's Trial Balance can include valuation adjustments
      // (notably closing stock) that do not exist as ledger-master children.
      // Preserve the independently computed difference in
      // reconciliation_variance, but expose Tally's own report value as the
      // authoritative root closing balance shown by the mirror.
      const authoritativeClosing = tallyValue === undefined ? total.closing : tallyValue;
      insert.run({
        companyId: company.id,
        companyName,
        groupName: group.group_name,
        normalizedName: group.normalized_name,
        parentGroup: group.parent_group || "",
        primaryGroup: group.primary_group || "",
        hierarchyDepth: group.hierarchy_depth || 0,
        fromDate,
        toDate,
        directLedgerCount: own.count,
        descendantLedgerCount: total.count,
        directOpeningBalance: money(own.opening),
        openingBalance: money(total.opening),
        directClosingBalance: money(own.closing),
        closingBalance: money(authoritativeClosing),
        tallyTrialBalance: tallyValue === undefined ? "" : money(tallyValue),
        variance: variance === null ? "" : money(variance),
        isReconciled: variance === null ? 0 : Math.abs(variance) <= 0.01 ? 1 : 0,
        externalKey: `${companyName}:LEDGERGROUPBALANCE:${fromDate}:${toDate}:${group.normalized_name}`,
        now
      });
    }
  })();
  return [...new Set(warnings)];
}

// A master stays live when its GUID, MASTERID or trimmed name agrees with an
// active row in Tally's index, and is marked deleted otherwise.
//
// Written as a set. The correlated EXISTS it replaces OR-ed the three
// identities together, which no index can serve, so every master was compared
// with every index row -- about forty seconds for 6,575 stock items, on every
// sync. The predicate is unchanged; tests/mirror-validation.test.cjs holds the
// previous statement and requires the same result from both.
export function markMastersMissingFromIndex(
  db: Database.Database,
  companyName: string,
  indexTable: "tally_ledger_index" | "tally_stock_item_index",
  mirrorTable: "ledgers" | "stock_items",
  nameColumn: "ledger_name" | "item_name",
  now: string
): void {
  db.prepare(`
    WITH i AS MATERIALIZED (
      SELECT guid, master_id, LOWER(TRIM(name)) AS nm
      FROM ${indexTable} WHERE company_name = @companyName AND is_deleted = 0
    ), m AS MATERIALIZED (
      SELECT rowid AS rid, tally_guid AS guid, tally_master_id AS master_id, LOWER(TRIM(${nameColumn})) AS nm
      FROM ${mirrorTable} WHERE company_name = @companyName
    ), present AS (
      SELECT m.rid FROM m JOIN i ON COALESCE(m.guid, '') <> '' AND i.guid = m.guid
      UNION SELECT m.rid FROM m JOIN i ON COALESCE(m.master_id, '') <> '' AND i.master_id = m.master_id
      UNION SELECT m.rid FROM m JOIN i ON i.nm = m.nm
    )
    UPDATE ${mirrorTable}
    SET is_deleted = CASE WHEN rowid IN (SELECT rid FROM present) THEN 0 ELSE 1 END,
        updated_at = @now
    WHERE company_name = @companyName
  `).run({ companyName, now });
}

export function retireSupersededMasters(
  db: Database.Database,
  companyName: string,
  indexTable: "tally_ledger_index" | "tally_stock_item_index",
  mirrorTable: "ledgers" | "stock_items",
  nameColumn: "ledger_name" | "item_name",
  now: string
): number {
  return db.prepare(`
    WITH i AS MATERIALIZED (
      SELECT guid, master_id, LOWER(TRIM(name)) AS nm
      FROM ${indexTable} WHERE company_name = @companyName AND is_deleted = 0
    ), m AS MATERIALIZED (
      SELECT rowid AS rid, tally_guid AS guid, tally_master_id AS master_id, LOWER(TRIM(${nameColumn})) AS nm
      FROM ${mirrorTable} WHERE company_name = @companyName AND COALESCE(is_deleted, 0) = 0
    ), stale AS (
      SELECT m.rid FROM m
      WHERE COALESCE(m.guid, '') <> ''
        AND NOT EXISTS (SELECT 1 FROM i WHERE i.guid = m.guid)
        AND NOT EXISTS (SELECT 1 FROM i WHERE COALESCE(m.master_id, '') <> '' AND i.master_id = m.master_id)
        AND EXISTS (
          SELECT 1 FROM i JOIN m AS other ON other.guid = i.guid
          WHERE i.nm = m.nm AND COALESCE(i.guid, '') <> '' AND other.rid <> m.rid
        )
    )
    UPDATE ${mirrorTable} SET is_deleted = 1, updated_at = @now
    WHERE company_name = @companyName AND rowid IN (SELECT rid FROM stale)
  `).run({ companyName, now }).changes;
}

// Called between checks so a Stop pressed during validation takes effect at
// the next one. Every check is a single read-only statement, so stopping
// between them leaves nothing half-done.
export type ValidationCheckpoint = (where: string) => void;

export function validateMirrorReconciliation(
  db: Database.Database,
  companyName: string,
  fromDate: string,
  toDate: string,
  checkpoint: ValidationCheckpoint = () => {}
): ReconciliationResult {
  const scalar = (sql: string, params: unknown[] = []) => Number((db.prepare(sql).get(...params) as { count: number }).count || 0);
  const groupCount = scalar("SELECT COUNT(*) AS count FROM ledger_groups WHERE company_name = ?", [companyName]);
  const ledgerCount = scalar("SELECT COUNT(*) AS count FROM ledgers WHERE company_name = ? AND COALESCE(is_deleted, 0) = 0", [companyName]);
  const ledgerIndexCount = scalar("SELECT COUNT(*) AS count FROM tally_ledger_index WHERE company_name = ? AND COALESCE(is_deleted, 0) = 0", [companyName]);
  const stockItemCount = scalar("SELECT COUNT(*) AS count FROM stock_items WHERE company_name = ? AND COALESCE(is_deleted, 0) = 0", [companyName]);
  const stockItemIndexCount = scalar("SELECT COUNT(*) AS count FROM tally_stock_item_index WHERE company_name = ? AND COALESCE(is_deleted, 0) = 0", [companyName]);
  const voucherCount = scalar("SELECT COUNT(*) AS count FROM vouchers WHERE company_name = ? AND COALESCE(is_deleted, 0) = 0", [companyName]);
  const voucherIndexCount = scalar("SELECT COUNT(*) AS count FROM tally_voucher_index WHERE company_name = ? AND COALESCE(is_deleted, 0) = 0", [companyName]);
  const reportBalanceCount = scalar("SELECT COUNT(*) AS count FROM ledger_report_balances WHERE company_name = ? AND from_date = ? AND to_date = ?", [companyName, fromDate, toDate]);
  const trialBalanceCount = scalar("SELECT COUNT(*) AS count FROM trial_balance_lines WHERE company_name = ? AND from_date = ? AND to_date = ?", [companyName, fromDate, toDate]);
  const groupBalanceCount = scalar("SELECT COUNT(*) AS count FROM ledger_group_balances WHERE company_name = ? AND from_date = ? AND to_date = ?", [companyName, fromDate, toDate]);
  const unreconciledRootCount = scalar(`
    SELECT COUNT(*) AS count FROM ledger_group_balances
    WHERE company_name = ? AND from_date = ? AND to_date = ? AND LOWER(TRIM(parent_group)) = 'primary'
      AND tally_trial_balance <> '' AND is_reconciled = 0
  `, [companyName, fromDate, toDate]);
  const missingParents = scalar(`
    SELECT COUNT(*) AS count FROM ledger_groups g LEFT JOIN ledger_groups p
      ON p.company_name = g.company_name AND p.normalized_name = LOWER(TRIM(
        REPLACE(REPLACE(REPLACE(g.parent_group, '  ', ' '), '  ', ' '), '  ', ' ')
      ))
    WHERE g.company_name = ? AND LOWER(TRIM(COALESCE(g.parent_group, ''))) NOT IN ('', 'primary') AND p.id IS NULL
  `, [companyName]);
  const placeholderTrials = scalar("SELECT COUNT(*) AS count FROM trial_balance_lines WHERE company_name = ? AND ledger_name LIKE 'Trial Balance Line %'", [companyName]);
  // The child-row checks below read the biggest tables; a checkpoint before
  // each lets a stop be honoured and tells the watchdog the run is alive.
  checkpoint("before child-row checks");
  const orphanItems = scalar(`SELECT COUNT(*) AS count FROM voucher_items i LEFT JOIN vouchers v ON v.external_key = i.voucher_external_key WHERE i.company_name = ? AND v.id IS NULL`, [companyName]);
  checkpoint("after voucher item check");
  const orphanLedgerEntries = scalar(`SELECT COUNT(*) AS count FROM voucher_ledger_entries i LEFT JOIN vouchers v ON v.external_key = i.voucher_external_key WHERE i.company_name = ? AND v.id IS NULL`, [companyName]);
  checkpoint("after ledger entry check");
  const orphanBills = scalar(`SELECT COUNT(*) AS count FROM bill_references i LEFT JOIN vouchers v ON v.external_key = i.voucher_external_key WHERE i.company_name = ? AND v.id IS NULL`, [companyName]);
  checkpoint("after bill reference check");
  const orphanBatches = scalar(`SELECT COUNT(*) AS count FROM stock_batches i LEFT JOIN vouchers v ON v.external_key = i.voucher_external_key WHERE i.company_name = ? AND v.id IS NULL`, [companyName]);
  const orphanChildCount = orphanItems + orphanLedgerEntries + orphanBills + orphanBatches;
  checkpoint("after child-row checks");
  const duplicateIdentityCount =
    scalar(`SELECT COUNT(*) AS count FROM (SELECT tally_guid FROM ledgers WHERE company_name = ? AND COALESCE(tally_guid, '') <> '' GROUP BY tally_guid HAVING COUNT(*) > 1)`, [companyName]) +
    scalar(`SELECT COUNT(*) AS count FROM (SELECT tally_guid FROM stock_items WHERE company_name = ? AND COALESCE(tally_guid, '') <> '' GROUP BY tally_guid HAVING COUNT(*) > 1)`, [companyName]) +
    scalar(`SELECT COUNT(*) AS count FROM (SELECT tally_guid FROM vouchers WHERE company_name = ? AND COALESCE(tally_guid, '') <> '' GROUP BY tally_guid HAVING COUNT(*) > 1)`, [companyName]);
  checkpoint("before identity checks");
  // IDENTITY AGREEMENT BETWEEN TALLY'S INDEX AND THE SAVED MIRROR, BOTH WAYS.
  const identityGaps = (sql: string, params: unknown[], where: string) => {
    const count = scalar(sql, params);
    checkpoint(where);
    return count;
  };
  const namedIdentityGaps = (
    indexTable: "tally_ledger_index" | "tally_stock_item_index",
    mirrorTable: "ledgers" | "stock_items",
    nameColumn: "ledger_name" | "item_name"
  ) =>
    identityGaps(`
      WITH i AS MATERIALIZED (
        SELECT rowid AS rid, guid, master_id, LOWER(TRIM(name)) AS nm
        FROM ${indexTable} WHERE company_name = ? AND COALESCE(is_deleted, 0) = 0
      ), m AS MATERIALIZED (
        SELECT tally_guid AS guid, tally_master_id AS master_id, LOWER(TRIM(${nameColumn})) AS nm
        FROM ${mirrorTable} WHERE company_name = ? AND COALESCE(is_deleted, 0) = 0
      ), matched AS (
        SELECT i.rid FROM i JOIN m ON COALESCE(i.guid, '') <> '' AND m.guid = i.guid
        UNION SELECT i.rid FROM i JOIN m ON COALESCE(i.master_id, '') <> '' AND m.master_id = i.master_id
        UNION SELECT i.rid FROM i JOIN m ON m.nm = i.nm
      )
      SELECT COUNT(*) AS count FROM i WHERE rid NOT IN (SELECT rid FROM matched)
    `, [companyName, companyName], `after ${indexTable} to ${mirrorTable}`) +
    identityGaps(`
      WITH m AS MATERIALIZED (
        SELECT rowid AS rid, tally_guid AS guid, tally_master_id AS master_id, LOWER(TRIM(${nameColumn})) AS nm
        FROM ${mirrorTable} WHERE company_name = ? AND COALESCE(is_deleted, 0) = 0
      ), i AS MATERIALIZED (
        SELECT guid, master_id, LOWER(TRIM(name)) AS nm
        FROM ${indexTable} WHERE company_name = ? AND COALESCE(is_deleted, 0) = 0
      ), matched AS (
        SELECT m.rid FROM m JOIN i ON COALESCE(m.guid, '') <> '' AND i.guid = m.guid
        UNION SELECT m.rid FROM m JOIN i ON COALESCE(m.master_id, '') <> '' AND i.master_id = m.master_id
        UNION SELECT m.rid FROM m JOIN i ON i.nm = m.nm
      )
      SELECT COUNT(*) AS count FROM m WHERE rid NOT IN (SELECT rid FROM matched)
    `, [companyName, companyName], `after ${mirrorTable} to ${indexTable}`);
  const ledgerIdentityMismatchCount = namedIdentityGaps("tally_ledger_index", "ledgers", "ledger_name");
  const stockItemIdentityMismatchCount = namedIdentityGaps("tally_stock_item_index", "stock_items", "item_name");
  const voucherIdentityMismatchCount =
    identityGaps(`
      WITH i AS MATERIALIZED (
        SELECT rowid AS rid, guid, master_id, LOWER(TRIM(voucher_type)) AS vt, voucher_number AS vn, date AS vd, CAST(alter_id AS TEXT) AS va
        FROM tally_voucher_index WHERE company_name = ? AND COALESCE(is_deleted, 0) = 0
      ), m AS MATERIALIZED (
        SELECT tally_guid AS guid, tally_master_id AS master_id, LOWER(TRIM(voucher_type)) AS vt, voucher_number AS vn, voucher_date AS vd, CAST(alter_id AS TEXT) AS va
        FROM vouchers WHERE company_name = ? AND COALESCE(is_deleted, 0) = 0
      ), matched AS (
        SELECT i.rid FROM i JOIN m ON COALESCE(i.guid, '') <> '' AND m.guid = i.guid
        UNION SELECT i.rid FROM i JOIN m ON COALESCE(i.master_id, '') <> '' AND i.master_id NOT LIKE 'IDX:%' AND m.master_id = i.master_id
        UNION SELECT i.rid FROM i JOIN m ON m.vt = i.vt AND m.vn = i.vn AND m.vd = i.vd AND m.va = i.va
      )
      SELECT COUNT(*) AS count FROM i WHERE rid NOT IN (SELECT rid FROM matched)
    `, [companyName, companyName], "after the voucher index to mirror check") +
    identityGaps(`
      WITH m AS MATERIALIZED (
        SELECT rowid AS rid, tally_guid AS guid, tally_master_id AS master_id, LOWER(TRIM(voucher_type)) AS vt, voucher_number AS vn, voucher_date AS vd, CAST(alter_id AS TEXT) AS va
        FROM vouchers WHERE company_name = ? AND COALESCE(is_deleted, 0) = 0
      ), i AS MATERIALIZED (
        SELECT guid, master_id, LOWER(TRIM(voucher_type)) AS vt, voucher_number AS vn, date AS vd, CAST(alter_id AS TEXT) AS va
        FROM tally_voucher_index WHERE company_name = ? AND COALESCE(is_deleted, 0) = 0
      ), matched AS (
        SELECT m.rid FROM m JOIN i ON COALESCE(m.guid, '') <> '' AND i.guid = m.guid
        UNION SELECT m.rid FROM m JOIN i ON COALESCE(m.master_id, '') <> '' AND i.master_id = m.master_id
        UNION SELECT m.rid FROM m JOIN i ON i.vt = m.vt AND i.vn = m.vn AND i.vd = m.vd AND i.va = m.va
      )
      SELECT COUNT(*) AS count FROM m WHERE rid NOT IN (SELECT rid FROM matched)
    `, [companyName, companyName], "after the voucher mirror to index check");
  const periodBalanceIdentityMismatchCount =
    identityGaps(`
      WITH l AS MATERIALIZED (
        SELECT rowid AS rid, tally_guid AS guid, normalized_name AS nn
        FROM ledgers WHERE company_name = ? AND COALESCE(is_deleted, 0) = 0
      ), r AS MATERIALIZED (
        SELECT tally_guid AS guid, normalized_name AS nn
        FROM ledger_report_balances WHERE company_name = ? AND from_date = ? AND to_date = ?
      ), matched AS (
        SELECT l.rid FROM l JOIN r ON COALESCE(l.guid, '') <> '' AND r.guid = l.guid
        UNION SELECT l.rid FROM l JOIN r ON r.nn = l.nn
      )
      SELECT COUNT(*) AS count FROM l WHERE rid NOT IN (SELECT rid FROM matched)
    `, [companyName, companyName, fromDate, toDate], "after the ledger to period balance check") +
    identityGaps(`
      WITH r AS MATERIALIZED (
        SELECT rowid AS rid, tally_guid AS guid, normalized_name AS nn
        FROM ledger_report_balances WHERE company_name = ? AND from_date = ? AND to_date = ?
      ), l AS MATERIALIZED (
        SELECT tally_guid AS guid, normalized_name AS nn
        FROM ledgers WHERE company_name = ? AND COALESCE(is_deleted, 0) = 0
      ), matched AS (
        SELECT r.rid FROM r JOIN l ON COALESCE(r.guid, '') <> '' AND l.guid = r.guid
        UNION SELECT r.rid FROM r JOIN l ON l.nn = r.nn
      )
      SELECT COUNT(*) AS count FROM r WHERE rid NOT IN (SELECT rid FROM matched)
    `, [companyName, fromDate, toDate, companyName], "after the period balance to ledger check");
  const selectableStats = (table: "ledgers" | "stock_items", nameColumn: "ledger_name" | "item_name") => {
    const rows = db.prepare(`SELECT ${nameColumn} AS name, aliases FROM ${table} WHERE company_name = ? AND COALESCE(is_deleted, 0) = 0`).all(companyName) as Array<{ name?: string; aliases?: string }>;
    const names = new Set<string>();
    let aliases = 0;
    for (const row of rows) {
      const masterName = normalizeName(row.name || "");
      if (masterName) names.add(masterName);
      for (const alias of String(row.aliases || "").split("|").map(normalizeName).filter(Boolean)) {
        aliases += 1;
        names.add(alias);
      }
    }
    return { aliases, selectable: names.size };
  };
  const ledgerNames = selectableStats("ledgers", "ledger_name");
  const stockItemNames = selectableStats("stock_items", "item_name");
  const blockingWarnings: string[] = [];
  const advisories: string[] = [];
  if (!groupCount) blockingWarnings.push("No ledger groups were saved.");
  if (ledgerIndexCount !== ledgerCount) blockingWarnings.push(`Active ledger master coverage is ${ledgerCount}/${ledgerIndexCount}.`);
  if (stockItemIndexCount !== stockItemCount) blockingWarnings.push(`Active stock item master coverage is ${stockItemCount}/${stockItemIndexCount}.`);
  if (voucherIndexCount !== voucherCount) blockingWarnings.push(`Active voucher coverage is ${voucherCount}/${voucherIndexCount}.`);
  if (missingParents) blockingWarnings.push(`${missingParents} ledger groups have unresolved parents.`);
  if (reportBalanceCount !== ledgerCount) blockingWarnings.push(`Ledger period balance coverage is ${reportBalanceCount}/${ledgerCount}.`);
  if (!trialBalanceCount || placeholderTrials) blockingWarnings.push(`Trial Balance is invalid (${trialBalanceCount} rows, ${placeholderTrials} placeholders).`);
  if (groupBalanceCount !== groupCount) blockingWarnings.push(`Ledger group balance coverage is ${groupBalanceCount}/${groupCount}.`);
  if (unreconciledRootCount) advisories.push(`${unreconciledRootCount} root group rollups differ from Tally Trial Balance because Tally includes report-level valuation or accounting adjustments; the exact variances remain saved for audit.`);
  if (orphanChildCount) blockingWarnings.push(`${orphanChildCount} voucher child rows do not resolve to an exact parent voucher.`);
  if (duplicateIdentityCount) blockingWarnings.push(`${duplicateIdentityCount} duplicate Tally GUID identities exist in mirror tables.`);
  if (ledgerIdentityMismatchCount) blockingWarnings.push(`${ledgerIdentityMismatchCount} active ledger identities differ between the Tally index and saved mirror.`);
  if (stockItemIdentityMismatchCount) blockingWarnings.push(`${stockItemIdentityMismatchCount} active stock-item identities differ between the Tally index and saved mirror.`);
  if (voucherIdentityMismatchCount) blockingWarnings.push(`${voucherIdentityMismatchCount} active voucher identities differ between the Tally index and saved mirror.`);
  if (periodBalanceIdentityMismatchCount) blockingWarnings.push(`${periodBalanceIdentityMismatchCount} ledger identities differ between masters and the selected-period balance report.`);
  const warnings = [...blockingWarnings, ...advisories];
  return {
    valid: blockingWarnings.length === 0,
    warnings,
    blockingWarnings,
    advisories,
    groupCount,
    ledgerCount,
    reportBalanceCount,
    trialBalanceCount,
    groupBalanceCount,
    unreconciledRootCount,
    ledgerIndexCount,
    stockItemIndexCount,
    stockItemCount,
    voucherIndexCount,
    voucherCount,
    orphanChildCount,
    duplicateIdentityCount,
    ledgerAliasCount: ledgerNames.aliases,
    ledgerSelectableNameCount: ledgerNames.selectable,
    stockItemAliasCount: stockItemNames.aliases,
    stockItemSelectableNameCount: stockItemNames.selectable,
    ledgerIdentityMismatchCount,
    stockItemIdentityMismatchCount,
    voucherIdentityMismatchCount,
    periodBalanceIdentityMismatchCount
  };
}
