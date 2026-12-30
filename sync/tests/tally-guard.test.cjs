// A Tally that has just started, or that closed soon after a question, is left
// alone: someone may be on its login screen.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { TallyGuard, listenerPid, lookForTally, startTallyWatch, stopTallyWatch, mayAskTally, tallyState } = require("../dist/main/tally/tallyGuard.js");
const { fetchCompanies, QUICK_CHECK } = require("../dist/main/tally/tallyClient.js");

const MIN = 60_000;
const guard = () => new TallyGuard(() => 5 * MIN);

test("a port that has just opened is left alone for the set time (Tally on another PC)", () => {
  const g = guard();
  g.seen({ open: false }, 0);
  g.seen({ open: true }, 10 * MIN);
  assert.ok(g.waiting(10 * MIN));
  assert.ok(g.waiting(14.9 * MIN));
  assert.equal(g.waiting(15 * MIN), null);
});

test("on this PC the start of the program counts, not when it was first seen", () => {
  const old = guard();
  old.seen({ open: true, pid: 7, startedAt: 0 }, 60 * MIN);
  assert.equal(old.waiting(60 * MIN), null);
  const fresh = guard();
  fresh.seen({ open: true, pid: 7, startedAt: 59 * MIN }, 60 * MIN);
  assert.ok(fresh.waiting(60 * MIN));
  // Closed and opened again between two looks: another program, so it waits again.
  assert.equal(old.seen({ open: true, pid: 8, startedAt: 61 * MIN }, 61 * MIN), true);
  assert.ok(old.waiting(65 * MIN));
});

test("gone soon after a question: 15 minutes, then 30, then 60, never at once", () => {
  const g = guard();
  let now = 0;
  g.seen({ open: true, startedAt: -60 * MIN }, now);
  for (const minutes of [15, 30, 60, 60]) {
    g.asked(now);
    assert.equal(g.seen({ open: false }, now + 5000), true);
    g.seen({ open: true, startedAt: now - 60 * MIN }, now + 10_000);
    assert.match(g.waiting(now + 10_000).message, /closed soon after.*Log in to your company/);
    assert.ok(g.waiting(now + 5000 + minutes * MIN - 1));
    assert.equal(g.waiting(now + 5000 + minutes * MIN), null);
    now += 5000 + minutes * MIN;
  }
  // It answered and stayed open: the next loss counts as the first again.
  g.asked(now + 1);
  g.seen({ open: true }, now + 30_000);
  g.asked(now + 40_000);
  g.seen({ open: false }, now + 41_000);
  assert.equal(g.waiting(now + 41_000 + 15 * MIN), null);
});

test("closed a while after the last question is an ordinary close", () => {
  const g = guard();
  g.seen({ open: true, startedAt: -60 * MIN }, 0);
  g.asked(0);
  assert.equal(g.seen({ open: false }, 20_000), true);
  assert.equal(g.waiting(20_000), null);
});

test("open companies end the wait; no open company starts it again", () => {
  const g = guard();
  g.seen({ open: true }, 0);
  g.answered(2, 1000);
  assert.equal(g.waiting(1000), null);
  g.answered(0, 2000);
  assert.ok(g.waiting(2000));
});

test("the listening program is read from netstat in any Windows language", () => {
  const text = "  Proto  Lokale Adresse  Remoteadresse  Status  PID\r\n  TCP    127.0.0.1:59000  127.0.0.1:9000  HERGESTELLT  5\r\n  TCP    0.0.0.0:9000   0.0.0.0:0   ABHÖREN   4312\r\n  TCP    [::]:9001  [::]:0  ABHÖREN  88\r\n";
  assert.equal(listenerPid(text, 9000), 4312);
  assert.equal(listenerPid(text, 9001), 88);
  assert.equal(listenerPid(text, 59000), 0);
});

const PORT = 5611;
async function startFake() {
  const child = spawn(process.execPath, [path.join(__dirname, "fake-tally", "server.mjs"), String(PORT)], { stdio: ["ignore", "pipe", "inherit"] });
  await new Promise((resolve) => child.stdout.once("data", resolve));
  return child;
}
const stop = (child) => new Promise((resolve) => { child.once("exit", resolve); child.kill(); });
const requests = async () => (await (await fetch(`http://127.0.0.1:${PORT}/log`)).json()).requests.length;

test("with a fake Tally: opens, closes just after a question, opens again", { timeout: 90_000 }, async () => {
  assert.equal((await lookForTally("127.0.0.1", PORT)).open, false);
  const gone = [];
  startTallyWatch({ target: () => ({ ip: "127.0.0.1", port: PORT }), startWaitMs: () => 5 * MIN, busy: () => false, onGone: (wait) => gone.push(wait) });
  let fake;
  try {
    assert.equal(await mayAskTally(), null);
    assert.equal(tallyState().open, false);

    fake = await startFake();
    assert.match((await mayAskTally()).message, /just started/);
    assert.equal(tallyState().open, true);
    assert.equal(await requests(), 0, "looking at it sent it nothing");

    // Someone presses the button: it is asked, and the open companies end the wait.
    assert.equal((await fetchCompanies("127.0.0.1", PORT, QUICK_CHECK)).data.length, 2);
    assert.equal(await mayAskTally(), null);

    await stop(fake);
    assert.match((await mayAskTally()).message, /closed soon after/);
    assert.equal(gone.length, 1);

    fake = await startFake();
    const wait = await mayAskTally();
    assert.match(wait.message, /closed soon after/);
    assert.ok(Date.parse(wait.until) - Date.now() > 14 * MIN);
    assert.equal(await requests(), 0);
  } finally {
    stopTallyWatch();
    if (fake) await stop(fake);
  }
  assert.equal(await mayAskTally(), null, "nothing is held back once the watch is off");
});
