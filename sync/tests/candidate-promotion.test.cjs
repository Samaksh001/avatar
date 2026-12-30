// Handing a validated fresh-sync candidate over to the live mirror.
//
// The handover now copies the candidate INTO the live database as one SQLite
// transaction, keeps the previous mirror until the new one is verified, and
// keeps the candidate whenever anything fails. These tests prove it by
// behaviour, with a separate process reading the live mirror throughout --
// the part the BI server plays -- and with failures forced part-way:
//
//   reader keeps reading -> candidate ready -> handover -> reader sees the new
//   data -> previous mirror kept until verified -> candidate gone only after
//
//   handover fails -> live mirror unchanged -> candidate kept -> retry succeeds
//   without Tally
//
// Run under Electron's node:   npm run test:promotion
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Module = require("node:module");
const { spawn } = require("node:child_process");
const ts = require("typescript");
const Database = require("better-sqlite3");

const root = path.resolve(__dirname, "..");
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), "avatar-handover-"));
Object.assign(process.env, {
  AVATAR_SYNC_DATA_ROOT: dataRoot,
  // Many small copy steps, so a reader genuinely reads while the copy runs.
  AVATAR_SYNC_BACKUP_PAGES_PER_STEP: "1",
  AVATAR_SYNC_BACKUP_STALL_MS: "1500"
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

const storage = loadTs("src/main/storage/companyStorage.ts");
const candidates = loadTs("src/main/storage/syncCandidate.ts");
const { runMigrations } = loadTs("src/main/db/migrations.ts");

let companySeq = 0;
function nextCompany() {
  companySeq += 1;
  return `Handover Co ${companySeq}`;
}

const columnCache = new Map();
function insertRow(db, table, values) {
  if (!columnCache.has(table)) columnCache.set(table, db.prepare(`PRAGMA table_info(${table})`).all());
  const row = {};
  for (const column of columnCache.get(table)) {
    if (column.pk) continue;
    if (Object.prototype.hasOwnProperty.call(values, column.name)) row[column.name] = values[column.name];
    else if (column.notnull && column.dflt_value === null) {
      row[column.name] = /_at$/.test(column.name) ? "2026-09-13T00:00:00.000Z" : /INT|REAL|NUM/i.test(column.type) ? 0 : `${table}:${column.name}:${Math.random().toString(16).slice(2)}`;
    }
  }
  const names = Object.keys(row);
  db.prepare(`INSERT INTO ${table} (${names.join(", ")}) VALUES (${names.map((n) => `@${n}`).join(", ")})`).run(row);
}

function buildMirror(dbPath, companyName, vouchers, generation) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  runMigrations(db);
  db.prepare("INSERT OR IGNORE INTO companies (id, company_name, normalized_name, external_key, created_at, updated_at) VALUES (1, ?, ?, ?, 'now', 'now')").run(companyName, companyName.toLowerCase(), companyName);
  db.transaction(() => {
    for (let index = 0; index < vouchers; index += 1) {
      insertRow(db, "vouchers", { company_id: 1, company_name: companyName, voucher_number: `V${index}`, voucher_type: "Sales", voucher_date: "20250401", external_key: `${companyName}:${generation}:${index}`, raw_json: "x".repeat(1500), is_deleted: 0 });
    }
  })();
  if (generation) storage.stampCandidateGeneration(db, generation);
  db.pragma("wal_checkpoint(TRUNCATE)");
  db.close();
}

function liveState(dbPath, companyName) {
  const db = new Database(dbPath, { readonly: true, fileMustExist: true });
  try {
    return {
      vouchers: db.prepare("SELECT COUNT(*) AS n FROM vouchers WHERE company_name = ?").get(companyName).n,
      generation: (db.prepare("SELECT value FROM mirror_meta WHERE key = 'candidate_id'").get() || {}).value || "",
      quickCheck: Object.values(db.pragma("quick_check")[0])[0]
    };
  } finally {
    db.close();
  }
}

// A live mirror with `liveVouchers`, and a validated candidate with
// `candidateVouchers`, ready to hand over.
function prepare({ liveVouchers = 300, candidateVouchers = 1200 } = {}) {
  const companyName = nextCompany();
  const info = storage.ensureCompanyStorage(companyName);
  buildMirror(info.dbPath, companyName, liveVouchers, "previous-generation");
  let manifest = candidates.createCandidate(companyName, "20250401", "20260331");
  buildMirror(candidates.candidateDbPath(manifest), companyName, candidateVouchers, manifest.candidateId);
  manifest = candidates.transitionCandidate(manifest, "fetched");
  manifest = candidates.transitionCandidate(manifest, "validating");
  manifest = candidates.transitionCandidate(manifest, "validated", { validatedCounts: storage.mirrorCounts(candidates.candidateDbPath(manifest), companyName) });
  return { companyName, info, manifest, safetyCopy: `${info.dbPath}.last-good-${manifest.candidateId}` };
}

// The BI server's part: a separate process with ONE long-lived read-only
// connection, reading the live mirror every few milliseconds and reporting
// every read, success or error.
function startReader(dbPath, companyName) {
  const script = `
    const Database = require(${JSON.stringify(require.resolve("better-sqlite3"))});
    const db = new Database(${JSON.stringify(dbPath)}, { readonly: true, fileMustExist: true });
    db.pragma("busy_timeout = 5000");
    const count = db.prepare("SELECT COUNT(*) AS n FROM vouchers WHERE company_name = ?");
    const gen = db.prepare("SELECT value FROM mirror_meta WHERE key = 'candidate_id'");
    let stop = false;
    process.stdin.on("data", () => { stop = true; });
    const tick = () => {
      if (stop) { db.close(); process.exit(0); }
      try {
        const n = count.get(${JSON.stringify(companyName)}).n;
        const g = (gen.get() || {}).value || "";
        process.stdout.write(JSON.stringify({ at: Date.now(), n, g }) + "\\n");
      } catch (error) {
        process.stdout.write(JSON.stringify({ at: Date.now(), error: String(error.message) }) + "\\n");
      }
      setTimeout(tick, 2);
    };
    tick();
  `;
  const child = spawn(process.execPath, ["-e", script], { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, stdio: ["pipe", "pipe", "inherit"] });
  const samples = [];
  let buffer = "";
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    let newline;
    while ((newline = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, newline);
      buffer = buffer.slice(newline + 1);
      if (line.trim()) samples.push(JSON.parse(line));
    }
  });
  return {
    samples,
    waitFor: async (count) => { while (samples.length < count) await new Promise((r) => setTimeout(r, 5)); },
    stop: () => new Promise((resolve) => { child.once("exit", resolve); child.stdin.write("stop\n"); })
  };
}

