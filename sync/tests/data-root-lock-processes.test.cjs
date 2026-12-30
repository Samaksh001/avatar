// The data-root lock, proved with real processes rather than one.
//
// Run: node --test tests/data-root-lock-processes.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync, spawn } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const COMPILED = path.join(root, "dist", "main", "storage", "dataRootLock.js");

// A tiny program that tries to take a data root and says what happened.
// --hold keeps the process alive so a second attempt meets a LIVE holder.
const HOLDER = path.join(os.tmpdir(), "avatar-lock-holder.cjs");
fs.writeFileSync(HOLDER, `
const lock = require(${JSON.stringify(COMPILED)});
const dataRoot = process.argv[2];
const hold = process.argv.includes('--hold');
const graceful = process.argv.includes('--graceful');
const result = lock.acquireDataRootLock(dataRoot);
process.stdout.write(JSON.stringify({ pid: process.pid, acquired: result.acquired, reason: result.reason || null, heldByPid: result.heldBy ? result.heldBy.pid : null }) + '\\n');
if (!hold) { if (graceful) lock.releaseDataRootLock(); process.exit(result.acquired ? 0 : 3); }
// Held: wait to be killed, or released on demand.
process.on('SIGTERM', () => { if (graceful) lock.releaseDataRootLock(); process.exit(0); });
process.stdin.on('data', (d) => { if (String(d).trim() === 'release') { lock.releaseDataRootLock(); process.exit(0); } });
setInterval(() => {}, 1000);
`);

const tempRoot = () => fs.mkdtempSync(path.join(os.tmpdir(), "avatar-lockproc-"));
const lockFile = (dir) => path.join(dir, "avatar-sync.lock");

function attempt(dataRoot, args = []) {
  const r = spawnSync(process.execPath, [HOLDER, dataRoot, ...args], { encoding: "utf8", timeout: 20_000 });
  const line = String(r.stdout || "").trim().split("\n").filter(Boolean).pop();
  assert.ok(line, `holder printed nothing. stderr: ${r.stderr}`);
  return JSON.parse(line);
}

function startHolder(dataRoot, args = []) {
  const child = spawn(process.execPath, [HOLDER, dataRoot, "--hold", ...args], { stdio: ["pipe", "pipe", "pipe"] });
  return new Promise((resolve, reject) => {
    let buffer = "";
    const timer = setTimeout(() => reject(new Error("holder did not report within 20s")), 20_000);
    child.stdout.on("data", (d) => {
      buffer += String(d);
      const line = buffer.split("\n").find(Boolean);
      if (line) { clearTimeout(timer); resolve({ child, report: JSON.parse(line) }); }
    });
    child.on("error", reject);
  });
}

const waitForExit = (child) => new Promise((resolve) => child.on("exit", resolve));

test("the compiled module is what gets tested", () => {
  assert.ok(fs.existsSync(COMPILED), `no compiled lock at ${COMPILED}. Run npm run build first`);
});

test("one process takes the data root, and says so on disk", async () => {
  const dir = tempRoot();
  const { child, report } = await startHolder(dir);
  try {
    assert.equal(report.acquired, true);
    assert.ok(fs.existsSync(lockFile(dir)), "the lock file must exist while it is held");
    const onDisk = JSON.parse(fs.readFileSync(lockFile(dir), "utf8"));
    assert.equal(onDisk.pid, report.pid, "the lock must name the process that holds it");
    assert.ok(Date.parse(onDisk.startedAt), "and when it took it");
  } finally { child.kill(); await waitForExit(child); }
});

test("a SECOND process on the same root is refused, and told who has it", async () => {
  const dir = tempRoot();
  const { child, report: first } = await startHolder(dir);
  try {
    const second = attempt(dir);
    assert.equal(second.acquired, false, "two processes must never share one mirror");
    assert.equal(second.heldByPid, first.pid, "the refusal must name the process that actually holds it");
    assert.match(second.reason, /already using/i);
    // The message is shown in a dialog to whoever double-clicked, so it has to
    // be usable by an office user, not only by whoever finds it in a log.
    assert.ok(second.reason.includes(dir), "the refusal must name the data folder in question");
    assert.match(second.reason, /close the other copy/i, "and say what to do about it");
    assert.equal(/AVATAR_SYNC_DATA_ROOT/.test(second.reason), false, "without naming an environment variable at an office user");
    // The lock still belongs to the first process, untouched.
    assert.equal(JSON.parse(fs.readFileSync(lockFile(dir), "utf8")).pid, first.pid);
  } finally { child.kill(); await waitForExit(child); }
});

