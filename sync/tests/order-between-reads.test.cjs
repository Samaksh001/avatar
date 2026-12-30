// An app order goes into Tally between two reads of a running sync: the sync is
// not stopped, loses no read, and Tally never has two requests at once.
process.env.AVATAR_SYNC_TALLY_QUEUE_GAP_MS = "5";
const test = require("node:test"); const assert = require("node:assert/strict");
const fs = require("node:fs"); const path = require("node:path"); const os = require("node:os"); const http = require("node:http");
const out = fs.existsSync(path.join(__dirname, "../dist/main/workers/runWorker.js")) ? "../dist/main" : "../dist/main";
const run = require(out + "/workers/runWorker.js");
require(out + "/db/database.js").setDbPathOverride(path.join(os.tmpdir(), "avatar-sync-between-reads.db"));
run.setWorkerScriptForTests(path.join(__dirname, "fixtures", "fake-reading-worker.cjs"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const READ_MS = 200;
async function fakeTally() {
  const t = { log: [], inside: 0, most: 0 };
  t.server = http.createServer((req, res) => { let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => {
    t.log.push(b); t.inside += 1; t.most = Math.max(t.most, t.inside);
    setTimeout(() => { t.inside -= 1; res.end("ok"); }, b.startsWith("read") ? READ_MS : 60);
  }); });
  await new Promise((r) => t.server.listen(0, "127.0.0.1", r)); t.port = t.server.address().port; return t;
}
const push = (t, name) => run.runPriorityMainProcessTallyTask("sales order Tally push", () => fetch("http://127.0.0.1:" + t.port, { method: "POST", body: name }).then((r) => r.text()));

test("the order waits for one read, not the pass; the pass finishes whole", async () => {
  const t = await fakeTally();
  const pass = run.runWorkerTask("staged-sync", { port: t.port, freshReset: false });
  while (!t.log.length) await sleep(5);
  const at = Date.now(); await push(t, "order 1"); const took = Date.now() - at;
  assert.ok(took < READ_MS + 60 + 250, "took " + took);
  assert.ok(run.isWorkerTaskRunning(), "the pass is still going");
  await Promise.all([push(t, "order 2"), push(t, "order 3")]);
  assert.deepEqual(await pass, { done: 8, stopped: false });
  assert.equal(t.most, 1); assert.equal(t.log.filter((x) => x.startsWith("read")).length, 8); assert.equal(t.log.length, 11);
  assert.ok(t.log.indexOf("order 1") <= 2, t.log.join());
  assert.equal(run.priorityWaiting(), false); assert.equal(run.isWorkerTaskRunning(), false); t.server.close();
});

test("many orders at random moments never meet a read", async () => {
  const t = await fakeTally();
  const pass = run.runWorkerTask("staged-sync", { port: t.port, freshReset: false, reads: 12 });
  const orders = []; for (let i = 0; i < 25; i += 1) { orders.push(push(t, "order " + i)); await sleep(Math.random() * 90); }
  await Promise.all(orders); assert.equal((await pass).done, 12); assert.equal(t.most, 1); t.server.close();
});

test("an order that fails lets the pass go on", async () => {
  const t = await fakeTally();
  const pass = run.runWorkerTask("staged-sync", { port: t.port, freshReset: false });
  while (!t.log.length) await sleep(5);
  await assert.rejects(run.runPriorityMainProcessTallyTask("sales order Tally push", async () => { throw new Error("refused"); }), /refused/);
  assert.equal((await pass).done, 8); t.server.close();
});

test("a fresh full sync replaces the file the order is noted in: the order waits for its end, or is told busy", async () => {
  const t = await fakeTally();
  const pass = run.runWorkerTask("staged-sync", { port: t.port, freshReset: true });
  while (!t.log.length) await sleep(5);
  await assert.rejects(run.runPriorityMainProcessTallyTask("sales order Tally push", async () => 1, 150), /Cannot start .+ while .+ is running/i);
  await push(t, "order"); assert.equal((await pass).done, 8); assert.equal(t.log.at(-1), "order"); assert.equal(t.most, 1); t.server.close();
});