// A separate process holding the live mirror's write lock -- a writer that
// will not let go -- until told to release it.
function holdWriteLock(dbPath) {
  const script = `
    const Database = require(${JSON.stringify(require.resolve("better-sqlite3"))});
    const db = new Database(${JSON.stringify(dbPath)});
    db.exec("BEGIN IMMEDIATE");
    process.stdout.write("locked\\n");
    process.stdin.on("data", () => { db.exec("ROLLBACK"); db.close(); process.exit(0); });
  `;
  const child = spawn(process.execPath, ["-e", script], { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, stdio: ["pipe", "pipe", "inherit"] });
  return {
    ready: new Promise((resolve) => child.stdout.once("data", resolve)),
    release: () => new Promise((resolve) => { child.once("exit", resolve); child.stdin.write("release\n"); })
  };
}

test("the handover completes while another process reads the live mirror, and that reader never sees an error or a half-copied mirror", { timeout: 120_000 }, async () => {
  const { companyName, info, manifest, safetyCopy } = prepare({ liveVouchers: 300, candidateVouchers: 3000 });
  const reader = startReader(info.dbPath, companyName);
  await reader.waitFor(20);
  const stages = [];
  const promoted = await storage.promoteValidatedCandidate(manifest, {
    onStage: (stage) => stages.push({ stage, at: Date.now(), safetyCopyExists: fs.existsSync(safetyCopy), readsSoFar: reader.samples.length })
  });
  await reader.waitFor(reader.samples.length + 20);
  await reader.stop();

  assert.equal(promoted.state, "promoted");
  const errors = reader.samples.filter((sample) => sample.error);
  assert.deepEqual(errors, [], "the reader must never get an error");
  const counts = [...new Set(reader.samples.map((sample) => sample.n))];
  assert.deepEqual(counts.sort((a, b) => a - b), [300, 3000], `the reader saw ${counts.join(", ")} vouchers; anything else is a half-copied mirror`);
  const firstNew = reader.samples.findIndex((sample) => sample.n === 3000);
  assert.ok(firstNew > 0, "the reader saw the previous mirror first");
  assert.ok(reader.samples.slice(firstNew).every((sample) => sample.n === 3000 && sample.g === manifest.candidateId), "once the new mirror is visible, it stays visible, with its own generation");
  assert.ok(reader.samples.slice(0, firstNew).every((sample) => sample.n === 300 && sample.g === "previous-generation"), "before that, every read is entirely the previous mirror");

  const copying = stages.find((entry) => entry.stage === "copying");
  const verifying = stages.find((entry) => entry.stage === "verifying-live");
  assert.ok(copying.safetyCopyExists, "the previous mirror is saved before the copy starts");
  assert.ok(verifying.readsSoFar > copying.readsSoFar, "the reader kept reading during the copy");
  assert.equal(stages.find((entry) => entry.stage === "cleaning-up").safetyCopyExists, true, "the previous mirror is kept until the new one is verified");

  assert.deepEqual(liveState(info.dbPath, companyName), { vouchers: 3000, generation: manifest.candidateId, quickCheck: "ok" });
  assert.equal(fs.existsSync(safetyCopy), false, "the saved previous mirror goes once the new one is verified");
  assert.equal(fs.existsSync(candidates.candidateDbPath(manifest)), false, "the candidate goes only after a verified handover");
  assert.equal(candidates.readCandidate(companyName, manifest.candidateId), null);
});

