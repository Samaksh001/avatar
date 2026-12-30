const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const built = ["dist"].map((dir) => path.join(__dirname, "..", dir, "main/godown/godownStock.js")).find((file) => fs.existsSync(file));
const G = require(built);

const REAL = `<ENVELOPE><BODY><DATA><COLLECTION>
<BATCH NAME="Primary Batch"><GODOWNNAME TYPE="String">Main Location</GODOWNNAME><BATCHNAME TYPE="String">Primary Batch</BATCHNAME><CLOSINGBALANCE TYPE="Quantity"> 120.00 pcs</CLOSINGBALANCE></BATCH>
<BATCH NAME="Primary Batch"><GODOWNNAME TYPE="String">Returns</GODOWNNAME><BATCHNAME TYPE="String">Primary Batch</BATCHNAME><CLOSINGBALANCE TYPE="Quantity"> 1.00 pcs</CLOSINGBALANCE></BATCH>
<BATCH NAME="Primary Batch"><GODOWNNAME TYPE="String">Shop</GODOWNNAME><BATCHNAME TYPE="String">Primary Batch</BATCHNAME><CLOSINGBALANCE TYPE="Quantity"> 5.00 pcs</CLOSINGBALANCE></BATCH>
</COLLECTION></DATA></BODY></ENVELOPE>`;

test("the item name goes to Tally as a QUOTED formula string, read-only", () => {
  const xml = G.itemBatchesXml("Alpha Electricals", "EXTENSION REEL 3WAY 5MTR", "t1");
  assert.match(xml, /<CHILDOF>"EXTENSION REEL 3WAY 5MTR"<\/CHILDOF>/);
  assert.match(xml, /<TALLYREQUEST>EXPORT<\/TALLYREQUEST>/);
  assert.match(xml, /<TYPE>Batch<\/TYPE>/);
  assert.doesNotMatch(xml, /IMPORT|TALLYMESSAGE|ACTION=/i);
});

test("a name Tally could misread is never sent (an unquoted name can take Tally down)", () => {
  assert.equal(G.itemBatchesXml("C", '1235 3/4" pipe w.collar', "x"), null);
  assert.equal(G.itemBatchesXml("C", " padded ", "x"), null);
  assert.equal(G.itemBatchesXml("C", "two\nlines", "x"), null);
  assert.equal(G.itemBatchesXml("C", "1234 Two Way Switch Q.Modular&#13;&#10;", "x"), null);
  assert.match(G.itemBatchesXml("C", "Plug & Socket <16A>", "x"), /<CHILDOF>"Plug &amp; Socket &lt;16A&gt;"<\/CHILDOF>/);
});

test("Tally's real answer reads as 120 + 1 + 5 = 126", () => {
  assert.deepEqual(G.parseItemBatches(REAL), { "Main Location": 120, "Returns": 1, Shop: 5 });
  assert.equal(G.firstQty(" -3 coil = 1500.00 mtr"), -3);
  assert.equal(G.firstQty(" 1,200.50 nos"), 1200.5);
});

const run = (items, answers, extra = {}) => G.readGodownStock({
  companyName: "Alpha", items,
  ask: async (xml) => { const name = xml.match(/<CHILDOF>"([^"]*)"/)[1]; const a = answers[name]; if (a instanceof Error) throw a; return a ?? "<ENVELOPE/>"; },
  pause: async () => {}, now: () => new Date("2026-11-15T15:00:00Z"), ...extra,
});

test("an item whose godowns add up to its stock gets its split; one that does not shows none", async () => {
  const r = await run([{ name: "A", closing: 126 }, { name: "B", closing: 50 }, { name: 'C"x', closing: 3 }], { A: REAL, B: REAL });
  assert.equal(r.ok, true);
  assert.deepEqual(r.snapshot.items.A, { "Main Location": 120, "Returns": 1, Shop: 5 });
  assert.equal(r.snapshot.items.B, undefined);
  assert.deepEqual(r.snapshot.mismatched, [{ name: "B", closing: 50, sum: 126 }]);
  assert.deepEqual(r.snapshot.skipped, ['C"x']);
  assert.deepEqual(r.snapshot.godowns, ["Main Location", "Returns", "Shop"]);
  assert.equal(r.snapshot.basis, "stock-summary");
});

test("a godown at zero is left out of the split", async () => {
  const zero = REAL.replace(" 1.00 pcs", " 0.00 pcs");
  const r = await run([{ name: "A", closing: 125 }], { A: zero });
  assert.deepEqual(r.snapshot.items.A, { "Main Location": 120, Shop: 5 });
});

test("one item Tally cannot answer does not stop the read ", async () => {
  let triesB = 0;
  const r = await G.readGodownStock({
    companyName: "Alpha", items: [{ name: "A", closing: 126 }, { name: "B", closing: 1 }, { name: "C", closing: 126 }],
    ask: async (xml) => { const n = xml.match(/<CHILDOF>"([^"]*)"/)[1]; if (n === "B") { triesB++; throw new Error("timeout"); } return REAL; },
    pause: async () => {},
  });
  assert.equal(r.ok, true);
  assert.ok(r.snapshot.items.A && r.snapshot.items.C, "the items after it were read");
  assert.deepEqual(r.snapshot.failed, ["B"]);
  assert.equal(triesB, 2, "asked once more at the end, not again and again");
});

