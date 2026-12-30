const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const source = fs.readFileSync(path.join(__dirname, "..", "src", "main", "workers", "syncWorker.ts"), "utf8");

test("a fresh sync lets go of the live mirror before it opens its candidate", () => {
  const body = source.slice(source.indexOf("async function runFreshSync"));
  const close = body.indexOf("  closeDb();");
  assert.ok(close > 0 && close < body.indexOf("findReusableCandidate("), "closeDb() comes first");
  assert.ok(close < body.indexOf("setDbPathOverride(candidateDbPath(current))"));
});
