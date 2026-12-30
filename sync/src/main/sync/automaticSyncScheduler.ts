import { getDb, getDbPath } from "../db/database";
import { getSettings, saveSettings } from "../config/settingsStore";
import type { AppLogger } from "../logs/logger";
import type { StagedSyncInput, StagedSyncResult } from "../staged/stagedSync";
import { companyStorage, selectCompanyDatabase } from "../storage/companyStorage";
import type { Coverage } from "../storage/shortReads";
import { quickCompanyNames, quickSettings, refreshQuickStatus } from "./quickStatus";
import { readInBackground } from "../workers/readWorkerClient";
import { priorityWaiting, assertWorkerTaskIdle, forceEndWorkerTask, isWorkerTaskRunning, requestStopWorkerTask, runExclusiveMainProcessTallyTask, runWorkerTask } from "../workers/runWorker";
import { fetchCompanies, postTallyRawXml, QUICK_CHECK } from "../tally/tallyClient";
import { mayAskTally, startTallyWatch, stopTallyWatch, tallyState, type TallyWait } from "../tally/tallyGuard";
import fs from "node:fs";
import path from "node:path";
import { BASIS, DAY_BATCH, DAY_GAP_MS, DAY_TOTALS_EVERY_MS, firstQty, movedItems, withReadItems, type GodownItem, type GodownSnapshot, GODOWN_STOCK_KEY, QUEUE_GAP_MS, readGodownStock, REQUEST_TIMEOUT_MS, type GodownProgress } from "../godown/godownStock";
import { MAX_RUN_MS, stallLimitFor, watchdogStep } from "./syncWatchdog";
import type { SyncProgress } from "../tally/tallyTypes";
import { inHours, OFFICE_COMPANY_GAP_MS, OFFICE_HOURS, officeHoursGentle, TALLY_REST_MS, type OfficeHours } from "./officeHours";
import { baselinesAfter, choosePass, PASS_LABEL, passRange, type Baselines, type ChangeNumbers } from "./syncPassPlan";
import { FAST_BACKOFF_MS, FAST_CHECK_MS, FAST_REST_AFTER_PASS_MS, fastBillsOn, newFastMemory, noteTriggered, offFlagExists, pickChangedCompany } from "./fastBills";
import { avatarDataRoot } from "../storage/dataRoot";

const FREQUENCY_MS = {
  "5m": 5 * 60_000,
  "10m": 10 * 60_000,
  "15m": 15 * 60_000,
  "30m": 30 * 60_000,
  "1h": 60 * 60_000,
  "6h": 6 * 60 * 60_000,
  "24h": 24 * 60 * 60_000
} as const;

const lastSweepAttemptByCompany = new Map<string, number>();

let timer: NodeJS.Timeout | null = null;
let tickRunning = false;
let lastSkipReason = "";
const lastAttemptByCompany = new Map<string, number>();

// Is this company ready to be synced automatically at all? Read in the read
// thread (storage/shortReads.ts). maybeAdoptAutomatic() uses it to ask "is
// this machine set up".
function coverageFor(companyName: string): Promise<Coverage | null> {
  return readInBackground<Coverage | null>("coverage", companyName, "short");
}

// Makes this company the main process's current one, but only while nothing
// else is using that: an order push keeps its company selected while it waits
// for Tally, and writes "exported" there afterwards. Switching under it would
// put that record in the other company's file, and the order could be sent
// twice. Throws the same "Cannot start ..." the callers already report.
function claimCompany(companyName: string, action: string): void {
  assertWorkerTaskIdle(action);
  selectCompanyDatabase(companyName);
}

// Tally's last-change numbers for one company, or null when they cannot be
// had (Tally not answering, the company not open, the number not sent).
async function tallyChangeNumbers(settings: ReturnType<typeof getSettings>, companyName: string): Promise<ChangeNumbers | null> {
  try {
    const companies = await fetchCompanies(settings.ip, settings.port, QUICK_CHECK);
    if (!companies.ok) return null;
    const wanted = companyName.trim().toLowerCase();
    const company = companies.data.find((c) => c.name.trim().toLowerCase() === wanted);
    if (!company?.altVchId) return null;
    return { vch: company.altVchId, both: `${company.altVchId}/${company.altMstId || ""}` };
  } catch {
    return null;
  }
}

function baselinesFor(companyName: string): Baselines {
  const saved = getSettings().changeNumbersByCompany?.[companyName];
  return { quick: saved?.quick || "", wide: saved?.wide || "", wideAt: saved?.wideAt || "", sweep: saved?.sweep || "" };
}

