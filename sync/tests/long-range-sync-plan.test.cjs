// Run: node --test tests/long-range-sync-plan.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(path.join(root, "src/main/staged/stagedSync.ts"), "utf8");

// stagedSync.ts pulls in the database, Tally HTTP and the worker threads, none
// of which belong in a planning test. The range helpers are pure arithmetic on
// YYYYMMDD strings, so they are extracted and compiled on their own -- the
// real source text, not a paraphrase of it.
// TypeScript's own parser finds the function, rather than brace counting.
// Counting braces looked fine and was wrong: monthRanges RETURNS
// `Array<{ fromDate: string; toDate: string }>`, so the first `{` after the
// name belongs to the type annotation, not the body, and the extract stopped
// after 98 characters of signature.
const ast = ts.createSourceFile("stagedSync.ts", source, ts.ScriptTarget.ES2020, true);
function extract(name) {
  for (const node of ast.statements) {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) return node.getText(ast);
  }
  assert.fail(`${name} is no longer a top-level function in stagedSync.ts`);
}

const helpers = ["parseDate", "toTallyDate", "addDays", "monthRanges", "splitRange", "voucherCheckpointKey"]
  .map((name) => extract(name))
  .join("\n");
const compiled = ts.transpileModule(`${helpers}\nmodule.exports = { monthRanges, splitRange, voucherCheckpointKey, parseDate, toTallyDate };`, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const plan = (() => { const m = { exports: {} }; new Function("module", "exports", compiled)(m, m.exports); return m.exports; })();

const FROM = "20230401";
const TO = "20260930";

test("the whole range is covered, with no gap and no overlap", () => {
  const ranges = plan.monthRanges(FROM, TO);
  assert.equal(ranges[0].fromDate, FROM, "the first window does not start where the user asked");
  assert.equal(ranges[ranges.length - 1].toDate, TO, "the last window does not end where the user asked");
  for (let i = 1; i < ranges.length; i++) {
    const previousEnd = plan.parseDate(ranges[i - 1].toDate);
    const thisStart = plan.parseDate(ranges[i].fromDate);
    const dayAfter = new Date(previousEnd.getFullYear(), previousEnd.getMonth(), previousEnd.getDate() + 1);
    assert.equal(plan.toTallyDate(thisStart), plan.toTallyDate(dayAfter),
      `window ${i} starts at ${ranges[i].fromDate}, which leaves a gap or an overlap after ${ranges[i - 1].toDate}`);
  }
});

test("forty-two months produce forty-two windows", () => {
  assert.equal(plan.monthRanges(FROM, TO).length, 42);
});

test("every window is a real calendar month, so a month boundary is never split", () => {
  const ranges = plan.monthRanges(FROM, TO);
  for (const range of ranges) {
    assert.equal(range.fromDate.slice(6), "01", `${range.fromDate} is not the first of a month`);
    const end = plan.parseDate(range.toDate);
    const nextDay = new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1);
    assert.equal(nextDay.getDate(), 1, `${range.toDate} is not the last day of its month`);
  }
});

test("February is handled, leap year included", () => {
  const ranges = plan.monthRanges(FROM, TO);
  const febs = ranges.filter((r) => r.fromDate.slice(4, 6) === "02").map((r) => r.toDate);
  assert.deepEqual(febs, ["20240229", "20250228", "20260228"], "February's length is being guessed rather than computed");
});

test("each window carries its own checkpoint, so a long run resumes instead of restarting", () => {
  const ranges = plan.monthRanges(FROM, TO);
  const keys = ranges.map((r) => plan.voucherCheckpointKey(r));
  assert.equal(new Set(keys).size, keys.length, "two windows share a checkpoint key, so one would be skipped on resume");
  assert.match(keys[0], /^vouchers:20230401-20230430$/);
});

test("a window is split further when a month is too wide for one request", () => {
  // The fetch path narrows a range that Tally will not serve in one go. The
  // property that matters is the same one as above: still contiguous, still
  // no overlap, still ending exactly where it was asked to.
  const split = plan.splitRange("20230401", "20230430", 7);
  assert.equal(split[0].fromDate, "20230401");
  assert.equal(split[split.length - 1].toDate, "20230430");
  for (let i = 1; i < split.length; i++) {
    const previousEnd = plan.parseDate(split[i - 1].toDate);
    const dayAfter = new Date(previousEnd.getFullYear(), previousEnd.getMonth(), previousEnd.getDate() + 1);
    assert.equal(split[i].fromDate, plan.toTallyDate(dayAfter));
  }
});

test("the range the user asked for is the range that gets planned, not a default", () => {
  const ranges = plan.monthRanges(FROM, TO);
  assert.ok(ranges.some((r) => r.fromDate.startsWith("2023")), "no 2023 window was planned at all");
  assert.equal(ranges.filter((r) => r.fromDate.startsWith("2023")).length, 9, "April to December 2023 is nine months");
  assert.equal(ranges.filter((r) => r.fromDate.startsWith("2024")).length, 12);
  assert.equal(ranges.filter((r) => r.fromDate.startsWith("2025")).length, 12);
  assert.equal(ranges.filter((r) => r.fromDate.startsWith("2026")).length, 9, "January to September 2026 is nine months");
});

test("what a 2023 coverage row then costs the automatic sweep, stated rather than discovered", () => {
  const scheduler = fs.readFileSync(path.join(root, "src/main/sync/syncPassPlan.ts"), "utf8");
  assert.match(scheduler, /const RECENT_WINDOW_DAYS = \d+/, "the recent window is no longer a constant");
  assert.match(scheduler, /const FULL_SWEEP_HOURS = \d+/, "the sweep beat is no longer a constant");
  const recent = Number(scheduler.match(/const RECENT_WINDOW_DAYS = (\d+)/)[1]);
  const sweep = Number(scheduler.match(/const FULL_SWEEP_HOURS = (\d+)/)[1]);
  assert.ok(recent <= 90, `the ordinary five-minute cycle reads ${recent} days, which is no longer a recent window`);
  assert.ok(sweep >= 1, "the full sweep would run on every tick, which is what the recent window exists to avoid");
  assert.match(scheduler, /start > coverageStart \? start : coverageStart/,
    "the recent window no longer takes the LATER of itself and the coverage start");
});
