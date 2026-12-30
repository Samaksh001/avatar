import { create } from 'zustand';
import { useEffect } from 'react';
import { getToken } from '../../data/repositories/iamRepo';
import { watchWaitingOrders, waitingIds, type WatchAnswer } from './billWatch';
import { retailerRepo } from '../../data/repositories/retailerRepo';
import { creditControlRepo } from '../../data/repositories/creditControlRepo';
import { shortageRepo } from '../../data/repositories/dispatchShortageRepo';
import { orderManagementRepo } from '../../data/repositories/orderManagementRepo';
import { taskRepo } from '../../data/repositories/taskRepo';
import { fieldForceRepo } from '../../data/repositories/fieldForceRepo';
import { reportRepo } from '../../data/repositories/reportRepo';
import { accountConfirmationRepo } from '../../data/repositories/accountConfirmationRepo';
import { notificationRepo } from '../../data/repositories/iamRepo';
import { salesTargetsRepo } from '../../data/repositories/salesTargetsRepo';
import { ledgerRepo, stockRepo, warehouseRepo } from '../../data/repositories';
import { pointsRepo, productTasksRepo } from '../../data/repositories/taskMachineRepo';
import { retailerPrestigeRepo } from '../../data/repositories/retailerPrestigeRepo';
import { schemeRepo } from '../../data/repositories/schemeRepo';
import type { RetailerRow } from '../../types/retailer';
import { presetToRange } from '../../utils/dateRanges';
import { indiaIsoDate } from '../../utils/indiaDate';
import { usePeriod, rangeSoFar } from '../period';
import { statementRange } from '../StatementSheet';
import { useAuth } from '../../app/useAuth';
import { refreshPickCatalogue } from './pickCatalogue';
import { recentShops } from './shopCache';
import { addressesOf, announceFresh, clearOldCopies, currentTag, dropCopies, partsFor, readMeta, readSaved, savedKey, setBundleCovers, storageFull, writeMeta } from './apiCache';
import { downloadBundle, type Part, type PartResult } from './offlineBundle';
import { writePack } from './db';

interface SyncState {
  running: boolean;
  done: number;
  total: number;
  lastAt: number | null;
  failed: number;
  shops: number;        
  shopsSaved: number;   
  full: boolean;        
}
const LAST_KEY = (userId: number, firm: string) => `avatar.fullSync.${userId}.${firm}`;
const readLast = (userId: number, firm: string) => { try { return Number(localStorage.getItem(LAST_KEY(userId, firm))) || null; } catch { return null; } };

export const useFullSync = create<SyncState>(() => ({ running: false, done: 0, total: 0, lastAt: null, failed: 0, shops: 0, shopsSaved: 0, full: false }));

async function runAll(jobs: (() => Promise<unknown>)[], limit: number, onDone: (ok: boolean) => void) {
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const job = jobs[next++];
      try { await job(); onDone(true); } catch { onDone(false); }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, jobs.length) }, worker));
}

export function lastFullSync(userId: number | undefined, firm: string): number | null {
  return userId ? readLast(userId, firm) : null;
}

const PAGE = 1000;           
const DAY_MS = 24 * 60 * 60_000;
const BILLS_PER_SHOP = 10;
const ORDERS_OPENED = 40;
const SHOPS_PER_GO = 60;     
type ShopMark = { s: string; at: number };
type Detail = { salesHistory?: { voucherId?: number; firm?: string; date?: string }[]; orders?: { key?: string; no?: string; appOrderId?: number }[] };

export function rowMark(row: unknown): string {
  const text = JSON.stringify(row); let a = 5381; let b = 52711;
  for (let i = 0; i < text.length; i += 1) { const c = text.charCodeAt(i); a = (a * 33) ^ c; b = (b * 31) ^ c; }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}
export function shopsToFetch(rows: RetailerRow[], marks: Record<string, ShopMark>, recent: string[], now = Date.now(), always: string[] = []): RetailerRow[] {
  const lately = new Set(recent); const must = new Set(always);
  const money = (r: RetailerRow) => Math.abs(Number(r.outstanding) || 0) + Math.abs(Number(r.totalSales) || 0);
  const group = (r: RetailerRow) => (must.has(r.id) ? 0 : !marks[r.id] ? (lately.has(r.id) ? 1 : 2) : marks[r.id].s !== rowMark(r) ? 3 : now - marks[r.id].at > DAY_MS ? 4 : 9);
  return rows.map((r) => ({ r, g: group(r) })).filter((x) => x.g < 9)
    .sort((x, y) => x.g - y.g || (x.g === 4 ? marks[x.r.id].at - marks[y.r.id].at : money(y.r) - money(x.r))).map((x) => x.r);
}