// The first measurement behind reading a window at all (kept for history):
//
// The important part of that table is that `<FETCH>ALTERID</FETCH>` does
// NOT slim the response: Tally returns the full default voucher record,
// about 1.2 KB each, whatever is asked for. So the cost of asking "did
// anything change?" is proportional to how many vouchers are IN THE WINDOW,
// not to how many actually changed -- and with a window pinned to the start
// of the financial year it grows every month until March.
//
// Reading the whole year every five minutes is therefore roughly 10 MB per
// company per cycle, about 3.6 GB of XML a day across two companies, all of
// which the Electron side then has to parse. That is where the parse hang
// this app has already been bitten by lives.
//
// So most cycles read only the recent window, and the full range is swept
// on a slow beat. The sweep is what keeps this CORRECT: a voucher can be
// back-dated into any month, and a narrow window alone would never see it.
// A back-dated edit is picked up within FULL_SWEEP_HOURS rather than within
// five minutes, which is the honest trade and the right one -- nothing in
// the dispatch workflow depends on noticing a change to a March voucher in
// the next five minutes.

let lastSkipLoggedAt = 0;
function logSkipOnce(logger: AppLogger, reason: string): void {
  if (reason === lastSkipReason && Date.now() - lastSkipLoggedAt < 60 * 60 * 1000) return;
  lastSkipReason = reason;
  lastSkipLoggedAt = Date.now();
  logger.info(reason);
}

// Turn automatic syncing on by itself, once and only once, for a machine that
// is demonstrably ready for it.
async function maybeAdoptAutomatic(logger: AppLogger): Promise<void> {
  const settings = quickSettings();
  if (settings.syncTypeChosen || settings.syncType === "automatic") return;
  const companyName = settings.selectedCompany.trim();
  if (!companyName || !(await coverageFor(companyName))) return;
  // Someone may have chosen while the disk was read.
  const latest = getSettings();
  if (latest.syncTypeChosen || latest.syncType === "automatic") return;
  saveSettings({ syncType: "automatic", syncFrequency: "5m", syncTypeChosen: true });
  logger.info(`Automatic sync switched on for ${companyName}, every 5 minutes. Change it any time under Sync settings.`);
}

// Every company this machine actually holds a mirror for, not just the one
// showing in the window.
function companiesToSync(): string[] {
  const settings = quickSettings();
  const allowed = new Set((settings.allowedCompanies || []).map((name) => name.trim()).filter(Boolean));
  const selected = settings.selectedCompany.trim();
  const names: string[] = [];
  for (const companyName of quickCompanyNames()) {
    const name = companyName.trim();
    if (!name) continue;
    if (allowed.size && !allowed.has(name) && name !== selected) continue;
    names.push(name);
  }
  if (selected && !names.includes(selected)) names.push(selected);
  return names;
}

// Which company is most overdue, or none.
function nextCompanyDue(companies: string[], frequency: number): string | null {
  const settings = quickSettings();
  let due: string | null = null;
  let dueSince = -1;
  for (const companyName of companies) {
    const lastSuccess = Date.parse(settings.lastSyncByCompany?.[companyName] || "") || 0;
    const lastAttempt = lastAttemptByCompany.get(companyName) || 0;
    const idleFor = Date.now() - Math.max(lastSuccess, lastAttempt);
    if (idleFor < frequency) continue;
    if (idleFor > dueSince) {
      dueSince = idleFor;
      due = companyName;
    }
  }
  return due;
}

// The office hours in the settings: Tally is asked for less while people work in it.
function gentleNow(): ReturnType<typeof officeHoursGentle> {
  const settings = quickSettings();
  return officeHoursGentle(new Date(), { from: settings.officeFrom, to: settings.officeTo });
}

let tickInFlight = false;
// After a pass that Tally answered slowly or not at all in office hours,
// nothing automatic is asked of it until this time. "Sync now" still works.
let restUntil = 0;
function restIfOfficeHours(logger: AppLogger, companyName: string): void {
  if (!Object.keys(gentleNow()).length) return;
  restUntil = Date.now() + TALLY_REST_MS;
  logger.info(`Leaving Tally alone for ${TALLY_REST_MS / 60_000} minutes after the last pass of ${companyName}.`);
}
async function tick(logger: AppLogger): Promise<void> {
  if (tickInFlight || fastInFlight || tickRunning || isWorkerTaskRunning() || priorityWaiting()) return;
  if (Date.now() < restUntil) return;
  tickInFlight = true;
  try {
    await tickOnce(logger);
  } finally {
    tickInFlight = false;
  }
}

