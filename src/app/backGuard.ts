/**
 * Asks before the browser's own Back or Forward leaves a page with unsaved text.
 * Listeners on the window run in the order they were added, so this one must be added before the router starts (main.tsx).
 */
type Guard = (e: PopStateEvent) => void;
let guard: Guard | null = null;
export function installBackGuard() { window.addEventListener('popstate', (e) => guard?.(e)); }
export function setBackGuard(next: Guard): () => void {
  guard = next;
  return () => { if (guard === next) guard = null; };
}
