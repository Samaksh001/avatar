// The voucher batch sizer: evidence-based, asked before every request.
// A leaf module, so these run in plain node.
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

const { VoucherBatchSizer, VOUCHER_BATCH_LIMITS, takeAlterIdBatch } = loadTs("src/main/staged/voucherBatchSizer.ts");
const KB = 1024;
const MB = 1024 * KB;

test("heavy invoices settle near the 3 MB target instead of 25 MB", () => {
  const sizer = new VoucherBatchSizer();
  for (let i = 0; i < 10; i += 1) {
    const requested = sizer.next();
    sizer.observe({ requested, returned: requested, responseBytes: requested * 85 * KB, tallyMs: 2_000, outcome: "ok" });
  }
  const settled = sizer.next();
  assert.ok(settled * 85 * KB <= 3.1 * MB, `planned ${settled} vouchers, ${(settled * 85 * KB / MB).toFixed(1)} MB`);
  assert.ok(settled * 85 * KB >= 2 * MB, `planned only ${settled} vouchers`);
});

test("small receipts grow to the ceiling but never past it", () => {
  const sizer = new VoucherBatchSizer();
  for (let i = 0; i < 20; i += 1) {
    const requested = sizer.next();
    sizer.observe({ requested, returned: requested, responseBytes: requested * 4 * KB, tallyMs: 800, outcome: "ok" });
  }
  assert.equal(sizer.next(), VOUCHER_BATCH_LIMITS.ceiling);
});

test("it reacts to one heavy answer immediately and forgets it only slowly", () => {
  const sizer = new VoucherBatchSizer();
  for (let i = 0; i < 12; i += 1) {
    const requested = sizer.next();
    sizer.observe({ requested, returned: requested, responseBytes: requested * 4 * KB, tallyMs: 800, outcome: "ok" });
  }
  const before = sizer.next();
  const requested = sizer.next();
  sizer.observe({ requested, returned: requested, responseBytes: requested * 90 * KB, tallyMs: 20_000, outcome: "ok" });
  const after = sizer.next();
  assert.ok(after * 90 * KB <= VOUCHER_BATCH_LIMITS.maxBytes, `after a heavy answer it still planned ${(after * 90 * KB / MB).toFixed(1)} MB`);
  assert.ok(after < before / 5, `size went from ${before} to ${after}`);
  // One light answer does not throw the lesson away.
  const next = sizer.next();
  sizer.observe({ requested: next, returned: next, responseBytes: next * 4 * KB, tallyMs: 500, outcome: "ok" });
  assert.ok(sizer.next() <= after * 2, `jumped from ${after} to ${sizer.next()} on one light answer`);
});

test("a timeout or an oversized answer halves what was asked for", () => {
  const sizer = new VoucherBatchSizer(250, 200);
  sizer.observe({ requested: 200, returned: 0, responseBytes: 0, tallyMs: 90_000, outcome: "timed_out" });
  assert.equal(sizer.next(), 100);
  sizer.observe({ requested: 100, returned: 0, responseBytes: 30 * MB, tallyMs: 60_000, outcome: "too_large" });
  assert.equal(sizer.next(), 50);
  for (let i = 0; i < 20; i += 1) sizer.observe({ requested: 1, returned: 0, responseBytes: 0, tallyMs: 90_000, outcome: "timed_out" });
  assert.equal(sizer.next(), 1, "never below one voucher");
});

test("slow Tally caps the size even when the answer is small", () => {
  const sizer = new VoucherBatchSizer(250, 100);
  sizer.observe({ requested: 100, returned: 100, responseBytes: 100 * 5 * KB, tallyMs: 60_000, outcome: "ok" });
  assert.ok(sizer.next() <= 50, `planned ${sizer.next()} after 100 vouchers took a minute`);
});

test("a plain failure teaches nothing about size", () => {
  const sizer = new VoucherBatchSizer(250, 64);
  sizer.observe({ requested: 64, returned: 0, responseBytes: 0, tallyMs: 50, outcome: "failed" });
  assert.equal(sizer.next(), 64);
});

test("a requested ceiling below the evidence ceiling is respected", () => {
  const sizer = new VoucherBatchSizer(10, 40);
  assert.equal(sizer.next(), 10);
  sizer.observe({ requested: 10, returned: 10, responseBytes: 10 * KB, tallyMs: 10, outcome: "ok" });
  assert.equal(sizer.next(), 10);
});

test("taking a batch respects both the count and the ALTERID span", () => {
  assert.deepEqual(takeAlterIdBatch([1, 2, 3, 4, 5], 3, 1000), [1, 2, 3]);
  assert.deepEqual(takeAlterIdBatch([10, 20, 5000, 5001], 10, 1000), [10, 20]);
  assert.deepEqual(takeAlterIdBatch([7], 0, 1), [7], "always at least one");
  assert.deepEqual(takeAlterIdBatch([], 5, 10), []);
});
