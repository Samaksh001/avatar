// How the voucher fetch behaves against Tally's real constraints, proved
// against a fake Tally that has them:
//
//   * it serves ONE request at a time, and anything sent while it is busy
//     waits in line -- including the tiny "List of Companies" probe;
//   * a request the client gives up on is NOT cancelled: Tally keeps working
//     on it for as long as it would have.
//
// Voucher bodies come from tests/fixtures/voucher-template.xml: the structure
// of a real sales invoice with every value replaced.
//
// Run under Electron's node (the fetch writes to SQLite):
//   npm run test:promotion
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const Module = require("node:module");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), "avatar-fetch-recovery-"));
Object.assign(process.env, {
  AVATAR_SYNC_DATA_ROOT: dataRoot,
  AVATAR_SYNC_PACING_SCALE: "0",
  AVATAR_SYNC_TALLY_QUEUE_GAP_MS: "0",
  AVATAR_SYNC_TALLY_DATA_TIMEOUT_MS: "700",
  AVATAR_SYNC_TALLY_INDEX_TIMEOUT_MS: "700",
  AVATAR_SYNC_TALLY_FREE_PROBE_INTERVAL_MS: "100",
  AVATAR_SYNC_TALLY_FREE_PROBE_TIMEOUT_MS: "250",
  AVATAR_SYNC_TALLY_FREE_WAIT_MS: "10000"
});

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
  loaded.set(relativePath, wrapper.exports);
  wrapper._compile(js, wrapper.filename);
  loaded.set(relativePath, wrapper.exports);
  return wrapper.exports;
}

const database = loadTs("src/main/db/database.ts");
const staged = loadTs("src/main/staged/stagedSync.ts");
const TEMPLATE = fs.readFileSync(path.join(__dirname, "fixtures", "voucher-template.xml"), "utf8");
const COMPANY = "Fake Tally Co";

// An edited voucher keeps its GUID, master id and number in Tally; only its
// ALTERID moves on. guidId says which voucher this is a version of.
function voucherXml(alterId, paddingBytes, guidId = alterId) {
  return TEMPLATE
    .split("{{ALTERID}}").join(` ${alterId}`)
    .split("{{MASTERID}}").join(` ${guidId + 100000}`)
    .split("{{GUID}}").join(`fake-guid-${guidId}`)
    .split("{{NUMBER}}").join(`T/${guidId}`)
    .split("{{PADDING}}").join("x".repeat(paddingBytes));
}