function listCalls(userId: number, firm: string, role: string): (() => Promise<unknown>)[] {
  const month = presetToRange('thisMonth');
  const period = rangeSoFar(usePeriod.getState().period);
  const ym = indiaIsoDate().slice(0, 7);
  const senior = role === 'Senior Salesman';
  return [
    () => retailerRepo.listAll({ firm, sort: 'outstanding' }), 
    () => retailerRepo.listAll({ firm, sort: 'totalSales', from: period.from, to: period.to } as any),
    () => creditControlRepo.outstandingRisk(firm),
    () => creditControlRepo.promises(firm),
    () => creditControlRepo.holds(firm, 'Active'),
    () => reportRepo.grouped({ firm, fact: 'receipt', groupBy: 'salesmen', range: month, compareWith: 'none' }),
    () => reportRepo.grouped({ firm, fact: 'receipt', groupBy: 'ledger', range: month, compareWith: 'none' }),
    () => fieldForceRepo.attendanceToday(),
    () => fieldForceRepo.visits({ firm, month: ym }),
    () => fieldForceRepo.todayShops(firm, 60),
    () => fieldForceRepo.pastVisits({ firm, from: indiaIsoDate(new Date(Date.now() - 6 * DAY_MS)), to: indiaIsoDate() }),
    () => taskRepo.list({ firm, assignedToUserId: userId }),
    () => taskRepo.list({ firm }),
    () => orderManagementRepo.list({ firm }),
    () => accountConfirmationRepo.latestPerRetailer(firm),
    () => salesTargetsRepo.list(firm, 'salesman'),
    () => shortageRepo.list(firm),
    () => notificationRepo.list(),
    () => pointsRepo.balance(),
    () => productTasksRepo.list({ firm }),
    () => retailerPrestigeRepo.tiers(firm),
    () => retailerPrestigeRepo.assignments(firm),
    () => schemeRepo.notices(firm),
    () => schemeRepo.list({ firm, status: 'Active' }),
    () => warehouseRepo.godowns(firm),
    () => stockRepo.browse(firm, { groupBy: 'rootStockGroup', filters: [], godown: '', limit: 0 }),
    () => orderManagementRepo.pickCatalogue(firm),
    ...(senior ? [
      () => retailerRepo.listAll({ firm, oldBooks: 1 } as any),
      () => fieldForceRepo.attendance({ date: indiaIsoDate().replace(/-/g, '') }),
    ] : []),
  ];
}
function plainAddresses(firm: string): string[] {
  const q = `firm=${encodeURIComponent(firm)}`; const plus = new URLSearchParams({ firm });
  return [`/api/stock/by-code?${q}`, `/api/dispatch/bills?${plus}`, `/api/sales-orders?${plus}`, '/api/meet/me', '/api/field-competitor', '/api/advertisement/item-types', `/api/advertisement/requests?${plus}`, `/api/shop-chat/threads?${q}`, '/api/review-card/link'];
}
const PRICE_LIST = '/api/price-book/catalogue'; 
export function shopAddresses(firm: string, r: RetailerRow): string[] {
  const shopFirm = r.firm || firm; const year = statementRange('year');
  const q = new URLSearchParams({ firm: shopFirm, retailer: r.ledgerName });
  return [
    ...addressesOf([
      () => retailerRepo.detail(r.id, firm), 
      () => retailerRepo.account(r.id),
      () => ledgerRepo.statement(shopFirm, r.ledgerName, year!),
      () => orderManagementRepo.list({ firm: shopFirm, retailer: r.ledgerName }),
      () => accountConfirmationRepo.requests(shopFirm, r.ledgerName),
      () => retailerRepo.sellThese(r.id),
      () => whatTheyBuy(shopFirm, r.ledgerName, rangeSoFar(usePeriod.getState().period)),
    ]),
    `/api/retailers/${encodeURIComponent(r.id)}/complaints`,
    `/api/offline/shop-rates?${q}`,
  ];
}
const whatTheyBuy = (firm: string, ledgerName: string, range: { from: string; to: string }) => reportRepo.grouped({ firm, range, fact: 'sales', groupBy: 'rootStockGroup', filters: [{ field: 'ledger', values: [ledgerName] }], compareWith: 'none' });
const lastYear = () => ({ from: indiaIsoDate(new Date(Date.now() - 365 * DAY_MS)).replace(/-/g, ''), to: indiaIsoDate().replace(/-/g, '') });
export function nextAddresses(r: RetailerRow, firm: string, detail: Detail, boughtNothing = false): string[] {
  const shopFirm = r.firm || firm;
  const bills = [...(detail.salesHistory || [])].filter((s) => s.voucherId).sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, BILLS_PER_SHOP);
  return addressesOf([
    ...bills.map((s) => () => reportRepo.voucherDetail(s.firm || shopFirm, s.voucherId!)),
    ...(detail.orders || []).filter((o) => !o.appOrderId && (o.key || o.no)).slice(0, 5).map((o) => () => reportRepo.salesOrderLines(shopFirm, o.key || '', o.no || '')),
    ...(boughtNothing ? [() => whatTheyBuy(shopFirm, r.ledgerName, lastYear())] : []), 
  ]);
}

