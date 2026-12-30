import { useEffect, useRef, useState, useCallback, useMemo, DependencyList } from 'react';
import { useAuth } from './useAuth';
import { INSTANT_READS_EVENT } from './instantReads';
import { clearCache } from '../services/cache';
import { askFresh } from './freshReads';

export interface AsyncState<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  reload: () => void;
  stale: boolean;
}

const DEFAULT_TIMEOUT_MS = 45000;

export function useAsync<T>(factory: () => Promise<T>, deps: DependencyList, opts?: { timeoutMs?: number }): AsyncState<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const inputs = useMemo(() => ({}), deps);
  const [loadedFor, setLoadedFor] = useState<object | null>(null);

  const loadedRef = useRef<object | null>(null);
  loadedRef.current = loadedFor;
  /** An answer to an older question must not stay on screen under an error. */
  const dropOld = (forInputs: object) => { if (loadedRef.current !== forInputs) setData(null); };

  const run = useCallback(() => {
    let alive = true;
    let timedOut = false;
    const forInputs = inputs;
    setLoading(true); setError(null);
    const timeoutMs = opts?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const timer = setTimeout(() => {
      timedOut = true;
      if (alive) { dropOld(forInputs); setError('Request timed out. Check your connection and retry.'); setLoading(false); }
    }, timeoutMs);
    factory()
      .then((d) => { if (alive && !timedOut) { setData(d); setLoadedFor(forInputs); setLoading(false); } })
      .catch((e) => {
        if ((e as Error & { status?: number }).status === 401 && !useAuth.getState().isCloud) useAuth.getState().logout();
        if (alive && !timedOut) { dropOld(forInputs); setError(String(e.message || e)); setLoading(false); }
      })
      .finally(() => clearTimeout(timer));
    return () => { alive = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  useEffect(run, [run]);

  const latest = useRef({ factory, hasData: false, inputs });
  latest.current = { factory, hasData: data !== null, inputs };
  useEffect(() => {
    let alive = true;
    const onFresh = () => {
      if (!latest.current.hasData) return;
      clearCache();
      const forInputs = latest.current.inputs;
      latest.current.factory().then((d) => { if (alive) { setData(d); setLoadedFor(forInputs); } }).catch(() => {  });
    };
    window.addEventListener(INSTANT_READS_EVENT, onFresh);
    return () => { alive = false; window.removeEventListener(INSTANT_READS_EVENT, onFresh); };
  }, []);

  return { data, loading, error, reload: () => { askFresh(); setTick((t) => t + 1); }, stale: data !== null && loadedFor !== inputs };
}