async function tickOnce(logger: AppLogger): Promise<void> {
  await refreshQuickStatus();
  await maybeAdoptAutomatic(logger);
  const settings = quickSettings();
  if (settings.syncType !== "automatic") return;
  const companies = companiesToSync();
  if (!companies.length) {
    logSkipOnce(logger, "Automatic sync is enabled but no company has a mirror on this machine yet.");
    return;
  }
  const frequency = FREQUENCY_MS[settings.syncFrequency];
  if (!nextCompanyDue(companies, frequency)) return;
  const wait = await mayAskTally();
  if (wait) {
    logSkipOnce(logger, wait.message);
    return;
  }
  const open = await fetchCompanies(settings.ip, settings.port, QUICK_CHECK).catch(() => null);
  if (!open || !open.ok) {
    for (const name of companies) {
      lastAttemptByCompany.set(name, Date.now());
      noteOutcome(name, false, `Tally is not answering (${open?.message || "no reply"}). Open Tally on this PC; it syncs again by itself.`);
    }
    logSkipOnce(logger, `Tally is not answering (${open?.message || "no reply"}), so no company was synced. It is asked again next time.`);
    return;
  }
  const { ready, notOpen } = splitByOpen(companies, open.data.map((company) => company.name));
  for (const name of notOpen) {
    lastAttemptByCompany.set(name, Date.now());
    noteOutcome(name, false, "Not open in Tally. It syncs again by itself as soon as it is opened.");
    if (!notOpenLogged.has(name)) {
      notOpenLogged.add(name);
      logger.info(`"${name}" is not open in Tally, so it is skipped until it is opened (open now: ${open.data.map((company) => company.name).join(", ") || "none"}).`);
    }
  }
  for (const name of ready) notOpenLogged.delete(name);
  const companyName = nextCompanyDue(ready, frequency);
  if (!companyName) return;
  lastSkipReason = "";

  await runAutomaticSync(companyName, settings, logger);
}

// Which of this machine's companies Tally has open (names compared as Tally
// writes them, ignoring case and outer spaces).
const notOpenLogged = new Set<string>();
export function splitByOpen(companies: string[], openInTally: string[]): { ready: string[]; notOpen: string[] } {
  const open = new Set(openInTally.map((name) => name.trim().toLowerCase()));
  const ready: string[] = [];
  const notOpen: string[] = [];
  for (const name of companies) (open.has(name.trim().toLowerCase()) ? ready : notOpen).push(name);
  return { ready, notOpen };
}

// Fast bills (sync/fastBills.ts): every FAST_CHECK_MS, the same company-list
// question the tick asks; a company whose AltVchID moved past its last good
// pass is synced at once. The tick above stays as the backstop.
let fastTimer: NodeJS.Timeout | null = null;
let fastInFlight = false;
let fastNextAt = 0;
const fastMemory = newFastMemory();
let fastWasOn: boolean | null = null;

// Both off switches, read fresh each time (settings.json via the background
// reader, the flag file without blocking).
async function fastBillsEnabled(): Promise<boolean> {
  return fastBillsOn(quickSettings().fastBills, await offFlagExists(avatarDataRoot()));
}

async function fastCheck(logger: AppLogger): Promise<void> {
  if (fastInFlight || tickInFlight || tickRunning || isWorkerTaskRunning() || priorityWaiting()) return;
  if (Date.now() < fastNextAt || Date.now() < restUntil) return;
  fastInFlight = true;
  try {
    await refreshQuickStatus();
    const settings = quickSettings();
    if (settings.syncType !== "automatic") return;
    const on = await fastBillsEnabled();
    if (on !== fastWasOn) {
      if (fastWasOn !== null) logger.info(on ? "Fast bills switched on: a bill saved in Tally is synced within seconds." : "Fast bills switched off: back to the timed sync.");
      fastWasOn = on;
    }
    if (!on) return;
    // In office hours a company that was synced in the last half hour
    // waits; its new bills go together in one pass.
    const gapMs = Object.keys(gentleNow()).length ? OFFICE_COMPANY_GAP_MS : 0;
    const companies = companiesToSync().filter((name) => Date.now() - (lastAttemptByCompany.get(name) || 0) >= gapMs);
    if (!companies.length) return;
    if (await mayAskTally()) return;
    // The question every pass already starts with: no new TDL, no new request.
    const open = await fetchCompanies(settings.ip, settings.port, QUICK_CHECK).catch(() => null);
    if (!open || !open.ok) {
      fastNextAt = Date.now() + FAST_BACKOFF_MS;
      return;
    }
    // Something may have started while Tally was asked.
    if (tickInFlight || tickRunning || isWorkerTaskRunning()) return;
    const saved = quickSettings().changeNumbersByCompany || {};
    const changed = pickChangedCompany(companies, open.data, (name) => saved[name]?.quick || "", fastMemory, Date.now());
    if (!changed) return;
    noteTriggered(fastMemory, changed.company, changed.to, Date.now());
    logger.info(`New entry in Tally for ${changed.company} (AltVchID ${changed.from || "none"} -> ${changed.to}); syncing it now.`);
    await runAutomaticSync(changed.company, quickSettings(), logger);
    fastNextAt = Date.now() + FAST_REST_AFTER_PASS_MS;
  } catch (error) {
    logger.error(`Fast bill check failed: ${error instanceof Error ? error.message : String(error)}`);
    fastNextAt = Date.now() + FAST_BACKOFF_MS;
  } finally {
    fastInFlight = false;
  }
}

