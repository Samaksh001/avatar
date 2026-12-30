const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "sync-nowait-"));
process.env.AVATAR_SYNC_DATA_ROOT = root;
const main = path.resolve(__dirname, "..", "dist", "main");
const load = (file) => require(path.join(main, file));
const { useCompanyDatabase, selectCompanyDatabase, companyStorage } = load("storage/companyStorage.js");
const { getDb, closeDb, getDbPath } = load("db/database.js");
const { readInBackground, recoverInBackground, suspendReadsForHandover } = load("workers/readWorkerClient.js");
const { runExclusiveMainProcessTallyTask, isWorkerTaskRunning, runWorkerTask } = load("workers/runWorker.js");
const quick = load("sync/quickStatus.js");
const { saveSettings } = load("config/settingsStore.js");

function makeCompany(name) {
  useCompanyDatabase(name);
  const db = getDb();
  // Fills whatever other required columns the table has.
  const insert = (table, row) => {
    const full = { ...row };
    for (const c of db.prepare(`PRAGMA table_info(${table})`).all()) if (c.notnull && !c.pk && c.dflt_value === null && !(c.name in full)) full[c.name] = /INT|REAL/i.test(c.type) ? 0 : `${name}-${c.name}`;
    db.prepare(`INSERT INTO ${table} (${Object.keys(full).join(",")}) VALUES (${Object.keys(full).map(() => "?").join(",")})`).run(...Object.values(full));
  };
  insert("sync_runs", { company_name: name, sync_type: "staged-full", status: "success", started_at: "2026-12-01" });
  insert("sync_coverage", { company_name: name, entity_type: "vouchers", from_date: "20260401", to_date: "20261208", status: "success" });
  insert("sync_runs", { company_name: name, sync_type: "staged-incremental", status: "running", started_at: "2026-12-08" });
  closeDb();
}

test.after(() => suspendReadsForHandover("test over"));

test("the startup check runs in its own thread, holds the Tally slot, and closes interrupted runs", async () => {
  makeCompany("Alpha Testing");
  makeCompany("Beta Testing");
  let turns = 0;
  const timer = setInterval(() => { turns += 1; }, 1);
  const check = runExclusiveMainProcessTallyTask("the startup check", recoverInBackground);
  assert.equal(isWorkerTaskRunning(), true, "held from the first moment");
  await assert.rejects(runExclusiveMainProcessTallyTask("sales order Tally push", async () => 1), /Cannot start .+ while .+ is running/i);
  const summary = await check;
  clearInterval(timer);
  assert.deepEqual(summary.errors, []);
  assert.equal(summary.companiesChecked, 2);
  assert.equal(summary.runsRecovered, 2);
  assert.ok(turns > 3, `the main thread kept turning (${turns})`);
  assert.equal(isWorkerTaskRunning(), false);
});

test("coverage, saved runs and stamps are read in the background and match the file", async () => {
  assert.deepEqual(await readInBackground("coverage", "Alpha Testing", "short"), { fromDate: "20260401", toDate: "20261208" });
  assert.equal(await readInBackground("coverage", "Nobody Testing", "short"), null);
  assert.equal(fs.existsSync(companyStorage("Nobody Testing").dbPath), false, "asking creates no database");
  const runs = await readInBackground("syncRuns", { companyName: "Alpha Testing", limit: 5 }, "short");
  assert.equal(runs.length, 2);
  assert.equal(runs[0].status, "failed", "the interrupted run was closed");
  assert.deepEqual(await readInBackground("metaStamp", { companyName: "Alpha Testing", key: "none", holds: "x" }, "short"), { updatedAt: "", holds: false });
});

test("selecting a company opens nothing", () => {
  selectCompanyDatabase("Beta Testing");
  assert.equal(getDbPath(), companyStorage("Beta Testing").dbPath);
  selectCompanyDatabase("Unmade Testing");
  assert.equal(fs.existsSync(companyStorage("Unmade Testing").dbPath), false);
});

test("status answers from memory and follows the file", async () => {
  saveSettings({ syncType: "automatic", syncFrequency: "10m" });
  await quick.refreshQuickStatus();
  const blocking = ["readFileSync", "statSync", "existsSync", "readdirSync"].map((name) => [name, fs[name]]);
  for (const [name] of blocking) fs[name] = (...args) => { if (name === "existsSync" && /^D:\\?$/i.test(String(args[0]))) return true; throw new Error(`blocking ${name}`); };
  try {
    assert.equal(quick.quickSettings().syncFrequency, "10m");
    assert.deepEqual([...quick.quickCompanyNames()].sort(), ["Alpha Testing", "Beta Testing"]);
  } finally {
    for (const [name, original] of blocking) fs[name] = original;
  }
  saveSettings({ syncFrequency: "15m" });
  await quick.refreshQuickStatus();
  assert.equal(quick.quickSettings().syncFrequency, "15m");
  fs.writeFileSync(path.join(root, "settings.json"), "{ half");
  await quick.refreshQuickStatus();
  assert.equal(quick.quickSettings().syncFrequency, "15m", "a half-written file keeps the last answer");
});

test("a sync cannot change the current company while an order push is waiting for Tally", async () => {
  selectCompanyDatabase("Alpha Testing");
  let finish;
  const push = runExclusiveMainProcessTallyTask("sales order Tally push", () => new Promise((resolve) => { finish = resolve; }));
  assert.throws(() => runWorkerTask("staged-sync", {}), /Cannot start staged-sync while sales order Tally push is running/);
  const source = fs.readFileSync(path.resolve(__dirname, "../src/main/sync/automaticSyncScheduler.ts"), "utf8");
  // Every switch in the scheduler is guarded: claimCompany, or only when idle.
  const bare = source.split(/\r?\n/).filter((line) => /selectCompanyDatabase\(/.test(line) && !/if \(!isWorkerTaskRunning\(\)\)/.test(line));
  assert.equal(bare.length, 1, "only the one inside claimCompany");
  assert.match(source, /function claimCompany[\s\S]{0,120}assertWorkerTaskIdle\(action\);\s*selectCompanyDatabase/);
  assert.doesNotMatch(source, /useCompanyDatabase|statSync\(f\)/);
  assert.equal(getDbPath(), companyStorage("Alpha Testing").dbPath);
  finish(); await push;
});

test("log lines keep their order and none is lost on closing", async () => {
  const cwd = process.cwd();
  process.chdir(root);
  try {
    const { createLogger, flushLog } = load("logs/logger.js");
    const logger = createLogger();
    for (let i = 0; i < 50; i += 1) logger.info(`line ${i}`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    logger.error("last words");
    flushLog();
    await new Promise((resolve) => setTimeout(resolve, 200));
    const lines = fs.readFileSync(path.join(root, "logs", "avatar-sync.log"), "utf8").trim().split("\n");
    const numbers = lines.map((l) => /line (\d+)/.exec(l)?.[1]).filter(Boolean).map(Number);
    assert.deepEqual(numbers, Array.from({ length: 50 }, (_, i) => i));
    assert.match(lines.at(-1), /ERROR last words/);
  } finally {
    process.chdir(cwd);
  }
});
