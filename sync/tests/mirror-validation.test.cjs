// The rewritten mirror validation must count exactly what the old one counted.
//
// Run under Electron's node (better-sqlite3 here is built for Electron):
//   npm run test:promotion   (runs every Electron-node test file)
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

const legacy = require("./fixtures/legacy-identity-queries.cjs");
const { runMigrations } = loadTs("src/main/db/migrations.ts");
const recon = loadTs("src/main/reconciliation/mirrorReconciliation.ts");

const FIRM = "Fuzz Co";
const OTHER = "Other Co";
const FROM = "20250401";
const TO = "20260331";

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function freshDb() {
  const db = new Database(":memory:");
  runMigrations(db);
  // Foreign keys stay on, as they are in the app (database.ts), so every
  // mirror row needs the company it points at.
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

// Small value domains on purpose, so rows collide on every identity at once:
// shared GUIDs, empty and NULL GUIDs, index MASTERIDs of the IDX: form, names
// that differ only by case or surrounding spaces, alter ids as text and as
// integers, deleted rows, and a second company whose rows must never count.
function populate(db, rand, rows = 30) {
  seq = 0;
  const pick = (values) => values[Math.floor(rand() * values.length)];
  const guids = [null, "", "G1", "G2", "G3", "G4"];
  const indexMasters = [null, "", "M1", "M2", "M3", "IDX:G1", "IDX:M1"];
  const mirrorMasters = [null, "", "M1", "M2", "M3", "IDX:M1"];
  const types = ["Sales", " sales", "SALES ", "Receipt", "receipt"];
  const numbers = ["1", "2", "3", "01"];
  const dates = ["20250401", "20250402", "20250403"];
  const indexAlters = [1, 2, "1", "2", 3];
  const mirrorAlters = ["1", "2", 1, "01", "3"];
  const deleted = [0, 0, 0, 1];
  const names = ["Cash", " cash", "CASH ", "Bank", "bank", "Sales A/c", "Stock X"];
  const normalized = ["cash", "bank", "sales a/c", "stock x", "other"];
  for (const company of [FIRM, OTHER]) {
    for (let k = 0; k < rows; k += 1) {
      insert(db, "tally_voucher_index", {
        company_name: company, identity_key: `ik:${company}:${k}`, name: pick(numbers), guid: pick(guids),
        master_id: pick(indexMasters), alter_id: pick(indexAlters), date: pick(dates), voucher_number: pick(numbers),
        voucher_type: pick(types), is_deleted: pick(deleted)
      });
      insert(db, "vouchers", {
        company_name: company, voucher_number: pick(numbers), voucher_type: pick(types), voucher_date: pick(dates),
        tally_guid: pick(guids), tally_master_id: pick(mirrorMasters), alter_id: pick(mirrorAlters), is_deleted: pick(deleted)
      });
      insert(db, "tally_ledger_index", { company_name: company, name: `${pick(names)}${rand() < 0.5 ? "" : k}`, guid: pick(guids), master_id: pick(mirrorMasters), is_deleted: pick(deleted) });
      const ledgerName = pick(names);
      insert(db, "ledgers", { company_name: company, ledger_name: ledgerName, normalized_name: pick(normalized), tally_guid: pick(guids), tally_master_id: pick(mirrorMasters), is_deleted: pick(deleted) });
      insert(db, "tally_stock_item_index", { company_name: company, name: `${pick(names)}${rand() < 0.5 ? "" : k}`, guid: pick(guids), master_id: pick(mirrorMasters), is_deleted: pick(deleted) });
      insert(db, "stock_items", { company_name: company, item_name: pick(names), normalized_name: pick(normalized), tally_guid: pick(guids), tally_master_id: pick(mirrorMasters), is_deleted: pick(deleted) });
      insert(db, "ledger_report_balances", {
        company_name: company, ledger_name: pick(names), normalized_name: pick(normalized),
        from_date: rand() < 0.8 ? FROM : "20240401", to_date: rand() < 0.8 ? TO : "20250331", tally_guid: pick(guids)
      });
    }
  }
}

function legacyCounts(db) {
  return {
    ledgerIdentityMismatchCount: legacy.ledgerIdentityMismatchCount(db, FIRM),
    stockItemIdentityMismatchCount: legacy.stockItemIdentityMismatchCount(db, FIRM),
    voucherIdentityMismatchCount: legacy.voucherIdentityMismatchCount(db, FIRM),
    periodBalanceIdentityMismatchCount: legacy.periodBalanceIdentityMismatchCount(db, FIRM, FROM, TO)
  };
}

function currentCounts(db, company = FIRM, from = FROM, to = TO) {
  const result = recon.validateMirrorReconciliation(db, company, from, to);
  return {
    ledgerIdentityMismatchCount: result.ledgerIdentityMismatchCount,
    stockItemIdentityMismatchCount: result.stockItemIdentityMismatchCount,
    voucherIdentityMismatchCount: result.voucherIdentityMismatchCount,
    periodBalanceIdentityMismatchCount: result.periodBalanceIdentityMismatchCount
  };
}

test("the set-based identity checks count exactly what the correlated ones counted, over 400 colliding databases", () => {
  const seen = new Set();
  let nonZero = 0;
  for (let seed = 1; seed <= 400; seed += 1) {
    const db = freshDb();
    populate(db, mulberry32(seed));
    const before = legacyCounts(db);
    const after = currentCounts(db);
    assert.deepEqual(after, before, `seed ${seed} disagrees`);
    for (const value of Object.values(before)) {
      seen.add(value);
      if (value > 0) nonZero += 1;
    }
    db.close();
  }
  // Guard against a vacuous pass: the databases must actually produce a
  // spread of mismatches for the comparison to mean anything.
  assert.ok(seen.size >= 8, `only ${seen.size} distinct counts seen`);
  assert.ok(nonZero > 400, `only ${nonZero} non-zero counts seen`);
});

test("marking masters missing from Tally's index changes exactly the rows the old statement changed", () => {
  for (let seed = 1; seed <= 300; seed += 1) {
    const oldDb = freshDb();
    const newDb = freshDb();
    populate(oldDb, mulberry32(seed));
    populate(newDb, mulberry32(seed));
    const now = "2026-09-13T01:02:03.000Z";
    for (const [indexTable, mirrorTable, nameColumn] of [
      ["tally_ledger_index", "ledgers", "ledger_name"],
      ["tally_stock_item_index", "stock_items", "item_name"]
    ]) {
      legacy.reconcileMasterDeletionSnapshot(oldDb, FIRM, indexTable, mirrorTable, nameColumn, now);
      recon.markMastersMissingFromIndex(newDb, FIRM, indexTable, mirrorTable, nameColumn, now);
      const read = (db) => db.prepare(`SELECT company_name, ${nameColumn} AS name, tally_guid, tally_master_id, is_deleted, updated_at FROM ${mirrorTable} ORDER BY id`).all();
      assert.deepEqual(read(newDb), read(oldDb), `seed ${seed}, ${mirrorTable} disagrees`);
    }
    oldDb.close();
    newDb.close();
  }
});

test("hand-written edge cases give the expected counts, not merely equal ones", () => {
  const db = freshDb();
  // Index row matched only by GUID although every other field differs.
  insert(db, "tally_voucher_index", { company_name: FIRM, identity_key: "a", guid: "G-A", master_id: "999", voucher_type: "Sales", voucher_number: "1", date: "20250401", alter_id: 10, is_deleted: 0 });
  insert(db, "vouchers", { company_name: FIRM, tally_guid: "G-A", tally_master_id: "111", voucher_type: "Journal", voucher_number: "77", voucher_date: "20250505", alter_id: "20", is_deleted: 0 });
  // Index MASTERID of the IDX: form equal to a mirror MASTERID: must NOT count
  // as a match from the index side, but DOES match from the mirror side, where
  // the old rule had no IDX exclusion.
  insert(db, "tally_voucher_index", { company_name: FIRM, identity_key: "b", guid: "", master_id: "IDX:b", voucher_type: "Sales", voucher_number: "2", date: "20250401", alter_id: 11, is_deleted: 0 });
  insert(db, "vouchers", { company_name: FIRM, tally_guid: "", tally_master_id: "IDX:b", voucher_type: "Receipt", voucher_number: "9", voucher_date: "20250401", alter_id: "99", is_deleted: 0 });
  // Natural key match through case, spaces and integer-versus-text alter id.
  insert(db, "tally_voucher_index", { company_name: FIRM, identity_key: "c", guid: null, master_id: "", voucher_type: " SALES ", voucher_number: "3", date: "20250402", alter_id: 12, is_deleted: 0 });
  insert(db, "vouchers", { company_name: FIRM, tally_guid: null, tally_master_id: "", voucher_type: "sales", voucher_number: "3", voucher_date: "20250402", alter_id: "12", is_deleted: 0 });
  // A deleted mirror row never matches, and another company never counts.
  insert(db, "tally_voucher_index", { company_name: FIRM, identity_key: "d", guid: "G-D", master_id: "", voucher_type: "Sales", voucher_number: "4", date: "20250403", alter_id: 13, is_deleted: 0 });
  insert(db, "vouchers", { company_name: FIRM, tally_guid: "G-D", tally_master_id: "", voucher_type: "Sales", voucher_number: "4", voucher_date: "20250403", alter_id: "13", is_deleted: 1 });
  insert(db, "vouchers", { company_name: OTHER, tally_guid: "G-D", tally_master_id: "", voucher_type: "Sales", voucher_number: "4", voucher_date: "20250403", alter_id: "13", is_deleted: 0 });

  // Index side: a matched (GUID), b unmatched (IDX excluded), c matched
  // (natural key), d unmatched (mirror copy deleted) = 2.
  // Mirror side: G-A matched, IDX:b matched (no exclusion on this side),
  // sales/3 matched = 0. Total 2.
  const before = legacyCounts(db);
  const after = currentCounts(db);
  assert.equal(before.voucherIdentityMismatchCount, 2);
  assert.deepEqual(after, before);
  db.close();
});

// Equal answers are half the proof; the other half is that the answer no
// longer costs rows-times-rows. Every statement the validation runs is
// recorded and its plan inspected: a growing table read without a key is
// allowed only as a single pass, never as the inner side of a join or inside
// a correlated subquery, which is what made the old checks quadratic.
const GROWING_FOR_VALIDATION = ["vouchers", "tally_voucher_index", "voucher_items", "voucher_ledger_entries", "bill_references", "stock_batches", "ledgers", "stock_items", "tally_ledger_index", "tally_stock_item_index", "ledger_report_balances"];

function recordingDb(real, recorded) {
  return {
    prepare(sql) {
      const statement = real.prepare(sql);
      const note = (args) => recorded.push({ sql, args });
      return {
        get: (...args) => { note(args); return statement.get(...args); },
        all: (...args) => { note(args); return statement.all(...args); },
        run: (...args) => { note(args); return statement.run(...args); }
      };
    }
  };
}

function quadraticSteps(real, { sql, args }) {
  const plan = real.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...args);
  const byId = new Map(plan.map((row) => [row.id, row]));
  // Plans name a table by its alias ("SEARCH m USING INDEX ..."), so a step
  // counts as unkeyed by its shape, whatever it reads: a SCAN, or a SEARCH
  // narrowed by company alone. Either is fine once; as the inner side of a
  // join, or inside a correlated subquery, it runs once per outer row.
  const unkeyed = (detail) => /^SCAN (?!CONSTANT)/.test(detail) || /\(company_name=\?\)$/.test(detail);
  const bad = [];
  for (const row of plan) {
    if (!unkeyed(row.detail)) continue;
    let correlated = false;
    for (let parent = byId.get(row.parent); parent; parent = byId.get(parent.parent)) {
      if (/^CORRELATED/.test(parent.detail)) correlated = true;
    }
    const innerOfJoin = plan.some((other) => other.parent === row.parent && other.id < row.id && /^(SCAN|SEARCH) /.test(other.detail));
    if (correlated || innerOfJoin) bad.push(row.detail);
  }
  return bad;
}

