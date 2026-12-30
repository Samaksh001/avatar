
export const WAITING_KEYS = ['approved', 'sending', 'in_tally'];
export const BILL_WATCH = { everyMs: 20_000, giveUpMs: 30 * 60_000, maxDaysOld: 20, maxIds: 50 };

export interface WatchRow { id: number; status?: string; progress?: { key?: string } | null; date?: string | null }
export interface WatchAnswer { id: number; status?: string; progress?: { key?: string } | null }

const daysOld = (date: string | null | undefined, nowMs: number): number | null => {
  const d = String(date || '').replace(/[^0-9]/g, '').slice(0, 8);
  if (d.length !== 8) return null;
  const t = Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8));
  return Number.isFinite(t) ? (nowMs - t) / 86_400_000 : null;
};

export function waitingIds(rows: WatchRow[] | null | undefined, nowMs = Date.now()): number[] {
  const out: number[] = [];
  for (const r of rows || []) {
    const key = r?.progress?.key;
    if (!key || !WAITING_KEYS.includes(key)) continue;
    const age = daysOld(r.date, nowMs);
    if (age !== null && age > BILL_WATCH.maxDaysOld + 1) continue;
    if (Number.isFinite(Number(r.id))) out.push(Number(r.id));
    if (out.length >= BILL_WATCH.maxIds) break;
  }
  return out;
}

export function movedOn(before: WatchRow[], answer: WatchAnswer[]): boolean {
  const had = new Map(before.map((r) => [Number(r.id), r.progress?.key || '']));
  return (answer || []).some((a) => {
    const key = a?.progress?.key;
    return !!key && had.has(Number(a.id)) && had.get(Number(a.id)) !== key;
  });
}

export interface WatchOptions {
  rows: WatchRow[];
  ask: (ids: number[]) => Promise<WatchAnswer[]>;
  onMoved: () => void;
  hidden?: () => boolean;
  everyMs?: number;
  giveUpMs?: number;
  now?: () => number;
  setTimer?: (f: () => void, ms: number) => unknown;
  clearTimer?: (t: unknown) => void;
}

export function watchWaitingOrders(o: WatchOptions): () => void {
  const now = o.now || (() => Date.now());
  const setTimer = o.setTimer || ((f, ms) => setTimeout(f, ms));
  const clearTimer = o.clearTimer || ((t) => clearTimeout(t as ReturnType<typeof setTimeout>));
  const hidden = o.hidden || (() => typeof document !== 'undefined' && (document.visibilityState === 'hidden' || (typeof navigator !== 'undefined' && navigator.onLine === false)));
  const every = o.everyMs ?? BILL_WATCH.everyMs;
  const giveUpAt = now() + (o.giveUpMs ?? BILL_WATCH.giveUpMs);
  const watched = o.rows.filter((r) => waitingIds([r], now()).length);
  const ids = watched.map((r) => Number(r.id));
  let stopped = false;
  let timer: unknown = null;
  const stop = () => { stopped = true; if (timer !== null) clearTimer(timer); timer = null; };
  if (!ids.length) return stop;
  const plan = () => { if (!stopped) timer = setTimer(tick, every); };
  async function tick() {
    timer = null;
    if (stopped) return;
    if (now() >= giveUpAt) { stop(); return; }
    if (hidden()) { plan(); return; }
    try {
      const answer = await o.ask(ids);
      if (stopped) return;
      if (movedOn(watched, answer)) { stop(); o.onMoved(); return; }
    } catch {  }
    plan();
  }
  plan();
  return stop;
}
