// Run after compiling: node --test tests/sync-pass-plan.test.cjs
// Runs against dist: npm run build first.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const built = ["dist"].map((dir) => path.join(__dirname, "..", dir, "main/sync/syncPassPlan.js")).find((file) => fs.existsSync(file));
const plan = require(built);

const at = (y, m, d, h = 12, min = 0) => new Date(y, m - 1, d, h, min);
const minutesBefore = (date, minutes) => new Date(date.getTime() - minutes * 60_000).toISOString();
const base = (over = {}) => ({ quick: "500", wide: "500", wideAt: "", sweep: "500/90", ...over });
const nums = (vch, mst = "90") => ({ vch, both: `${vch}/${mst}` });
// Noon on a working day, swept an hour ago, wide pass ten minutes ago.
const noon = at(2026, 10, 14, 12);
const clock = (over = {}) => ({ at: noon, lastSweepAt: minutesBefore(noon, 60), lastSweepTryMs: 0, ...over });
const fresh = (over = {}) => base({ wideAt: minutesBefore(noon, 10), ...over });

test("nothing typed since the last pass: Tally is asked nothing more", () => {
  assert.equal(plan.choosePass(nums("500"), fresh(), clock(), false), null);
});

test("something typed: the quick pass, not the 45-day one", () => {
  assert.equal(plan.choosePass(nums("501"), fresh(), clock(), false), "quick");
});

test("the 45-day pass runs every two hours in the office day, hourly after it, and only when something changed", () => {
  assert.equal(plan.choosePass(nums("501"), base({ wideAt: minutesBefore(noon, 61) }), clock(), false), "quick");
  const twoHours = base({ wideAt: minutesBefore(noon, 121) });
  assert.equal(plan.choosePass(nums("501"), twoHours, clock(), false), "wide");
  assert.equal(plan.choosePass(nums("500"), twoHours, clock(), false), null, "no change since the last wide pass: nothing to read");
  const nine = at(2026, 10, 14, 21);
  const evening = { at: nine, lastSweepAt: minutesBefore(nine, 60), lastSweepTryMs: 0 };
  assert.equal(plan.choosePass(nums("501"), base({ wideAt: minutesBefore(nine, 61) }), evening, false), "wide");
});

test("a back-dated entry seen only by the quick pass is still read by the next 45-day pass", () => {
  // 10:05 the quick pass ran on 501 (the entry was dated a month ago, outside
  // its few days). Nothing else is typed. The wide pass must still run.
  const afterQuick = base({ quick: "501", wide: "500", wideAt: minutesBefore(noon, 121) });
  assert.equal(plan.choosePass(nums("501"), afterQuick, clock(), false), "wide");
});

test("the full check never starts during working hours on the six-hour beat", () => {
  const sevenHours = clock({ lastSweepAt: minutesBefore(noon, 7 * 60) });
  assert.notEqual(plan.choosePass(nums("501", "91"), fresh(), sevenHours, false), "sweep");
});

test("after hours it runs, but only if something changed since the last one", () => {
  const nine = at(2026, 10, 14, 21);
  const night = { at: nine, lastSweepAt: minutesBefore(nine, 7 * 60), lastSweepTryMs: 0 };
  const quiet = base({ wideAt: minutesBefore(nine, 10) });
  assert.equal(plan.choosePass(nums("501", "90"), quiet, night, false), "sweep", "a voucher changed");
  assert.equal(plan.choosePass(nums("500", "91"), quiet, night, false), "sweep", "a master changed");
  assert.equal(plan.choosePass(nums("500", "90"), quiet, night, false), null, "nothing changed: no full check");
});

test("a PC whose Tally is closed every night still gets one full check a day", () => {
  const dayOld = clock({ lastSweepAt: minutesBefore(noon, 25 * 60) });
  assert.notEqual(plan.choosePass(nums("501"), fresh(), dayOld, false), "sweep", "not at a busy noon");
  const seven = at(2026, 10, 14, 19);
  const evening = { at: seven, lastSweepAt: minutesBefore(seven, 25 * 60), lastSweepTryMs: 0 };
  assert.equal(plan.choosePass(nums("501"), base({ wideAt: minutesBefore(seven, 10) }), evening, false), "sweep", "at 19:00");
  const missed = clock({ lastSweepAt: minutesBefore(noon, 37 * 60) });
  assert.equal(plan.choosePass(nums("501"), fresh(), missed, false), "sweep", "an evening missed: the next day at any hour");
});

test("a full check that failed is retried after an hour, not every cycle and not six hours later", () => {
  const nine = at(2026, 10, 14, 21);
  const swept = minutesBefore(nine, 7 * 60);
  const quiet = base({ wideAt: minutesBefore(nine, 10) });
  assert.notEqual(plan.choosePass(nums("501"), quiet, { at: nine, lastSweepAt: swept, lastSweepTryMs: nine.getTime() - 30 * 60_000 }, false), "sweep");
  assert.equal(plan.choosePass(nums("501"), quiet, { at: nine, lastSweepAt: swept, lastSweepTryMs: nine.getTime() - 61 * 60_000 }, false), "sweep");
});

test("when Tally's numbers cannot be read, the clock decides -- never 'nothing'", () => {
  assert.equal(plan.choosePass(null, fresh(), clock(), false), "quick");
  assert.equal(plan.choosePass(null, base({ wideAt: minutesBefore(noon, 121) }), clock(), false), "wide");
  assert.equal(plan.choosePass(null, fresh(), clock({ lastSweepAt: minutesBefore(noon, 37 * 60) }), false), "sweep");
});

test("Sync now reads at least the last 45 days even when nothing changed", () => {
  assert.equal(plan.choosePass(nums("500"), fresh(), clock(), true), "wide");
});

test("the dates each pass reads", () => {
  const day = at(2026, 10, 14);
  assert.deepEqual(plan.passRange("quick", "20250401", day), { fromDate: "20261011", toDate: "20261028" }, "office day: three days back");
  assert.deepEqual(plan.passRange("quick", "20250401", at(2026, 10, 14, 22)), { fromDate: "20261007", toDate: "20261028" }, "at night: seven");
  assert.deepEqual(plan.passRange("wide", "20250401", day), { fromDate: "20260830", toDate: "20261028" });
  assert.deepEqual(plan.passRange("sweep", "20250401", day), { fromDate: "20260401", toDate: "20261028" });
  assert.equal(plan.passRange("sweep", "20250401", at(2027, 5, 20)).fromDate, "20260401", "April-June: last year too");
  assert.equal(plan.passRange("sweep", "20250401", at(2027, 7, 1)).fromDate, "20270401");
  assert.equal(plan.passRange("sweep", "20250401", at(2027, 1, 15)).fromDate, "20260401");
  assert.equal(plan.passRange("wide", "20261001", day).fromDate, "20261001", "never before the verified coverage");
});

test("baselines move only for what a pass actually read", () => {
  const prior = base({ wideAt: "earlier" });
  assert.deepEqual(plan.baselinesAfter("quick", nums("510", "95"), prior, "T"), { ...prior, quick: "510" });
  assert.deepEqual(plan.baselinesAfter("wide", nums("510", "95"), prior, "T"), { ...prior, quick: "510", wide: "510", wideAt: "T" });
  assert.deepEqual(plan.baselinesAfter("sweep", nums("510", "95"), prior, "T"), { quick: "510", wide: "510", wideAt: "T", sweep: "510/95" });
  assert.deepEqual(plan.baselinesAfter("quick", null, prior, "T"), prior, "unknown numbers are never saved");
});
