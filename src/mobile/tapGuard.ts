import { useLayoutEffect, useRef, type RefObject } from 'react';
import { SETTLED, judgeTap, settle, type Settling } from './tapGuardRule';

let state: Settling = SETTLED;
let downAt: number | null = null; 
let verdict: boolean | null = null; 
let listening = false;

function timeOf(e: Event): number {
  const now = performance.now();
  return e.timeStamp > 0 && Math.abs(now - e.timeStamp) < 60_000 ? e.timeStamp : now;
}

function ignored(e: MouseEvent): boolean {
  if (verdict !== true) {
    const searchBox = !!(e.target as Element | null)?.closest?.('[data-search-box]');
    const r = judgeTap(state, { downAt: downAt ?? timeOf(e), y: e.clientY, searchBox });
    state = r.next;
    verdict = r.ignore;
  }
  return verdict;
}
function stop(e: Event) { e.preventDefault(); e.stopImmediatePropagation(); }

function listen() {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  window.addEventListener('pointerdown', (e) => { downAt = timeOf(e); verdict = null; }, { capture: true, passive: true });
  window.addEventListener('mousedown', (e) => { if (ignored(e)) stop(e); }, true);
  window.addEventListener('click', (e) => { if (ignored(e)) stop(e); downAt = null; verdict = null; }, true);
}

export function holdTaps(fromY = 0) {
  listen();
  state = settle(state, performance.now(), fromY);
}

export function useSettles(what: string, opts: { from?: RefObject<HTMLElement>; onMount?: boolean; off?: boolean } = {}) {
  const last = useRef<string | null>(null);
  const { from, onMount, off } = opts;
  useLayoutEffect(() => {
    listen();
    const first = last.current === null;
    if (last.current === what) return;
    last.current = what;
    if (off || (first && !onMount)) return;
    const hold = () => holdTaps(from?.current ? Math.max(0, from.current.getBoundingClientRect().top) : 0);
    hold();
    const id = requestAnimationFrame(hold);
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [what]);
}