// A Tally that works on one request at a time and finishes what it started.
//
// vanished: ALTERID -> the ALTERID its edited version carries now, or null if
// the voucher was deleted. Either way the old ALTERID is gone from Tally's list
// and from its answers. listedButOmitted: ALTERIDs Tally keeps listing but
// never returns.
function startFakeTally({ ids, paddingBytes = 2000, heavyAbove = Infinity, heavyMs = 0, vanished = new Map(), listedButOmitted = [] }) {
  const log = [];
  const pool = new Map(ids.filter((id) => !vanished.has(id) && !listedButOmitted.includes(id)).map((id) => [id, voucherXml(id, paddingBytes)]));
  for (const [id, replacement] of vanished) if (replacement) pool.set(replacement, voucherXml(replacement, paddingBytes, id));
  const listed = [...pool.keys(), ...listedButOmitted].sort((a, b) => a - b);
  let line = Promise.resolve();
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8");
      const entry = { seq: log.length + 1, receivedAt: Date.now(), kind: "other", from: 0, to: 0, count: 0, startedAt: 0, finishedAt: 0, clientGone: false };
      log.push(entry);
      res.on("close", () => { if (!res.writableEnded) entry.clientGone = true; });
      const range = body.match(/\$ALTERID &gt;= (\d+) &amp; \$ALTERID &lt;= (\d+)/);
      if (/List of Companies/.test(body)) entry.kind = "probe";
      else if (/<FETCH>ALTERID<\/FETCH>/.test(body)) entry.kind = "list";
      else if (range) {
        entry.kind = "vouchers";
        entry.from = Number(range[1]);
        entry.to = Number(range[2]);
      }
      line = line.then(() => new Promise((resolve) => {
        entry.startedAt = Date.now();
        const selected = entry.kind === "vouchers" ? [...pool.entries()].filter(([id]) => id >= entry.from && id <= entry.to).map(([, xml]) => xml) : [];
        entry.count = selected.length;
        const workMs = entry.kind === "vouchers" && selected.length > heavyAbove ? heavyMs : 5;
        setTimeout(() => {
          entry.finishedAt = Date.now();
          const payload = entry.kind === "list"
            ? `<ENVELOPE><HEADER><VERSION>1</VERSION><STATUS>1</STATUS></HEADER><BODY><DATA><COLLECTION>${listed.map((id) => `<VOUCHER REMOTEID="fake-${id}" VCHTYPE="Sales"><ALTERID TYPE="Number"> ${id}</ALTERID></VOUCHER>`).join("")}</COLLECTION></DATA></BODY></ENVELOPE>`
            : entry.kind === "probe"
            ? "<ENVELOPE><HEADER><VERSION>1</VERSION><STATUS>1</STATUS></HEADER><BODY><DATA><COLLECTION><COMPANY NAME=\"Fake Tally Co\"><NAME>Fake Tally Co</NAME></COMPANY></COLLECTION></DATA></BODY></ENVELOPE>"
            : `<ENVELOPE>\n <HEADER>\n  <VERSION>1</VERSION>\n  <STATUS>1</STATUS>\n </HEADER>\n <BODY>\n  <DESC></DESC>\n  <DATA>\n   <COLLECTION>\n${selected.join("\n")}\n   </COLLECTION>\n  </DATA>\n </BODY>\n</ENVELOPE>`;
          if (!res.destroyed) {
            res.writeHead(200, { "Content-Type": "application/xml" });
            res.end(payload);
          }
          resolve();
        }, workMs);
      }));
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve({
      port: server.address().port,
      log,
      close: () => new Promise((done) => { server.closeAllConnections?.(); server.close(() => done()); })
    }));
  });
}

let dbCounter = 0;
function freshCompanyDb() {
  database.closeDb();
  const file = path.join(dataRoot, `fetch-${process.pid}-${++dbCounter}.db`);
  database.setDbPathOverride(file);
  database.getDb();
  return file;
}

function savedVoucherGuids() {
  return database.getDb().prepare("SELECT tally_guid FROM vouchers WHERE company_name = ? ORDER BY tally_guid").all(COMPANY).map((row) => row.tally_guid);
}

const plan = (ids) => [{ range: { fromDate: "20250401", toDate: "20250430" }, changedAlterIds: ids }];
const input = (port, batchSize) => ({ ip: "127.0.0.1", port, companyName: COMPANY, fromDate: "20250401", toDate: "20250430", batchSize });

