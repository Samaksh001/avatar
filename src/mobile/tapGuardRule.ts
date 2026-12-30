
export const SETTLE_MS = 700;
export const AFTER_IGNORED_MS = 350;
export const SETTLE_MAX_MS = 1500;

export interface Settling { changedAt: number; until: number; fromY: number }
export const SETTLED: Settling = { changedAt: -Infinity, until: -Infinity, fromY: 0 };

export function settle(cur: Settling, now: number, fromY = 0): Settling {
  const still = now < cur.until;
  return { changedAt: now, until: Math.max(now + SETTLE_MS, still ? cur.until : -Infinity), fromY: still ? Math.min(cur.fromY, fromY) : fromY };
}

export interface Tap { downAt: number; y: number; searchBox?: boolean }

export function judgeTap(cur: Settling, tap: Tap): { ignore: boolean; next: Settling } {
  const ignore = !tap.searchBox && tap.y >= cur.fromY && tap.downAt < cur.until;
  if (!ignore) return { ignore, next: cur };
  const until = Math.min(cur.changedAt + SETTLE_MAX_MS, Math.max(cur.until, tap.downAt + AFTER_IGNORED_MS));
  return { ignore, next: { ...cur, until } };
}
