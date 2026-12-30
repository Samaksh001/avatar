const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const built = ["dist"].map((dir) => path.join(__dirname, "..", dir, "main/sync/syncWatchdog.js")).find((file) => fs.existsSync(file));
const { STALL_MS, FORCE_AFTER_MS, watchdogStep } = require(built);
const MIN = 60_000;

test("a run that keeps reporting progress is left alone", () => {
  assert.equal(watchdogStep(100 * MIN, 99 * MIN, null), "wait");
  assert.equal(watchdogStep(100 * MIN, 100 * MIN - STALL_MS + 1, null), "wait");
});

test("fifteen quiet minutes: the run is asked to stop at its next safe point", () => {
  assert.equal(STALL_MS, 15 * MIN);
  assert.equal(watchdogStep(100 * MIN, 100 * MIN - STALL_MS, null), "ask-stop");
});

test("asked to stop, it gets three more minutes before its thread is ended", () => {
  assert.equal(FORCE_AFTER_MS, 3 * MIN);
  assert.equal(watchdogStep(102 * MIN, 0, 100 * MIN), "wait");
  assert.equal(watchdogStep(103 * MIN, 0, 100 * MIN), "force-end");
});

test("building the voucher read index may stay quiet up to an hour; nothing else may", () => {
  const { LONG_STEP_ENTITY, LONG_STEP_STALL_MS, stallLimitFor } = require(built);
  assert.equal(LONG_STEP_STALL_MS, 60 * MIN);
  assert.equal(stallLimitFor(LONG_STEP_ENTITY), 60 * MIN);
  assert.equal(stallLimitFor("vouchers"), STALL_MS);
  assert.equal(stallLimitFor(undefined), STALL_MS);
  assert.equal(watchdogStep(100 * MIN, 100 * MIN - 30 * MIN, null, 60 * MIN), "wait");
  assert.equal(watchdogStep(100 * MIN, 100 * MIN - 60 * MIN, null, 60 * MIN), "ask-stop");
  const src = fs.readFileSync(path.join(__dirname, "..", "src/main/sync/automaticSyncScheduler.ts"), "utf8");
  assert.ok(src.includes("stallMs = stallLimitFor(progress?.entityType)"), "the step the run last reported sets the limit");
  assert.ok(src.includes("watchdogStep(Date.now(), lastProgressAt, stopAskedAt, stallMs, startedAt)"));
});

test("the scheduler wraps the automatic run in the watchdog, and only that run", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "src/main/sync/automaticSyncScheduler.ts"), "utf8");
  assert.match(src, /runWatched\(logger, companyName, PASS_LABEL\[pass\]/);
  assert.match(src, /forceEndWorkerTask\("staged-sync"\)/);
  assert.match(src, /wroteAt = dbPath && stopAskedAt === null \? await lastWriteAt\(\) : 0;[\s\S]{0,120}lastProgressAt = Math\.max\(lastProgressAt, wroteAt\)/);
  assert.ok(src.includes("companyStorage(companyName).dbPath"));
  const runner = fs.readFileSync(path.join(__dirname, "..", "src/main/workers/runWorker.ts"), "utf8");
  assert.match(runner, /export function forceEndWorkerTask\(kind: WorkerKind\)/);
  assert.match(runner, /activeWorker\.kind !== kind/);
});
