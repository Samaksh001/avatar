const test = require("node:test");
const assert = require("node:assert/strict");

const {
  allSyncStatusesSucceeded,
  assertValidSyncRange,
  isExactVoucherType,
  isValidTallyDate,
  normalizedVoucherType
} = require("../dist/main/staged/syncSafety.js");

const validInput = {
  ip: "localhost",
  port: 9000,
  companyName: "Test Company",
  fromDate: "20260401",
  toDate: "20260605",
  batchSize: 10000
};

test("validates real Tally calendar dates", () => {
  assert.equal(isValidTallyDate("20240229"), true);
  assert.equal(isValidTallyDate("20230229"), false);
  assert.equal(isValidTallyDate("20261301"), false);
  assert.equal(isValidTallyDate("20260431"), false);
  assert.equal(isValidTallyDate("2026-04-01"), false);
});

test("accepts a valid bounded sync request", () => {
  assert.doesNotThrow(() => assertValidSyncRange(validInput));
});

test("rejects reversed, invalid, and unsafe sync ranges", () => {
  assert.throws(
    () => assertValidSyncRange({ ...validInput, fromDate: "20260606", toDate: "20260605" }),
    /on or before/
  );
  assert.throws(() => assertValidSyncRange({ ...validInput, port: 0 }), /port/);
  assert.throws(() => assertValidSyncRange({ ...validInput, batchSize: 10001 }), /10000/);
  assert.throws(() => assertValidSyncRange({ ...validInput, companyName: "" }), /company/);
});

test("promotes checkpoints only when every batch succeeded", () => {
  assert.equal(allSyncStatusesSucceeded(["success"]), true);
  assert.equal(allSyncStatusesSucceeded(["success", "success"]), true);
  assert.equal(allSyncStatusesSucceeded([]), false);
  assert.equal(allSyncStatusesSucceeded(["success", "partial"]), false);
  assert.equal(allSyncStatusesSucceeded(["success", "skipped"]), false);
  assert.equal(allSyncStatusesSucceeded(["success", "failed"]), false);
});

test("normalizes voucher labels but never conflates Sales and Sales Order", () => {
  assert.equal(normalizedVoucherType("  SALES   ORDER "), "sales order");
  assert.equal(isExactVoucherType("Sales", " sales "), true);
  assert.equal(isExactVoucherType("Sales Order", "Sales"), false);
  assert.equal(isExactVoucherType("Credit Note", "Credit Note"), true);
  assert.equal(isExactVoucherType("Debit Note", "Credit Note"), false);
});
