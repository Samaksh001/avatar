const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const built = ["dist"].map((dir) => path.join(__dirname, "..", dir, "main/db/voucherReadIndex.js")).find((file) => fs.existsSync(file));
const R = require(built);

function liveLikeDb() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE vouchers (id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER NOT NULL, company_name TEXT NOT NULL,
      voucher_number TEXT NOT NULL, voucher_type TEXT NOT NULL, voucher_date TEXT NOT NULL, party_ledger_name TEXT,
      normalized_party_ledger_name TEXT, amount TEXT, is_optional TEXT, is_cancelled TEXT, is_deleted INTEGER NOT NULL DEFAULT 0,
      narration TEXT, reference_number TEXT, tally_guid TEXT, tally_master_id TEXT, external_key TEXT NOT NULL UNIQUE,
      raw_json TEXT, last_synced_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, alter_id TEXT);
    CREATE INDEX idx_vouchers_company_name ON vouchers(company_name);
    CREATE INDEX idx_vouchers_voucher_date ON vouchers(voucher_date);
    CREATE INDEX idx_vouchers_party_ledger_name ON vouchers(party_ledger_name);
    CREATE UNIQUE INDEX idx_vouchers_external_key ON vouchers(external_key);
    CREATE INDEX idx_vouchers_company_guid ON vouchers(company_name, tally_guid);
    CREATE INDEX idx_vouchers_company_master_id ON vouchers(company_name, tally_master_id);
  `);
  return db;
}
const plan = (db, sql, n) => db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...["C", "20261002", "20261130"].slice(0, n)).map((r) => r.detail).join(" | ");

// The queries a sync runs over the vouchers once Tally has answered
// (stagedSync.ts reconciliation and counts, mirrorReconciliation.ts identity
// checks, syncValidation.ts), as written there.
const READS = {
  periodRows: ["SELECT external_key, voucher_number, voucher_type, voucher_date, CAST(COALESCE(alter_id, '0') AS INTEGER) AS alter_id FROM vouchers WHERE company_name = ? AND voucher_date BETWEEN ? AND ? AND COALESCE(is_deleted, 0) = 0", 3],
  periodCount: ["SELECT COUNT(*) AS count FROM vouchers WHERE company_name = ? AND voucher_date BETWEEN ? AND ? AND COALESCE(is_deleted, 0) = 0", 3],
  allCount: ["SELECT COUNT(*) AS count FROM vouchers WHERE company_name = ? AND COALESCE(is_deleted, 0) = 0", 1],
  identity: ["SELECT rowid AS rid, tally_guid AS guid, tally_master_id AS master_id, LOWER(TRIM(voucher_type)) AS vt, voucher_number AS vn, voucher_date AS vd, CAST(alter_id AS TEXT) AS va FROM vouchers WHERE company_name = ? AND COALESCE(is_deleted, 0) = 0", 1],
  forceRows: ["SELECT external_key, voucher_number, voucher_type, voucher_date FROM vouchers WHERE company_name = ? AND voucher_date BETWEEN ? AND ?", 3],
  dates: ["SELECT DISTINCT voucher_date value FROM vouchers WHERE company_name = ? AND voucher_date BETWEEN ? AND ?", 3],
  minMax: ["SELECT COUNT(*) count, MIN(voucher_date) min_date, MAX(voucher_date) max_date FROM vouchers WHERE company_name = ?", 1],
};

test("without the index, the period query reads every voucher row", () => {
  const db = liveLikeDb();
  assert.match(plan(db, ...READS.periodRows), /USING INDEX idx_vouchers_company_master_id \(company_name=\?\)/);
});

test("with it, every one of those reads stays inside the index and never opens a row", () => {
  const db = liveLikeDb();
  const r = R.ensureVoucherReadIndex(db);
  assert.equal(r.built, true);
  for (const [name, [sql, n]] of Object.entries(READS)) {
    assert.match(plan(db, sql, n), new RegExp(`COVERING INDEX ${R.VOUCHER_READ_INDEX}`), name);
  }
  assert.match(plan(db, ...READS.periodRows), /voucher_date>\? AND voucher_date<\?/, "and the period ones read only that period");
});

test("built once: a second run finds it and does nothing", () => {
  const db = liveLikeDb();
  let told = 0;
  R.ensureVoucherReadIndex(db, () => told++);
  assert.deepEqual(R.ensureVoucherReadIndex(db, () => told++), { built: false, ms: 0 });
  assert.equal(told, 1, "the run says it is building only when it really is");
});

test("built from the sync's thread at the start of a run, not in the migrations (the window runs those)", () => {
  const staged = fs.readFileSync(path.join(__dirname, "..", "src/main/staged/stagedSync.ts"), "utf8");
  assert.ok(staged.includes('ensureVoucherReadIndex(getDb(), () => reportProgress("Preparing sync", LONG_STEP_ENTITY'));
  const migrations = fs.readFileSync(path.join(__dirname, "..", "src/main/db/migrations.ts"), "utf8");
  assert.ok(!migrations.includes(R.VOUCHER_READ_INDEX));
  assert.doesNotMatch(R.VOUCHER_READ_INDEX_SQL, /CREATE TABLE/, "an index, not a table");
});
