const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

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
    request.startsWith(".") ? loadTs(path.join(dir, `${request}.ts`).split(path.sep).join("/")) : originalRequire(request);
  wrapper._compile(js, wrapper.filename);
  loaded.set(relativePath, wrapper.exports);
  return wrapper.exports;
}

const retention = loadTs("src/main/storage/debugRetention.ts");

// Run folders are ISO timestamps with the colons replaced, which is what makes
// a plain lexicographic sort a time order.
function stamp(minutesAgo) {
  return new Date(Date.now() - minutesAgo * 60_000).toISOString().replace(/:/g, "-");
}

function makeRun(debugDir, entity, name, bytes) {
  const dir = path.join(debugDir, "staged", entity, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "response.xml"), Buffer.alloc(bytes, 0x41));
  return dir;
}

function treeBytes(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    total += entry.isDirectory() ? treeBytes(full) : fs.statSync(full).size;
  }
  return total;
}

function tempDebug() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "avatar-debug-budget-"));
}

test("a tree already inside the budget is left completely alone", () => {
  const debugDir = tempDebug();
  for (let i = 0; i < 5; i++) makeRun(debugDir, "vouchers", stamp(100 - i), 1024);
  const before = treeBytes(debugDir);
  const result = retention.pruneCompanyDebug(debugDir, { maxTotalBytes: 10 * 1024 * 1024 });
  assert.equal(result.removed, 0);
  assert.equal(treeBytes(debugDir), before);
});

test("a few enormous runs are pruned even though the COUNT rule keeps them", () => {
  const debugDir = tempDebug();
  // Four runs, well inside "keep the last 12", and far outside any sane disk
  // budget. This is the exact shape a week of full syncs has.
  for (let i = 0; i < 4; i++) makeRun(debugDir, "vouchers", stamp(40 - i * 10), 400 * 1024);

  const budget = 900 * 1024;
  const result = retention.pruneCompanyDebug(debugDir, { keepRuns: 12, maxAgeDays: 365, maxTotalBytes: budget });
  assert.ok(result.removed > 0, "the count rule kept everything and nothing enforced the disk");
  assert.ok(treeBytes(debugDir) <= budget || fs.readdirSync(path.join(debugDir, "staged", "vouchers")).length === 2,
    `tree is ${treeBytes(debugDir)} bytes against a budget of ${budget}`);
});

test("the oldest go first, so what survives is the most recent diagnosis", () => {
  const debugDir = tempDebug();
  const oldest = stamp(400);
  const middle = stamp(200);
  const newest = stamp(10);
  const newer = stamp(5);
  for (const [name, size] of [[oldest, 400 * 1024], [middle, 400 * 1024], [newest, 400 * 1024], [newer, 400 * 1024]]) {
    makeRun(debugDir, "vouchers", name, size);
  }

  retention.pruneCompanyDebug(debugDir, { keepRuns: 12, maxAgeDays: 365, maxTotalBytes: 900 * 1024 });
  const left = fs.readdirSync(path.join(debugDir, "staged", "vouchers"));
  assert.ok(left.includes(newer), "the newest run was deleted");
  assert.ok(left.includes(newest), "the second newest run was deleted");
  assert.ok(!left.includes(oldest), "the oldest run survived while newer ones were considered");
});

test("the newest runs survive even when one of them alone exceeds the budget", () => {
  // A single full sync can be bigger than the whole budget. Deleting the run
  // somebody is about to open, to satisfy a number, would be the wrong trade.
  const debugDir = tempDebug();
  makeRun(debugDir, "vouchers", stamp(100), 100 * 1024);
  makeRun(debugDir, "vouchers", stamp(2), 5 * 1024 * 1024);

  retention.pruneCompanyDebug(debugDir, { keepRuns: 12, maxAgeDays: 365, maxTotalBytes: 1024 });
  const left = fs.readdirSync(path.join(debugDir, "staged", "vouchers"));
  assert.equal(left.length, 2, "the always-keep floor was breached");
});

test("the budget is counted across entity types, not per type", () => {
  // The tree is debug/staged/<entity>/<run>. Six entity types each just under
  // a per-type limit would still fill a disk, so the ceiling has to be for the
  // whole company.
  const debugDir = tempDebug();
  for (const entity of ["vouchers", "ledgers", "stock_items", "voucher_items"]) {
    for (let i = 0; i < 3; i++) makeRun(debugDir, entity, stamp(90 - i * 5), 300 * 1024);
  }
  const before = treeBytes(debugDir);
  assert.ok(before > 3 * 1024 * 1024, `fixture is only ${before} bytes`);

  const result = retention.pruneCompanyDebug(debugDir, { keepRuns: 12, maxAgeDays: 365, maxTotalBytes: 1024 * 1024 });
  assert.ok(result.removed > 0, "nothing was pruned, so the budget is being applied per entity type");
  assert.ok(treeBytes(debugDir) < before, "the tree did not shrink");
});

test("the default ceiling is a real number, and generous enough to diagnose with", () => {
  assert.equal(typeof retention.DEFAULT_MAX_TOTAL_BYTES, "number");
  assert.ok(retention.DEFAULT_MAX_TOTAL_BYTES >= 512 * 1024 * 1024, "too small to hold one full sync's dumps");
  assert.ok(retention.DEFAULT_MAX_TOTAL_BYTES <= 4 * 1024 * 1024 * 1024, "large enough to be the disk problem again");
});

test("a missing or empty debug folder is not an error", () => {
  const debugDir = tempDebug();
  assert.doesNotThrow(() => retention.pruneCompanyDebug(debugDir, { maxTotalBytes: 1024 }));
  assert.doesNotThrow(() => retention.pruneCompanyDebug(path.join(debugDir, "not-there"), { maxTotalBytes: 1024 }));
});