test("a handover that fails part-way leaves the live mirror unchanged and the candidate kept; the retry succeeds without Tally", { timeout: 60_000 }, async () => {
  const { companyName, info, manifest } = prepare();
  await assert.rejects(storage.promoteValidatedCandidate(manifest, { injectFailure: "copy" }), (error) => {
    assert.equal(error.name, "PromotionFailedError");
    assert.match(error.message, /kept and can be handed over again without syncing/);
    return true;
  });
  assert.deepEqual(liveState(info.dbPath, companyName), { vouchers: 300, generation: "previous-generation", quickCheck: "ok" }, "the live mirror is exactly what it was");
  const kept = candidates.readCandidate(companyName, manifest.candidateId);
  assert.equal(kept.state, "promotion_failed");
  assert.equal(kept.promotion.attempts.length, 1);
  assert.equal(kept.promotion.attempts[0].ok, false);
  assert.ok(fs.existsSync(candidates.candidateDbPath(kept)), "the validated candidate is still on disk");

  const retried = await storage.promoteValidatedCandidate(kept);
  assert.equal(retried.state, "promoted");
  assert.deepEqual(liveState(info.dbPath, companyName), { vouchers: 1200, generation: manifest.candidateId, quickCheck: "ok" });
});

// The realistic failure: something else writing to the live mirror. SQLite's
// backup can then report success without committing, so this is also the test
// that verification is real -- the handover must notice that nothing changed,
// say so, and not pretend it put anything back.
test("a writer holding the live mirror fails the handover cleanly: nothing changes, nothing hangs, the retry succeeds", { timeout: 60_000 }, async () => {
  const { companyName, info, manifest } = prepare();
  const lock = holdWriteLock(info.dbPath);
  await lock.ready;
  const stages = [];
  try {
    await assert.rejects(
      storage.promoteValidatedCandidate(manifest, { onStage: (stage) => stages.push(stage) }),
      /did not commit -- another program was holding the live mirror's write lock|kept the live mirror locked/
    );
  } finally {
    await lock.release();
  }
  assert.ok(!stages.includes("restoring-previous"), `nothing had changed, so nothing should be put back: ${stages.join(" -> ")}`);
  assert.deepEqual(liveState(info.dbPath, companyName), { vouchers: 300, generation: "previous-generation", quickCheck: "ok" });
  const kept = candidates.readCandidate(companyName, manifest.candidateId);
  assert.equal(kept.state, "promotion_failed");
  const retried = await storage.promoteValidatedCandidate(kept);
  assert.equal(retried.state, "promoted");
  assert.equal(liveState(info.dbPath, companyName).vouchers, 1200);
});

