import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { avatarDataRoot } from "./dataRoot";

export type DataRootLockHolder = {
  pid: number;
  sessionHint: string;
  startedAt: string;
  argv: string;
};

export type DataRootLockResult =
  | { acquired: true; lockPath: string; dataRoot: string }
  | { acquired: false; lockPath: string; dataRoot: string; heldBy: DataRootLockHolder | null; reason: string };

const LOCK_FILE = "avatar-sync.lock";

let heldLockPath: string | null = null;

function lockPathFor(dataRoot: string): string {
  return path.join(dataRoot, LOCK_FILE);
}

// Is a pid still a live process on this machine?
//
// process.kill(pid, 0) throws ESRCH when nothing is there and EPERM when
// something IS there but belongs to another user or another session. EPERM
// therefore means ALIVE, and treating it as dead is precisely the mistake
// that would let the Session 0 / Session 2 pair through again.
function processIsAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  if (pid === process.pid) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code === "EPERM") return true;
    return false;
  }
}

function isSyncProgram(pid: number): boolean {
  if (pid === process.pid || process.platform !== "win32") return true;
  try {
    const out = execFileSync("tasklist.exe", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"], { encoding: "utf8", timeout: 15_000, windowsHide: true });
    const name = (out.match(/^"([^"]+)"/m) || [])[1];
    if (!name) return true;
    return [path.basename(process.execPath), "Avatar Sync.exe", "electron.exe", "node.exe"].some((known) => known.toLowerCase() === name.toLowerCase());
  } catch {
    return true;
  }
}

// The copy that holds the data folder now, or null when none is running.
export function liveHolder(dataRoot = avatarDataRoot()): DataRootLockHolder | null {
  const holder = readHolder(lockPathFor(dataRoot));
  return holder && processIsAlive(holder.pid) && isSyncProgram(holder.pid) ? holder : null;
}

function readHolder(lockPath: string): DataRootLockHolder | null {
  try {
    const raw = fs.readFileSync(lockPath, "utf8");
    const parsed = JSON.parse(raw) as Partial<DataRootLockHolder>;
    if (typeof parsed?.pid !== "number") return null;
    return {
      pid: parsed.pid,
      sessionHint: String(parsed.sessionHint ?? ""),
      startedAt: String(parsed.startedAt ?? ""),
      argv: String(parsed.argv ?? "")
    };
  } catch {
    return null;
  }
}

// Which Windows session this process is in, as well as it can be known
// without shelling out on every start.
function sessionHint(): string {
  if (process.platform !== "win32") return process.platform;
  const name = process.env.SESSIONNAME;
  if (name) return `win32 session "${name}" (interactive logon)`;
  return "win32 with no SESSIONNAME (a Windows service, or something a service started)";
}

function writeHolder(lockPath: string): void {
  const holder: DataRootLockHolder = {
    pid: process.pid,
    sessionHint: sessionHint(),
    startedAt: new Date().toISOString(),
    argv: process.argv.slice(1).join(" ")
  };
  fs.writeFileSync(lockPath, JSON.stringify(holder, null, 2), "utf8");
}

// Take the lock, or report who has it.
//
// A lock file naming a dead pid is stale -- the previous instance was killed
// or the machine lost power -- and is taken over rather than treated as a
// permanent block, because a Sync that refuses to start after a crash is a
// worse failure than the one being prevented.
export function acquireDataRootLock(dataRoot = avatarDataRoot()): DataRootLockResult {
  const lockPath = lockPathFor(dataRoot);
  try {
    fs.mkdirSync(dataRoot, { recursive: true });
  } catch (error) {
    return {
      acquired: false,
      lockPath,
      dataRoot,
      heldBy: null,
      reason: `Data root ${dataRoot} could not be created: ${error instanceof Error ? error.message : String(error)}`
    };
  }

  const existing = readHolder(lockPath);
  if (existing && processIsAlive(existing.pid) && isSyncProgram(existing.pid)) {
    return {
      acquired: false,
      lockPath,
      dataRoot,
      heldBy: existing,
      reason:
        `Another Avatar Sync (pid ${existing.pid}, started ${existing.startedAt}) is already using ${dataRoot}. ` +
        `Two copies sharing one mirror corrupt the sync and queue up behind each other inside Tally, so this one is stopping. ` +
        `If this PC should be the one that syncs, close the other copy first.`
    };
  }

  try {
    writeHolder(lockPath);
  } catch (error) {
    return {
      acquired: false,
      lockPath,
      dataRoot,
      heldBy: existing,
      reason: `Could not write the data-root lock at ${lockPath}: ${error instanceof Error ? error.message : String(error)}`
    };
  }

  // Re-read: if two instances raced and both wrote, exactly one wins, and
  // the loser sees a pid that is not its own.
  const confirmed = readHolder(lockPath);
  if (!confirmed || confirmed.pid !== process.pid) {
    return {
      acquired: false,
      lockPath,
      dataRoot,
      heldBy: confirmed,
      reason: `Another Avatar Sync took ${dataRoot} at the same moment (pid ${confirmed?.pid ?? "unknown"}).`
    };
  }

  heldLockPath = lockPath;
  return { acquired: true, lockPath, dataRoot };
}

export function releaseDataRootLock(): void {
  if (!heldLockPath) return;
  const held = readHolder(heldLockPath);
  // Only ever delete our OWN lock. A lock rewritten by somebody else is
  // theirs, and removing it would hand the data root to a third instance.
  if (held && held.pid === process.pid) {
    try {
      fs.rmSync(heldLockPath, { force: true });
    } catch {
      // A lock file left behind is harmless: the next start sees a dead pid.
    }
  }
  heldLockPath = null;
}

export function currentDataRootLock(dataRoot = avatarDataRoot()): DataRootLockHolder | null {
  return readHolder(lockPathFor(dataRoot));
}
