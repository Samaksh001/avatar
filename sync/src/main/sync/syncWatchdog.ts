// When an automatic run counts as stuck (see runWatched in
// automaticSyncScheduler.ts). Kept apart so it can be tested without the app.
export const STALL_MS = 15 * 60_000;
export const FORCE_AFTER_MS = 3 * 60_000;

// One step is allowed longer: building the voucher read index
// (db/voucherReadIndex.ts), a single local call that asks Tally nothing and
// cannot report as it goes. Over a 4.9 GB mirror on a cold disk it can take
// longer than STALL_MS; ending it would roll it back and the next run would
// start it again from nothing, every time.
export const LONG_STEP_ENTITY = "voucher-read-index";
export const LONG_STEP_STALL_MS = 60 * 60_000;

export function stallLimitFor(entityType: string | undefined): number {
  return entityType === LONG_STEP_ENTITY ? LONG_STEP_STALL_MS : STALL_MS;
}

export const MAX_RUN_MS = 2 * 60 * 60_000;

export function watchdogStep(now: number, lastProgressAt: number, stopAskedAt: number | null, stallMs: number = STALL_MS, startedAt: number | null = null): "wait" | "ask-stop" | "force-end" {
  if (stopAskedAt === null) {
    if (startedAt !== null && now - startedAt >= MAX_RUN_MS) return "ask-stop";
    return now - lastProgressAt >= stallMs ? "ask-stop" : "wait";
  }
  return now - stopAskedAt >= FORCE_AFTER_MS ? "force-end" : "wait";
}