const WATCH_EVERY_MS = 30_000;
async function runWatched<T>(logger: AppLogger, companyName: string, label: string, run: (onProgress: (progress?: SyncProgress) => void) => Promise<T>): Promise<T> {
  const startedAt = Date.now();
  let lastProgressAt = startedAt;
  // The step the run said it is on decides how long silence may last.
  let stallMs = stallLimitFor(undefined);
  let stopAskedAt: number | null = null;
  let dbPath = "";
  try { dbPath = companyStorage(companyName).dbPath; } catch { dbPath = ""; }
  const lastWriteAt = async () => {
    let at = 0;
    for (const f of [dbPath, `${dbPath}-wal`]) { try { at = Math.max(at, (await fs.promises.stat(f)).mtimeMs); } catch { /* not there */ } }
    return at;
  };
  let checking = false;
  let ended = false;
  const timer = setInterval(() => void (async () => {
    if (checking) return;
    checking = true;
    const wroteAt = dbPath && stopAskedAt === null ? await lastWriteAt() : 0;
    checking = false;
    if (ended) return;
    lastProgressAt = Math.max(lastProgressAt, wroteAt);
    const step = watchdogStep(Date.now(), lastProgressAt, stopAskedAt, stallMs, startedAt);
    if (step === "ask-stop") {
      stopAskedAt = Date.now();
      const why = Date.now() - startedAt >= MAX_RUN_MS
        ? `has run for over ${Math.round(MAX_RUN_MS / 60_000)} minutes`
        : `showed no progress for ${Math.round(stallMs / 60_000)} minutes`;
      logger.error(`Automatic sync (${label}) for ${companyName} ${why}; asking it to stop so the next sync can run.`);
      requestStopWorkerTask();
    } else if (step === "force-end") {
      logger.error(`Automatic sync (${label}) for ${companyName} did not stop when asked; ending it. Nothing it half-wrote is kept, and the next sync asks Tally again.`);
      forceEndWorkerTask("staged-sync");
      clearInterval(timer);
    }
  })(), WATCH_EVERY_MS);
  timer.unref?.();
  try {
    return await run((progress) => { lastProgressAt = Date.now(); stallMs = stallLimitFor(progress?.entityType); });
  } finally {
    ended = true;
    clearInterval(timer);
  }
}

const GODOWN_EVERY_MS = 12 * 60 * 60_000;
// The long godown read waits for the hours outside the office, and stops an hour before it opens.
export function godownNightNow(at = new Date(), hours: OfficeHours = OFFICE_HOURS): boolean {
  const h = at.getHours();
  return hours.from === hours.to || inHours(h, hours.to, (hours.from + 23) % 24);
}
// "Run the godown read now": a file named godown-now.flag in Sync's data
// folder. Any company whose figures are older than the flag is read at once,
// office hours included (with a longer pause between requests then). If the
// file names companies (one per line), only those.
function dataRootDir(): string { return path.dirname(path.dirname(path.dirname(getDbPath()))); }
function runNowFlagAt(companyName: string): number {
  try {
    const file = path.join(dataRootDir(), "godown-now.flag");
    const names = fs.readFileSync(file, "utf8").split(/\r?\n/).map((l) => l.trim().toLowerCase()).filter(Boolean);
    if (names.length && !names.includes(companyName.trim().toLowerCase())) return 0;
    return fs.statSync(file).mtimeMs;
  } catch { return 0; }
}
async function godownStockDue(companyName: string): Promise<boolean> {
  try {
    const row = await readInBackground<{ updatedAt: string; holds: boolean } | null>("metaStamp", { companyName, key: GODOWN_STOCK_KEY, holds: `"basis":"${BASIS}"` }, "short");
    const savedAt = row?.updatedAt ? Date.parse(row.updatedAt) : 0;
    const flag = runNowFlagAt(companyName);
    if (flag && savedAt < flag) return true;
    const { officeFrom, officeTo } = quickSettings();
    if (!godownNightNow(new Date(), { from: officeFrom, to: officeTo })) return false;
    // Figures checked the old way (against stale item masters) are read again.
    return !savedAt || !row?.holds || Date.now() - savedAt >= GODOWN_EVERY_MS;
  } catch { return false; }
}
const PROGRESS_FILE = "godown-progress.json";
const PROGRESS_MAX_AGE_MS = 24 * 60 * 60_000;
function progressPath(): string { return path.join(path.dirname(getDbPath()), PROGRESS_FILE); }
function readProgress(companyName: string): GodownProgress | null {
  try {
    const p = JSON.parse(fs.readFileSync(progressPath(), "utf8")) as GodownProgress;
    if (p.company !== companyName || Date.now() - Date.parse(p.startedAt) > PROGRESS_MAX_AGE_MS) return null;
    return p;
  } catch { return null; }
}
function writeProgress(p: GodownProgress | null): void {
  try { if (p) fs.writeFileSync(progressPath(), JSON.stringify(p)); else fs.rmSync(progressPath(), { force: true }); } catch { /* at worst the next run starts over */ }
}
// Pause before each godown request during office hours (a "run now"): about
// half a second, so Tally has more breaks than work.
const DAYTIME_GAP_MS = 500;
async function refreshStockTotals(companyName: string, settings: ReturnType<typeof getSettings>): Promise<{ status: string; saved: number; error: string } | null> {
  const coverage = await coverageFor(companyName);
  if (!coverage) return null;
  const range = passRange("sweep", coverage.fromDate, new Date());
  claimCompany(companyName, "refresh the stock totals");
  try {
    return await runWorkerTask<{ status: string; saved: number; error: string }>("stock-summary", { ip: settings.ip, port: settings.port, companyName, fromDate: range.fromDate, toDate: range.toDate, batchSize: 10000 } satisfies StagedSyncInput);
  } finally {
    if (!isWorkerTaskRunning()) selectCompanyDatabase(companyName);
  }
}
function itemsInStock(companyName: string): GodownItem[] {
  const rows = getDb().prepare("SELECT item_name AS name, closing_qty AS closing FROM stock_summary_lines WHERE company_name = ? AND snapshot_date = (SELECT MAX(snapshot_date) FROM stock_summary_lines WHERE company_name = ?)").all(companyName, companyName) as Array<{ name?: string; closing?: string }>;
  const seen = new Set<string>();
  return rows.map((r) => ({ name: String(r.name || ""), closing: firstQty(r.closing) }))
    .filter((i) => i.name && Math.abs(i.closing) > 0.0005 && !seen.has(i.name) && seen.add(i.name));
}