test("a staging copy on its OWN root runs alongside the live one", async () => {
  const live = tempRoot();
  const staging = tempRoot();
  const { child, report: liveHolder } = await startHolder(live);
  try {
    const stagingHolder = attempt(staging);
    assert.equal(stagingHolder.acquired, true, "an isolated staging root is not a duplicate and must still run");
    assert.notEqual(stagingHolder.pid, liveHolder.pid);
    assert.equal(JSON.parse(fs.readFileSync(lockFile(live), "utf8")).pid, liveHolder.pid, "and it must not disturb the live lock");
  } finally { child.kill(); await waitForExit(child); }
});

test("a killed process does not lock the data root forever", async () => {
  const dir = tempRoot();
  const { child, report: crashed } = await startHolder(dir);
  // TerminateProcess, not a clean shutdown: no before-quit handler runs, so
  // the lock file is left behind naming a pid that no longer exists. This is
  // the power-cut case, and refusing to start after one would be a worse
  // failure than the one being prevented.
  child.kill();
  await waitForExit(child);
  assert.ok(fs.existsSync(lockFile(dir)), "the crash really did leave the lock behind");
  assert.equal(JSON.parse(fs.readFileSync(lockFile(dir), "utf8")).pid, crashed.pid);

  const next = attempt(dir, ["--graceful"]);
  assert.equal(next.acquired, true, "the next start must take over a lock naming a dead process");
});

test("a clean shutdown hands the root straight back", async () => {
  const dir = tempRoot();
  const { child } = await startHolder(dir, ["--graceful"]);
  child.stdin.write("release\n");
  await waitForExit(child);
  assert.equal(fs.existsSync(lockFile(dir)), false, "a clean release removes its own lock");
  assert.equal(attempt(dir).acquired, true, "so the next start is immediate, not a stale-lock recovery");
});

test("releasing never takes a lock that belongs to somebody else", async () => {
  const dir = tempRoot();
  const { child, report: first } = await startHolder(dir, ["--graceful"]);
  // Somebody else's lock, written over ours while we hold it.
  fs.writeFileSync(lockFile(dir), JSON.stringify({ pid: 424242, sessionHint: "other", startedAt: new Date().toISOString(), argv: "" }));
  child.stdin.write("release\n");
  await waitForExit(child);
  assert.ok(fs.existsSync(lockFile(dir)), "another process's lock must survive our release");
  assert.equal(JSON.parse(fs.readFileSync(lockFile(dir), "utf8")).pid, 424242);
  assert.notEqual(first.pid, 424242);
});

test("two processes racing for one root produce exactly one winner", async () => {
  const dir = tempRoot();
  // Started together rather than in sequence: the real case is the BI service
  // and the logon task firing seconds apart on boot.
  const holders = await Promise.all([startHolder(dir), startHolder(dir)]);
  try {
    const winners = holders.filter((h) => h.report.acquired);
    assert.equal(winners.length, 1, `expected exactly one winner, got ${winners.length}`);
    const loser = holders.find((h) => !h.report.acquired);
    assert.equal(loser.report.heldByPid, winners[0].report.pid, "the loser must name the winner");
  } finally {
    for (const h of holders) { h.child.kill(); await waitForExit(h.child); }
  }
});

test("a single instance restarting is never blocked by its own previous run", async () => {
  const dir = tempRoot();
  // The ordinary daily case: Sync stops, Sync starts again. It must not need
  // a stale-lock recovery, and it must never refuse itself.
  for (let restart = 0; restart < 3; restart += 1) {
    const { child } = await startHolder(dir, ["--graceful"]);
    child.stdin.write("release\n");
    await waitForExit(child);
  }
  const final = attempt(dir, ["--graceful"]);
  assert.equal(final.acquired, true, "three clean restarts in a row must all succeed");
});