class Off extends Error {}
class Stop extends Error {}
async function downloadCompany({ userId, firm, role, main, recentToo }: { userId: number; firm: string; role: string; main: boolean; recentToo: boolean }): Promise<void> {
  const token = getToken(); if (!token) throw new Stop();
  const keepGoing = () => getToken() === token && navigator.onLine !== false;
  let changed = false;
  const get = async (parts: Part[], onPart?: (p: Part, r: PartResult) => void): Promise<number> => {
    let left = parts; let bad = 0;
    while (left.length) {
      const answered = new Set<string>();
      const { end } = await downloadBundle({ token, parts: left, keepGoing, onPart: (p, r) => {
        answered.add(p.path);
        if ('body' in r) changed = true; else if (r.status !== 'same' && r.status !== 403 && r.status !== 404) bad += 1;
        if (main) useFullSync.setState((s) => ({ done: s.done + 1 }));
        onPart?.(p, r);
      } });
      if (end === 'off') throw new Off();
      if (end === 'done') break;
      if (end !== 'more' || !answered.size) throw new Stop();
      left = left.filter((p) => !answered.has(p.path));
    }
    return bad;
  };
  const lists = `${firm}|`;
  const asPart = (g: string) => (path: string): Part => ({ path, g });
  const addTotal = (n: number) => { if (main) useFullSync.setState((s) => ({ total: s.total + n })); };

  const priced = (await partsFor('staff')).find((p) => p.key === savedKey(PRICE_LIST))?.at || 0;
  const first = [...addressesOf(listCalls(userId, firm, role)), ...plainAddresses(firm), ...(Date.now() - priced > DAY_MS / 2 ? [PRICE_LIST] : [])];
  addTotal(first.length);
  let failed = await get(first.map(asPart(lists)));
  const more: string[] = [];
  for (const path of first.filter((p) => p.startsWith('/api/retailers?'))) {
    const total = (await readSaved<{ total?: number }>(path))?.data.total || 0;
    for (let off = PAGE; off < total; off += PAGE) more.push(`${path}&offset=${off}`);
  }
  const orders = (await readSaved<{ rows?: { id: number; firm: string }[] }>(addressesOf([() => orderManagementRepo.list({ firm })])[0]))?.data.rows || [];
  more.push(...addressesOf(orders.slice(0, ORDERS_OPENED).map((o) => () => orderManagementRepo.detail(o.id, o.firm))));
  const stock = (groupBy: string, filters: { field: string; values: string[] }[], limit = 0) => () => stockRepo.browse(firm, { groupBy, filters, godown: '', limit });
  const namesIn = async (path: string) => ((await readSaved<{ rows?: { name?: string }[] }>(path))?.data.rows || []).map((r) => r.name || '').filter(Boolean);
  const brands = await namesIn(addressesOf([stock('rootStockGroup', [])])[0]);
  const groupsOf = brands.map((b) => ({ b, path: addressesOf([stock('directStockGroup', [{ field: 'rootStockGroup', values: [b] }])])[0] }));
  more.push(...groupsOf.map((x) => x.path));
  addTotal(more.length);
  const moved = new Set<string>(); 
  failed += await get(more.map(asPart(lists)), (p, r) => { if ('body' in r) moved.add(p.path); });

  const shopPaths = [first[0], ...more.filter((p) => p.startsWith(`${first[0]}&`))];
  const pages = await Promise.all(shopPaths.map((p) => readSaved<{ rows?: RetailerRow[]; total?: number }>(p)));
  const whole = pages.every(Boolean);
  const rows = [...new Map(pages.flatMap((p) => p?.data.rows || []).map((r) => [r.id, r])).values()];
  if (!whole) throw new Stop();

  if (firm && rows.length) {
    const period = rangeSoFar(usePeriod.getState().period);
    const data = await retailerRepo.listAll({ firm, sort: 'totalSales', from: period.from, to: period.to } as any);
    await writePack({ ownerUserId: userId, firm, kind: 'retailers', role, data }).catch(() => {});
  }
  const catalogue = await readSaved<{ rows?: unknown[] }>(addressesOf([() => orderManagementRepo.pickCatalogue(firm)])[0]);
  if (catalogue?.data.rows?.length) await writePack({ ownerUserId: userId, firm, kind: 'pickCatalogue', role, data: catalogue.data.rows }).catch(() => {});

  const his = new Set(rows.map((r) => r.id));
  const marks = (await readMeta<Record<string, ShopMark>>(`shops:${firm}`)) || {};
  for (const id of Object.keys(marks)) if (!his.has(id)) delete marks[id];
  const tag = await currentTag();
  const kept = await partsFor('staff');
  await dropCopies(kept.filter((p) => p.tk !== tag || (p.g.startsWith(lists) && p.g !== lists && !his.has(p.g.slice(lists.length)))).map((p) => p.key));
  await writeMeta(`shops:${firm}`, marks);
  const at = Date.now();
  if (main) {
    try { localStorage.setItem(LAST_KEY(userId, firm), String(at)); } catch {  }
    useFullSync.setState({ lastAt: at, failed, shops: rows.length, shopsSaved: rows.filter((r) => marks[r.id]).length });
    if (changed) announceFresh();
  }
  setBundleCovers(true);

  const recent = recentShops(userId, firm).map((r) => r.id);
  const todo = shopsToFetch(rows, marks, recent, Date.now(), recentToo ? recent : []);
  addTotal(todo.length * 9);
  const levels = new Map<string, string>(Object.entries((await readMeta<Record<string, string>>(`levels:${firm}`)) || {}));
  for (const [level, shop] of levels) if (!rows.some((r) => r.ledgerName === shop)) levels.delete(level);
  const levelPath = (shop: string) => `/api/offline/level-rates?${new URLSearchParams({ firm, retailer: shop })}`;
  const levelsAsked = new Set<string>();
  for (let i = 0; i < todo.length; i += SHOPS_PER_GO) {
    if (storageFull) break;
    const go = todo.slice(i, i + SHOPS_PER_GO);
    const byGroup = new Map(go.map((r) => [`${lists}${r.id}`, r]));
    const troubled = new Set<string>();
    const paths = new Map(go.map((r) => [r.id, shopAddresses(firm, r)]));
    await get(go.flatMap((r) => paths.get(r.id)!.map(asPart(`${lists}${r.id}`))), (p, r) => {
      if (typeof r.status === 'number' && r.status !== 200 && r.status !== 403 && r.status !== 404) troubled.add(p.g);
    });
    const next: Part[] = [];
    for (const r of go) {
      const [detailPath] = paths.get(r.id)!;
      const detail = await readSaved<Detail>(detailPath);
      const bought = await readSaved<{ rows?: { amount?: number }[] }>(paths.get(r.id)!.find((x) => x.startsWith('/api/report?')) || '/api/report');
      if (detail) next.push(...nextAddresses(r, firm, detail.data, !!bought && !(bought.data.rows || []).some((x) => Number(x.amount))).map(asPart(`${lists}${r.id}`)));
      const rates = await readSaved<{ level: string | null }>(paths.get(r.id)![paths.get(r.id)!.length - 1]);
      if (rates) {
        const level = rates.data.level || '';
        if (!levels.has(level)) levels.set(level, r.ledgerName);
        if (!levelsAsked.has(level)) { levelsAsked.add(level); next.push(asPart(`${lists}`)(levelPath(levels.get(level)!))); }
      }
    }
    addTotal(next.length);
    await get(next, (p, r) => { if (typeof r.status === 'number' && r.status !== 200 && r.status !== 403 && r.status !== 404) troubled.add(p.g); });
    for (const [g, r] of byGroup) if (!troubled.has(g)) marks[r.id] = { s: rowMark(r), at: Date.now() };
    await writeMeta(`shops:${firm}`, marks);
    await writeMeta(`levels:${firm}`, Object.fromEntries(levels));
    if (main) useFullSync.setState({ shopsSaved: rows.filter((r) => marks[r.id]).length });
  }

  const saved = new Map((await partsFor('staff')).map((p) => [p.key, p.at]));
  const itemLists: string[] = [];
  for (const { b, path } of groupsOf) for (const g of await namesIn(path)) {
    const [list] = addressesOf([stock('stockItem', [{ field: 'rootStockGroup', values: [b] }, { field: 'directStockGroup', values: [g] }], 500)]);
    const at = saved.get(savedKey(list));
    if (moved.has(path) || !at || Date.now() - at > DAY_MS) itemLists.push(list);
  }
  if (!storageFull) { addTotal(itemLists.length); await get(itemLists.map(asPart(lists))); }
  if (main && changed) announceFresh();
}