// Daytime: godowns of the items that moved (godownStock.ts, movedItems). After
// a pass that brought something, at most every DAY_TOTALS_EVERY_MS (longer when
// Tally is slow with the totals), the totals are asked for once and the moved
// items listed; then DAY_BATCH items after each look at Tally, so a new bill
// or an app order never waits long. Off switch: godown-day-off.flag in Sync's
// data folder. The row's updated_at stays the night read's, which is what the
// night read goes by.
type GodownDay = { changed: boolean; nextTotalsAt: number; lastLineId: number | null; pending: string[]; updated: number; notAdded: number };
function godownDayPath(): string { return path.join(path.dirname(getDbPath()), "godown-day.json"); }
function readGodownDay(): GodownDay {
  const fresh: GodownDay = { changed: true, nextTotalsAt: 0, lastLineId: null, pending: [], updated: 0, notAdded: 0 };
  try { return { ...fresh, ...JSON.parse(fs.readFileSync(godownDayPath(), "utf8")) as GodownDay }; } catch { return fresh; }
}
function writeGodownDay(day: GodownDay): void {
  try { fs.writeFileSync(godownDayPath(), JSON.stringify(day)); } catch { /* at worst the next look starts over */ }
}
async function refreshMovedGodowns(companyName: string, settings: ReturnType<typeof getSettings>, logger: AppLogger, changed: boolean): Promise<void> {
  if (priorityWaiting() || fs.existsSync(path.join(dataRootDir(), "godown-day-off.flag"))) return;
  claimCompany(companyName, "update the godowns of moved items");
  const day = readGodownDay();
  if (changed && !day.changed) { day.changed = true; writeGodownDay(day); }
  if (!day.pending.length && (!day.changed || Date.now() < day.nextTotalsAt)) return;
  const saved = () => {
    const row = getDb().prepare("SELECT value FROM mirror_meta WHERE key = ?").get(GODOWN_STOCK_KEY) as { value: string } | undefined;
    const snapshot = row ? JSON.parse(row.value) as GodownSnapshot : null;
    return snapshot && snapshot.basis === BASIS ? snapshot : null;
  };
  // The first figures come from a full read.
  if (!saved()) return;
  const save = (snapshot: GodownSnapshot) => { getDb().prepare("UPDATE mirror_meta SET value = ? WHERE key = ?").run(JSON.stringify(snapshot), GODOWN_STOCK_KEY); };
  if (!day.pending.length) {
    const t0 = Date.now();
    const fresh = await refreshStockTotals(companyName, settings);
    if (!fresh) return;
    const took = Date.now() - t0;
    day.nextTotalsAt = Date.now() + Math.max(DAY_TOTALS_EVERY_MS, took * 60);
    if (fresh.status !== "success") {
      writeGodownDay(day);
      logger.error(`Stock totals for ${companyName} could not be refreshed (${fresh.error || "no answer"}); the saved godown figures stay.`);
      return;
    }
    const newest = (getDb().prepare("SELECT MAX(id) AS id FROM voucher_items").get() as { id: number | null }).id || 0;
    // Line numbers only grow; a smaller one means a new full sync replaced the file.
    const from = day.lastLineId === null || day.lastLineId > newest ? newest : day.lastLineId;
    const onVouchers = (getDb().prepare("SELECT DISTINCT item_name AS name FROM voucher_items WHERE id > ? AND company_name = ?").all(from, companyName) as Array<{ name: string | null }>).map((r) => String(r.name || ""));
    const snapshot = saved();
    if (!snapshot) return;
    const items = itemsInStock(companyName);
    Object.assign(day, { changed: false, lastLineId: newest, pending: movedItems(snapshot, items, onVouchers), updated: 0, notAdded: 0 });
    save(withReadItems(snapshot, { items: {} }, items, day.pending.length ? snapshot.checkedAt : new Date().toISOString()));
    writeGodownDay(day);
    logger.info(`Stock totals for ${companyName} refreshed (${fresh.saved} items, ${Math.round(took / 1000)} s); ${day.pending.length} items moved and get their godowns read again.`);
    if (!day.pending.length || priorityWaiting()) return;
  }
  const items = itemsInStock(companyName);
  const closing = new Map(items.map((i) => [i.name, i.closing]));
  const batch = day.pending.filter((name) => closing.has(name)).slice(0, DAY_BATCH);
  const result = await runExclusiveMainProcessTallyTask("godown stock", () => readGodownStock({
    companyName,
    items: batch.map((name) => ({ name, closing: closing.get(name) as number })),
    ask: (xml) => postTallyRawXml(settings.ip, settings.port, xml, { timeoutMs: REQUEST_TIMEOUT_MS, retryOnTimeout: false, gapMs: DAY_GAP_MS }),
    shouldStop: () => priorityWaiting() || tallyState().wait !== null || getSettings().syncType !== "automatic"
  }));
  const read = result.ok ? result.snapshot : result.progress;
  const finished = new Set(result.ok ? batch : result.progress.done);
  day.pending = day.pending.filter((name) => closing.has(name) && !finished.has(name));
  day.updated += Object.keys(read.items).length;
  day.notAdded += read.mismatched.length;
  const snapshot = saved();
  if (snapshot) save(withReadItems(snapshot, read, items, day.pending.length ? snapshot.checkedAt : new Date().toISOString()));
  writeGodownDay(day);
  if (!day.pending.length) logger.info(`Godowns updated for ${companyName}: ${day.updated} moved items${day.notAdded ? `; ${day.notAdded} moved again while being read and are looked at next time` : ""}.`);
}
async function refreshGodownStock(companyName: string, settings: ReturnType<typeof getSettings>, logger: AppLogger): Promise<void> {
  if (priorityWaiting()) return;
  const t0 = Date.now();
  claimCompany(companyName, "read godown stock");
  const resume = readProgress(companyName);
  // A new read starts from fresh totals: Tally's Stock Summary is asked for
  // again first (once, from the sync's thread, as a sweep asks for it), so the
  // totals and the godowns come from the same moment and the app's own stock
  // figures are as new as the split. A read going on from saved progress keeps
  // the totals its first part was checked against.
  if (!resume) {
    const fresh = await refreshStockTotals(companyName, settings);
    if (!fresh) return;
    if (fresh.status !== "success") {
      logger.error(`Godown stock for ${companyName} not read: the stock totals could not be refreshed from Tally first (${fresh.error || "no answer"}). The previous figures stay; it tries again after the next pass.`);
      return;
    }
    logger.info(`Stock totals for ${companyName} refreshed from Tally's Stock Summary (${fresh.saved} items) before the godown read.`);
  }
  // Totals from Tally's Stock Summary (its latest snapshot), the figure the app
  // shows -- not the item masters' closing, which goes stale (godownStock.ts).
  const items = itemsInStock(companyName);
  const daytime = Object.keys(gentleNow()).length > 0;
  logger.info(`Reading stock per godown for ${companyName}: ${items.length} items, one small request each${resume ? `, going on from ${resume.done.length} already read` : ""}${daytime ? " (office hours: slower, gentler)" : ""}.`);
  const result = await runExclusiveMainProcessTallyTask("godown stock", () => readGodownStock({
    companyName,
    items,
    resume,
    onProgress: (p) => writeProgress(p),
    gapMs: daytime ? DAYTIME_GAP_MS : undefined,
    ask: (xml) => postTallyRawXml(settings.ip, settings.port, xml, { timeoutMs: REQUEST_TIMEOUT_MS, retryOnTimeout: false, gapMs: daytime ? DAYTIME_GAP_MS : QUEUE_GAP_MS }),
    // An app order waiting for Tally goes first; the read goes on later from
    // where it stopped.
    shouldStop: () => priorityWaiting() || tallyState().wait !== null || getSettings().syncType !== "automatic"
  }));
  if (!result.ok) {
    writeProgress(result.progress);
    logger.error(`Godown stock for ${companyName} paused after ${result.progress.done.length} of ${items.length} items (the previous figures stay until it finishes): ${result.reason}`);
    return;
  }
  const s = result.snapshot;
  getDb().prepare("INSERT INTO mirror_meta (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").run(GODOWN_STOCK_KEY, JSON.stringify(s), s.checkedAt);
  writeProgress(null);
  logger.info(`Godown stock for ${companyName}: ${Object.keys(s.items).length} items in ${s.godowns.length} godowns (${s.godowns.join(", ")}); ${s.mismatched.length} did not add up and show no split; ${(s.failed || []).length} Tally could not answer (${(s.failed || []).join(", ") || "none"}); ${s.skipped.length} names skipped; ${s.slow.length} slow; ${Math.round((Date.now() - t0) / 1000)} s.`);
}

