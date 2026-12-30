// Run under Electron's node (it writes to SQLite):
//   node scripts/run-electron-node-tests.mjs tests/stale-voucher-removal.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), "avatar-stale-removal-"));
process.env.AVATAR_SYNC_DATA_ROOT = dataRoot;

const loaded = new Map();
function loadTs(relativePath) {
  if (loaded.has(relativePath)) return loaded.get(relativePath);
  const source = fs.readFileSync(path.join(root, relativePath), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true }
  }).outputText;
  const wrapper = new Module(relativePath, null);
  wrapper.filename = path.join(root, relativePath);
  wrapper.paths = Module._nodeModulePaths(path.dirname(wrapper.filename));
  const dir = path.dirname(relativePath);
  const originalRequire = wrapper.require.bind(wrapper);
  wrapper.require = (request) =>
    request.startsWith(".")
      ? loadTs(path.join(dir, `${request}.ts`).split(path.sep).join("/"))
      : originalRequire(request);
  loaded.set(relativePath, wrapper.exports);
  wrapper._compile(js, wrapper.filename);
  loaded.set(relativePath, wrapper.exports);
  return wrapper.exports;
}

const database = loadTs("src/main/db/database.ts");
const staged = loadTs("src/main/staged/stagedSync.ts");
const CO = "Fake Tally Co";

// Fills every NOT NULL column without a default, so the test does not depend
// on the full shape of each table.
let uniqueCounter = 0;
function insert(table, values) {
  const db = database.getDb();
  const row = { ...values };
  for (const col of db.prepare(`PRAGMA table_info(${table})`).all()) {
    if (col.pk || col.name in row || !col.notnull || col.dflt_value !== null) continue;
    row[col.name] = col.name === "external_key" ? `${table}:${++uniqueCounter}` : /INT|REAL/i.test(col.type) ? 0 : "";
  }
  const cols = Object.keys(row);
  db.prepare(`INSERT INTO ${table} (${cols.join(", ")}) VALUES (${cols.map((c) => `@${c}`).join(", ")})`).run(row);
}

function bill(n, { type = "SALES 2026-27", number = "NOV/8551", date = "20261123", guid = `g-${n}`, alterId = 1000 + n } = {}) {
  insert("vouchers", { company_name: CO, voucher_number: number, voucher_type: type, voucher_date: date, tally_guid: guid, external_key: `${CO}:VOUCHER:ID:${guid || alterId}`, alter_id: String(alterId), is_deleted: 0 });
  insert("tally_voucher_index", { company_name: CO, identity_key: guid ? `guid:${guid}` : `alter:${alterId}`, guid, master_id: String(n), alter_id: alterId, date, voucher_number: number, voucher_type: type, is_deleted: 0 });
  insert("voucher_items", { company_name: CO, voucher_external_key: `${CO}:VOUCHER:ID:${guid || alterId}` });
  return { external_key: `${CO}:VOUCHER:ID:${guid || alterId}`, voucher_number: number, voucher_type: type, voucher_date: date, tally_guid: guid, alter_id: alterId };
}

function order(n, { number = "APR/SO/3807", date = "20260401", guid = `so-${n}`, alterId = 2000 + n } = {}) {
  const row = bill(n, { type: "Sales Order", number, date, guid, alterId });
  insert("sales_orders", { company_name: CO, order_number: number, order_date: date, tally_guid: guid, alter_id: String(alterId), external_key: `${CO}:SALESORDER:ID:${guid}` });
  insert("sales_order_items", { company_name: CO, sales_order_external_key: `${CO}:SALESORDER:ID:${guid}` });
  return row;
}

const count = (sql) => database.getDb().prepare(sql).get(CO).n;
let dbCounter = 0;
function freshDb() {
  database.closeDb();
  database.setDbPathOverride(path.join(dataRoot, `stale-${process.pid}-${++dbCounter}.db`));
  // Only the delete is under test; the parent rows foreign keys point to
  // (companies, the voucher of an item) are not needed for it.
  database.getDb().pragma("foreign_keys = OFF");
}

test("removing 2 of 50 bills that share a number and date keeps the other 48 and their index rows", () => {
  freshDb();
  const bills = Array.from({ length: 50 }, (_, i) => bill(i + 1));
  const removed = staged.deleteSavedVoucherBundles(CO, [bills[3], bills[17]]);
  assert.equal(removed, 2);
  assert.equal(count("SELECT COUNT(*) n FROM vouchers WHERE company_name = ?"), 48);
  assert.equal(count("SELECT COUNT(*) n FROM tally_voucher_index WHERE company_name = ?"), 48, "the other bills keep their index rows");
  assert.equal(count("SELECT COUNT(*) n FROM voucher_items WHERE company_name = ?"), 48);
  assert.equal(count("SELECT COUNT(*) n FROM tally_voucher_index WHERE company_name = ? AND guid IN ('g-4', 'g-18')"), 0, "the removed ones are gone");
});

test("removing one sales order keeps every other order with the same number that day", () => {
  freshDb();
  const orders = Array.from({ length: 32 }, (_, i) => order(i + 1));
  staged.deleteSavedVoucherBundles(CO, [orders[0]]);
  assert.equal(count("SELECT COUNT(*) n FROM sales_orders WHERE company_name = ?"), 31);
  assert.equal(count("SELECT COUNT(*) n FROM sales_order_items WHERE company_name = ?"), 31);
  assert.equal(count("SELECT COUNT(*) n FROM tally_voucher_index WHERE company_name = ?"), 31);
  assert.equal(count("SELECT COUNT(*) n FROM sales_orders WHERE company_name = ? AND tally_guid = 'so-1'"), 0);
});

test("a voucher with no GUID is matched by its ALTERID, number and date together", () => {
  freshDb();
  const a = bill(1, { guid: "" , alterId: 501 });
  bill(2, { guid: "", alterId: 502 });
  staged.deleteSavedVoucherBundles(CO, [{ ...a, tally_guid: "" }]);
  assert.equal(count("SELECT COUNT(*) n FROM tally_voucher_index WHERE company_name = ? AND alter_id = 502"), 1, "the other bill's index row stays");
  assert.equal(count("SELECT COUNT(*) n FROM tally_voucher_index WHERE company_name = ? AND alter_id = 501"), 0);
});