export async function syncEverything({ userId, firm, withRecentShops = true }: { userId: number; firm: string; withRecentShops?: boolean }): Promise<void> {
  if (!userId || !firm || firm === '__combined__' || useFullSync.getState().running) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  useFullSync.setState({ running: true, done: 0, total: 0, failed: 0, lastAt: readLast(userId, firm), full: false });
  const role = useAuth.getState().user?.role || '';
  if (role === 'Salesman' || role === 'Senior Salesman') {
    let off = false;
    try {
      void navigator.storage?.persist?.().catch(() => false); 
      await downloadCompany({ userId, firm, role, main: true, recentToo: withRecentShops });
      const mine = await fieldForceRepo.myCompanies().catch(() => null);
      for (const c of mine?.firms || []) if (c.firm !== firm && !c.oldBooks && (c.shops || 0) > 0) await downloadCompany({ userId, firm: c.firm, role, main: false, recentToo: false });
      await clearOldCopies('staff');
    } catch (error) {
      off = error instanceof Off;
      if (off) setBundleCovers(false);
      else if (!(error instanceof Stop)) console.warn('Saving for offline stopped:', (error as Error)?.message || error);
    } finally { useFullSync.setState({ full: storageFull, ...(off ? {} : { running: false }) }); }
    if (!off) return;
  }
  const tick = (ok: boolean) => useFullSync.setState((s) => ({ done: s.done + 1, failed: s.failed + (ok ? 0 : 1) }));
  try {
    const month = presetToRange('thisMonth');
    const period = rangeSoFar(usePeriod.getState().period);
    const year = statementRange('year');
    const ym = indiaIsoDate().slice(0, 7);

    const base: (() => Promise<unknown>)[] = [
      () => retailerRepo.listAll({ firm, sort: 'totalSales', from: period.from, to: period.to } as any),
      () => retailerRepo.listAll({ firm, sort: 'outstanding' }),
      () => creditControlRepo.outstandingRisk(firm),
      () => creditControlRepo.promises(firm),
      () => creditControlRepo.holds(firm, 'Active'),
      () => reportRepo.grouped({ firm, fact: 'receipt', groupBy: 'salesmen', range: month, compareWith: 'none' }),
      () => reportRepo.grouped({ firm, fact: 'receipt', groupBy: 'ledger', range: month, compareWith: 'none' }),
      () => fieldForceRepo.attendanceToday(),
      () => fieldForceRepo.visits({ firm, month: ym }),
      () => taskRepo.list({ firm, assignedToUserId: userId }),
      () => taskRepo.list({ firm }),
      () => orderManagementRepo.list({ firm }),
      () => accountConfirmationRepo.latestPerRetailer(firm),
      () => salesTargetsRepo.list(firm, 'salesman'),
      () => shortageRepo.list(firm),
      () => notificationRepo.list(),
      () => stockRepo.browse(firm, { groupBy: 'rootStockGroup', filters: [], godown: '', limit: 0 }),
      () => refreshPickCatalogue(userId, firm, useAuth.getState().user?.role || '').then((ok) => { if (!ok) throw new Error('product list not saved'); }),
    ];
    const perRetailer = (withRecentShops ? recentShops(userId, firm) : []).flatMap((r) => [
      () => retailerRepo.detail(r.id, firm),
      () => ledgerRepo.statement(r.firm || firm, r.ledgerName, year!),
      () => orderManagementRepo.list({ firm: r.firm || firm, retailer: r.ledgerName }),
    ]);
    useFullSync.setState({ total: base.length + perRetailer.length });
    await runAll([...base, ...perRetailer], 2, tick);
    const at = Date.now();
    try { localStorage.setItem(LAST_KEY(userId, firm), String(at)); } catch {  }
    useFullSync.setState({ lastAt: at });
  } finally {
    useFullSync.setState({ running: false });
  }
}

