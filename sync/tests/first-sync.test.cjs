const test = require("node:test");
const assert = require("node:assert/strict");
const { tallyDay, firstDayToCopy } = require("../dist/main/sync/firstSync.js");

test("Tally's date forms are all understood, anything else is blank", () => {
  assert.equal(tallyDay("20240401"), "20240401");
  assert.equal(tallyDay("1-Apr-24"), "20240401");
  assert.equal(tallyDay("15-Jul-2023"), "20230715");
  assert.equal(tallyDay({ "#text": "20240401" }), "20240401");
  assert.equal(tallyDay("soon"), "");
  assert.equal(tallyDay(undefined), "");
});

test("the first copy starts at the company's own year, never before its books", () => {
  const today = new Date(2026, 1, 10);
  assert.equal(firstDayToCopy({ booksFrom: "20200401", yearStart: "20200401" }, false, today), "20250401");
  assert.equal(firstDayToCopy({ booksFrom: "20200101", yearStart: "20200101" }, false, today), "20260101");
  assert.equal(firstDayToCopy({ booksFrom: "20250901", yearStart: "20250401" }, false, today), "20250901");
  assert.equal(firstDayToCopy({ booksFrom: "20200401", yearStart: "20200401" }, true, today), "20200401");
  assert.equal(firstDayToCopy({ booksFrom: "", yearStart: "" }, false, today), "20250401");
});
