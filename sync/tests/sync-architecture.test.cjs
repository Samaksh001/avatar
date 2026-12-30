const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8");

function allTypeScriptUnder(relativeDirectory) {
  const directory = path.join(root, relativeDirectory);
  const files = [];
  const visit = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const target = path.join(current, entry.name);
      if (entry.isDirectory()) visit(target);
      else if (entry.isFile() && target.endsWith(".ts")) files.push(target);
    }
  };
  visit(directory);
  return files.map((file) => fs.readFileSync(file, "utf8")).join("\n");
}

test("all production Tally requests have a finite timeout", () => {
  const source = allTypeScriptUnder("src/main");
  assert.doesNotMatch(source, /timeoutMs\s*:\s*0\b/);
});

test("fresh sync runs through a recorded candidate, hands over only a validated one, and never deletes it on failure", () => {
  const worker = read("src/main/workers/syncWorker.ts");
  const runner = read("src/main/workers/runWorker.ts");
  assert.match(worker, /findReusableCandidate\(input\.companyName, input\.fromDate, input\.toDate\)/);
  assert.match(worker, /createCandidate\(input\.companyName, input\.fromDate, input\.toDate\)/);
  assert.match(worker, /transitionCandidate\(current, "validated"[\s\S]*await handOver\(current\)/);
  assert.match(worker, /await requestParentDatabaseClose\(\)/);
  assert.doesNotMatch(worker, /discardCompanySyncCandidate|promoteCompanySyncCandidate/);
  assert.doesNotMatch(worker, /catch \(error\) \{[^}]*removeCandidate/);
  assert.match(runner, /message\.type === "prepare-promotion"[\s\S]*closeDb\(\)[\s\S]*promotion-db-closed/);
  assert.match(runner, /message\.type === "promotion-finished"[\s\S]*setDbAccessSuspended\(\)/);
});

test("only a full sync that is not continuing its own candidate pre-clears mirror tables", () => {
  const staged = read("src/main/staged/stagedSync.ts");
  assert.match(staged, /if \(mode === "full" && !options\.resumeCandidate\) \{\s*clearCompanyMirrorForMode\(input, mode\);\s*\}/);
  assert.doesNotMatch(staged, /if \(mode === "master"\)[\s\S]{0,100}clearCompanyMirrorForMode/);
  assert.doesNotMatch(staged, /if \(mode === "transactions"\)[\s\S]{0,100}clearCompanyMirrorForMode/);
  assert.doesNotMatch(staged, /if \(mode === "reports"\)[\s\S]{0,100}clearCompanyMirrorForMode/);
});

test("voucher type filters use exact normalized equality", () => {
  const staged = read("src/main/staged/stagedSync.ts");
  assert.match(staged, /isExactVoucherType/);
  assert.doesNotMatch(staged, /\.includes\(wanted\)/);
});

test("legacy direct entity sync IPC is not registered", () => {
  const handlers = read("src/main/ipcHandlers.ts");
  const preload = read("src/main/preload.ts");
  assert.doesNotMatch(handlers, /registerEntityHandlers/);
  assert.doesNotMatch(handlers, /saveBasicDataExport/);
  assert.doesNotMatch(preload, /syncCoreEntities|syncTransactionEntities|syncReportEntities|testEntity/);
});

test("every main-process Tally operation shares the worker exclusion lock", () => {
  const worker = read("src/main/workers/runWorker.ts");
  const salesOrder = read("src/main/export/salesOrderExport.ts");
  assert.match(worker, /activeMainProcessTask/);
  assert.match(worker, /runExclusiveMainProcessTallyTask/);
  assert.match(salesOrder, /runPriorityMainProcessTallyTask\("sales order Tally push"/);
  // An order takes the same lock; beside a sync only while the sync has no
  // request out (proved in order-between-reads.test.cjs).
  assert.match(worker, /if \(activeMainProcessTask \|\| \(activeWorker && \(!held \|\| syncIsReading\(held\)\)\)\) assertWorkerTaskIdle/);
  assert.match(read("src/main/tally/tallyRequestQueue.ts"), /whenNoOrderWaits\(task\)/);
});

test("voucher parent and child integrity is checked before the atomic write", () => {
  const staged = read("src/main/staged/stagedSync.ts");
  const integrityAt = staged.indexOf("voucherBundleChildCountErrors(");
  const transactionAt = staged.indexOf("getDb().transaction(() => {", integrityAt);
  assert.ok(integrityAt >= 0, "voucher child-count validation is missing");
  assert.ok(transactionAt > integrityAt, "voucher integrity must be evaluated before its SQLite transaction");
  assert.match(staged, /bundleIntegrityErrors\.length[\s\S]*no rows were saved/i);
});

test("Electron permits only one app instance", () => {
  const main = read("src/main/main.ts");
  assert.match(main, /app\.requestSingleInstanceLock\(\)/);
});

test("saved mirror totals use one dashboard snapshot and never become fabricated zeroes", () => {
  const renderer = read("src/renderer/renderer.ts");
  const handlers = read("src/main/ipc/dbQueryHandlers.ts");
  assert.match(handlers, /function savedTableTotals/);
  assert.match(handlers, /tableTotals/);
  assert.doesNotMatch(renderer, /overviewTableKeys\.map\(async/);
  assert.doesNotMatch(renderer, /counts\[key\] = 0/);
  assert.match(renderer, /keeping the last confirmed values/);
  assert.match(renderer, /Current Mirror Total/);
  assert.match(renderer, /0 \(existing kept\)/);
});

test("worker task resolves only after the worker exits", () => {
  const runner = read("src/main/workers/runWorker.ts");
  assert.match(runner, /terminalMessage/);
  assert.match(runner, /worker\.once\("exit"[\s\S]*resolve\(terminalMessage\.result as T\)/);
  assert.doesNotMatch(runner, /if \(message\.ok\) \{\s*resolve/);
});

test("localhost bridge exposes real asynchronous sync control without duplicating extraction", () => {
  const server = read("src/main/export/salesOrderExportServer.ts");
  const control = read("src/main/export/localSyncControl.ts");
  assert.match(server, /\/api\/avatar-sync\/sync/);
  assert.match(server, /\/api\/avatar-sync\/tally\/test/);
  assert.match(server, /\/api\/avatar-sync\/mirror\/totals/);
  assert.match(control, /runWorkerTask<StagedSyncResult>/);
  assert.match(control, /freshReset: job\.mode === "full"/);
  assert.match(control, /mode: job\.mode/);
  assert.match(control, /statusCode: 202/);
  assert.match(control, /activeJobId \|\| isWorkerTaskRunning\(\)/);
  assert.match(control, /confirmFullReplacement/);
  assert.match(control, /externalOperation/);
  assert.doesNotMatch(control, /build[A-Za-z]+Xml/);
  assert.doesNotMatch(control, /postTallyRawXml/);
});

test("bridge lets Avatar read and set automatic sync as a human choice", () => {
  const server = read("src/main/export/salesOrderExportServer.ts");
  const control = read("src/main/export/localSyncControl.ts");
  assert.match(server, /req\.method === "GET" && url\.pathname === "\/api\/avatar-sync\/auto-sync"/);
  assert.match(server, /req\.method === "POST" && url\.pathname === "\/api\/avatar-sync\/auto-sync"/);
  assert.match(control, /syncType: enabled \? "automatic" : "manual"/);
  assert.match(control, /syncTypeChosen: true/);
  assert.match(control, /This PC has no Avatar Sync data for/);
});

test("bridge sync reports writes separately from current mirror totals", () => {
  const control = read("src/main/export/localSyncControl.ts");
  assert.match(control, /savedRowsInRun/);
  assert.match(control, /mirrorTotals/);
  assert.match(control, /incrementalPreservesUnchangedRows: true/);
  assert.match(control, /Current mirror totals are temporarily unavailable/);
  assert.doesNotMatch(control, /dbPath: info\.dbPath/);
});

test("startup recovery handles interrupted runs and orphan fresh-sync databases", () => {
  const recovery = read("src/main/sync/syncRecovery.ts");
  const storage = read("src/main/storage/companyStorage.ts");
  assert.match(recovery, /temp_alter_id = last_committed_alter_id/);
  assert.match(recovery, /recoverCompanyStorageArtifacts/);
  assert.match(storage, /restoredLastGoodDatabase/);
  assert.match(storage, /\.fresh-sync-/);
  assert.match(storage, /\.last-good-/);
});

test("ALTERID indexes reject any raw-to-unique-ID count mismatch", () => {
  const staged = read("src/main/staged/stagedSync.ts");
  assert.match(staged, /const parserMismatch = rawCount !== alterIds\.length/);
  assert.match(staged, /capturePayload: parserMismatch/);
  assert.match(staged, /currentAlterId !== Number\(savedAlterId/);
});

test("raw object counts exclude scalar CMPINFO counters", () => {
  const source = read("src/main/staged/stagedSync.ts");
  assert.match(source, /function rawObjectTagCount/);
  assert.match(source, /rawObjectTagCount\(rawXml, objectKey\)/);
  assert.match(source, /rawCount === parsedCount/);
});

test("all voucher-derived child extractors deduplicate by stable voucher identity", () => {
  const source = read("src/main/entities/entityExtractors.ts");
  assert.match(source, /function voucherIdentityKey/);
  const calls = source.match(/fromObjectKey\([^\n]+"VOUCHER"[^\n]+voucherIdentityKey\)/g) || [];
  assert.ok(calls.length >= 7, `Expected stable voucher identity on every voucher-derived extractor; found ${calls.length}.`);
});

test("ledger period balances match stable Tally GUIDs before display names", () => {
  const source = read("src/main/reconciliation/mirrorReconciliation.ts");
  assert.match(source, /r\.tally_guid = ledgers\.tally_guid/);
  assert.match(source, /SELECT rowid AS rid, tally_guid AS guid, normalized_name AS nn\s+FROM ledgers/);
  assert.match(source, /SELECT l\.rid FROM l JOIN r ON COALESCE\(l\.guid, ''\) <> '' AND r\.guid = l\.guid\s+UNION SELECT l\.rid FROM l JOIN r ON r\.nn = l\.nn/);
  assert.match(source, /SELECT r\.rid FROM r JOIN l ON COALESCE\(r\.guid, ''\) <> '' AND l\.guid = r\.guid\s+UNION SELECT r\.rid FROM r JOIN l ON l\.nn = r\.nn/);
  assert.match(source, /\(@guid <> '' AND tally_guid = @guid\) OR normalized_name = @normalizedName/);
});

test("report-level root valuation differences are advisory and do not block ALTERID commits", () => {
  const reconciliation = read("src/main/reconciliation/mirrorReconciliation.ts");
  const staged = read("src/main/staged/stagedSync.ts");
  assert.match(reconciliation, /const blockingWarnings: string\[\] = \[\]/);
  assert.match(reconciliation, /if \(unreconciledRootCount\) advisories\.push/);
  assert.match(reconciliation, /valid: blockingWarnings\.length === 0/);
  assert.match(staged, /failedCount: reconciliation\.blockingWarnings\.length/);
});

// A Tally timeout must never be answered by sending the same request again.
//
// Tally serves one XML request at a time, and a client-side timeout does not
// cancel the work -- it is still running. Resending the identical heavy
// request puts a second copy behind the first in a queue of one, which cannot
// succeed until the original finishes and doubles what Tally has to do.
test("a timed-out Tally request is never blindly resent", () => {
  const client = read("src/main/tally/tallyClient.ts");
  assert.doesNotMatch(client, /retry-after-timeout"\);\s*\n\s*await wait\(\d+\);/,
    "a fixed sleep before resending is the amplification, not a fix");
  assert.match(client, /waitUntilTallyResponds/,
    "the retry must wait for Tally to answer something cheap first");
  assert.match(client, /List of Companies/,
    "and the cheapest thing Tally answers is what it should ask");
});

test("waiting for Tally to free up is bounded, and fails honestly", () => {
  const client = read("src/main/tally/tallyClient.ts");
  assert.match(client, /FREE_WAIT_TOTAL_MS = \d/, "the wait has a ceiling");
  assert.match(client, /const freed = await waitUntilTallyResponds/);
  assert.match(client, /if \(!freed\) \{[\s\S]{0,400}throw new Error/,
    "if Tally never frees up, the batch fails rather than piling on");
});

// No Tally request may send a FILTER against a name Tally already knows.
//
// The unique-name rule was added for exactly this, but activeCompanyXmlRequest
// hand-wrote its own envelope and so never went through it: a fixed collection
// name AND a fixed formula name, both carrying a filter.
test("every filtered collection uses a name unique to the request", () => {
  const requests = read("src/main/tally/tallyXmlRequests.ts");
  const filtered = [...requests.matchAll(/<FILTERS>([^<]*)<\/FILTERS>/g)].map((m) => m[1]);
  assert.ok(filtered.length > 0, "there is still at least one filtered collection to check");
  for (const name of filtered) {
    assert.match(name, /\$\{/, `FILTERS must name a per-request formula, found the literal "${name}"`);
  }
  const formulae = [...requests.matchAll(/<SYSTEM TYPE="Formulae" NAME="([^"]*)"/g)].map((m) => m[1]);
  for (const name of formulae) {
    assert.match(name, /\$\{/, `a formula registered under the literal name "${name}" persists inside Tally`);
  }
});

test("no request hand-writes its own collection envelope", () => {
  const requests = read("src/main/tally/tallyXmlRequests.ts");
  // collectionEnvelope() is where the unique name is applied. A request that
  // builds <COLLECTION NAME="..."> itself has bypassed it.
  const handWritten = [...requests.matchAll(/<COLLECTION NAME="([^"$]+)"/g)].map((m) => m[1]);
  assert.deepEqual(handWritten, [], `these collection names are hard-coded: ${handWritten.join(', ')}`);
});

test("a sync worker writes to the database of the company its task names", () => {
  const worker = read("src/main/workers/syncWorker.ts");
  const main = worker.slice(worker.indexOf("async function main()"));
  assert.match(main, /const named = taskCompanyName\(workerData\.payload\);\s*if \(named\) setDbPathOverride\(companyStorage\(named\)\.dbPath\);/);
  assert.ok(main.indexOf("taskCompanyName(workerData.payload)") < main.indexOf('workerData.kind === "tally-debug"'), "the company's database must be chosen before any task runs");
  assert.ok(main.includes("assertDatabaseBelongsTo(named)"), "and it must refuse a database that holds another company");
  assert.match(worker, /Stopped before saving anything: this sync is for/);
});

test("order export status reads the order's own company log, read-only", () => {
  const salesOrder = read("src/main/export/salesOrderExport.ts");
  const server = read("src/main/export/salesOrderExportServer.ts");
  const runner = read("src/main/workers/runWorker.ts");
  const fn = salesOrder.slice(salesOrder.indexOf("export function getSalesOrderExportStatus"), salesOrder.indexOf("export function getSalesOrderExportCapabilities"));
  assert.match(fn, /openStandaloneDatabase\(dbPath, \{ readonly: true, fileMustExist: true \}\)/);
  assert.match(fn, /WHERE sourceOrderId = \?/);
  assert.match(fn, /finally \{\s*db\.close\(\);/);
  assert.doesNotMatch(fn, /useCompanyDatabase|postTally|testTallyConnection/);
  assert.match(server, /getSalesOrderExportStatus\(sourceOrderId, url\.searchParams\.get\("company"\) \|\| undefined\)/);
  assert.match(server, /\/api\/avatar-sync\/sales-order-export-status/);
  assert.match(runner, /activeMainProcessTask = label;\s*try \{\s*return await task\(\);\s*\} finally \{\s*activeMainProcessTask = null;/);
});

test("an exact voucher type is used as named or refused, never replaced", () => {
  const salesOrder = read("src/main/export/salesOrderExport.ts");
  assert.match(salesOrder, /voucherTypeExact: z\.boolean\(\)\.default\(false\)/);
  assert.match(salesOrder, /voucherTypeAlternates: z\.array/);
  assert.match(salesOrder, /payload\.voucherTypeExact\s*\? \[payload\.voucherType, \.\.\.payload\.voucherTypeAlternates\]\.map\(\(name\) => findByNameOrAlias\(masters\.voucherTypes, name\)\)\.find\(Boolean\) \?\? null\s*: resolveSalesOrderVoucherType/);
  assert.match(salesOrder, /Tally has no voucher type '\$\{payload\.voucherType\}'\$\{others\}\. Create or rename it in Tally, then resend\./);
  // The evidence BI shows comes from the request/response Sync kept and from
  // Sync's own read of Tally, matched by Tally's master id.
  assert.match(salesOrder, /LASTVCHID/);
  assert.match(salesOrder, /FROM tally_sales_order_index WHERE company_name = \? AND master_id = \?/);
});