const REFRESH_MS = 2 * 60 * 60_000 - Math.round(Math.random() * 30 * 60_000);
const unfinished = () => { const s = useFullSync.getState(); return s.shops > s.shopsSaved && !s.full; };
let lastTry = 0;
let background: { userId: number; firm: string; timer: number } | null = null;
function syncIfStale() {
  if (!background || document.visibilityState === 'hidden' || navigator.onLine === false) return;
  const last = readLast(background.userId, background.firm);
  if (last && Date.now() - last < REFRESH_MS && !(unfinished() && Date.now() - lastTry > 10 * 60_000)) { useFullSync.setState({ lastAt: last }); return; }
  if (useFullSync.getState().running) return;
  lastTry = Date.now();
  void syncEverything({ userId: background.userId, firm: background.firm, withRecentShops: false });
}
async function showSavedShops(firm: string) {
  const [marks, list] = await Promise.all([readMeta<Record<string, ShopMark>>(`shops:${firm}`), readSaved<{ total?: number }>(addressesOf([() => retailerRepo.listAll({ firm, sort: 'outstanding' })])[0])]);
  if (marks && list && !useFullSync.getState().running) useFullSync.setState({ shops: list.data.total || 0, shopsSaved: Object.keys(marks).length });
}
export function keepSyncedInBackground({ userId, firm }: { userId: number | undefined; firm: string }) {
  if (background) window.clearInterval(background.timer);
  background = null;
  if (!userId || !firm || firm === '__combined__') return;
  useFullSync.setState({ lastAt: readLast(userId, firm) });
  background = { userId, firm, timer: window.setInterval(syncIfStale, 5 * 60_000) };
  void showSavedShops(firm);
  window.setTimeout(syncIfStale, readLast(userId, firm) ? 8000 + Math.random() * 50_000 : 6000);
}
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => window.setTimeout(syncIfStale, 5000));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') window.setTimeout(syncIfStale, 3000); });
}

type ProgressRow = { id: number; status?: string; order_date?: string; progress?: { key?: string } | null };
async function askProgress(firm: string, ids: number[]): Promise<WatchAnswer[]> {
  const token = getToken();
  const qs = new URLSearchParams({ firm, ids: ids.join(',') }).toString();
  const res = await fetch(`/api/orders/progress?${qs}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) throw new Error(String(res.status));
  const body = await res.json();
  return Array.isArray(body?.rows) ? body.rows : [];
}
export function useBillWatch(rows: ProgressRow[] | null | undefined, firm: string, reload: () => void): void {
  const watch = (rows || []).map((r) => ({ id: r.id, status: r.status, progress: r.progress || null, date: r.order_date || null }));
  const ids = waitingIds(watch);
  const key = ids.length ? `${firm}|${watch.filter((r) => ids.includes(Number(r.id))).map((r) => `${r.id}:${r.progress?.key}`).join(',')}` : '';
  useEffect(() => {
    if (!key || !firm) return undefined;
    return watchWaitingOrders({ rows: watch, ask: (list) => askProgress(firm, list), onMoved: reload });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}
