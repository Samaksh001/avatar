// Stopping a sync, and the batch size learning inside a run.
//
// The ceiling is the size of the ANSWER, about a thousand vouchers or nine
// megabytes, not the span of ALTERIDs requested. So raising the batch size
// cannot speed a sync up; it only guarantees the hundred-second recovery on
// every range. What does help is not paying that discovery cost repeatedly,
// which is what nextBatchSize() is for.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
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
    request.startsWith(".")
      ? loadTs(path.join(dir, `${request}.ts`).split(path.sep).join("/"))
      : originalRequire(request);
  wrapper._compile(js, wrapper.filename);
  loaded.set(relativePath, wrapper.exports);
  return wrapper.exports;
}

const cancellation = loadTs("src/main/sync/syncCancellation.ts");

// ---- stopping -------------------------------------------------------------

test("with no flag installed, nothing is ever reported as stopped", () => {
  cancellation.installStopFlag(null);
  assert.equal(cancellation.stopRequested(), false);
  assert.doesNotThrow(() => cancellation.throwIfStopped("nowhere"));
});

test("a stop set on one side is visible on the other, with no message pump", () => {
  // This is the whole reason for a shared buffer. The sync spends its life
  // awaiting a Tally response; a postMessage would not be read until that
  // await resolves, which is the wait the person is trying to escape.
  const { buffer, view } = cancellation.createStopFlag();
  cancellation.installStopFlag(buffer);

  assert.equal(cancellation.stopRequested(), false);
  cancellation.requestStopOn(view);
  assert.equal(cancellation.stopRequested(), true, "the reader did not see the writer's flag");
});

test("a checkpoint throws an error that identifies itself as a stop", () => {
  const { buffer, view } = cancellation.createStopFlag();
  cancellation.installStopFlag(buffer);
  cancellation.requestStopOn(view);

  let thrown = null;
  try { cancellation.throwIfStopped("between voucher batches"); } catch (error) { thrown = error; }
  assert.ok(thrown, "the checkpoint did not stop anything");
  assert.equal(cancellation.isSyncStopped(thrown), true);
  assert.match(thrown.message, /between voucher batches/);
});

test("a stop is told apart from a real failure, which is what protects a fresh sync", () => {
  // A fresh sync writes into a candidate database and promotes it only on
  // success. Reporting a stop as a failure would be harmless there but wrong
  // everywhere else; reporting a real failure as a stop would be dangerous.
  assert.equal(cancellation.isSyncStopped(new Error("Tally did not answer")), false);
  assert.equal(cancellation.isSyncStopped(null), false);
  assert.equal(cancellation.isSyncStopped(undefined), false);
  assert.equal(cancellation.isSyncStopped("stopped"), false);
  assert.equal(cancellation.isSyncStopped(new cancellation.SyncStoppedError("somewhere")), true);
  // Crossing a worker boundary turns the class into a plain object, so the
  // marker property has to carry the meaning too.
  assert.equal(cancellation.isSyncStopped({ stopped: true, message: "x" }), true);
});

test("installing a fresh flag clears a previous stop", () => {
  const first = cancellation.createStopFlag();
  cancellation.installStopFlag(first.buffer);
  cancellation.requestStopOn(first.view);
  assert.equal(cancellation.stopRequested(), true);

  // Every run gets its own buffer, so a stop cannot leak into the next sync.
  const second = cancellation.createStopFlag();
  cancellation.installStopFlag(second.buffer);
  assert.equal(cancellation.stopRequested(), false, "a previous run's stop leaked into a new one");
});

// ---- the batch size learning ----------------------------------------------
test("every voucher request is sized by the byte-based sizer, asked before each request", () => {
  const source = fs.readFileSync(path.join(root, "src/main/staged/stagedSync.ts"), "utf8");
  assert.doesNotMatch(source, /function nextBatchSize/);
  assert.match(source, /new VoucherBatchSizer\(/);
  assert.match(source, /while \(remaining\.length\) \{\s*throwIfStopped\("between voucher batches"\);\s*const take = takeAlterIdBatch\(remaining, sizer\.next\(\)/);
  assert.match(source, /const seen = voucherBatchObservation\(result, ids\.length\);\s*sizer\?\.observe\(seen\)/);
});
