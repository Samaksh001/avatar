// Keeps the Tally request/response dumps useful without letting them eat the
// disk.
//
// Those numbers are the reason this file exists now rather than later: on the
// five-minute automatic cadence the same dumps arrive roughly three hundred
// times more often. Switching automatic syncing on without retention would
// have turned a 19 GB nuisance into a full disk inside a week.
//
// What is kept is deliberately generous for diagnosis and bounded for the
// disk: the most recent runs per entity type, and nothing older than a week.
// When something breaks, what anyone actually opens is the last run or two.
import fs from "node:fs";
import path from "node:path";

export const DEFAULT_KEEP_RUNS = 12;
export const DEFAULT_MAX_AGE_DAYS = 7;
// A CEILING IN BYTES, because a run count is not a disk limit.
//
// "Keep the last 12 runs" is therefore anywhere between a few megabytes and
// twenty gigabytes depending on what those runs happened to be -- on a machine
// that also holds a 1.12 GB mirror. The count rule keeps diagnosis useful; this
// one keeps the disk safe, and whichever binds first wins.
export const DEFAULT_MAX_TOTAL_BYTES = 2 * 1024 * 1024 * 1024;
// The newest few survive the age rule as well as the count rule. A Sync idle
// for a month must still have its last run on disk to look at -- that is
// exactly the situation where somebody is asking why it stopped.
export const ALWAYS_KEEP_NEWEST = 2;

export type DebugPruneResult = { removed: number; bytes: number };

function directorySize(dir: string): number {
  let total = 0;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    try {
      if (entry.isDirectory()) total += directorySize(full);
      else total += fs.statSync(full).size;
    } catch {
      // Vanished mid-scan. Not ours to account for.
    }
  }
  return total;
}

// One entity folder: .../debug/staged/vouchers/<ISO timestamp>/
//
// The folder names are ISO timestamps with the colons replaced, so they sort
// lexicographically in time order and no stat call is needed to rank them.
function pruneRunFolder(entityDir: string, keepRuns: number, maxAgeMs: number): DebugPruneResult {
  let runs: string[];
  try {
    runs = fs
      .readdirSync(entityDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
  } catch {
    return { removed: 0, bytes: 0 };
  }
  const cutoff = Date.now() - maxAgeMs;
  const doomed: string[] = [];
  runs.forEach((name, index) => {
    if (index >= runs.length - ALWAYS_KEEP_NEWEST) return;
    const keptByCount = index >= runs.length - keepRuns;
    if (keptByCount) {
      // Still subject to age: a folder from last month is not worth keeping
      // just because nothing newer replaced it.
      const at = Date.parse(name.replace(/-(\d{2})-(\d{2})-(\d{3})Z$/, ":$1:$2.$3Z"));
      if (!Number.isFinite(at) || at >= cutoff) return;
    }
    doomed.push(name);
  });
  let removed = 0;
  let bytes = 0;
  for (const name of doomed) {
    const full = path.join(entityDir, name);
    const size = directorySize(full);
    try {
      fs.rmSync(full, { recursive: true, force: true });
      removed += 1;
      bytes += size;
    } catch {
      // Locked or already gone. The next sync prunes it.
    }
  }
  return { removed, bytes };
}

// Prune one company's debug tree. Safe to call after every batch: it only
// walks two levels of directory names and does nothing at all once the tree
// is already within its limits.
export function pruneCompanyDebug(
  debugDir: string,
  { keepRuns = DEFAULT_KEEP_RUNS, maxAgeDays = DEFAULT_MAX_AGE_DAYS, maxTotalBytes = DEFAULT_MAX_TOTAL_BYTES }: { keepRuns?: number; maxAgeDays?: number; maxTotalBytes?: number } = {}
): DebugPruneResult {
  const maxAgeMs = maxAgeDays * 24 * 3_600_000;
  const total: DebugPruneResult = { removed: 0, bytes: 0 };
  const groups = [debugDir, path.join(debugDir, "staged")];
  for (const group of groups) {
    let entityDirs: string[];
    try {
      entityDirs = fs
        .readdirSync(group, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && entry.name !== "staged")
        .map((entry) => path.join(group, entry.name));
    } catch {
      continue;
    }
    for (const entityDir of entityDirs) {
      const result = pruneRunFolder(entityDir, keepRuns, maxAgeMs);
      total.removed += result.removed;
      total.bytes += result.bytes;
    }
  }

  // Then the ceiling. Oldest first across the whole company, still never
  // touching the newest few, so what is left is always the most recent
  // diagnosis rather than an arbitrary slice.
  const overBudget = pruneToBudget(debugDir, maxTotalBytes);
  total.removed += overBudget.removed;
  total.bytes += overBudget.bytes;
  return total;
}

// Every run folder in one company, newest last.
function allRuns(debugDir: string): Array<{ path: string; name: string }> {
  const found: Array<{ path: string; name: string }> = [];
  const groups = [debugDir, path.join(debugDir, "staged")];
  for (const group of groups) {
    let entityDirs: fs.Dirent[];
    try {
      entityDirs = fs.readdirSync(group, { withFileTypes: true }).filter((entry) => entry.isDirectory() && entry.name !== "staged");
    } catch {
      continue;
    }
    for (const entity of entityDirs) {
      const entityDir = path.join(group, entity.name);
      let runs: fs.Dirent[];
      try {
        runs = fs.readdirSync(entityDir, { withFileTypes: true }).filter((entry) => entry.isDirectory());
      } catch {
        continue;
      }
      for (const run of runs) found.push({ path: path.join(entityDir, run.name), name: run.name });
    }
  }
  // The folder names are ISO timestamps, so a plain sort is time order across
  // entity types as well as within one.
  return found.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

function pruneToBudget(debugDir: string, maxTotalBytes: number): DebugPruneResult {
  const result: DebugPruneResult = { removed: 0, bytes: 0 };
  if (!Number.isFinite(maxTotalBytes) || maxTotalBytes <= 0) return result;
  const runs = allRuns(debugDir);
  if (runs.length <= ALWAYS_KEEP_NEWEST) return result;

  const sized = runs.map((run) => ({ ...run, size: directorySize(run.path) }));
  let total = sized.reduce((sum, run) => sum + run.size, 0);
  if (total <= maxTotalBytes) return result;

  // Oldest first, stopping as soon as the tree fits, and never removing the
  // newest few however large they are: a single full sync may exceed the
  // budget on its own, and deleting the run somebody is about to look at to
  // satisfy a number would be the wrong trade.
  for (const run of sized.slice(0, sized.length - ALWAYS_KEEP_NEWEST)) {
    if (total <= maxTotalBytes) break;
    try {
      fs.rmSync(run.path, { recursive: true, force: true });
      total -= run.size;
      result.removed += 1;
      result.bytes += run.size;
    } catch {
      // Locked or already gone. The next sync prunes it.
    }
  }
  return result;
}
