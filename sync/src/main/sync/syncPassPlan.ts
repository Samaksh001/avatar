
// How far past today every window reaches.
export const FORWARD_LOOKAHEAD_DAYS = 14;

// Any doubt about the numbers -- missing, the company not listed, the
// question failing -- runs the pass the clock calls for, never nothing.
export const QUICK_WINDOW_DAYS = 7;
export const RECENT_WINDOW_DAYS = 45;
export const WIDE_PASS_MINUTES = 60;
export const OFFICE_QUICK_WINDOW_DAYS = 3;
export const OFFICE_WIDE_PASS_MINUTES = 120;
export const FULL_SWEEP_HOURS = 6;
export const QUIET_FROM = 19;
export const SWEEP_AT_LEAST_EVERY_HOURS = 36;
// After a sweep that did not finish (Tally closed, a request failed), wait
// this long before trying another: a failing sweep is not retried every cycle.
export const SWEEP_RETRY_MINUTES = 60;
export const OFFICE_HOURS = { from: 8, to: 21 };
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export type Pass = "quick" | "wide" | "sweep";
// vch = AltVchID; both = "AltVchID/AltMstID".
export type ChangeNumbers = { vch: string; both: string };
// The numbers each pass last started from (and succeeded), and when the last
// 45-day-or-wider pass finished.
export type Baselines = { quick: string; wide: string; wideAt: string; sweep: string };
export type PassClock = {
  at: Date;
  // ISO time the last successful sweep started; "" for never.
  lastSweepAt: string;
  // When a sweep was last started in this session, successful or not; 0 for never.
  lastSweepTryMs: number;
};

export function inQuietHour(at: Date): boolean {
  return at.getHours() >= QUIET_FROM;
}

export function busyHours(at: Date): boolean {
  return inOfficeHours(at) && !inQuietHour(at);
}

export const PASS_LABEL: Record<Pass, string> = {
  quick: "last few days",
  wide: `last ${RECENT_WINDOW_DAYS} days`,
  sweep: "full check"
};

export function inOfficeHours(at: Date): boolean {
  const hour = at.getHours();
  return hour >= OFFICE_HOURS.from && hour < OFFICE_HOURS.to;
}

// The sweep reads this financial year: a closed year hardly changes, and a
// Fresh Full Sync still reads all of it on demand. From April to June it also
// reads the year before, while last year's closing entries are still being
// typed.
export function sweepStart(at: Date): string {
  const month = at.getMonth();
  const fyYear = month >= 3 ? at.getFullYear() : at.getFullYear() - 1;
  return `${month >= 3 && month <= 5 ? fyYear - 1 : fyYear}0401`;
}

export function tallyDate(at: Date, offsetDays = 0): string {
  const day = new Date(at.getTime());
  if (offsetDays) day.setDate(day.getDate() + offsetDays);
  return `${day.getFullYear()}${String(day.getMonth() + 1).padStart(2, "0")}${String(day.getDate()).padStart(2, "0")}`;
}

// Which pass this cycle should run, or null when Tally says nothing changed.
// force = someone pressed "Sync now": at least the 45-day pass, whatever the
// numbers say.
export function choosePass(now: ChangeNumbers | null, base: Baselines, clock: PassClock, force: boolean): Pass | null {
  const at = clock.at.getTime();
  const sinceSweep = at - (Date.parse(clock.lastSweepAt) || 0);
  const sinceSweepTry = at - (clock.lastSweepTryMs || 0);
  const sweepTime = sinceSweep >= FULL_SWEEP_HOURS * HOUR
    && (!inOfficeHours(clock.at) || inQuietHour(clock.at) || sinceSweep >= SWEEP_AT_LEAST_EVERY_HOURS * HOUR)
    && sinceSweepTry >= SWEEP_RETRY_MINUTES * MINUTE;
  if (sweepTime && !(now && now.both === base.sweep)) return "sweep";
  if (force) return "wide";
  const wideDue = at - (Date.parse(base.wideAt) || 0) >= (busyHours(clock.at) ? OFFICE_WIDE_PASS_MINUTES : WIDE_PASS_MINUTES) * MINUTE;
  if (!now) return wideDue ? "wide" : "quick";
  if (wideDue && now.vch !== base.wide) return "wide";
  if (now.vch !== base.quick) return "quick";
  return null;
}

export function passRange(pass: Pass, coverageStart: string, at: Date): { fromDate: string; toDate: string } {
  const toDate = tallyDate(at, FORWARD_LOOKAHEAD_DAYS);
  const start = pass === "sweep" ? sweepStart(at) : tallyDate(at, -(pass === "wide" ? RECENT_WINDOW_DAYS : busyHours(at) ? OFFICE_QUICK_WINDOW_DAYS : QUICK_WINDOW_DAYS));
  return { fromDate: start > coverageStart ? start : coverageStart, toDate };
}

// The baselines after a successful pass that started from `now`. The numbers
// are the ones read BEFORE the pass, so anything typed while it ran is still a
// change next time.
export function baselinesAfter(pass: Pass, now: ChangeNumbers | null, prior: Baselines, finishedAt: string): Baselines {
  const next = { ...prior };
  if (now) {
    next.quick = now.vch;
    if (pass !== "quick") next.wide = now.vch;
    if (pass === "sweep") next.sweep = now.both;
  }
  if (pass !== "quick") next.wideAt = finishedAt;
  return next;
}
