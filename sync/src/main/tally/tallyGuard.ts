// Tally can close by itself when it is asked something while a person is still
// on its start or login screen. So nothing automatic asks a Tally that has just
// started, and a Tally that went away soon after a question is left alone for
// much longer. A person pressing a button may always ask.
import { execFile } from "node:child_process";
import net from "node:net";
import os from "node:os";

export const LOOK_EVERY_MS = 10_000;
// A Tally gone within this time of a question may have gone because of it.
export const SOON_MS = 15_000;
const LOST_WAIT_MS = 15 * 60_000;
const LOST_WAIT_MAX_MS = 60 * 60_000;

// pid and startedAt are known only for a Tally on this PC.
export type TallySight = { open: boolean; pid?: number; startedAt?: number };
export type TallyWait = { until: string; message: string };

const clock = (at: number) => new Date(at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });

export class TallyGuard {
  open: boolean | null = null;
  private pid = 0;
  private notBefore = 0;
  private lostUntil = 0;
  private lost = 0;
  private lastContact = -Infinity;

  constructor(private readonly startWaitMs: () => number) {}

  // What the last look found. True when Tally went away just now.
  seen(sight: TallySight, now = Date.now()): boolean {
    const gone = this.open === true && (!sight.open || (sight.pid || 0) !== this.pid);
    if (gone) {
      this.notBefore = 0;
      if (now - this.lastContact <= SOON_MS) {
        this.lost += 1;
        this.lostUntil = now + Math.min(LOST_WAIT_MAX_MS, Math.max(LOST_WAIT_MS, this.startWaitMs() * 3) * 2 ** (this.lost - 1));
      }
    }
    if (sight.open && (gone || this.open !== true)) this.notBefore = (sight.startedAt ?? now) + this.startWaitMs();
    if (sight.open && !gone && this.lost && now >= this.lostUntil && now - this.lastContact > SOON_MS && this.lastContact > this.lostUntil) this.lost = 0;
    this.open = sight.open;
    this.pid = sight.open ? sight.pid || 0 : 0;
    return gone;
  }

  asked(now = Date.now()): void {
    this.lastContact = now;
  }

  // Open companies mean someone is logged in; none means they may still be at it.
  answered(companies: number, now = Date.now()): void {
    this.lastContact = now;
    this.notBefore = companies ? 0 : now + this.startWaitMs();
    if (companies) this.lostUntil = Math.min(this.lostUntil, now);
  }

  waiting(now = Date.now()): TallyWait | null {
    const until = Math.max(this.notBefore, this.lostUntil);
    if (until <= now) return null;
    const why = this.lostUntil > now && this.lostUntil >= this.notBefore
      ? "Tally closed soon after Avatar Sync asked it something, so it is being left alone"
      : "Tally has just started, or no company is open in it, so Avatar Sync is waiting";
    return { until: new Date(until).toISOString(), message: `${why} until ${clock(until)}. Log in to your company in Tally first. Then you can press Check Tally to go on at once.` };
  }
}

function run(file: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true, timeout: 15_000, maxBuffer: 8 * 1024 * 1024 }, (_error, stdout) => resolve(stdout || ""));
  });
}

export function isThisPc(ip: string): boolean {
  const host = ip.trim().toLowerCase() || "localhost";
  return host === "localhost" || host === "::1" || host.startsWith("127.") || host === os.hostname().toLowerCase()
    || Object.values(os.networkInterfaces()).some((list) => list?.some((each) => each.address === host));
}

// The program listening on a port, from "netstat -ano". The word LISTENING is
// translated in some Windows languages; the other side's port 0 is not.
export function listenerPid(netstat: string, port: number): number {
  for (const line of netstat.split(/\r?\n/)) {
    const [proto, local, other, ...rest] = line.trim().split(/\s+/);
    if (proto === "TCP" && local?.endsWith(`:${port}`) && other?.endsWith(":0")) return Number(rest[rest.length - 1]) || 0;
  }
  return 0;
}

const startTimes = new Map<number, number | undefined>();
async function startedAt(pid: number): Promise<number | undefined> {
  if (!startTimes.has(pid)) {
    startTimes.clear();
    const at = Date.parse((await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `(Get-Process -Id ${pid}).StartTime.ToUniversalTime().ToString('o')`])).trim());
    startTimes.set(pid, Number.isFinite(at) ? at : undefined);
  }
  return startTimes.get(pid);
}

// On this PC Windows is asked who listens, so Tally itself is not touched. On
// another PC the port is opened and closed again; nothing is sent.
export async function lookForTally(ip: string, port: number): Promise<TallySight> {
  if (process.platform === "win32" && isThisPc(ip)) {
    const pid = listenerPid(await run("netstat.exe", ["-ano"]), port);
    return pid ? { open: true, pid, startedAt: await startedAt(pid) } : { open: false };
  }
  return new Promise((resolve) => {
    const socket = net.connect({ host: ip, port, timeout: 3000 });
    const end = (open: boolean) => { socket.destroy(); resolve({ open }); };
    socket.once("connect", () => end(true));
    socket.once("timeout", () => end(false));
    socket.once("error", () => end(false));
  });
}

type Watch = { target: () => { ip: string; port: number }; startWaitMs: () => number; busy: () => boolean; onGone: (wait: TallyWait | null) => void };
let watch: Watch | null = null;
let guard = new TallyGuard(() => 0);
let target = "";
let timer: NodeJS.Timeout | null = null;
let looking: Promise<void> | null = null;

function look(): Promise<void> {
  looking ??= (async () => {
    const mine = watch;
    if (!mine) return;
    const { ip, port } = mine.target();
    if (`${ip}:${port}` !== target) {
      target = `${ip}:${port}`;
      guard = new TallyGuard(mine.startWaitMs);
    }
    if (mine.busy()) guard.asked();
    if (guard.seen(await lookForTally(ip, port))) mine.onGone(guard.waiting());
  })().finally(() => { looking = null; });
  return looking;
}

export function startTallyWatch(options: Watch): void {
  stopTallyWatch();
  watch = options;
  target = "";
  timer = setInterval(() => void look(), LOOK_EVERY_MS);
  timer.unref();
}

export function stopTallyWatch(): void {
  if (timer) clearInterval(timer);
  timer = null;
  watch = null;
  guard = new TallyGuard(() => 0);
}

// Before anything automatic: a fresh look, then "go on" (null) or the reason to wait.
export async function mayAskTally(): Promise<TallyWait | null> {
  if (!watch) return null;
  await look();
  return guard.waiting();
}

export function tallyState(): { open: boolean | null; wait: TallyWait | null } {
  return { open: guard.open, wait: guard.waiting() };
}

export function noteTallyAsked(): void { guard.asked(); }
export function noteTallyAnswered(companies: number): void { guard.answered(companies); }