test("a timed-out request is never sent again while Tally is still working on it; smaller requests recover it", { timeout: 180_000 }, async () => {
  freshCompanyDb();
  const ids = Array.from({ length: 40 }, (_, index) => 5001 + index);
  // More than six vouchers takes Tally 2.5 seconds; the client gives up at 0.7.
  const tally = await startFakeTally({ ids, heavyAbove: 6, heavyMs: 2500 });
  try {
    const result = await staged.syncChangedVoucherPlans(1, input(tally.port, 40), plan(ids));
    assert.equal(result.savedVouchers, 40, "every voucher is saved in the end");
    assert.deepEqual(savedVoucherGuids(), ids.map((id) => `fake-guid-${id}`).sort());

    const dataRequests = tally.log.filter((entry) => entry.kind === "vouchers");
    const abandoned = dataRequests.filter((entry) => entry.clientGone);
    assert.ok(abandoned.length >= 3, `expected several abandoned heavy requests, saw ${abandoned.length}`);

    for (const heavy of abandoned) {
      // Nothing but probes may reach Tally while it is still working on the
      // request that was given up on.
      const sentMeanwhile = tally.log.filter((entry) => entry.seq > heavy.seq && entry.receivedAt < heavy.finishedAt);
      assert.deepEqual(sentMeanwhile.filter((entry) => entry.kind !== "probe").map((entry) => `${entry.kind} ${entry.from}-${entry.to}`), [],
        `a data request reached Tally while it was still busy with ${heavy.from}-${heavy.to}`);
      const next = tally.log.find((entry) => entry.seq > heavy.seq);
      assert.equal(next?.kind, "probe", `after abandoning ${heavy.from}-${heavy.to} the next request must be the probe`);
      // And the heavy request itself is never sent again.
      const resent = dataRequests.filter((entry) => entry.seq > heavy.seq && entry.from === heavy.from && entry.to === heavy.to);
      assert.deepEqual(resent.map((entry) => entry.seq), [], `${heavy.from}-${heavy.to} was sent again`);
      // The recovery is a smaller request.
      const nextData = dataRequests.find((entry) => entry.seq > heavy.seq);
      assert.ok(nextData && nextData.count < heavy.count, `after ${heavy.count} vouchers timed out the next request carried ${nextData?.count}`);
    }

    const vouchersBatches = result.batches.filter((batch) => batch.entityType === "vouchers");
    assert.ok(vouchersBatches.every((batch) => batch.timing && batch.timing.tallyMs >= 0), "every voucher request records its timing");
    assert.ok(result.timing.waitedForTallyMs > 0, "waiting for Tally to free up is accounted for");
    assert.ok(result.batches.every((batch) => batch.status === "success"), result.batches.filter((batch) => batch.status !== "success").map((batch) => `${batch.entityType}:${batch.status}:${batch.error}`).join("\n"));
  } finally {
    await tally.close();
  }
});

test("if Tally never comes back, the fetch stops honestly and sends nothing more", { timeout: 60_000 }, async () => {
  freshCompanyDb();
  const ids = Array.from({ length: 12 }, (_, index) => 7001 + index);
  const previousWait = process.env.AVATAR_SYNC_TALLY_FREE_WAIT_MS;
  process.env.AVATAR_SYNC_TALLY_FREE_WAIT_MS = "2000";
  const tally = await startFakeTally({ ids, heavyAbove: 0, heavyMs: 20_000 });
  try {
    await assert.rejects(
      staged.syncChangedVoucherPlans(1, input(tally.port, 12), plan(ids)),
      /did not answer even "List of Companies"/
    );
    const dataRequests = tally.log.filter((entry) => entry.kind === "vouchers");
    assert.equal(dataRequests.length, 1, `only the first request may have been sent, saw ${dataRequests.length}`);
    assert.deepEqual(savedVoucherGuids(), []);
  } finally {
    process.env.AVATAR_SYNC_TALLY_FREE_WAIT_MS = previousWait;
    await tally.close();
  }
});

test("office hours: a slow answer ends the pass, what came is saved, and nothing more is asked", { timeout: 60_000 }, async () => {
  freshCompanyDb();
  const ids = Array.from({ length: 12 }, (_, index) => 21001 + index);
  const tally = await startFakeTally({ ids, heavyAbove: 0, heavyMs: 400 });
  try {
    const gentle = { ...input(tally.port, 4), voucherCeiling: 4, voucherPaceMs: 10, slowAnswerMs: 200, badAnswerLimit: 4 };
    await assert.rejects(staged.syncChangedVoucherPlans(1, gentle, plan(ids)), /Tally is left alone for a while/);
    const asked = tally.log.filter((entry) => entry.kind === "vouchers");
    assert.equal(asked.length, 1, "one slow answer, then no other request");
    assert.equal(savedVoucherGuids().length, asked[0].count, "the bills that came are saved");
    assert.equal(indexedAlterIds().length, asked[0].count, "and the next pass does not ask for them again");
  } finally {
    await tally.close();
  }
});

