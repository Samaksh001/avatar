// The Tally tracer: silent by default, useful when asked for, bounded always.
//
// Run: node --test tests/tally-tracer.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const COMPILED = path.join(root, "dist", "main", "tally", "tallyDiagnostic.js");

// Runs the tracer in a child process with a chosen cwd and environment, so
// the flag is read exactly as it would be at startup.
function runTracer({ trace, lines = 5, big = false }) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "avatar-trace-"));
  const script = path.join(cwd, "run.cjs");
  fs.writeFileSync(script, `
    const d = require(${JSON.stringify(COMPILED)});
    if (${big}) {
      // Pre-fill the trace past its own ceiling so rotation has to happen.
      const fsx = require('fs'); const p = require('path');
      fsx.mkdirSync(p.join(process.cwd(), 'logs'), { recursive: true });
      fsx.writeFileSync(p.join(process.cwd(), 'logs', 'tally-diagnostic.log'), 'x'.repeat(9 * 1024 * 1024));
    }
    for (let i = 0; i < ${lines}; i += 1) d.diag('stage:' + i, 'detail=' + i);
    process.stdout.write(JSON.stringify({ enabled: d.isTraceEnabled() }));
  `);
  const env = { ...process.env };
  if (trace === undefined) delete env.AVATAR_SYNC_TRACE; else env.AVATAR_SYNC_TRACE = trace;
  const r = spawnSync(process.execPath, [script], { cwd, env, encoding: "utf8", timeout: 30_000 });
  assert.equal(r.status, 0, `tracer child failed: ${r.stderr}`);
  const logPath = path.join(cwd, "logs", "tally-diagnostic.log");
  return {
    cwd,
    logPath,
    reported: JSON.parse(r.stdout || "{}"),
    exists: fs.existsSync(logPath),
    contents: fs.existsSync(logPath) ? fs.readFileSync(logPath, "utf8") : "",
    rotated: fs.existsSync(`${logPath}.1`),
    rotatedBytes: fs.existsSync(`${logPath}.1`) ? fs.statSync(`${logPath}.1`).size : 0,
  };
}

test("the compiled tracer is what gets tested", () => {
  assert.ok(fs.existsSync(COMPILED), `no compiled tracer at ${COMPILED}. Run npm run build first`);
});

test("with no flag set, nothing is written at all", () => {
  const r = runTracer({ trace: undefined, lines: 50 });
  assert.equal(r.reported.enabled, false, "tracing must be off unless asked for");
  assert.equal(r.exists, false, "fifty trace calls must not create a file, let alone fill one");
});

test("a flag that is not exactly 1 is still off", () => {
  for (const value of ["0", "true", "yes", ""]) {
    const r = runTracer({ trace: value, lines: 5 });
    assert.equal(r.reported.enabled, false, `AVATAR_SYNC_TRACE=${JSON.stringify(value)} must not enable tracing`);
    assert.equal(r.exists, false);
  }
});

test("with the flag on, the trace says enough to chase a hang", () => {
  const r = runTracer({ trace: "1", lines: 4 });
  assert.equal(r.reported.enabled, true);
  assert.ok(r.exists, "the trace file must exist once tracing is on");
  const lines = r.contents.trim().split("\n");
  assert.equal(lines.length, 4, "every call must be recorded, not sampled");
  // A hang hunt needs three things from each line: when, which process, and
  // which stage. Without the pid, two instances write one indistinguishable
  // file -- which is exactly the situation this codebase was in.
  for (const line of lines) {
    assert.match(line, /^\d{4}-\d{2}-\d{2}T[\d:.]+Z /, "each line must start with a timestamp");
    assert.match(line, /\[\d+\]/, "and name the process that wrote it");
  }
  assert.match(lines[0], /stage:0 detail=0/, "and carry the stage and its detail");
  assert.match(lines[3], /stage:3 detail=3/);
});

test("the trace cannot grow without limit", () => {
  const r = runTracer({ trace: "1", lines: 3, big: true });
  assert.ok(r.rotated, "a trace past its ceiling must roll over rather than keep growing");
  assert.ok(r.rotatedBytes > 8 * 1024 * 1024, "the rolled-over file is the one that was too big");
  const current = fs.statSync(r.logPath).size;
  assert.ok(current < 1024, `after rotation the live trace starts small, got ${current} bytes`);
  // Two generations, and no more: the previous one is overwritten next time.
  assert.equal(fs.existsSync(`${r.logPath}.2`), false, "only one generation is kept");
});

test("the heartbeat follows the same flag", () => {
  const source = fs.readFileSync(path.join(root, "src/main/tally/tallyDiagnostic.ts"), "utf8");
  // The heartbeat is what wrote a line a second, forever. It must be behind
  // the flag, and it must be stoppable.
  assert.match(source, /export function startHeartbeat\(\): void \{\s*\n\s*if \(!TRACE_ENABLED/);
  assert.match(source, /export function stopHeartbeat/);
  const main = fs.readFileSync(path.join(root, "src/main/main.ts"), "utf8");
  assert.match(main, /startHeartbeat\(\)/, "and it is still wired up, so a trace run gets one");
  assert.match(main, /stopHeartbeat\(\)/, "and stopped on the way out");
});

test("tracing never becomes the reason a sync fails", () => {
  const source = fs.readFileSync(path.join(root, "src/main/tally/tallyDiagnostic.ts"), "utf8");
  const diag = source.slice(source.indexOf("export function diag"), source.indexOf("let heartbeatHandle"));
  assert.match(diag, /try \{/, "the write is guarded");
  assert.match(diag, /\} catch \{/, "and a failure to trace is swallowed, not thrown");
});