test("an item that answers on the second try is kept", async () => {
  let first = true;
  const r = await G.readGodownStock({
    companyName: "Alpha", items: [{ name: "B", closing: 126 }, { name: "A", closing: 126 }],
    ask: async (xml) => { const n = xml.match(/<CHILDOF>"([^"]*)"/)[1]; if (n === "B" && first) { first = false; throw new Error("timeout"); } return REAL; },
    pause: async () => {},
  });
  assert.equal(r.ok, true);
  assert.ok(r.snapshot.items.B);
  assert.deepEqual(r.snapshot.failed, []);
});

test("three items in a row unanswered (Tally closed) pause the read and keep its progress", async () => {
  const items = ["A", "B", "C", "D", "E"].map((name) => ({ name, closing: 126 }));
  const r = await G.readGodownStock({
    companyName: "Alpha", items,
    ask: async (xml) => { const n = xml.match(/<CHILDOF>"([^"]*)"/)[1]; if (n === "A") return REAL; throw new Error("down"); },
    pause: async () => {},
  });
  assert.equal(r.ok, false);
  assert.match(r.reason, /3 items in a row/);
  assert.deepEqual(r.progress.done, ["A"]);
  assert.ok(r.progress.items.A);
});

test("a read cut short goes on from where it stopped, not from the start", async () => {
  const items = ["A", "B", "C"].map((name) => ({ name, closing: 126 }));
  const asked = [];
  const resume = { version: 1, company: "Alpha", startedAt: "2026-11-15T17:00:00Z", done: ["A", "B"], items: { A: { X: 126 }, B: { X: 126 } }, mismatched: [], skipped: [], failed: [], slow: [] };
  const r = await G.readGodownStock({ companyName: "Alpha", items, resume, ask: async (xml) => { asked.push(xml.match(/<CHILDOF>"([^"]*)"/)[1]); return REAL; }, pause: async () => {} });
  assert.deepEqual(asked, ["C"]);
  assert.equal(r.ok, true);
  assert.deepEqual(Object.keys(r.snapshot.items).sort(), ["A", "B", "C"]);
  assert.equal(r.snapshot.startedAt, "2026-11-15T17:00:00Z");
  assert.equal(r.snapshot.itemsAsked, 3);
});

test("another company's progress is never resumed", async () => {
  const resume = { version: 1, company: "BETA", startedAt: "2026-11-15T17:00:00Z", done: ["A"], items: { A: { X: 1 } }, mismatched: [], skipped: [], failed: [], slow: [] };
  const asked = [];
  await G.readGodownStock({ companyName: "Alpha", items: [{ name: "A", closing: 126 }], resume, ask: async (xml) => { asked.push(1); return REAL; }, pause: async () => {} });
  assert.equal(asked.length, 1);
});

test("progress is handed out every 100 items for saving", async () => {
  const items = Array.from({ length: 250 }, (_, i) => ({ name: "I" + i, closing: 126 }));
  const saved = [];
  await G.readGodownStock({ companyName: "S", items, ask: async () => REAL, pause: async () => {}, onProgress: (p) => saved.push(p.done.length) });
  assert.deepEqual(saved, [100, 200]);
});

// A fake clock: each answer takes the given number of ms.
async function timed(msPerItem, count) {
  const items = Array.from({ length: count }, (_, i) => ({ name: "I" + i, closing: 126 }));
  const pauses = [];
  const realNow = Date.now; let clock = 1e12;
  Date.now = () => clock;
  try {
    const r = await G.readGodownStock({ companyName: "S", items, ask: async () => { clock += msPerItem; return REAL; }, pause: async (ms) => { pauses.push(ms); } });
    return { r, pauses };
  } finally { Date.now = realNow; }
}

test("one slow item pauses 10 s for the people in Tally, then the read goes on", async () => {
  const { r, pauses } = await timed(3700, 1);
  assert.equal(r.ok, true);
  assert.deepEqual(r.snapshot.slow, [{ name: "I0", ms: 3700 }]);
  assert.ok(pauses.includes(10000));
});

test("many slow items never end the read; each one gets a pause", async () => {
  const { r, pauses } = await timed(3700, 8);
  assert.equal(r.ok, true);
  assert.equal(r.snapshot.slow.length, 8);
  assert.equal(pauses.filter((p) => p === 10000).length, 8);
});

test("quick items never pause longer than 25 ms", async () => {
  const { r, pauses } = await timed(50, 3);
  assert.equal(r.ok, true);
  assert.deepEqual([...new Set(pauses)], [25]);
});

test("a stop request (auto sync switched off) ends the read before the next item", async () => {
  let n = 0;
  const r = await run([{ name: "A", closing: 126 }, { name: "B", closing: 126 }], { A: REAL, B: REAL }, { shouldStop: () => n++ >= 1 });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "stopped");
  assert.deepEqual(r.progress.done, ["A"]);
});

test("a new read first refreshes the Stock Summary from the sync's thread (day-old totals leave sold items without a split)", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "src/main/sync/automaticSyncScheduler.ts"), "utf8");
  const body = src.slice(src.indexOf("async function refreshGodownStock"), src.indexOf("async function runAutomaticSync"));
  const totals = src.slice(src.indexOf("async function refreshStockTotals"), src.indexOf("function itemsInStock"));
  assert.ok(totals.includes('runWorkerTask<{ status: string; saved: number; error: string }>("stock-summary"'), "in the worker, never the window's thread");
  assert.ok(totals.includes('passRange("sweep", coverage.fromDate, new Date())'), "the same range a sweep uses, so the app's totals mean the same thing");
  assert.ok(body.indexOf("await refreshStockTotals(") > 0 && body.indexOf("await refreshStockTotals(") < body.indexOf("itemsInStock(companyName)"), "refreshed before the totals are read");
  assert.match(body, /if \(fresh\.status !== "success"\) \{[\s\S]*?return;/, "no fresh totals, no read: the previous figures stay");
  assert.ok(body.includes("if (!resume)"), "a read going on from saved progress keeps the totals its first part used");
  const staged = fs.readFileSync(path.join(__dirname, "..", "src/main/staged/stagedSync.ts"), "utf8");
  const fn = staged.slice(staged.indexOf("export async function runStockSummaryRefresh"), staged.indexOf("export async function runVoucherDateRangeSync"));
  assert.ok(fn.includes("await assertCompanyOpenInTally(input)"));
  assert.ok(fn.includes('runRequest(runId, input, "stock_summary", "stock_summary", "BASIC", buildStockSummaryXml(input.companyName, input.fromDate, input.toDate), { dateFrom: input.fromDate, dateTo: input.toDate, save: true, replace: true, requireNonEmpty: true })'), "exactly the sweep's request");
  assert.doesNotMatch(fn, /IMPORT|TALLYMESSAGE/);
  const worker = fs.readFileSync(path.join(__dirname, "..", "src/main/workers/syncWorker.ts"), "utf8");
  assert.ok(worker.includes('workerData.kind === "stock-summary"'));
});