test("office hours: a read that waited for a slow app order is not a slow answer; the pass reads to the end", { timeout: 60_000 }, async () => {
  freshCompanyDb();
  const ids = Array.from({ length: 12 }, (_, index) => 22001 + index);
  const tally = await startFakeTally({ ids });
  const turns = loadTs("src/main/tally/tallyTurn.ts");
  const turn = turns.createTurn();
  turns.installTurn(turn.buffer);
  const orderDone = turns.claimTurn(turn.view);
  setTimeout(orderDone, 1500);
  try {
    // The order takes 1.5 s; one answer over 0.6 s would end the pass.
    const gentle = { ...input(tally.port, 4), voucherCeiling: 4, voucherPaceMs: 10, slowAnswerMs: 600, badAnswerLimit: 4 };
    const started = Date.now();
    const result = await staged.syncChangedVoucherPlans(1, gentle, plan(ids));
    assert.ok(Date.now() - started >= 1400, "it did wait for the order");
    assert.equal(savedVoucherGuids().length, ids.length, "every bill came");
    const seen = JSON.stringify(result).match(/"waitedForTallyMs":(\d+)/g).map((x) => Number(x.split(":")[1]));
    assert.ok(Math.max(...seen) >= 1400, "the wait is noted as waiting: " + seen);
  } finally {
    turns.installTurn(null);
    await tally.close();
  }
});

test("office hours: incomplete answers end the pass instead of splitting on and on; without the limits it reads to the end", { timeout: 120_000 }, async () => {
  freshCompanyDb();
  const ids = Array.from({ length: 8 }, (_, index) => 22001 + index);
  const missing = ids.slice(0, 6);
  const tally = await startFakeTally({ ids, listedButOmitted: missing });
  try {
    const gentle = { ...input(tally.port, 1), voucherCeiling: 1, voucherPaceMs: 10, slowAnswerMs: 20_000, badAnswerLimit: 4 };
    await assert.rejects(staged.syncChangedVoucherPlans(1, gentle, plan(ids)), /4 incomplete answers/);
    const asked = tally.log.filter((entry) => entry.kind === "vouchers").length;
    const usual = await staged.syncChangedVoucherPlans(1, { ...input(tally.port, 1), voucherPaceMs: 10 }, plan(ids));
    assert.equal(usual.savedVouchers, 2, "at night the two good bills still arrive");
    assert.ok(tally.log.filter((entry) => entry.kind === "vouchers").length - asked >= 8, "every bill was asked for");
  } finally {
    await tally.close();
  }
});

test("heavy invoices are fetched in requests near the byte target, not 25 MB at a time", { timeout: 180_000 }, async () => {
  freshCompanyDb();
  const ids = Array.from({ length: 160 }, (_, index) => 9001 + index);
  const tally = await startFakeTally({ ids, paddingBytes: 3_000 });
  try {
    const result = await staged.syncChangedVoucherPlans(1, input(tally.port, 10_000), plan(ids));
    assert.equal(result.savedVouchers, 160);
    const sizes = result.batches.filter((batch) => batch.entityType === "vouchers").map((batch) => batch.timing.responseBytes);
    const MB = 1024 * 1024;
    assert.ok(Math.max(...sizes) <= 8 * MB, `a response reached ${(Math.max(...sizes) / MB).toFixed(1)} MB`);
    assert.ok(sizes.slice(1).every((bytes) => bytes <= 3.3 * MB), `after the first answer, responses were ${sizes.map((b) => (b / MB).toFixed(2)).join(", ")} MB`);
    assert.ok(sizes.length >= 4, `160 heavy vouchers came back in only ${sizes.length} requests`);
  } finally {
    await tally.close();
  }
});

function savedVouchers() {
  return database.getDb().prepare("SELECT tally_guid AS guid, CAST(alter_id AS INTEGER) AS alterId FROM vouchers WHERE company_name = ? ORDER BY tally_guid").all(COMPANY);
}

