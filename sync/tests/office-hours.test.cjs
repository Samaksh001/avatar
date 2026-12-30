const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const built = ["dist"].map((dir) => path.join(__dirname, "..", dir, "main/sync/officeHours.js")).find((file) => fs.existsSync(file));
const O = require(built);
const at = (h) => new Date(2026, 10, 16, h, 30);

test("during office hours: small requests, breaks, two days at a time, and limits on slow or bad answers", () => {
  for (const h of [8, 12, 20]) assert.deepEqual(O.officeHoursGentle(at(h)), { voucherCeiling: 20, voucherPaceMs: 2000, voucherListDays: 2, slowAnswerMs: 20_000, badAnswerLimit: 4 });
});

test("at night the usual limits apply", () => {
  for (const h of [21, 23, 2, 7]) assert.deepEqual(O.officeHoursGentle(at(h)), {});
});

test("the office hours can be changed, also to hours past midnight or to none", () => {
  const gentle = (h, from, to) => Object.keys(O.officeHoursGentle(at(h), { from, to })).length > 0;
  assert.deepEqual([9, 10, 17, 18].map((h) => gentle(h, 10, 18)), [false, true, true, false]);
  assert.deepEqual([21, 22, 3, 6].map((h) => gentle(h, 22, 6)), [false, true, true, false]);
  assert.equal(gentle(12, 9, 9), false);
});

test("two days at a time up to today, later days together, nothing missed or read twice", () => {
  assert.deepEqual(O.gentleRanges("20261226", "20270112", 2, "20261229"), [
    { fromDate: "20261226", toDate: "20261227" }, { fromDate: "20261228", toDate: "20261229" }, { fromDate: "20261230", toDate: "20270112" }]);
  assert.deepEqual(O.gentleRanges("20261227", "20270112", 2, "20261229").map((r) => r.fromDate + "-" + r.toDate), ["20261227-20261228", "20261229-20261229", "20261230-20270112"]);
  assert.deepEqual(O.gentleRanges("20261229", "20261229", 2, "20261229"), [{ fromDate: "20261229", toDate: "20261229" }]);
  assert.deepEqual(O.gentleRanges("20270227", "20270301", 2, "20270310"), [{ fromDate: "20270227", toDate: "20270228" }, { fromDate: "20270301", toDate: "20270301" }]);
});

test("one slow answer, or the fourth incomplete one, ends the pass; at night nothing does", () => {
  const slow = new O.TallyStrain(O.officeHoursGentle(at(12)));
  slow.observe(19_000, true); assert.equal(slow.reason(), "");
  slow.observe(217_000, true); assert.match(slow.reason(), /217 seconds/);
  const bad = new O.TallyStrain(O.officeHoursGentle(at(12)));
  for (let i = 0; i < 3; i++) bad.observe(900, false);
  assert.equal(bad.reason(), "");
  bad.observe(900, false); assert.match(bad.reason(), /4 incomplete/);
  const night = new O.TallyStrain(O.officeHoursGentle(at(23)));
  for (let i = 0; i < 50; i++) night.observe(400_000, false);
  assert.equal(night.reason(), "");
});

test("the scheduler rests after a bad pass, keeps half an hour between passes, and leaves the full check alone", () => {
  const sched = fs.readFileSync(path.join(__dirname, "..", "src/main/sync/automaticSyncScheduler.ts"), "utf8");
  assert.equal(sched.split("restIfOfficeHours(logger, companyName);").length - 1, 2);
  assert.equal(sched.split("Date.now() < restUntil").length - 1, 2);
  assert.match(sched, /OFFICE_COMPANY_GAP_MS : 0/);
  assert.equal(O.OFFICE_COMPANY_GAP_MS, 30 * 60_000);
  // An app order never stops a pass (tests/order-between-reads.test.cjs).
  assert.doesNotMatch(sched, /SteppedAside/);
  assert.match(sched, /pass === "sweep" \? \{ voucherListDays: undefined/);
});

test("the scheduler passes it on, and the voucher loop uses both", () => {
  const sched = fs.readFileSync(path.join(__dirname, "..", "src/main/sync/automaticSyncScheduler.ts"), "utf8");
  assert.match(sched, /\.\.\.gentleNow\(\)/);
  assert.match(sched, /officeHoursGentle\(new Date\(\), \{ from: settings\.officeFrom, to: settings\.officeTo \}\)/);
  const staged = fs.readFileSync(path.join(__dirname, "..", "src/main/staged/stagedSync.ts"), "utf8");
  assert.ok(staged.includes("new VoucherBatchSizer(input.voucherCeiling || input.batchSize || DEFAULT_ALTER_ID_RANGE)"));
  assert.ok(staged.includes("await pace(input.voucherPaceMs ?? 750)"));
});