test("no validation statement reads a growing table once per row", () => {
  const real = freshDb();
  populate(real, mulberry32(7), 60);

  const legacyRecorded = [];
  const legacyDb = recordingDb(real, legacyRecorded);
  legacy.voucherIdentityMismatchCount(legacyDb, FIRM);
  legacy.stockItemIdentityMismatchCount(legacyDb, FIRM);
  legacy.reconcileMasterDeletionSnapshot(legacyDb, FIRM, "tally_stock_item_index", "stock_items", "item_name", "now");
  const legacyBad = legacyRecorded.flatMap((statement) => quadraticSteps(real, statement));
  assert.ok(legacyBad.length > 0, "the plan check must reject the old correlated statements, or it proves nothing");

  const recorded = [];
  const proxy = recordingDb(real, recorded);
  recon.validateMirrorReconciliation(proxy, FIRM, FROM, TO);
  recon.markMastersMissingFromIndex(proxy, FIRM, "tally_ledger_index", "ledgers", "ledger_name", "now");
  recon.markMastersMissingFromIndex(proxy, FIRM, "tally_stock_item_index", "stock_items", "item_name", "now");
  assert.ok(recorded.length > 20, `only ${recorded.length} statements recorded`);
  for (const statement of recorded) {
    const bad = quadraticSteps(real, statement);
    assert.deepEqual(bad, [], `quadratic plan:\n${squashSql(statement.sql)}\n  ${bad.join("\n  ")}`);
  }
  real.close();
});

