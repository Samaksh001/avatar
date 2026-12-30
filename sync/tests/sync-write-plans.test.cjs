// Every statement the voucher write path runs per voucher must be served by an
// index -- proved by asking SQLite for its query plan, not by reading SQL.
//
// Each SQL string below is checked against the source it was copied from, so
// the test cannot keep passing against statements the app no longer runs.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const Database = require("better-sqlite3");

const root = path.resolve(__dirname, "..");
function loadTs(relativePath) {
  const source = fs.readFileSync(path.join(root, relativePath), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true }
  }).outputText;
  const wrapper = new Module(relativePath, null);
  wrapper.filename = path.join(root, relativePath);
  wrapper.paths = Module._nodeModulePaths(path.dirname(wrapper.filename));
  wrapper._compile(js, wrapper.filename);
  return wrapper.exports;
}

const { runMigrations } = loadTs("src/main/db/migrations.ts");
const stagedSource = fs.readFileSync(path.join(root, "src/main/staged/stagedSync.ts"), "utf8");
const storeSource = fs.readFileSync(path.join(root, "src/main/entities/entityStore.ts"), "utf8");
const squash = (sql) => sql.replace(/\s+/g, " ").trim();

// Tables that grow with the company. A plan may SCAN small lookup tables; it
// may not scan these, and it may not "search" them by company alone, which in
// a one-company database is a scan with extra steps.
const GROWING = ["vouchers", "voucher_items", "voucher_ledger_entries", "bill_references", "stock_batches", "sales_orders", "sales_order_items", "purchase_orders", "purchase_order_items", "tally_voucher_index", "tally_sales_order_index"];

function planOf(db, sql, params) {
  return db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(params).map((row) => row.detail);
}

function assertIndexed(db, label, sql, params) {
  const plan = planOf(db, sql, params);
  for (const step of plan) {
    for (const table of GROWING) {
      assert.ok(!new RegExp(`^SCAN ${table}\\b`).test(step), `${label}: full scan of ${table}\n  ${plan.join("\n  ")}`);
      assert.ok(!new RegExp(`^SEARCH ${table} USING (COVERING )?INDEX \\S+ \\(company_name=\\?\\)$`).test(step), `${label}: ${table} searched by company only\n  ${plan.join("\n  ")}`);
    }
  }
  return plan;
}

function fromSource(source, fragment, label) {
  assert.ok(squash(source).includes(squash(fragment)), `${label}: this statement is no longer in the source; update the test to what the app runs`);
  return fragment;
}

const db = new Database(":memory:");
runMigrations(db);

test("the checker itself rejects slow statements", () => {
  // Not vacuous: the OR-combined forms that were replaced must fail it.
  const replaced = [
    "DELETE FROM voucher_items WHERE company_name = @companyName AND (voucher_external_key = @externalKey OR voucher_id IN (SELECT id FROM vouchers WHERE external_key = @externalKey))",
    "DELETE FROM bill_references WHERE company_name = @companyName AND (voucher_external_key = @externalKey OR (voucher_type = @voucherType AND voucher_number = @voucherNumber AND voucher_date = @voucherDate))",
    "SELECT external_key FROM vouchers WHERE company_name = @companyName AND external_key <> @externalKey AND ((@guid <> '' AND tally_guid = @guid) OR (@masterId <> '' AND tally_master_id = @masterId))"
  ];
  const params = { companyName: "x", externalKey: "x", voucherType: "x", voucherNumber: "x", voucherDate: "x", guid: "g", masterId: "m" };
  for (const sql of replaced) {
    assert.throws(() => assertIndexed(db, "replaced statement", sql, params), /searched by company only|full scan/);
  }
});

test("purging a changed voucher's children uses an index for every table", () => {
  const statements = {
    voucherItemsByKey: "DELETE FROM voucher_items WHERE company_name = ? AND voucher_external_key = ?",
    voucherItemsByVoucherId: "DELETE FROM voucher_items WHERE company_name = ? AND voucher_id IN (SELECT id FROM vouchers WHERE external_key = ?)",
    voucherLedger: "DELETE FROM voucher_ledger_entries WHERE company_name = ? AND voucher_external_key = ?",
    billReferencesByKey: "DELETE FROM bill_references WHERE company_name = ? AND voucher_external_key = ?",
    billReferencesByIdentity: "DELETE FROM bill_references WHERE company_name = ? AND voucher_type = ? AND voucher_number = ? AND voucher_date = ?",
    stockBatchesByKey: "DELETE FROM stock_batches WHERE company_name = ? AND voucher_external_key = ?",
    stockBatchesByIdentity: "DELETE FROM stock_batches WHERE company_name = ? AND voucher_type = ? AND voucher_number = ? AND voucher_date = ?",
    salesItems: "DELETE FROM sales_order_items WHERE company_name = ? AND sales_order_external_key = ?",
    purchaseItems: "DELETE FROM purchase_order_items WHERE company_name = ? AND purchase_order_external_key = ?"
  };
  for (const [label, sql] of Object.entries(statements)) {
    fromSource(stagedSource, sql, label);
    const arity = (sql.match(/\?/g) || []).length;
    assertIndexed(db, label, sql, Array.from({ length: arity }, () => "x"));
  }
});

