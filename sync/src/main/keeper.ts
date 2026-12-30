import fs from "node:fs";
import path from "node:path";
import { liveHolder } from "./storage/dataRootLock";
import { avatarDataRoot } from "./storage/dataRoot";

export const ALIVE_EVERY_MS = 30_000;
export const STALE_MS = 10 * 60_000;
export const SECOND_LOOK_MIN_MS = 2 * 60_000;
export const SECOND_LOOK_MAX_MS = 20 * 60_000;
export const PAUSE_MS = 60 * 60_000;

export type KeeperFacts = {
  now: number;
  holderPid: number | null;
  alive: { pid: number; at: number } | null;
  pausedAt: number | null;
  suspect: { pid: number; since: number } | null;
};
export type KeeperVerdict = { action: "leave" | "start" | "watch" | "replace"; why: string };

export function decide(f: KeeperFacts): KeeperVerdict {
  if (f.holderPid === null) {
    if (f.pausedAt !== null && f.now - f.pausedAt >= 0 && f.now - f.pausedAt < PAUSE_MS) return { action: "leave", why: "closed on purpose with File > Exit" };
    return { action: "start", why: "Avatar Sync was not running" };
  }
  // No sign of life recorded for this copy: it is starting, or an older build.
  if (!f.alive || f.alive.pid !== f.holderPid) return { action: "leave", why: "running" };
  if (f.now - f.alive.at < STALE_MS) return { action: "leave", why: "running and alive" };
  const waited = f.suspect && f.suspect.pid === f.holderPid ? f.now - f.suspect.since : -1;
  if (waited >= SECOND_LOOK_MIN_MS && waited <= SECOND_LOOK_MAX_MS) return { action: "replace", why: `no sign of life for ${Math.round((f.now - f.alive.at) / 60_000)} minutes` };
  return { action: "watch", why: "no sign of life; looking once more" };
}

const file = (name: string, root = avatarDataRoot()) => path.join(root, name);
function readJson<T>(p: string): T | null { try { return JSON.parse(fs.readFileSync(p, "utf8")) as T; } catch { return null; } }
function remove(p: string): void { try { fs.rmSync(p, { force: true }); } catch { /* looked at again next time */ } }
function note(text: string): void {
  try {
    const dir = path.join(process.cwd(), "logs");
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, "avatar-sync.log"), `${new Date().toISOString()} INFO Keeper: ${text}\n`, "utf8");
  } catch { /* a log line must not stop the start */ }
}
const sleep = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// True when this start should go on and become the running copy.
export function keeperShouldStart(): boolean {
  const suspectFile = file("sync-suspect.json");
  const holder = liveHolder();
  const alive = readJson<{ pid: number; at: string }>(file("sync-alive.json"));
  const paused = readJson<{ at: string }>(file("sync-paused.json"));
  const suspect = readJson<{ pid: number; since: string }>(suspectFile);
  const verdict = decide({
    now: Date.now(),
    holderPid: holder ? holder.pid : null,
    alive: alive ? { pid: alive.pid, at: Date.parse(alive.at) || 0 } : null,
    pausedAt: paused ? Date.parse(paused.at) || null : null,
    suspect: suspect ? { pid: suspect.pid, since: Date.parse(suspect.since) || 0 } : null
  });
  if (verdict.action === "watch") {
    const known = suspect && holder && suspect.pid === holder.pid && Date.now() - Date.parse(suspect.since) <= SECOND_LOOK_MAX_MS;
    if (!known) try { fs.writeFileSync(suspectFile, JSON.stringify({ pid: holder?.pid, since: new Date().toISOString() })); } catch { /* next look */ }
    return false;
  }
  if (suspect) remove(suspectFile);
  if (verdict.action === "leave") return false;
  if (verdict.action === "replace" && holder) {
    note(`Avatar Sync (pid ${holder.pid}) was frozen: ${verdict.why}. Ending it and starting again.`);
    try { process.kill(holder.pid); } catch { return false; }
    for (let i = 0; i < 20 && liveHolder(); i++) sleep(500);
    if (liveHolder()) return false;
  } else note(`${verdict.why}; starting it.`);
  remove(file("sync-paused.json"));
  return true;
}

export function clearPause(): void { remove(file("sync-paused.json")); }
export function notePause(): void {
  try { fs.writeFileSync(file("sync-paused.json"), JSON.stringify({ at: new Date().toISOString() })); } catch { /* then it comes back sooner */ }
}

let aliveTimer: NodeJS.Timeout | null = null;
export function startSignOfLife(): void {
  if (aliveTimer) return;
  const write = () => { fs.promises.writeFile(file("sync-alive.json"), JSON.stringify({ pid: process.pid, at: new Date().toISOString() })).catch(() => undefined); };
  write();
  aliveTimer = setInterval(write, ALIVE_EVERY_MS);
}