async function runAutomaticSync(companyName: string, settings: ReturnType<typeof getSettings>, logger: AppLogger, force = false): Promise<void> {
  // Claimed before the first await: whoever comes second returns here.
  if (tickRunning || isWorkerTaskRunning()) return;
  tickRunning = true;
  let readGodownsAfter = false;
  let broughtSomething = false;
  runningCompany = companyName;
  lastAttemptByCompany.set(companyName, Date.now());
  try {
    const coverage = await coverageFor(companyName);
    if (!coverage) {
      const waiting = `Automatic sync for ${companyName} is waiting for one successful Fresh Full Sync with verified voucher coverage.`;
      logSkipOnce(logger, waiting);
      noteOutcome(companyName, false, "Needs one full sync first (Advanced, Sync Center).");
      return;
    }
    lastSkipReason = "";
    // Has anything been typed in Tally since the last good pass? One 7 ms
    // question decides which pass, if any, has work to do (see the top of
    // this file).
    const now = await tallyChangeNumbers(settings, companyName);
    const settingsNow = getSettings();
    const pass = choosePass(now, baselinesFor(companyName), {
      at: new Date(),
      lastSweepAt: settingsNow.lastFullSweepByCompany?.[companyName] || settingsNow.lastFullSweepAt || "",
      lastSweepTryMs: lastSweepAttemptByCompany.get(companyName) || 0
    }, force);
    if (!pass) {
      // Nothing changed: the mirror is current as of now, without asking
      // Tally for anything more.
      const at = new Date().toISOString();
      saveSettings({ lastSyncTime: at, lastSyncByCompany: { ...(getSettings().lastSyncByCompany || {}), [companyName]: at } });
      noteOutcome(companyName, true, "Nothing changed in Tally since the last sync.");
      // The mirror is current and Tally quiet: the best moment for the
      // godown read when it is due (the finally block below does it).
      readGodownsAfter = true;
      return;
    }
    const range = passRange(pass, coverage.fromDate, new Date());
    const startedAt = new Date().toISOString();
    if (pass === "sweep") lastSweepAttemptByCompany.set(companyName, Date.now());
    const input: StagedSyncInput = {
      ip: settings.ip,
      port: settings.port,
      companyName,
      fromDate: range.fromDate,
      toDate: range.toDate,
      batchSize: 10000,
      ...gentleNow(),
      // The full check reads a whole year in the quiet hour: month by month,
      // to the end, as before.
      ...(pass === "sweep" ? { voucherListDays: undefined, slowAnswerMs: undefined, badAnswerLimit: undefined } : {})
    };
    claimCompany(companyName, "start staged-sync");
    logger.info(`Starting automatic sync (${PASS_LABEL[pass]}) for ${companyName}, ${range.fromDate}-${range.toDate}.`);
    // TWO TIERS, and the difference is nearly all of the cost.
    //
    // After the window was narrowed, essentially ALL of what was left was the
    // ledger and stock-item indexes -- 1.62 MB and 3.67 MB -- which run every
    // cycle to catch a renamed party or a new product. Those change a few
    // times a week, not every five minutes.
    //
    // So the quick and 45-day passes run "transactions": vouchers only. The
    // sweep runs "incremental", which is what refreshes the masters, the
    // reports and the mirror reconciliation over the full window. Both are
    // existing, already-tested modes; neither clears anything, because
    // clearCompanyMirrorForMode only ever runs for mode "full".
    const result = await runWatched(logger, companyName, PASS_LABEL[pass], (onProgress) =>
      runWorkerTask<StagedSyncResult>("staged-sync", { input, mode: pass === "sweep" ? "incremental" : "transactions", freshReset: false }, onProgress));
    if (result.status === "success") {
      const finishedAt = new Date().toISOString();
      // selectedCompany is deliberately NOT written here. It is the company
      // the person has open in the window, and a background sync of the other
      // company must not reach up and change what they are looking at.
      //
      // lastSyncTime stays as "the most recent successful sync of anything",
      // because that is what the Avatar server reads to answer "is sync alive".
      // The per-company map is what the scheduler itself runs on.
      //
      // The change numbers saved are the ones read BEFORE this pass started,
      // so anything typed while it ran is still a change next time.
      const latest = getSettings();
      const next = baselinesAfter(pass, now, baselinesFor(companyName), finishedAt);
      saveSettings({
        lastSyncTime: finishedAt,
        lastSyncByCompany: { ...(latest.lastSyncByCompany || {}), [companyName]: finishedAt },
        changeNumbersByCompany: { ...(latest.changeNumbersByCompany || {}), [companyName]: next },
        // A sweep counts from when it started, and only once it has
        // succeeded: one that failed (Tally closed at night) is tried again
        // after SWEEP_RETRY_MINUTES instead of being skipped for six hours.
        ...(pass === "sweep" ? { lastFullSweepByCompany: { ...(latest.lastFullSweepByCompany || {}), [companyName]: startedAt } } : {})
      });
      logger.info(`Automatic incremental sync completed for ${companyName}.`);
      noteOutcome(companyName, true, "");
      readGodownsAfter = true;
      broughtSomething = true;
    } else {
      logger.error(`Automatic incremental sync for ${companyName} finished ${result.status}; checkpoints were not advanced.`);
      noteOutcome(companyName, false, `The last sync finished "${result.status}". It will try again on its own.`);
      restIfOfficeHours(logger, companyName);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error(`Automatic sync failed: ${message}`);
    noteOutcome(companyName, false, message);
    restIfOfficeHours(logger, companyName);
  } finally {
    try {
      if (!isWorkerTaskRunning()) selectCompanyDatabase(companyName);
      if (readGodownsAfter) {
        if (await godownStockDue(companyName)) await refreshGodownStock(companyName, settings, logger);
        else await refreshMovedGodowns(companyName, settings, logger, broughtSomething);
      }
    } catch (error) {
      logger.error(`Could not reopen ${companyName} after automatic sync, or read its godown stock: ${error instanceof Error ? error.message : String(error)}`);
    }
    tickRunning = false;
    runningCompany = null;
  }
}

type Outcome = { at: string; ok: boolean; message: string };
const lastOutcomeByCompany = new Map<string, Outcome>();
let runningCompany: string | null = null;

function noteOutcome(companyName: string, ok: boolean, message: string): void {
  lastOutcomeByCompany.set(companyName, { at: new Date().toISOString(), ok, message });
}

export function automaticSyncStatus(): {
  automatic: boolean;
  frequency: string;
  running: string | null;
  busy: boolean;
  fastBills: { setting: boolean; on: boolean | null };
  tallyWait: TallyWait | null;
  tallyOpen: boolean | null;
  companies: Array<{ name: string; lastSuccessAt: string | null; lastAttemptAt: string | null; outcome: Outcome | null }>;
} {
  const settings = quickSettings();
  let names: string[] = [];
  try { names = companiesToSync(); } catch { names = []; }
  return {
    automatic: settings.syncType === "automatic",
    frequency: settings.syncFrequency,
    running: runningCompany,
    busy: tickInFlight || fastInFlight || tickRunning || isWorkerTaskRunning(),
    fastBills: { setting: settings.fastBills !== false, on: fastWasOn },
    tallyWait: tallyState().wait,
    tallyOpen: tallyState().open,
    companies: names.map((name) => {
      const attempt = lastAttemptByCompany.get(name);
      return {
        name,
        lastSuccessAt: settings.lastSyncByCompany?.[name] || null,
        lastAttemptAt: attempt ? new Date(attempt).toISOString() : null,
        outcome: lastOutcomeByCompany.get(name) || null
      };
    })
  };
}

// "Sync now" on the Home screen: the same run the scheduler would make for
// this company, started at once. Answers immediately; the result shows up in
// automaticSyncStatus().
export function syncCompanyNow(companyName: string, logger: AppLogger): { started: boolean; reason: string } {
  if (tickInFlight || tickRunning || isWorkerTaskRunning()) return { started: false, reason: "A sync is already running. It will finish on its own." };
  if (!companiesToSync().includes(companyName)) return { started: false, reason: `${companyName} is not one of the companies this PC syncs.` };
  void runAutomaticSync(companyName, getSettings(), logger, true);
  return { started: true, reason: "" };
}

export function startAutomaticSyncScheduler(logger: AppLogger): void {
  if (timer) return;
  startTallyWatch({
    target: () => quickSettings(),
    startWaitMs: () => quickSettings().tallyStartWaitMinutes * 60_000,
    busy: isWorkerTaskRunning,
    // A sync that lost its Tally stops here, before it can meet the login screen.
    onGone: (wait) => {
      logger.info(wait ? wait.message : "Tally was closed.");
      if (isWorkerTaskRunning()) requestStopWorkerTask();
    }
  });
  timer = setInterval(() => void tick(logger), 60_000);
  timer.unref();
  setTimeout(() => void tick(logger), 30_000).unref();
  fastTimer = setInterval(() => void fastCheck(logger), FAST_CHECK_MS);
  fastTimer.unref();
}

export function stopAutomaticSyncScheduler(): void {
  stopTallyWatch();
  if (timer) clearInterval(timer);
  timer = null;
  if (fastTimer) clearInterval(fastTimer);
  fastTimer = null;
}