test("saving a voucher finds and removes older copies of itself by index", () => {
  const staleLookup = "SELECT external_key FROM ${table} WHERE company_name = ? AND ${column} = ? AND external_key <> ?";
  const staleDelete = "DELETE FROM ${table} WHERE company_name = ? AND external_key = ?";
  fromSource(storeSource, staleLookup, "stale copy lookup");
  fromSource(storeSource, staleDelete, "stale copy delete");
  for (const table of ["vouchers", "sales_orders", "purchase_orders"]) {
    for (const column of ["tally_guid", "tally_master_id"]) {
      assertIndexed(db, `stale lookup on ${table}.${column}`, staleLookup.replace("${table}", table).replace("${column}", column), ["x", "g", "k"]);
    }
    assertIndexed(db, `stale delete on ${table}`, staleDelete.replace("${table}", table), ["x", "k"]);
  }
  const itemParent = "SELECT id, external_key FROM vouchers WHERE company_id = ? AND external_key = ? LIMIT 1";
  fromSource(storeSource, itemParent, "voucher item parent lookup");
  assertIndexed(db, "voucher item parent lookup", itemParent, [1, "x"]);
});

test("maintaining Tally's voucher index looks rows up by index", () => {
  const movedGuard = "(COALESCE(voucher_number, '') <> @voucherNumber OR COALESCE(date, '') <> @date OR COALESCE(voucher_type, '') <> @voucherType)";
  fromSource(stagedSource, movedGuard, "moved guard");
  const movedTemplate = "DELETE FROM ${table} WHERE rowid IN (SELECT rowid FROM ${table} WHERE company_name = @companyName AND ${column} = @${parameter}) AND ${movedGuard}";
  fromSource(stagedSource, movedTemplate, "moved identity template");
  const moved = (column, parameter) => movedTemplate.split("${column}").join(column).split("${parameter}").join(parameter);
  const statements = {
    movedByIdentityKey: moved("identity_key", "identityKey"),
    movedByGuid: moved("guid", "guid"),
    movedByMasterId: moved("master_id", "actualMasterId"),
    legacyByGuid: fromSource(stagedSource, "DELETE FROM ${table} WHERE company_name = @companyName AND COALESCE(identity_key, '') = '' AND guid = @guid", "legacy by guid"),
    legacyByMasterId: fromSource(stagedSource, "DELETE FROM ${table} WHERE company_name = @companyName AND COALESCE(identity_key, '') = '' AND master_id = @actualMasterId", "legacy by master id"),
    legacyByNaturalKey: fromSource(stagedSource, "DELETE FROM ${table} WHERE company_name = @companyName AND COALESCE(identity_key, '') = '' AND alter_id = @alterId AND COALESCE(voucher_number, '') = @voucherNumber AND COALESCE(date, '') = @date", "legacy by natural key")
  };
  const params = { companyName: "x", identityKey: "k", guid: "g", actualMasterId: "m", voucherNumber: "1", date: "20250401", voucherType: "Sales", alterId: 5 };
  for (const [label, template] of Object.entries(statements)) {
    for (const table of ["tally_voucher_index", "tally_sales_order_index"]) {
      const sql = template.split("${table}").join(table).split("${movedGuard}").join(movedGuard);
      const used = Object.fromEntries(Object.entries(params).filter(([key]) => sql.includes(`@${key}`)));
      assertIndexed(db, `${label} on ${table}`, sql, used);
    }
  }
  const existing = `
      SELECT alter_id FROM tally_voucher_index
      WHERE company_name = ? AND alter_id IN (\${placeholders}) AND COALESCE(is_deleted, 0) = 0
    `;
  fromSource(stagedSource, existing, "already-saved alter ids");
  assertIndexed(db, "already-saved alter ids", existing.replace("${placeholders}", "?, ?, ?"), ["x", 1, 2, 3]);
});
