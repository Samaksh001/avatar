const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");
function loadTs(relativePath) {
  const source = fs.readFileSync(path.join(root, relativePath), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const wrapper = new Module(relativePath, null);
  wrapper.filename = path.join(root, relativePath);
  wrapper._compile(js, wrapper.filename);
  return wrapper.exports;
}

const { displayStatusFor, isTerminalStatus, phaseFor, NOT_RESPONDING_AFTER_MS } = loadTs("src/main/export/syncJobStatus.ts");
const now = Date.parse("2026-09-13T08:15:00.000Z");
const ago = (ms) => new Date(now - ms).toISOString();

test("a failed job reads Failed, whatever its last progress line said", () => {
  const job = { status: "failed", progress: { entityType: "reconciliation", stage: "Validating mirror", percent: 96 }, heartbeatAt: ago(6 * 3600_000) };
  assert.equal(displayStatusFor(job, now), "Failed");
});

test("a running job whose heartbeat stopped is Not responding, never Running", () => {
  assert.equal(displayStatusFor({ status: "running", progress: { entityType: "vouchers" }, heartbeatAt: ago(NOT_RESPONDING_AFTER_MS + 1) }, now), "Not responding");
  assert.equal(displayStatusFor({ status: "running", progress: { entityType: "vouchers" }, heartbeatAt: ago(4_000) }, now), "Running");
});

test("every final result has its own word", () => {
  assert.equal(displayStatusFor({ status: "success" }, now), "Completed");
  assert.equal(displayStatusFor({ status: "partial" }, now), "Completed with problems");
  assert.equal(displayStatusFor({ status: "cancelled" }, now), "Cancelled");
  assert.equal(displayStatusFor({ status: "queued" }, now), "Queued");
  for (const status of ["success", "partial", "failed", "cancelled"]) assert.equal(isTerminalStatus(status), true);
  for (const status of ["queued", "running"]) assert.equal(isTerminalStatus(status), false);
});

test("Stop pressed shows Stopping, except during the handover, which finishes safely", () => {
  const fresh = ago(1_000);
  assert.equal(displayStatusFor({ status: "running", progress: { entityType: "vouchers" }, heartbeatAt: fresh, stopRequestedAt: fresh }, now), "Stopping");
  assert.equal(displayStatusFor({ status: "running", progress: { entityType: "promotion" }, heartbeatAt: fresh, stopRequestedAt: fresh }, now), "Finishing safe handover");
  assert.equal(displayStatusFor({ status: "running", progress: { entityType: "promotion" }, heartbeatAt: fresh }, now), "Finishing safe handover");
});

test("waiting for Tally to come free is its own state", () => {
  assert.equal(displayStatusFor({ status: "running", progress: { entityType: "waiting-for-tally" }, heartbeatAt: ago(2_000) }, now), "Waiting for Tally");
});

test("progress maps onto the phases a run is timed by", () => {
  assert.equal(phaseFor({ entityType: "vouchers", status: "running" }), "vouchers");
  assert.equal(phaseFor({ entityType: "reports", status: "running" }), "balances");
  assert.equal(phaseFor({ entityType: "reconciliation", status: "running" }), "validation");
  assert.equal(phaseFor({ entityType: "promotion", status: "running" }), "handover");
  assert.equal(phaseFor({ entityType: "complete", status: "success" }), "done");
});
