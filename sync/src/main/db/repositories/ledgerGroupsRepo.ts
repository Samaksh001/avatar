import type Database from "better-sqlite3";
import type { LedgerGroup } from "../../tally/tallyTypes";
import { masterExternalKey, normalizeName, nowIso, type UpsertStats } from "./repoUtils";

export function replaceLedgerGroups(
  db: Database.Database,
  companyId: number,
  companyName: string,
  groups: LedgerGroup[]
): UpsertStats {
  const stmt = db.prepare(`
    INSERT INTO ledger_groups (
      company_id, company_name, group_name, normalized_name, parent_group, primary_group,
      tally_guid, tally_master_id, external_key, raw_json, last_synced_at, created_at, updated_at
    ) VALUES (
      @companyId, @companyName, @groupName, @normalizedName, @parentGroup, @primaryGroup,
      @tallyGuid, @tallyMasterId, @externalKey, @rawJson, @now, @now, @now
    )
    ON CONFLICT(external_key) DO UPDATE SET
      group_name = excluded.group_name,
      normalized_name = excluded.normalized_name,
      parent_group = excluded.parent_group,
      primary_group = excluded.primary_group,
      raw_json = excluded.raw_json,
      last_synced_at = excluded.last_synced_at,
      updated_at = excluded.updated_at
  `);

  const stats: UpsertStats = { inserted: 0, updated: 0, failed: 0 };
  db.transaction((rows: LedgerGroup[]) => {
    db.prepare("DELETE FROM ledger_groups WHERE company_id = ?").run(companyId);
    for (const group of rows) {
      if (!group.name) {
        stats.failed += 1;
        continue;
      }
      stmt.run({
        companyId,
        companyName,
        groupName: group.name,
        normalizedName: normalizeName(group.name),
        parentGroup: group.parent || "",
        primaryGroup: group.primaryGroup || "",
        tallyGuid: group.guid || "",
        tallyMasterId: group.masterId || "",
        externalKey: masterExternalKey(companyName, group.name, group.guid, group.masterId),
        rawJson: JSON.stringify(group),
        now: nowIso()
      });
      stats.inserted += 1;
    }
  })(groups);
  return stats;
}