test("the scheduler saves into mirror_meta (no new table)", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "src/main/sync/automaticSyncScheduler.ts"), "utf8");
  assert.match(src, /INSERT INTO mirror_meta \(key, value, updated_at\)/);
  assert.match(src, /runExclusiveMainProcessTallyTask\("godown stock"/);
  assert.ok(src.includes("retryOnTimeout: false, gapMs: daytime ? DAYTIME_GAP_MS : QUEUE_GAP_MS"));
  assert.ok(src.includes('"godown-progress.json"'), "progress is kept in a file next to the company database, not the mirror");
  assert.equal(G.QUEUE_GAP_MS, 200);
  assert.ok(fs.readFileSync(path.join(__dirname, "..", "src/main/tally/tallyClient.ts"), "utf8").includes("enqueueTallyRequest(() => postTallyRawXmlNow(ip, port, xml, options), options.gapMs ?? 1500)"));
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, "..", "src/main/godown/godownStock.ts"), "utf8"), /CREATE TABLE/);
  assert.ok(src.includes("FROM stock_summary_lines WHERE company_name = ? AND snapshot_date = (SELECT MAX(snapshot_date)"), "totals come from the Stock Summary, not the stale item masters");
});

const SNAP = { version: 1, company: "C", checkedAt: "old", basis: "stock-summary", skipped: [], slow: [], godowns: ["G1", "G2"], itemsAsked: 5,
  items: { same: { G1: 5 }, sold: { G1: 5, G2: 5 }, moved: { G1: 4 }, gone: { G2: 1 } }, mismatched: [{ name: "odd", closing: 7, sum: 6 }], failed: ["deaf"] };
const NOW = [["same", 5], ["sold", 8], ["moved", 4], ["fresh", 3], ["odd", 7], ["deaf", 2], ['3/4" pipe', 9]].map(([name, closing]) => ({ name, closing }));
test("moved = total changed, on a new voucher, or new in stock; never an unsafe name", () => {
  assert.deepEqual(G.movedItems(SNAP, NOW, ["moved", '3/4" pipe', "not in stock"]), ["sold", "moved", "fresh"]);
  assert.deepEqual(G.movedItems(SNAP, NOW.map((i) => i.name === "odd" ? { ...i, closing: 9 } : i), []), ["sold", "fresh", "odd"]);
});
test("new splits go in, sold-out items go, everything else stays", () => {
  const s = G.withReadItems(SNAP, { items: { sold: { G1: 8 }, fresh: { G3: 3 }, odd: { G1: 7 } } }, NOW, "new");
  assert.deepEqual(s.items, { same: { G1: 5 }, sold: { G1: 8 }, moved: { G1: 4 }, fresh: { G3: 3 }, odd: { G1: 7 } });
  assert.deepEqual([s.mismatched, s.failed, s.godowns, s.checkedAt], [[], ["deaf"], ["G1", "G3"], "new"]);
  assert.equal(SNAP.items.gone.G2, 1);
});