function indexedAlterIds() {
  return database.getDb().prepare("SELECT CAST(alter_id AS INTEGER) AS alterId FROM tally_voucher_index WHERE company_name = ? ORDER BY 1").all(COMPANY).map((row) => row.alterId);
}

const problemsOf = (result) => result.batches.filter((batch) => batch.status !== "success").map((batch) => `${batch.entityType}:${batch.status}:${batch.error}`);

test("a voucher edited in Tally after it was listed is fetched under its new ALTERID in the same run", { timeout: 60_000 }, async () => {
  freshCompanyDb();
  const ids = Array.from({ length: 12 }, (_, index) => 11001 + index);
  // 11005 was edited after the month was listed: Tally now knows it as 11050.
  const tally = await startFakeTally({ ids, vanished: new Map([[11005, 11050]]) });
  try {
    const result = await staged.syncChangedVoucherPlans(1, input(tally.port, 12), plan(ids));
    assert.deepEqual(problemsOf(result), [], "an edit during the sync is not a problem");
    assert.deepEqual(result.changedDuringSync.vanishedAlterIds, [11005]);
    assert.deepEqual(result.changedDuringSync.addedAlterIds, [11050]);
    assert.ok(result.changedDuringSync.freshAlterIds.includes(11050), "the fresh list is handed back for the reconciliation");
    const saved = savedVouchers();
    assert.deepEqual(saved.map((row) => row.guid), ids.map((id) => `fake-guid-${id}`).sort(), "every voucher is saved exactly once");
    assert.equal(saved.find((row) => row.guid === "fake-guid-11005").alterId, 11050, "the edited voucher is saved as its current version");
    assert.deepEqual(indexedAlterIds(), [...ids.filter((id) => id !== 11005), 11050].sort((a, b) => a - b), "every saved voucher is in the voucher index");
    assert.equal(tally.log.filter((entry) => entry.kind === "list").length, 1, "the month's list is read again once");
  } finally {
    await tally.close();
  }
});

test("a voucher deleted in Tally after it was listed is not a problem", { timeout: 60_000 }, async () => {
  freshCompanyDb();
  const ids = Array.from({ length: 12 }, (_, index) => 12001 + index);
  const tally = await startFakeTally({ ids, vanished: new Map([[12007, null]]) });
  try {
    const result = await staged.syncChangedVoucherPlans(1, input(tally.port, 12), plan(ids));
    assert.deepEqual(problemsOf(result), []);
    assert.deepEqual(result.changedDuringSync.vanishedAlterIds, [12007]);
    assert.deepEqual(result.changedDuringSync.addedAlterIds, []);
    assert.deepEqual(savedVouchers().map((row) => row.guid), ids.filter((id) => id !== 12007).map((id) => `fake-guid-${id}`).sort());
    assert.deepEqual(indexedAlterIds(), ids.filter((id) => id !== 12007));
  } finally {
    await tally.close();
  }
});

test("a voucher Tally keeps listing but never returns is still reported for review", { timeout: 60_000 }, async () => {
  freshCompanyDb();
  const ids = Array.from({ length: 12 }, (_, index) => 13001 + index);
  const tally = await startFakeTally({ ids, listedButOmitted: [13004] });
  try {
    const result = await staged.syncChangedVoucherPlans(1, input(tally.port, 12), plan(ids));
    const problems = problemsOf(result);
    assert.ok(problems.length > 0, "the missing voucher must not be quietly accepted");
    assert.ok(problems.some((line) => /omitted 1: 13004\b/.test(line)), problems.join("\n"));
    assert.deepEqual(result.changedDuringSync.vanishedAlterIds, []);
    assert.deepEqual(savedVouchers().map((row) => row.guid), ids.filter((id) => id !== 13004).map((id) => `fake-guid-${id}`).sort(), "everything Tally did return is saved");
  } finally {
    await tally.close();
  }
});

test.after(() => {
  database.closeDb();
  try { fs.rmSync(dataRoot, { recursive: true, force: true }); } catch { /* temp */ }
});
