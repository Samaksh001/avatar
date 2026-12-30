import type Database from "better-sqlite3";
import type { Ledger } from "../../tally/tallyTypes";
import { masterExternalKey, normalizeName, nowIso, type UpsertStats } from "./repoUtils";

export function upsertLedgers(db: Database.Database, companyId: number, companyName: string, ledgers: Ledger[]): UpsertStats {
  const existing = db.prepare("SELECT id FROM ledgers WHERE external_key = ?");
  const stmt = db.prepare(`
    INSERT INTO ledgers (
      company_id, company_name, ledger_name, normalized_name, parent_group, mailing_name, address, state, country,
      gstin, mobile, phone, email, opening_balance, closing_balance, credit_limit, credit_period,
      tally_guid, tally_master_id, external_key, raw_json, needs_review, last_synced_at, created_at, updated_at
    ) VALUES (
      @companyId, @companyName, @ledgerName, @normalizedName, @parentGroup, @mailingName, @address, @state, @country,
      @gstin, @mobile, @phone, @email, @openingBalance, @closingBalance, @creditLimit, @creditPeriod,
      @tallyGuid, @tallyMasterId, @externalKey, @rawJson, @needsReview, @now, @now, @now
    )
    ON CONFLICT(external_key) DO UPDATE SET
      ledger_name = excluded.ledger_name,
      normalized_name = excluded.normalized_name,
      parent_group = excluded.parent_group,
      mailing_name = excluded.mailing_name,
      address = excluded.address,
      state = excluded.state,
      country = excluded.country,
      gstin = excluded.gstin,
      mobile = excluded.mobile,
      phone = excluded.phone,
      email = excluded.email,
      opening_balance = excluded.opening_balance,
      closing_balance = excluded.closing_balance,
      credit_limit = excluded.credit_limit,
      credit_period = excluded.credit_period,
      raw_json = excluded.raw_json,
      needs_review = excluded.needs_review,
      last_synced_at = excluded.last_synced_at,
      updated_at = excluded.updated_at
  `);

  const stats: UpsertStats = { inserted: 0, updated: 0, failed: 0 };
  const tx = db.transaction((rows: Ledger[]) => {
    for (const ledger of rows) {
      if (!ledger.name) {
        stats.failed += 1;
        continue;
      }
      const externalKey = masterExternalKey(companyName, ledger.name, ledger.guid, ledger.masterId);
      const wasExisting = Boolean(existing.get(externalKey));
      stmt.run({
        companyId,
        companyName,
        ledgerName: ledger.name,
        normalizedName: normalizeName(ledger.name),
        parentGroup: ledger.parent || "",
        mailingName: ledger.mailingName || "",
        address: ledger.address || "",
        state: ledger.state || "",
        country: ledger.country || "",
        gstin: ledger.gstin || "",
        mobile: ledger.mobile || "",
        phone: ledger.phone || "",
        email: ledger.email || "",
        openingBalance: ledger.openingBalance || "",
        closingBalance: ledger.closingBalance || "",
        creditLimit: ledger.creditLimit || "",
        creditPeriod: ledger.creditPeriod || "",
        tallyGuid: ledger.guid || "",
        tallyMasterId: ledger.masterId || "",
        externalKey,
        rawJson: JSON.stringify(ledger),
        needsReview: ledger.parent ? 0 : 1,
        now: nowIso()
      });
      if (wasExisting) stats.updated += 1;
      else stats.inserted += 1;
    }
  });
  tx(ledgers);
  return stats;
}

export function replaceLedgers(db: Database.Database, companyId: number, companyName: string, ledgers: Ledger[]): UpsertStats {
  return db.transaction((rows: Ledger[]) => {
    db.prepare("DELETE FROM ledgers WHERE company_id = ?").run(companyId);
    return upsertLedgers(db, companyId, companyName, rows);
  })(ledgers) as UpsertStats;
}
