import { useEffect, useRef, useState } from 'react';

export interface UseSearchResult<T> { data: T | null; loading: boolean; error: string | null }

export function useSearch<T>(
  query: string,
  fetcher: (query: string, signal: AbortSignal) => Promise<T>,
  options: { minLength?: number; delay?: number; enabled?: boolean; key?: string } = {},
): UseSearchResult<T> {
  const { minLength = 0, delay = 250, enabled = true, key = '' } = options;
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const seqRef = useRef(0);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  useEffect(() => {
    controllerRef.current?.abort();
    if (!enabled || query.trim().length < minLength) {
      setData(null); setLoading(false); setError(null);
      return;
    }
    const mySeq = ++seqRef.current;
    const timer = window.setTimeout(() => {
      const controller = new AbortController();
      controllerRef.current = controller;
      setLoading(true); setError(null);
      fetcherRef.current(query, controller.signal)
        .then((res) => { if (mySeq === seqRef.current) { setData(res); setLoading(false); } })
        .catch((err) => {
          if (controller.signal.aborted) return; 
          if (mySeq === seqRef.current) { setError(String(err?.message || err)); setLoading(false); }
        });
    }, delay);
    return () => { window.clearTimeout(timer); controllerRef.current?.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, minLength, delay, enabled, key]);

  return { data, loading, error };
}

import { retailerRepo, type RetailerListParams } from '../data/repositories/retailerRepo';
import type { RetailerListResponse, RetailerRow } from '../types/retailer';
import { readPack } from './offline/db';

export function shopLine(r: Pick<RetailerRow, 'notMine' | 'ownerLabel'>, base?: string | null): string {
  const owner = r.notMine ? `of ${r.ownerLabel || 'another salesman'}` : '';
  return [base || '', owner].filter(Boolean).join(' · ');
}

export function useRetailerSearch(firm: string, query: string, enabled: boolean, limit = 25) {
  const online = useOutbox((s) => s.online);
  const { user } = useAuth();

  const live = useSearch(
    query,
    (q, signal) => retailerRepo.list({ firm, search: q, limit, scope: 'all' } as RetailerListParams, signal),
    { delay: 200, enabled: enabled && online },
  );

  const [offlineRows, setOfflineRows] = useState<RetailerRow[]>([]);
  useEffect(() => {
    if (online || !enabled || !user?.id || !firm || firm === '__combined__') { setOfflineRows([]); return; }
    let alive = true;
    readPack<RetailerListResponse>(user.id, firm, 'retailers').then((pack) => {
      if (!alive || !pack) return;
      const q = query.trim().toLowerCase();
      const rows = q.length === 0 ? [] : pack.data.rows.filter((r) => !r.oldBookOnly && (r.ledgerName.toLowerCase().includes(q) || (r.state || '').toLowerCase().includes(q)));
      setOfflineRows(rows.slice(0, limit));
    });
    return () => { alive = false; };
  }, [online, enabled, user?.id, firm, query, limit]);

  if (online) return { rows: live.data?.rows ?? [], loading: live.loading, error: live.error };
  return { rows: offlineRows, loading: false, error: null };
}

import { useAuth } from '../app/useAuth';
import { useOutbox } from './offline/outbox';
import { orderManagementRepo } from '../data/repositories/orderManagementRepo';
import { warmProductCache, readCachedProducts, searchCachedProducts, type CachedProduct } from './offline/productCache';

export function useProductSearch(firm: string, query: string, enabled: boolean) {
  const online = useOutbox((s) => s.online);
  const { user } = useAuth();

  useEffect(() => {
    if (enabled && online && user?.id && firm && firm !== '__combined__') warmProductCache(user.id, firm, user.role);
  }, [enabled, online, user?.id, user?.role, firm]);

  const live = useSearch(
    query,
    (q, signal) => orderManagementRepo.stockItemSearch(firm, q, signal),
    { minLength: 2, delay: 250, enabled: enabled && online },
  );

  const [offlineResult, setOfflineResult] = useState<{ rows: CachedProduct[]; cachedAt: string | null; error: string | null }>({ rows: [], cachedAt: null, error: null });

  useEffect(() => {
    if (online || !enabled || !user?.id || !firm || firm === '__combined__') { setOfflineResult({ rows: [], cachedAt: null, error: null }); return; }
    let alive = true;
    readCachedProducts(user.id, firm).then((pack) => {
      if (!alive) return;
      if (!pack) { setOfflineResult({ rows: [], cachedAt: null, error: 'No offline product catalog saved yet — open this screen once while online to cache it.' }); return; }
      setOfflineResult({ rows: searchCachedProducts(pack.rows, query), cachedAt: pack.cachedAt, error: null });
    });
    return () => { alive = false; };
  }, [online, enabled, user?.id, firm, query]);

  if (online) return { rows: live.data?.rows ?? [], loading: live.loading, error: live.error, offline: false, cachedAt: null as string | null };
  return { rows: offlineResult.rows, loading: false, error: offlineResult.error, offline: true, cachedAt: offlineResult.cachedAt };
}
