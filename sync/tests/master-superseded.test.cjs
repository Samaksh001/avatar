// Run under Electron's node: node scripts/run-electron-node-tests.mjs tests/master-superseded.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const Database = require("better-sqlite3");

const root = path.resolve(__dirname, "..");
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
  wrapper._compile(js, wrapper.filename);
  loaded.set(relativePath, wrapper.exports);
  return wrapper.exports;
}

const { runMigrations } = loadTs("src/main/db/migrations.ts");
const recon = loadTs("src/main/reconciliation/mirrorReconciliation.ts");
const FIRM = "Fuzz Co";

function freshDb() {
  const db = new Database(":memory:");
  runMigrations(db);
  db.prepare("INSERT INTO companies (id, company_name, normalized_name, external_key, created_at, updated_at) VALUES (1, 'Fuzz Co', 'fuzz co', 'fuzz', 'now', 'now')").run();
  return db;
}
let seq = 0;
const columnCache = new Map();
function insert(db, table, values) {
  if (!columnCache.has(table)) columnCache.set(table, db.prepare(`PRAGMA table_info(${table})`).all());
  const row = {};
  for (const column of columnCache.get(table)) {
    if (column.pk) continue;
    if (Object.prototype.hasOwnProperty.call(values, column.name)) {
      row[column.name] = values[column.name];
      continue;
    }
    if (column.notnull && column.dflt_value === null) {
      seq += 1;
      if (/_at$/.test(column.name)) row[column.name] = "2026-09-13T00:00:00.000Z";
      else if (column.name === "company_id") row[column.name] = 1;
      else if (column.name === "entity_type") row[column.name] = table;
      else if (/INT|REAL|NUM/i.test(column.type)) row[column.name] = 0;
      else row[column.name] = `${table}:${column.name}:${seq}`;
    }
  }
  const names = Object.keys(row);
  db.prepare(`INSERT OR IGNORE INTO ${table} (${names.join(", ")}) VALUES (${names.map((name) => `@${name}`).join(", ")})`).run(row);
}

const item = (db, name, guid, masterId, extra = {}) => insert(db, "stock_items", { company_name: FIRM, company_id: 1, item_name: name, normalized_name: name.toLowerCase(), tally_guid: guid, tally_master_id: masterId, is_deleted: 0, external_key: `k-${guid || name}-${++seq}`, ...extra });
const indexed = (db, name, guid, masterId) => insert(db, "tally_stock_item_index", { company_name: FIRM, name, guid, master_id: masterId, is_deleted: 0 });
const active = (db) => db.prepare("SELECT item_name, tally_guid FROM stock_items WHERE COALESCE(is_deleted, 0) = 0 ORDER BY item_name, tally_guid").all();
const retire = (db) => {
  recon.markMastersMissingFromIndex(db, FIRM, "tally_stock_item_index", "stock_items", "item_name", "now");
  return recon.retireSupersededMasters(db, FIRM, "tally_stock_item_index", "stock_items", "item_name", "now");
};

test("the real Alpha case: an item made again under the same name retires its old copy", () => {
  const db = freshDb();
  item(db, "95082 Coil Hot Plate with Stand Avatar", "e74f-0001aa4f", "11000");
  item(db, "95082 Coil Hot Plate with Stand Avatar", "e74f-0005ffff", "12999");
  item(db, "75408 9w High Beam Led Pixcel Avatar", "e74f-00000001", "100");
  indexed(db, "95082 Coil Hot Plate with Stand Avatar", "e74f-0005ffff", "12999");
  indexed(db, "75408 9w High Beam Led Pixcel Avatar", "e74f-00000001", "100");
  assert.equal(retire(db), 1);
  assert.deepEqual(active(db), [
    { item_name: "75408 9w High Beam Led Pixcel Avatar", tally_guid: "e74f-00000001" },
    { item_name: "95082 Coil Hot Plate with Stand Avatar", tally_guid: "e74f-0005ffff" },
  ]);
});

test("a renamed item keeps its GUID and is never retired", () => {
  const db = freshDb();
  item(db, "Old Name", "G-1", "1");
  indexed(db, "New Name", "G-1", "1");
  assert.equal(retire(db), 0);
  assert.equal(active(db).length, 1);
});

test("an item with no GUID, matched by name only, is never retired", () => {
  const db = freshDb();
  item(db, "Plain Item", "", "");
  indexed(db, "Plain Item", "G-9", "9");
  assert.equal(retire(db), 0);
  assert.equal(active(db).length, 1);
});

test("a lone copy whose GUID changed (no other copy claims Tally's item) is left alone", () => {
  const db = freshDb();
  item(db, "Only Copy", "G-OLD", "5");
  indexed(db, "Only Copy", "G-NEW", "6");
  assert.equal(retire(db), 0);
  assert.equal(active(db).length, 1);
});

test("a copy whose MASTERID still matches Tally is kept even with an old GUID", () => {
  const db = freshDb();
  item(db, "Same Master", "G-OLD", "77");
  item(db, "Same Master", "G-NEW", "78");
  indexed(db, "Same Master", "G-NEW", "77");
  assert.equal(retire(db), 0);
});

test("another company's rows are never touched", () => {
  const db = freshDb();
  db.prepare("INSERT INTO companies (id, company_name, normalized_name, external_key, created_at, updated_at) VALUES (2, 'Other Co', 'other co', 'other', 'now', 'now')").run();
  insert(db, "stock_items", { company_name: "Other Co", company_id: 2, item_name: "Dup", normalized_name: "dup", tally_guid: "O-OLD", tally_master_id: "1", is_deleted: 0, external_key: "o1" });
  insert(db, "stock_items", { company_name: "Other Co", company_id: 2, item_name: "Dup", normalized_name: "dup", tally_guid: "O-NEW", tally_master_id: "2", is_deleted: 0, external_key: "o2" });
  insert(db, "tally_stock_item_index", { company_name: "Other Co", name: "Dup", guid: "O-NEW", master_id: "2", is_deleted: 0 });
  item(db, "Mine", "M-1", "1");
  indexed(db, "Mine", "M-1", "1");
  assert.equal(retire(db), 0);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM stock_items WHERE company_name = 'Other Co' AND COALESCE(is_deleted,0) = 0").get().n, 2);
});
