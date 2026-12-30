// Run after compiling: node --test tests/sync-stuck-slot.test.cjs
// Runs against dist: npm run build first.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.join(__dirname, "..");
const outDir = ["dist"].map((dir) => path.join(root, dir)).find((dir) => fs.existsSync(path.join(dir, "main/workers/runWorker.js")));
const built = (rel) => require(path.join(outDir, "main", rel));
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8").replace(/\r\n/g, "\n");
const MIN = 60_000;

test("a forced end frees the worker slot at once, even while the thread is still stuck", async () => {
  const runner = built("workers/runWorker.js");
  built("db/database.js").setDbPathOverride(path.join(os.tmpdir(), "avatar-sync-stuck-slot-test.db"));
  runner.setWorkerScriptForTests(path.join(__dirname, "fixtures", "fake-sync-worker.cjs"));
  try {
    const stuck = runner.runWorkerTask("staged-sync", { behave: "block" });
    const outcome = stuck.then(() => "resolved", (error) => error.message);
    await new Promise((resolve) => setTimeout(resolve, 400));
    assert.equal(runner.isWorkerTaskRunning(), true);

    const endedAt = Date.now();
    assert.equal(runner.forceEndWorkerTask("staged-sync"), true);
    const message = await outcome;
    assert.ok(Date.now() - endedAt < 500, "the run fails now, not when the thread exits");
    assert.match(message, /ended because it showed no progress/);
    assert.equal(runner.isWorkerTaskRunning(), false, "the slot is free");
    assert.equal(runner.endingWorkerCount(), 1, "the thread is still inside its native call");
    assert.doesNotThrow(() => runner.assertWorkerTaskIdle());

    // The scheduler goes on with the next company while that thread lives.
    const next = await runner.runWorkerTask("staged-sync", { behave: "ok", company: "Alpha Electricals" });
    assert.deepEqual(next, { status: "success", company: "Alpha Electricals" });
    assert.equal(runner.isWorkerTaskRunning(), false);

    // The ended thread exits on its own later and is forgotten; its late
    // answer changes nothing.
    const deadline = Date.now() + 10_000;
    while (runner.endingWorkerCount() > 0 && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(runner.endingWorkerCount(), 0);
    assert.equal(runner.isWorkerTaskRunning(), false);
  } finally {
    runner.setWorkerScriptForTests(null);
  }
});

test("a forced end with nothing running does nothing", () => {
  const runner = built("workers/runWorker.js");
  assert.equal(runner.forceEndWorkerTask("staged-sync"), false);
});

test("the scheduler claims its slot before its first await and always gives it back", () => {
  const src = read("src/main/sync/automaticSyncScheduler.ts");
  const run = src.slice(src.indexOf("async function runAutomaticSync("), src.indexOf("// What the Home screen shows"));
  assert.ok(run.indexOf("if (tickRunning || isWorkerTaskRunning()) return;") < run.indexOf("tickRunning = true;"));
  assert.ok(run.indexOf("tickRunning = true;") < run.indexOf("await "), "claimed before the first await");
  const fin = run.slice(run.lastIndexOf("} finally {"));
  assert.ok(fin.includes("tickRunning = false;") && fin.includes("runningCompany = null;"), "released in finally");
});

test("two ticks cannot both start a run while waiting for Tally's company list", () => {
  const src = read("src/main/sync/automaticSyncScheduler.ts");
  const tick = src.slice(src.indexOf("async function tick("), src.indexOf("async function tickOnce("));
  assert.ok(tick.includes("if (tickInFlight || fastInFlight || tickRunning || isWorkerTaskRunning() || priorityWaiting()) return;"));
  assert.ok(tick.indexOf("tickInFlight = true;") < tick.indexOf("await tickOnce"));
  assert.ok(tick.includes("finally {\n    tickInFlight = false;"));
  assert.ok(src.includes("if (tickInFlight || tickRunning || isWorkerTaskRunning()) return { started: false"), "Sync now respects it too");
});

test("no automatic pass may hold the slot for more than two hours, however much it reports", () => {
  const { MAX_RUN_MS, watchdogStep, STALL_MS } = built("sync/syncWatchdog.js");
  assert.equal(MAX_RUN_MS, 120 * MIN);
  const start = 1000 * MIN;
  assert.equal(watchdogStep(start + 119 * MIN, start + 119 * MIN, null, STALL_MS, start), "wait");
  assert.equal(watchdogStep(start + 120 * MIN, start + 120 * MIN, null, STALL_MS, start), "ask-stop");
  assert.equal(watchdogStep(start + 120 * MIN, start + 120 * MIN, null, STALL_MS), "wait", "without a start time, the old rule");
  assert.ok(read("src/main/sync/automaticSyncScheduler.ts").includes("watchdogStep(Date.now(), lastProgressAt, stopAskedAt, stallMs, startedAt)"));
});

test("a quick pass's report does not validate the whole mirror after the Tally work", () => {
  const src = read("src/main/staged/stagedSync.ts");
  const report = src.slice(src.indexOf("async function saveSyncReport("), src.indexOf("async function runRequest("));
  assert.doesNotMatch(report, /validateMirrorReconciliation\(/);
  assert.match(report, /latestRunValidation\?\.runId === result\.runId/);
  // The full check still validates, inside the run, with stop points.
  assert.match(src, /validateMirrorReconciliation\(\s*getDb\(\),\s*input\.companyName,\s*input\.fromDate,\s*input\.toDate,\s*\(where\) => \{\s*throwIfStopped/);
});

test("the checks before a sync give a busy Tally under a minute, not up to 18", () => {
  const { QUICK_CHECK } = built("tally/tallyClient.js");
  assert.deepEqual(QUICK_CHECK, { timeoutMs: 25_000, retryOnTimeout: false });
  assert.match(read("src/main/staged/stagedSync.ts"), /fetchCompanies\(input\.ip, input\.port, QUICK_CHECK\)/);
  const scheduler = read("src/main/sync/automaticSyncScheduler.ts");
  assert.equal((scheduler.match(/fetchCompanies\(settings\.ip, settings\.port, QUICK_CHECK\)/g) || []).length, 3);
});

test("every company, BETA included, gets its full check every day in the quiet evening hour, though the PC is off at night", () => {
  const plan = built("sync/syncPassPlan.js");
  assert.deepEqual(plan.OFFICE_HOURS, { from: 8, to: 21 });
  assert.equal(plan.QUIET_FROM, 19);
  const day = (d, h, min = 0) => new Date(2026, 10, d, h, min);
  const ago = (date, hours) => new Date(date.getTime() - hours * 60 * MIN).toISOString();
  const changed = { vch: "501", both: "501/91" };
  const base = (when) => ({ quick: "500", wide: "500", wideAt: ago(when, 0.1), sweep: "500/90" });
  const pick = (when, lastSweepAt) => plan.choosePass(changed, base(when), { at: when, lastSweepAt, lastSweepTryMs: 0 }, false);
  // A week of a PC that is on from 11:00 to 21:00 only, asked every five
  // minutes: exactly one full check a day, each at 19:00.
  let last = ago(day(15, 19), 1);
  const sweeps = [];
  for (let d = 16; d <= 22; d += 1) {
    for (let m = 11 * 60; m < 21 * 60; m += 5) {
      const when = day(d, Math.floor(m / 60), m % 60);
      if (pick(when, last) === "sweep") { sweeps.push(when.getHours() + ":" + String(when.getMinutes()).padStart(2, "0")); last = when.toISOString(); }
    }
  }
  assert.deepEqual(sweeps, ["19:00", "19:00", "19:00", "19:00", "19:00", "19:00", "19:00"]);
  // Busy hours never get one on the daily beat ...
  assert.notEqual(pick(day(22, 16), ago(day(22, 16), 25)), "sweep", "16:00, the busiest hour");
  // ... and a PC that missed its evening still gets one the next day.
  assert.equal(pick(day(22, 12), ago(day(22, 12), 37)), "sweep", "36 hours without one: any working hour");
  assert.equal(pick(day(22, 21, 30), ago(day(22, 21, 30), 7)), "sweep", "after office hours, as before");
});

test("the full check's validation reports each check, so the watchdog sees it working", () => {
  const staged = read("src/main/staged/stagedSync.ts");
  const call = staged.slice(staged.indexOf("const reconciliation = validateMirrorReconciliation("), staged.indexOf("latestRunValidation = { runId, result: reconciliation };"));
  assert.ok(call.includes("throwIfStopped("));
  assert.ok(call.includes("reportProgress(\"Validating mirror\""));
  const validation = read("src/main/reconciliation/mirrorReconciliation.ts");
  const body = validation.slice(validation.indexOf("export function validateMirrorReconciliation("));
  for (const where of ["before child-row checks", "after voucher item check", "after ledger entry check", "after bill reference check", "after child-row checks", "before identity checks"]) {
    assert.ok(body.includes(`checkpoint("${where}")`), where);
  }
});

test("big ranges are asked in small pieces: never more than 20 vouchers a request in working hours", () => {
  const { VoucherBatchSizer } = built("staged/voucherBatchSizer.js");
  const { officeHoursGentle } = built("sync/officeHours.js");
  const gentle = officeHoursGentle(new Date(2026, 10, 22, 19, 0));
  assert.equal(gentle.voucherCeiling, 20);
  const sizer = new VoucherBatchSizer(gentle.voucherCeiling);
  for (let i = 0; i < 30; i += 1) {
    const n = sizer.next();
    assert.ok(n >= 1 && n <= 20, `planned ${n}`);
    sizer.observe({ requested: n, returned: n, responseBytes: 5_000 * n, tallyMs: 200, outcome: "ok" });
  }
  const plan = built("sync/syncPassPlan.js");
  assert.deepEqual(plan.passRange("wide", "20260401", new Date(2026, 10, 22, 19)), { fromDate: "20261008", toDate: "20261206" });
  // The full check's voucher lists are read month by month, never as one request.
  assert.match(read("src/main/staged/stagedSync.ts"), /function monthRanges\(/);
});
