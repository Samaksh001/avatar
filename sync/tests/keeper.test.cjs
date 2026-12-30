const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { spawn } = require("node:child_process");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "keeper-"));
process.env.AVATAR_SYNC_DATA_ROOT = root;
const work = fs.mkdtempSync(path.join(os.tmpdir(), "keeper-cwd-"));
const dist = path.join(__dirname, "..", "dist/main");
const K = require(path.join(dist, "keeper.js"));
const L = require(path.join(dist, "storage/dataRootLock.js"));
process.chdir(work);
const MIN = 60_000, now = 1e12;
const facts = (x) => ({ now, holderPid: null, alive: null, pausedAt: null, suspect: null, ...x });
const put = (name, v) => fs.writeFileSync(path.join(root, name), JSON.stringify(v));
const ago = (ms) => new Date(Date.now() - ms).toISOString();

test("not running: start; closed on purpose: an hour off, then start", () => {
  assert.equal(K.decide(facts({})).action, "start");
  assert.equal(K.decide(facts({ pausedAt: now - 59 * MIN })).action, "leave");
  assert.equal(K.decide(facts({ pausedAt: now - 61 * MIN })).action, "start");
});
test("running: left alone unless there is no sign of life at two looks", () => {
  assert.equal(K.decide(facts({ holderPid: 5 })).action, "leave");
  assert.equal(K.decide(facts({ holderPid: 5, alive: { pid: 5, at: now - 9 * MIN } })).action, "leave");
  assert.equal(K.decide(facts({ holderPid: 5, alive: { pid: 4, at: now - 90 * MIN } })).action, "leave");
  const frozen = { holderPid: 5, alive: { pid: 5, at: now - 11 * MIN } };
  assert.equal(K.decide(facts(frozen)).action, "watch");
  assert.equal(K.decide(facts({ ...frozen, suspect: { pid: 5, since: now - 3 * MIN } })).action, "replace");
  assert.equal(K.decide(facts({ ...frozen, suspect: { pid: 4, since: now - 3 * MIN } })).action, "watch");
  assert.equal(K.decide(facts({ ...frozen, suspect: { pid: 5, since: now - 600 * MIN } })).action, "watch");
});
test("a frozen copy is really ended, only at the second look", async () => {
  const child = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], { stdio: "ignore", env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } });
  const gone = new Promise((r) => child.once("exit", r));
  put("avatar-sync.lock", { pid: child.pid, startedAt: ago(0) });
  put("sync-alive.json", { pid: child.pid, at: ago(11 * MIN) });
  assert.equal(K.keeperShouldStart(), false);
  assert.ok(L.liveHolder());
  put("sync-suspect.json", { pid: child.pid, since: ago(3 * MIN) });
  assert.equal(K.keeperShouldStart(), true);
  await gone;
  assert.match(fs.readFileSync(path.join(work, "logs/avatar-sync.log"), "utf8"), /was frozen/);
});
test("after a power cut another program may have the old number: Sync still starts", { skip: process.platform !== "win32" }, () => {
  const other = spawn("ping.exe", ["-n", "30", "127.0.0.1"], { stdio: "ignore" });
  try {
    put("avatar-sync.lock", { pid: other.pid, startedAt: ago(0) });
    assert.equal(L.liveHolder(), null);
    const lock = L.acquireDataRootLock();
    assert.equal(lock.acquired, true);
    L.releaseDataRootLock();
  } finally { other.kill(); }
});
test("File > Exit pauses the keeper; opening Sync ends the pause", () => {
  K.notePause();
  assert.equal(K.keeperShouldStart(), false);
  K.clearPause();
  assert.equal(K.keeperShouldStart(), true);
});