test("if the live mirror does not verify after the copy, the previous mirror is put back and the candidate kept", { timeout: 60_000 }, async () => {
  const { companyName, info, manifest, safetyCopy } = prepare();
  await assert.rejects(storage.promoteValidatedCandidate(manifest, { injectFailure: "verify" }), /previous mirror was put back/);
  assert.deepEqual(liveState(info.dbPath, companyName), { vouchers: 300, generation: "previous-generation", quickCheck: "ok" });
  assert.equal(fs.existsSync(safetyCopy), false, "with the previous mirror back in place, its saved copy is not needed");
  const kept = candidates.readCandidate(companyName, manifest.candidateId);
  assert.equal(kept.state, "promotion_failed");
  assert.equal((await storage.promoteValidatedCandidate(kept)).state, "promoted");
});

test("a handover that already committed before an interruption is verified and finished, never copied twice", { timeout: 60_000 }, async () => {
  const { companyName, info, manifest } = prepare();
  const promoting = candidates.transitionCandidate(manifest, "promoting");
  // The commit happened; the app stopped before it could verify and tidy.
  const source = new Database(candidates.candidateDbPath(promoting), { readonly: true });
  await source.backup(info.dbPath);
  source.close();
  const recovered = candidates.recoverCandidatesAtStartup(companyName, storage.readMirrorGeneration(info.dbPath));
  assert.equal(recovered.interrupted, 1);
  const afterRestart = candidates.readCandidate(companyName, manifest.candidateId);
  assert.equal(afterRestart.state, "promotion_failed");
  assert.match(afterRestart.history.at(-1).note, /after the handover committed/);

  const stages = [];
  const finished = await storage.promoteValidatedCandidate(afterRestart, { onStage: (stage) => stages.push(stage) });
  assert.equal(finished.state, "promoted");
  assert.ok(!stages.includes("copying"), `the data was copied again: ${stages.join(" -> ")}`);
  assert.equal(liveState(info.dbPath, companyName).vouchers, 1200);
});

test("startup cleanup never removes a validated candidate, an undecided one, or the previous mirror it depends on", () => {
  const companyName = nextCompany();
  const info = storage.ensureCompanyStorage(companyName);
  buildMirror(info.dbPath, companyName, 10, "previous-generation");
  const make = (states) => {
    let manifest = candidates.createCandidate(companyName, "20250401", `2026033${states.length}`);
    buildMirror(candidates.candidateDbPath(manifest), companyName, 5, manifest.candidateId);
    for (const state of states) manifest = candidates.transitionCandidate(manifest, state);
    return manifest;
  };
  const validated = make(["fetched", "validating", "validated"]);
  const failed = make(["fetched", "validating", "validated", "promoting", "promotion_failed"]);
  const promoting = make(["fetched", "validating", "validated", "promoting"]);
  const fetching = make([]);
  fs.writeFileSync(`${info.dbPath}.last-good-${promoting.candidateId}`, "previous mirror");
  fs.writeFileSync(path.join(info.companyDir, ".fresh-sync-999-1-legacy.db"), "an unrecorded legacy candidate");

  candidates.recoverCandidatesAtStartup(companyName, storage.readMirrorGeneration(info.dbPath));
  storage.recoverCompanyStorageArtifacts(companyName, candidates.protectedCandidateIds(companyName));

  for (const manifest of [validated, failed, promoting, fetching]) {
    assert.ok(fs.existsSync(candidates.candidateDbPath(manifest)), `${manifest.state} candidate was removed`);
  }
  assert.equal(candidates.readCandidate(companyName, promoting.candidateId).state, "promotion_failed");
  assert.ok(fs.existsSync(`${info.dbPath}.last-good-${promoting.candidateId}`), "the undecided handover's previous mirror was removed");
  assert.equal(fs.existsSync(path.join(info.companyDir, ".fresh-sync-999-1-legacy.db")), false, "legacy unrecorded candidates are still tidied");
  assert.throws(() => candidates.removeCandidate(candidates.readCandidate(companyName, validated.candidateId), "unvalidated-cleanup"), /Refusing to remove validated candidate/);
});

