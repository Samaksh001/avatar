import type Database from "better-sqlite3";

// A narrow, covering index for the voucher reads every sync makes after its
// Tally work: "the vouchers of this period" (reconciliation), counts, and the
// identity checks of the mirror validation.
export const VOUCHER_READ_INDEX = "idx_vouchers_company_date_read";
export const VOUCHER_READ_INDEX_SQL = `CREATE INDEX IF NOT EXISTS ${VOUCHER_READ_INDEX} ON vouchers(company_name, voucher_date, is_deleted, alter_id, voucher_type, voucher_number, external_key, tally_guid, tally_master_id)`;

export function hasVoucherReadIndex(db: Database.Database): boolean {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = ?").get(VOUCHER_READ_INDEX));
}

export function ensureVoucherReadIndex(db: Database.Database, beforeBuild?: () => void): { built: boolean; ms: number } {
  if (hasVoucherReadIndex(db)) return { built: false, ms: 0 };
  beforeBuild?.();
  const started = Date.now();
  db.exec(VOUCHER_READ_INDEX_SQL);
  return { built: true, ms: Date.now() - started };
}
