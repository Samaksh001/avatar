// Run after compiling: node --test tests/fast-bills.test.cjs
// Runs against dist: npm run build first.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const built = ["dist"].map((dir) => path.join(__dirname, "..", dir, "main/sync/fastBills.js")).find((file) => fs.existsSync(file));
const fb = require(built);
const schedulerSrc = fs.readFileSync(path.join(__dirname, "..", "src/main/sync/automaticSyncScheduler.ts"), "utf8");
const fastSrc = fs.readFileSync(path.join(__dirname, "..", "src/main/sync/fastBills.ts"), "utf8");

const ALPHA = "Alpha Electricals";
const BETA = "Beta Pipes";
const tally = (alpha, beta) => [{ name: ALPHA, altVchId: alpha, altMstId: "90" }, { name: BETA, altVchId: beta, altMstId: "40" }];
const baseOf = (map) => (name) => map[name] || "";

// ------------------------------------------------------------ change pick

test("a bill change (AltVchID past the last good pass) picks that company", () => {
  const m = fb.newFastMemory();
  assert.deepEqual(fb.pickChangedCompany([ALPHA, BETA], tally("501", "300"), baseOf({ [ALPHA]: "500", [BETA]: "300" }), m, 1_000_000), { company: ALPHA, from: "500", to: "501" });
});

test("nothing changed: nothing is started", () => {
  assert.equal(fb.pickChangedCompany([ALPHA, BETA], tally("500", "300"), baseOf({ [ALPHA]: "500", [BETA]: "300" }), fb.newFastMemory(), 1_000_000), null);
});

test("only a master changed (AltMstID): nothing is started; masters come with the sweep, as before", () => {
  const t = [{ name: ALPHA, altVchId: "500", altMstId: "91" }];
  assert.equal(fb.pickChangedCompany([ALPHA], t, baseOf({ [ALPHA]: "500" }), fb.newFastMemory(), 1_000_000), null);
});

test("no AltVchID from Tally, or a company Tally does not have open: skipped", () => {
  assert.equal(fb.pickChangedCompany([ALPHA], [{ name: ALPHA }], baseOf({}), fb.newFastMemory(), 1_000_000), null);
  assert.equal(fb.pickChangedCompany([BETA], [{ name: ALPHA, altVchId: "9" }], baseOf({}), fb.newFastMemory(), 1_000_000), null);
});

test("names match as Tally writes them (case, outer spaces)", () => {
  const t = [{ name: "  alpha electricals ", altVchId: "7" }];
  assert.equal(fb.pickChangedCompany([ALPHA], t, baseOf({ [ALPHA]: "6" }), fb.newFastMemory(), 1_000_000).company, ALPHA);
});

test("the same AltVchID is never started twice (a failed pass waits for the 5-minute tick)", () => {
  const m = fb.newFastMemory();
  fb.noteTriggered(m, ALPHA, "501", 0);
  assert.equal(fb.pickChangedCompany([ALPHA], tally("501", "1"), baseOf({ [ALPHA]: "500" }), m, 10 * 60_000), null);
});

test("a new bill inside the gap waits for the gap; after it, it goes", () => {
  const m = fb.newFastMemory();
  fb.noteTriggered(m, ALPHA, "501", 1_000_000);
  const base = baseOf({ [ALPHA]: "501" });
  assert.equal(fb.pickChangedCompany([ALPHA], tally("502", "1"), base, m, 1_000_000 + fb.FAST_MIN_GAP_MS - 1), null);
  assert.equal(fb.pickChangedCompany([ALPHA], tally("502", "1"), base, m, 1_000_000 + fb.FAST_MIN_GAP_MS).company, ALPHA);
});

test("both changed: the one started longest ago goes first (no company starves)", () => {
  const m = fb.newFastMemory();
  fb.noteTriggered(m, ALPHA, "400", 5_000_000);
  fb.noteTriggered(m, BETA, "200", 1_000_000);
  const pick = fb.pickChangedCompany([ALPHA, BETA], tally("501", "301"), baseOf({ [ALPHA]: "500", [BETA]: "300" }), m, 9_000_000);
  assert.equal(pick.company, BETA);
});

test("a check every 15 s, a minute's gap per company, a pause after each pass, a slower check when Tally is silent", () => {
  assert.equal(fb.FAST_CHECK_MS, 15_000);
  assert.ok(fb.FAST_MIN_GAP_MS >= 60_000);
  assert.ok(fb.FAST_REST_AFTER_PASS_MS > 0);
  assert.ok(fb.FAST_BACKOFF_MS >= 60_000);
});

// ------------------------------------------------------------ off switch

test("off switch: the setting false OR the flag file = off; anything else = on", () => {
  assert.equal(fb.fastBillsOn(true, false), true);
  assert.equal(fb.fastBillsOn(undefined, false), true);
  assert.equal(fb.fastBillsOn(false, false), false);
  assert.equal(fb.fastBillsOn(true, true), false);
});

test("the flag file is seen the moment it exists, and gone the moment it is removed", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fastbills-"));
  try {
    assert.equal(await fb.offFlagExists(dir), false);
    fs.writeFileSync(path.join(dir, fb.OFF_FLAG_FILE), "");
    assert.equal(await fb.offFlagExists(dir), true);
    fs.unlinkSync(path.join(dir, fb.OFF_FLAG_FILE));
    assert.equal(await fb.offFlagExists(dir), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});


test("fastBills.ts never talks to Tally", () => {
  assert.ok(!/tally\/|postTally|fetchCompanies|ENVELOPE|<TDL/i.test(fastSrc.replace(/\/\/.*$/gm, "")));
});

const fast = schedulerSrc.slice(schedulerSrc.indexOf("async function fastCheck("), schedulerSrc.indexOf("async function runWatched<T>("));

test("the fast check asks only the existing company-list question, once, with the quick timeout", () => {
  assert.equal((fast.match(/fetchCompanies\(/g) || []).length, 1);
  assert.ok(fast.includes("fetchCompanies(settings.ip, settings.port, QUICK_CHECK)"));
  assert.ok(!/postTallyRawXml|runWorkerTask|executeReadOnlyRequest/.test(fast));
});

test("the fast check never runs beside a pass, an order push or another check", () => {
  assert.ok(fast.indexOf("if (fastInFlight || tickInFlight || tickRunning || isWorkerTaskRunning()) return;") < fast.indexOf("fetchCompanies("));
  assert.ok(fast.indexOf("if (tickInFlight || tickRunning || isWorkerTaskRunning()) return;") > fast.indexOf("fetchCompanies("), "checked again after Tally answers");
  assert.ok(fast.indexOf('if (settings.syncType !== "automatic") return;') < fast.indexOf("fetchCompanies("), "manual sync: Tally is not asked");
  assert.ok(fast.indexOf("if (!on) return;") < fast.indexOf("fetchCompanies("), "switched off: Tally is not asked");
  assert.ok(fast.includes("await runAutomaticSync(changed.company"), "the same pass the tick runs");
  const tick = schedulerSrc.slice(schedulerSrc.indexOf("async function tick("), schedulerSrc.indexOf("async function tickOnce("));
  assert.ok(tick.includes("fastInFlight"), "the tick waits for a fast check too");
});

test("the 5-minute tick stays as it was (backstop)", () => {
  assert.ok(schedulerSrc.includes("timer = setInterval(() => void tick(logger), 60_000);"));
  assert.ok(schedulerSrc.includes("fastTimer = setInterval(() => void fastCheck(logger), FAST_CHECK_MS);"));
  assert.ok(schedulerSrc.includes("if (fastTimer) clearInterval(fastTimer);"));
});