test("a full sync continues from its own unfinished candidate, and never from another range's", () => {
  const companyName = nextCompany();
  storage.ensureCompanyStorage(companyName);
  const unfinished = candidates.createCandidate(companyName, "20250401", "20260930");
  buildMirror(candidates.candidateDbPath(unfinished), companyName, 3, unfinished.candidateId);
  assert.equal(candidates.findReusableCandidate(companyName, "20250401", "20260930").candidateId, unfinished.candidateId);
  assert.equal(candidates.findReusableCandidate(companyName, "20250401", "20260331"), null);
  assert.throws(() => candidates.transitionCandidate(candidates.transitionCandidate(unfinished, "fetched"), "promoting"), /cannot go from fetched to promoting/);
});

test("a recorded integrity check is trusted only for the same file, recently", () => {
  const now = Date.parse("2026-09-13T10:00:00.000Z");
  const record = { checkedAt: "2026-09-13T09:00:00.000Z", sizeBytes: 4096, mtimeMs: 1757754000000.5, result: "ok" };
  const same = { size: 4096, mtimeMs: 1757754000000.5 };
  assert.equal(storage.integrityStillValid(record, same, now), true);
  assert.equal(storage.integrityStillValid(undefined, same, now), false, "no record");
  assert.equal(storage.integrityStillValid(record, null, now), false, "file missing");
  assert.equal(storage.integrityStillValid(record, { ...same, size: 8192 }, now), false, "size changed");
  assert.equal(storage.integrityStillValid(record, { ...same, mtimeMs: same.mtimeMs + 2000 }, now), false, "file rewritten");
  assert.equal(storage.integrityStillValid({ ...record, result: "bad" }, same, now), false, "a failed check");
  assert.equal(storage.integrityStillValid(record, same, now + storage.INTEGRITY_CHECK_MAX_AGE_MS), false, "too old");
  assert.equal(storage.integrityStillValid({ ...record, checkedAt: "2026-09-14T09:00:00.000Z" }, same, now), false, "checked in the future");
});

test("a candidate with a current integrity record hands over; one damaged after its check is checked again and refused", { timeout: 60_000 }, async () => {
  // Current record: handed over.
  {
    const { companyName, info, manifest } = prepare();
    const file = storage.candidateFileStat(candidates.candidateDbPath(manifest));
    const recorded = candidates.transitionCandidate(manifest, "validated", {
      integrity: { checkedAt: new Date().toISOString(), sizeBytes: file.size, mtimeMs: file.mtimeMs, result: "ok" }
    });
    assert.equal((await storage.promoteValidatedCandidate(recorded)).state, "promoted");
    assert.equal(liveState(info.dbPath, companyName).vouchers, 1200);
  }
  // Damaged after the check: the stale record is ignored, quick_check runs,
  // and the live mirror is untouched.
  {
    const { companyName, info, manifest } = prepare();
    const candidatePath = candidates.candidateDbPath(manifest);
    const file = storage.candidateFileStat(candidatePath);
    const recorded = candidates.transitionCandidate(manifest, "validated", {
      integrity: { checkedAt: new Date().toISOString(), sizeBytes: file.size, mtimeMs: file.mtimeMs, result: "ok" }
    });
    const fd = fs.openSync(candidatePath, "r+");
    try {
      const pageSize = 4096;
      const garbage = Buffer.alloc(pageSize * 8, 0xa5);
      fs.writeSync(fd, garbage, 0, garbage.length, Math.floor(file.size / 2 / pageSize) * pageSize);
    } finally {
      fs.closeSync(fd);
    }
    fs.utimesSync(candidatePath, new Date(), new Date(Date.now() + 5000));
    await assert.rejects(storage.promoteValidatedCandidate(recorded), /quick check|malformed|corrupt/i);
    assert.deepEqual(liveState(info.dbPath, companyName), { vouchers: 300, generation: "previous-generation", quickCheck: "ok" });
    assert.equal(candidates.readCandidate(companyName, manifest.candidateId).state, "promotion_failed");
  }
});

test.after(() => {
  try { fs.rmSync(dataRoot, { recursive: true, force: true }); } catch { /* temp */ }
});
