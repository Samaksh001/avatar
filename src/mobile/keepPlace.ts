import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

/** What each step of the Back history looked like: how far down it was, and its search and choices. */
const scrolls = new Map<string, number>();
const states = new Map<string, unknown>();
const trim = (m: Map<string, unknown>) => { if (m.size > 300) m.delete(m.keys().next().value as string); };

/** Like useState, but Back brings the last value of this screen back. Opening the screen anew starts fresh. */
export function useKeptState<T>(name: string | undefined, initial: T): [T, Dispatch<SetStateAction<T>>] {
  const { key } = useLocation();
  const [value, setValue] = useState<T>(() => (name && states.has(`${key}|${name}`) ? states.get(`${key}|${name}`) as T : initial));
  useEffect(() => { if (name) { states.set(`${key}|${name}`, value); trim(states); } }, [key, name, value]);
  return [value, setValue];
}

/** Opens a new screen at the top, and puts a screen reached with Back where it was left. */
export function useKeepScroll(id: string) {
  const { key, pathname } = useLocation();
  const how = useNavigationType();
  const now = useRef(key);
  const restoring = useRef(false);
  const lastPath = useRef('');

  useEffect(() => {
    const el = document.getElementById(id);
    if (!el) return;
    const onScroll = () => { if (!restoring.current) { scrolls.set(now.current, el.scrollTop); trim(scrolls); } };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [id]);

  // Before the browser draws: the old list getting shorter must not be written down as the place of the old screen.
  useLayoutEffect(() => {
    now.current = key;
    const el = document.getElementById(id);
    if (!el) return;
    // The same screen with another filter stays where it is, unless Back brought it here.
    if (lastPath.current === pathname && !(how === 'POP' && scrolls.has(key))) { scrolls.set(key, el.scrollTop); return; }
    lastPath.current = pathname;
    const want = how === 'POP' ? scrolls.get(key) || 0 : 0;
    el.scrollTop = want;
    if (!want) return;
    // The list may still be loading: try again until it is long enough, or until the person scrolls.
    restoring.current = true;
    const started = Date.now();
    const stop = () => { restoring.current = false; window.clearInterval(timer); el.removeEventListener('touchstart', stop); el.removeEventListener('wheel', stop); };
    const timer = window.setInterval(() => {
      if (el.scrollHeight - el.clientHeight >= want - 2) { el.scrollTop = want; if (Math.abs(el.scrollTop - want) < 3) stop(); }
      if (Date.now() - started > 6000) stop();
    }, 60);
    el.addEventListener('touchstart', stop, { passive: true });
    el.addEventListener('wheel', stop, { passive: true });
    return stop;
  }, [key, pathname]); // eslint-disable-line react-hooks/exhaustive-deps
}
