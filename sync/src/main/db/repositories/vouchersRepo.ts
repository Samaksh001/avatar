import type Database from "better-sqlite3";
import type { Voucher } from "../../tally/tallyTypes";
import { normalizeName, nowIso, voucherExternalKey, type UpsertStats } from "./repoUtils";

export function upsertVouchers(db: Database.Database, companyId: number, companyName: string, vouchers: Voucher[]): UpsertStats {
  const existing = db.prepare("SELECT id, raw_json FROM vouchers WHERE external_key = ?");
  const touchStmt = db.prepare("UPDATE vouchers SET last_synced_at = ?, updated_at = ? WHERE external_key = ?");
  const stmt = db.prepare(`
    INSERT INTO vouchers (
      company_id, company_name, voucher_number, voucher_type, voucher_date, party_ledger_name,
      normalized_party_ledger_name, amount, narration, reference_number, tally_guid, tally_master_id,
      external_key, raw_json, last_synced_at, created_at, updated_at
    ) VALUES (
      @companyId, @companyName, @voucherNumber, @voucherType, @voucherDate, @partyLedgerName,
      @normalizedPartyLedgerName, @amount, @narration, @referenceNumber, @tallyGuid, @tallyMasterId,
      @externalKey, @rawJson, @now, @now, @now
    )
    ON CONFLICT(external_key) DO UPDATE SET
      party_ledger_name = excluded.party_ledger_name,
      normalized_party_ledger_name = excluded.normalized_party_ledger_name,
      amount = excluded.amount,
      narration = excluded.narration,
      reference_number = excluded.reference_number,
      raw_json = excluded.raw_json,
      last_synced_at = excluded.last_synced_at,
      updated_at = excluded.updated_at
  `);
  const stats: UpsertStats = { inserted: 0, updated: 0, unchanged: 0, failed: 0, changedKeys: [], insertedKeys: [], unchangedKeys: [] };
  db.transaction((rows: Voucher[]) => {
    for (const voucher of rows) {
      if (!voucher.voucherNumber || !voucher.voucherType || !voucher.date) {
        stats.failed += 1;
        continue;
      }
      const externalKey = voucherExternalKey(companyName, voucher.voucherType, voucher.voucherNumber, voucher.date);
      const existingRow = existing.get(externalKey) as { id: number; raw_json: string } | undefined;
      const newRawJson = JSON.stringify(voucher);
      const oldRawJson = existingRow?.raw_json || "";
      const wasExisting = Boolean(existingRow);
      if (wasExisting && oldRawJson === newRawJson) {
        const now = nowIso();
        touchStmt.run(now, now, externalKey);
        stats.unchanged = (stats.unchanged || 0) + 1;
        if ((stats.unchangedKeys || []).length < 50) stats.unchangedKeys?.push(externalKey);
        continue;
      }
      stmt.run({
        companyId,
        companyName,
        voucherNumber: voucher.voucherNumber,
        voucherType: voucher.voucherType,
        voucherDate: voucher.date,
        partyLedgerName: voucher.partyName || "",
        normalizedPartyLedgerName: normalizeName(voucher.partyName),
        amount: voucher.amount || "",
        narration: voucher.narration || "",
        referenceNumber: voucher.referenceNumber || "",
        tallyGuid: voucher.guid || "",
        tallyMasterId: voucher.masterId || "",
        externalKey,
        rawJson: newRawJson,
        now: nowIso()
      });
      if (wasExisting) {
        stats.updated += 1;
        if ((stats.changedKeys || []).length < 50) stats.changedKeys?.push(externalKey);
      } else {
        stats.inserted += 1;
        if ((stats.insertedKeys || []).length < 50) stats.insertedKeys?.push(externalKey);
      }
    }
  })(vouchers);
  return stats;
}

export function replaceVouchers(db: Database.Database, companyId: number, companyName: string, vouchers: Voucher[]): UpsertStats {
  return db.transaction((rows: Voucher[]) => {
    db.prepare("DELETE FROM voucher_items WHERE company_id = ?").run(companyId);
    db.prepare("DELETE FROM vouchers WHERE company_id = ?").run(companyId);
    return upsertVouchers(db, companyId, companyName, rows);
  })(vouchers) as UpsertStats;
}