function squashSql(sql) {
  return sql.replace(/\s+/g, " ").trim().slice(0, 300);
}

// AVATAR_VALIDATION_REAL: the folder of one copied company.
const REAL = path.join(process.env.AVATAR_VALIDATION_REAL || "none", "avatar-sync.db");
test("and on your own copied books, when asked for", { skip: !fs.existsSync(REAL), timeout: 60 * 60_000 }, () => {
  const db = new Database(REAL, { readonly: true, fileMustExist: true });
  db.pragma("busy_timeout = 15000");
  const firm = JSON.parse(fs.readFileSync(path.join(path.dirname(REAL), "company.json"), "utf8")).companyName;
  const period = db.prepare("SELECT from_date, to_date, COUNT(*) AS n FROM ledger_report_balances WHERE company_name = ? GROUP BY from_date, to_date ORDER BY n DESC LIMIT 1").get(firm);
  const started = Date.now();
  const after = currentCounts(db, firm, period.from_date, period.to_date);
  const newMs = Date.now() - started;
  const legacyStarted = Date.now();
  const before = {
    ledgerIdentityMismatchCount: legacy.ledgerIdentityMismatchCount(db, firm),
    stockItemIdentityMismatchCount: legacy.stockItemIdentityMismatchCount(db, firm),
    voucherIdentityMismatchCount: legacy.voucherIdentityMismatchCount(db, firm),
    periodBalanceIdentityMismatchCount: legacy.periodBalanceIdentityMismatchCount(db, firm, period.from_date, period.to_date)
  };
  const legacyMs = Date.now() - legacyStarted;
  console.log(`real Alpha mirror: whole new validation ${newMs} ms, old identity checks alone ${legacyMs} ms`, JSON.stringify(before));
  assert.deepEqual(after, before);
  db.close();
});
