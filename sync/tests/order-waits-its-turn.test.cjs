// An app order waits for the running Tally task, never overlaps it, and never waits for ever.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const run = require(fs.existsSync(path.join(__dirname, "../dist/main/workers/runWorker.js")) ? "../dist/main/workers/runWorker.js" : "../dist/main/workers/runWorker.js");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test("an order starts when the running task ends, and that task can see it waiting", async () => {
  const seen = [];
  const first = run.runExclusiveMainProcessTallyTask("godown stock", async () => {
    while (!run.priorityWaiting()) await sleep(5);
    seen.push("stepped aside");
  });
  const order = run.runPriorityMainProcessTallyTask("sales order Tally push", async () => { seen.push("order"); return 7; });
  await first;
  assert.equal(await order, 7);
  assert.deepEqual(seen, ["stepped aside", "order"]);
  assert.equal(run.priorityWaiting(), false);
});

test("two orders at once both go, one after the other", async () => {
  let inside = 0; let most = 0;
  const one = () => run.runPriorityMainProcessTallyTask("sales order Tally push", async () => { inside += 1; most = Math.max(most, inside); await sleep(30); inside -= 1; });
  await Promise.all([one(), one(), one()]);
  assert.equal(most, 1);
});

test("too long a wait gives the busy answer BI retries on", async () => {
  let end; const long = run.runExclusiveMainProcessTallyTask("full check", () => new Promise((r) => { end = r; }));
  await assert.rejects(run.runPriorityMainProcessTallyTask("sales order Tally push", async () => 1, 150), /Cannot start .+ while .+ is running/i);
  assert.equal(run.priorityWaiting(), false);
  end(); await long;
});
