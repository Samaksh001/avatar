import { useEffect, useMemo, useRef, useState } from 'react';
import { orderManagementRepo } from '../../data/repositories/orderManagementRepo';
import type { PickCatalogueRow } from '../../types/orderManagement';
import { buildIndex } from '../productSearch';
import type { PickRate } from '../pickCart';
import { readPack, writePack } from './db';
import { savedShopRates } from './savedRates';

const FRESH_MS = 30 * 60_000;
const MAX_RETAILERS = 80;
const MAX_RATES_PER_RETAILER = 600;
const RATE_FRESH_MS = 12 * 3600_000;

export interface PickItem extends PickCatalogueRow { id: number }

const inFlight = new Map<string, Promise<boolean>>();

export function refreshPickCatalogue(userId: number, firm: string, role: string): Promise<boolean> {
  if (!userId || !firm || firm === '__combined__') return Promise.resolve(false);
  const key = `${userId}:${firm}`;
  const running = inFlight.get(key);
  if (running) return running;
  const job = (async () => {
    try {
      const res = await orderManagementRepo.pickCatalogue(firm);
      if (!Array.isArray(res?.rows) || !res.rows.length) return false;
      await writePack({ ownerUserId: userId, firm, kind: 'pickCatalogue', role, data: res.rows });
      return true;
    } catch { return false; } finally { inFlight.delete(key); }
  })();
  inFlight.set(key, job);
  return job;
}

export function usePickCatalogue(userId: number | undefined, firm: string, role: string, online: boolean, enabled: boolean) {
  const [rows, setRows] = useState<PickCatalogueRow[] | null>(null);
  const [cachedAt, setCachedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!enabled || !userId || !firm || firm === '__combined__') { setRows(null); setCachedAt(null); return; }
    let alive = true;
    (async () => {
      setLoading(true); setFailed(false);
      const pack = await readPack<PickCatalogueRow[]>(userId, firm, 'pickCatalogue').catch(() => null);
      if (!alive) return;
      if (pack) { setRows(pack.data); setCachedAt(pack.cachedAt); }
      const stale = !pack || Date.now() - Date.parse(pack.cachedAt) > FRESH_MS;
      if (online && stale) {
        const ok = await refreshPickCatalogue(userId, firm, role);
        if (!alive) return;
        if (ok) {
          const next = await readPack<PickCatalogueRow[]>(userId, firm, 'pickCatalogue').catch(() => null);
          if (alive && next) { setRows(next.data); setCachedAt(next.cachedAt); }
        } else if (!pack) setFailed(true);
      } else if (!pack) setFailed(true);
      if (alive) setLoading(false);
    })();
    return () => { alive = false; };
  }, [enabled, userId, firm, role, online]);

  const index = useMemo(() => (rows ? buildIndex(rows.map((r, id) => ({ ...r, id, section: r.group }))) : null), [rows]);
  return { rows, index, cachedAt, loading, failed };
}

type RateBook = Record<string, { at: string; rates: Record<string, PickRate> }>;

export function useRetailerRates(userId: number | undefined, firm: string, role: string, retailer: string | null, names: string[], online: boolean) {
  const [rates, setRates] = useState<Record<string, PickRate>>({});
  const wanted = names.slice(0, 200).join('\n');
  const asked = useRef<Set<string>>(new Set());
  const keptFresh = useRef(false);

  useEffect(() => {
    setRates({}); asked.current = new Set(); keptFresh.current = false;
    if (!userId || !retailer || !firm || firm === '__combined__') return;
    let alive = true;
    readPack<RateBook>(userId, firm, 'pickRates').then((pack) => {
      const kept = pack?.data?.[retailer];
      if (!alive || !kept) return;
      keptFresh.current = Date.now() - Date.parse(kept.at || '') < RATE_FRESH_MS;
      setRates(kept.rates || {});
    }).catch(() => {});
    return () => { alive = false; };
  }, [userId, firm, retailer]);

  useEffect(() => {
    if (!online || !userId || !retailer || !firm || firm === '__combined__' || !wanted) return;
    const missing = wanted.split('\n').filter((n) => !(n in rates) || (!asked.current.has(n) && (!keptFresh.current || rates[n].src === undefined)));
    if (!missing.length) return;
    let alive = true;
    const t = window.setTimeout(async () => {
      try {
        const res = await orderManagementRepo.priceLookupBatch(firm, missing, retailer);
        if (!alive) return;
        for (const n of missing) asked.current.add(n);
        const got: Record<string, PickRate> = {};
        for (const row of res.rows || []) {
          got[row.itemName] = row.retailerPrice ? { rate: row.retailerPrice.rate, level: row.retailerPrice.priceLevel, src: row.retailerPrice.source } : { rate: 0, level: null, src: null };
        }
        setRates((r) => ({ ...r, ...got }));
        await saveRates(userId, firm, role, retailer, got);
      } catch {
        const saved = await savedShopRates(firm, retailer, missing).catch(() => ({}));
        if (alive) setRates((r) => ({ ...saved, ...r }));
      }
    }, 350);
    return () => { alive = false; window.clearTimeout(t); };
  }, [online, userId, firm, role, retailer, wanted]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (online || !retailer || !firm || firm === '__combined__' || !wanted) return;
    let alive = true;
    savedShopRates(firm, retailer, wanted.split('\n')).then((got) => { if (alive && Object.keys(got).length) setRates((r) => ({ ...r, ...got })); }).catch(() => {});
    return () => { alive = false; };
  }, [online, firm, retailer, wanted]);

  return rates;
}

async function saveRates(userId: number, firm: string, role: string, retailer: string, got: Record<string, PickRate>) {
  const pack = await readPack<RateBook>(userId, firm, 'pickRates').catch(() => null);
  const book: RateBook = { ...(pack?.data || {}) };
  const merged = { ...(book[retailer]?.rates || {}), ...got };
  const names = Object.keys(merged);
  if (names.length > MAX_RATES_PER_RETAILER) for (const n of names.slice(0, names.length - MAX_RATES_PER_RETAILER)) delete merged[n];
  book[retailer] = { at: new Date().toISOString(), rates: merged };
  const retailers = Object.keys(book);
  if (retailers.length > MAX_RETAILERS) {
    retailers.sort((a, b) => book[a].at.localeCompare(book[b].at));
    for (const r of retailers.slice(0, retailers.length - MAX_RETAILERS)) delete book[r];
  }
  await writePack({ ownerUserId: userId, firm, kind: 'pickRates', role, data: book }).catch(() => {});
}
