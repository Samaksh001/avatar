const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const built = ["dist"].map((dir) => path.join(__dirname, "..", dir, "main/sync/automaticSyncScheduler.js")).find((file) => fs.existsSync(file));
const { splitByOpen } = require(built);

test("the company that is not open is set aside, the open ones go on", () => {
  assert.deepEqual(
    splitByOpen(["Alpha Electricals", "Beta Pipes Old Books", "Beta Pipes"], ["Alpha Electricals", "Beta Pipes"]),
    { ready: ["Alpha Electricals", "Beta Pipes"], notOpen: ["Beta Pipes Old Books"] }
  );
});

test("names match as Tally writes them, ignoring case and outer spaces; a near name does not count", () => {
  assert.deepEqual(splitByOpen(["Beta Pipes"], [" beta pipes "]).ready, ["Beta Pipes"]);
  assert.deepEqual(splitByOpen(["Beta Pipes"], ["Beta Pipes Old Books"]).notOpen, ["Beta Pipes"]);
});

test("Tally with nothing open: every company waits", () => {
  assert.deepEqual(splitByOpen(["A", "B"], []), { ready: [], notOpen: ["A", "B"] });
});

test("the tick asks Tally once, and only when some company is due", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "src/main/sync/automaticSyncScheduler.ts"), "utf8");
  const tick = src.slice(src.indexOf("async function tick("), src.indexOf("export function splitByOpen"));
  assert.ok(tick.indexOf("if (!nextCompanyDue(companies, frequency)) return;") < tick.indexOf("fetchCompanies("), "nothing due, Tally is not asked");
  assert.equal((tick.match(/fetchCompanies\(/g) || []).length, 1);
  assert.ok(tick.includes("const companyName = nextCompanyDue(ready, frequency);"), "the turn goes to an open company");
  assert.ok(tick.includes("notOpenLogged.has(name)"), "a closed company is logged once, not every few minutes");
});
