const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");

// Compile one .ts leaf and load it, resolving its sibling imports the same way.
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
  wrapper._compile(js, wrapper.filename);
  loaded.set(relativePath, wrapper.exports);
  return wrapper.exports;
}

const lock = loadTs("src/main/storage/dataRootLock.ts");

function tempRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "avatar-lock-test-"));
}

test("a first instance takes the data root", () => {
  const dir = tempRoot();
  const result = lock.acquireDataRootLock(dir);
  assert.equal(result.acquired, true);
  assert.ok(fs.existsSync(path.join(dir, "avatar-sync.lock")));
  lock.releaseDataRootLock();
});

test("a second instance on the SAME data root is refused", () => {
  const dir = tempRoot();
  // Stand in for the other session's process by writing a lock that names a
  // pid which is definitely alive: this one.
  fs.writeFileSync(
    path.join(dir, "avatar-sync.lock"),
    JSON.stringify({ pid: process.pid, sessionHint: "session 0", startedAt: new Date().toISOString(), argv: "--background" })
  );
  const result = lock.acquireDataRootLock(dir);
  assert.equal(result.acquired, false);
  assert.match(result.reason, /already using/i);
  // It has to identify the copy that holds the folder -- a message that only
  // says "already running" leaves a person with nothing to act on.
  assert.match(result.reason, new RegExp(String(process.pid)));
  assert.ok(result.reason.includes(dir), "the refusal does not name the data folder in question");
  // And tell them what to do next, in words an office user can act on.
  assert.match(result.reason, /close the other copy/i);
  assert.equal(/AVATAR_SYNC_DATA_ROOT/.test(result.reason), false, "the office-facing refusal must not name an environment variable");
  assert.equal(result.heldBy.pid, process.pid);
});

test("a staging instance on its OWN data root is not blocked by the live one", () => {
  const live = tempRoot();
  const staging = tempRoot();
  fs.writeFileSync(
    path.join(live, "avatar-sync.lock"),
    JSON.stringify({ pid: process.pid, sessionHint: "live", startedAt: new Date().toISOString(), argv: "" })
  );
  const result = lock.acquireDataRootLock(staging);
  assert.equal(result.acquired, true, "an isolated staging copy must still be allowed to run");
  lock.releaseDataRootLock();
});

test("a lock left behind by a dead process is taken over, not honoured forever", () => {
  const dir = tempRoot();
  // A pid that cannot be running: the previous instance was killed, or the
  // machine lost power mid-sync.
  fs.writeFileSync(
    path.join(dir, "avatar-sync.lock"),
    JSON.stringify({ pid: 0x7ffffffe, sessionHint: "gone", startedAt: "2026-09-10T06:33:58.230Z", argv: "--background" })
  );
  const result = lock.acquireDataRootLock(dir);
  assert.equal(result.acquired, true, "a crash must not leave the app permanently unable to start");
  lock.releaseDataRootLock();
});

test("releasing never deletes a lock that belongs to somebody else", () => {
  const dir = tempRoot();
  assert.equal(lock.acquireDataRootLock(dir).acquired, true);
  const lockFile = path.join(dir, "avatar-sync.lock");
  // A third instance overwrote it: releasing ours must leave theirs alone.
  fs.writeFileSync(lockFile, JSON.stringify({ pid: 424242, sessionHint: "other", startedAt: new Date().toISOString(), argv: "" }));
  lock.releaseDataRootLock();
  assert.ok(fs.existsSync(lockFile), "another instance's lock must survive our release");
  assert.equal(JSON.parse(fs.readFileSync(lockFile, "utf8")).pid, 424242);
});

test("EPERM from another session counts as alive, not as dead", () => {
  // The whole point of the data-root lock: the holder is in a different
  // Windows session, so process.kill(pid, 0) may answer EPERM rather than
  // succeeding. Treating EPERM as "not running" would re-open the exact gap
  // this lock exists to close.
  const source = fs.readFileSync(path.join(root, "src/main/storage/dataRootLock.ts"), "utf8");
  assert.match(source, /code === "EPERM"\)\s*return true/);
});

test("the bridge binds one chosen port and never walks to the next", () => {
  const source = fs.readFileSync(path.join(root, "src/main/export/salesOrderExportServer.ts"), "utf8");
  assert.doesNotMatch(source, /FALLBACK_PORTS/, "port walking is what hid the duplicate instance");
  assert.doesNotMatch(source, /Trying \$\{activePort\}/);
  assert.doesNotMatch(source, /BRIDGE_PORT = 5174/);
});
