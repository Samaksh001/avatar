// A leaf module: node builtins only, so tests run without Electron or Tally.
import fs from "node:fs";
import path from "node:path";

export const FAST_CHECK_MS = 15_000;
// Tally did not answer the check: ask again after this, not every 15 s.
export const FAST_BACKOFF_MS = 60_000;
export const FAST_MIN_GAP_MS = 60_000;
// After any pass the fast check waits this long, so the five-minute tick, an
// order push and the window get their turn.
export const FAST_REST_AFTER_PASS_MS = 10_000;
export const OFF_FLAG_FILE = "fast-bills-off.flag";

export type CompanyNumbers = { name: string; altVchId?: string; altMstId?: string };
export type FastMemory = { lastTriggeredVch: Map<string, string>; lastTriggeredAt: Map<string, number> };

export function newFastMemory(): FastMemory {
  return { lastTriggeredVch: new Map(), lastTriggeredAt: new Map() };
}

// Is the fast path switched on? Both switches are checked every time.
export function fastBillsOn(settingFlag: boolean | undefined, offFlagExists: boolean): boolean {
  return settingFlag !== false && !offFlagExists;
}

export async function offFlagExists(dataRoot: string): Promise<boolean> {
  try {
    await fs.promises.access(path.join(dataRoot, OFF_FLAG_FILE));
    return true;
  } catch {
    return false;
  }
}

// Which company (if any) has a bill change the last good pass has not seen.
// The test is the one choosePass() acts on (AltVchID against the "quick"
// baseline), so a company picked here always has a pass to do. AltMstID alone
// (a master edited) starts nothing: quick passes read vouchers only, masters
// come with the sweep, as before.
//
// A company is not started again for the SAME AltVchID (a pass that failed
// is retried by the five-minute tick, not every 15 s), nor within
// FAST_MIN_GAP_MS of its last fast start. Of several, the one started longest
// ago goes first.
export function pickChangedCompany(
  companies: string[],
  tally: CompanyNumbers[],
  quickBaseline: (company: string) => string,
  memory: FastMemory,
  nowMs: number,
  minGapMs = FAST_MIN_GAP_MS
): { company: string; from: string; to: string } | null {
  const byName = new Map(tally.map((c) => [c.name.trim().toLowerCase(), c]));
  let best: { company: string; from: string; to: string; at: number } | null = null;
  for (const company of companies) {
    const found = byName.get(company.trim().toLowerCase());
    const vch = String(found?.altVchId || "").trim();
    if (!vch) continue;
    const base = quickBaseline(company);
    if (vch === base) continue;
    if (memory.lastTriggeredVch.get(company) === vch) continue;
    const at = memory.lastTriggeredAt.get(company) || 0;
    if (nowMs - at < minGapMs) continue;
    if (!best || at < best.at) best = { company, from: base, to: vch, at };
  }
  return best ? { company: best.company, from: best.from, to: best.to } : null;
}

export function noteTriggered(memory: FastMemory, company: string, vch: string, nowMs: number): void {
  memory.lastTriggeredVch.set(company, vch);
  memory.lastTriggeredAt.set(company, nowMs);
}

