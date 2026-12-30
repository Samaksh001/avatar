import { Worker } from 'node:worker_threads';
import { discoverCompanies, getDb, mtimeOf } from './db.mjs';
import { keepSettingsBriefly, loadSettings } from '../config.mjs';
import { recordSyncSnapshot, getFailedBatchDetail } from './syncHistory.mjs';
import { buildWarehouseFromDb, reviveWarehouse } from './warehouseCore.mjs';
import { configureLocalWarehouse, getWarehouse, listCompanies, periodBooks, resolveWarehouses } from './warehouseRuntime.mjs';
import { combinedCompanyNames, succession } from './companySuccession.mjs';
import { slimBooksOn, slimCopyFor, makeSlimCopy } from './slimBooks.mjs';
import { getLinkedSalesmanGroups } from './hierarchy.mjs';
import { tallyLevelRate } from './pricing/priceLevels.mjs';
import { addOlderBooks } from './periodBooks.mjs';
import { noteRan } from './heldLog.mjs';
import { takeBooks } from './booksTransfer.mjs';

const MAX_STALE_MS = 30 * 60 * 1000;
const CHECK_MS = 30 * 1000;
const MIN_REFRESH_MS = 10 * 60 * 1000;
const cache = new Map();      
const refreshing = new Map(); 
const lastSeenMtime = new Map();
let prereads = Promise.resolve(); 

const LOOK_AGAIN_MS = 1000;
let looked = null; 
function localListCompanies() {
  const { dataPath } = loadSettings();
  if (!loadInBackground || !looked || looked.dataPath !== dataPath || Math.abs(Date.now() - looked.at) >= LOOK_AGAIN_MS) looked = { at: Date.now(), dataPath, list: discoverCompanies(dataPath) };
  return { ...looked.list, companies: looked.list.companies.map((company) => ({ ...company })) };
}
function companyMeta(key) { const { companies } = localListCompanies(); return companies.find((company) => company.key === key); }

const bookProblems = new Map(); 
export const getBookProblems = () => [...bookProblems.values()];

function buildNow(meta) {
  const mtime = mtimeOf(meta.dbPath);
  const slim = slimCopyFor(meta);
  let wh;
  try { wh = buildWarehouseFromDb({ meta, db: getDb(slim || meta.dbPath), getFailedBatchDetail, recordSyncSnapshot }); }
  catch (error) {
    const was = bookProblems.get(meta.key);
    bookProblems.set(meta.key, { name: meta.name, message: error.message, code: error.code || '', since: was?.since || new Date().toISOString(), servingOlderCopy: cache.has(meta.key) });
    throw error;
  }
  bookProblems.delete(meta.key);
  cache.set(meta.key, { mtime, wh, staleSince: null, builtAt: Date.now(), fromCopy: !!slim });
  if (!slim) queueSlimCopy(meta);
  return wh;
}

const slimJobs = new Map(); 
function queueSlimCopy(meta) {
  if (!slimBooksOn() || !loadInBackground || /testing/i.test(meta.name || '') || !isRetired(meta.name)) return;
  const was = slimJobs.get(meta.key);
  if (was && (!was.failed || Date.now() - was.at < 6 * 3600e3)) return;
  slimJobs.set(meta.key, { at: Date.now(), failed: false });
  const run = () => makeSlimCopy(meta).then((m) => {
    console.log(`  Old books copy made for ${meta.name}: ${Math.round(m.slimSize / 1048576)} MB of ${Math.round(m.source.size / 1048576)} MB in ${Math.round(m.ms / 1000)} s; the next start reads it instead of the mirror`);
  });
  const next = prereads.then(run, run).catch((error) => {
    slimJobs.set(meta.key, { at: Date.now(), failed: true });
    console.warn(`  Old books copy failed for ${meta.name}: ${error.message}`);
  });
  prereads = next;
}
export const bookSources = () => [...cache.entries()].map(([key, hit]) => ({ key, name: hit.wh?.name, fromCopy: !!hit.fromCopy, builtAt: hit.builtAt ? new Date(hit.builtAt).toISOString() : null }));

function prereadInWorker(meta) {
  const run = () => new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./warehousePreread.mjs', import.meta.url), { workerData: { meta, readPath: slimCopyFor(meta) || meta.dbPath, linkedGroups: getLinkedSalesmanGroups() } });
    worker.once('error', reject);
    worker.once('exit', (code) => (code === 0 ? resolve() : reject(new Error(`pre-read stopped with code ${code}`))));
  });
  const next = prereads.then(run, run);
  prereads = next.catch(() => {});
  return next;
}

const PRICE_PREREAD_MS = 9 * 60_000;
const pricesPreread = new Map(); 
export function pricePrereadDue(key, now = Date.now(), loaded = cache.has(key)) {
  return !loaded || now - (pricesPreread.get(key) || 0) >= PRICE_PREREAD_MS;
}
function buildInWorker(meta) {
  const mtime = mtimeOf(meta.dbPath);
  const slim = slimCopyFor(meta);
  let sent, failed;
  const built = new Promise((resolve, reject) => { sent = resolve; failed = reject; });
  const sentAt = new Float64Array(new SharedArrayBuffer(8));
  const run = () => {
    const worker = new Worker(new URL('./warehousePreread.mjs', import.meta.url), { workerData: { meta, readPath: slim || meta.dbPath, send: true, sentAt, linkedGroups: getLinkedSalesmanGroups(), firstLoad: !cache.has(meta.key), readPrices: notePricePreread(meta.key) } });
    const { books, ended } = takeBooks(worker, { sentAt, onPiece: (ms) => { if (ms >= 500) noteRan(`a piece of the books from the worker: ${meta.name}`, ms); } });
    books.then(sent, failed);
    return ended;
  };
  prereads = prereads.then(run, run).catch(failed);
  return built.then((data) => {
    const wh = reviveWarehouse(data);
    bookProblems.delete(meta.key);
    cache.set(meta.key, { mtime, wh, staleSince: null, builtAt: Date.now(), fromCopy: !!slim, inWorker: true });
    if (wh.syncRun?.status !== 'running') {
      try {
        recordSyncSnapshot({
          firm: wh.firm, syncStatus: wh.syncRun?.status, syncStartedAt: wh.syncRun?.started_at, syncFinishedAt: wh.syncRun?.finished_at,
          syncError: wh.syncRun?.error_message, voucherMinDate: wh.voucherMinDate, voucherMaxDate: wh.voucherMaxDate,
          counts: wh.counts, failedBatches: wh.failedBatches, reconciliation: wh.reconciliation,
        });
      } catch (e) { console.error('[syncHistory] failed to record snapshot:', e.message); }
    }
    if (!slim) queueSlimCopy(meta);
    return wh;
  });
}
export function notePricePreread(key, now = Date.now(), loaded = cache.has(key)) { if (!pricePrereadDue(key, now, loaded)) return false; pricesPreread.set(key, now); return true; }
const booksInWorker = () => process.env.AVATAR_BOOKS_IN_WORKER !== '0';

function refreshInBackground(key) {
  if (refreshing.has(key)) return refreshing.get(key);
  const meta = companyMeta(key);
  if (!meta) return Promise.resolve(null);
  const job = (booksInWorker()
    ? buildInWorker(meta).catch((error) => { console.warn(`  Books build in the worker failed for ${meta.name}: ${error.message}; building here`); return buildNow(meta); })
    : prereadInWorker(meta)
      .catch((error) => console.warn(`  Books pre-read failed for ${meta.name}: ${error.message}`))
      .then(() => buildNow(meta)))
    .catch((error) => { console.warn(`  Books refresh failed for ${meta.name}: ${error.message}`); return null; })
    .finally(() => refreshing.delete(key));
  refreshing.set(key, job);
  return job;
}

let loadInBackground = false;
export function setBackgroundFirstLoad(on) { loadInBackground = !!on; keepSettingsBriefly(loadInBackground); }
export class BooksLoadingError extends Error {
  constructor(name) { super(`${name}: the books are loading after a restart. Try again in a minute.`); this.code = 'BOOKS_LOADING'; this.status = 503; }
}
export function loadCompanyInBackground(key) { return cache.has(key) ? Promise.resolve(cache.get(key).wh) : refreshInBackground(key); }
export const isCompanyLoaded = (key) => cache.has(key);

function localGetWarehouse(key) {
  const meta = companyMeta(key);
  if (!meta) throw Object.assign(new Error(`Company not found: ${key}. Use the company name exactly as Tally has it.`), { status: 400, code: 'UNKNOWN_COMPANY' });
  const hit = cache.get(key);
  if (hit && hit.mtime === meta.mtime) return hit.wh;
  if (hit) {
    hit.staleSince ??= Date.now();
    if (Date.now() - hit.staleSince < MAX_STALE_MS) { if (!hit.builtAt || Date.now() - hit.builtAt >= MIN_REFRESH_MS) refreshInBackground(key); return hit.wh; }
  }
  if (!hit && loadInBackground) {
    refreshInBackground(key);
    throw new BooksLoadingError(meta.name || key);
  }
  return buildNow(meta);
}

function checkMirrors() {
  for (const [key, hit] of cache) {
    let mtime;
    try { const meta = companyMeta(key); if (!meta) continue; mtime = mtimeOf(meta.dbPath); } catch { continue; }
    const settled = lastSeenMtime.get(key) === mtime;
    lastSeenMtime.set(key, mtime);
    if (mtime !== hit.mtime && settled) { hit.staleSince ??= Date.now(); if (!hit.builtAt || Date.now() - hit.builtAt >= MIN_REFRESH_MS) refreshInBackground(key); }
  }
}
setInterval(checkMirrors, CHECK_MS).unref();


function workingHours(now = Date.now()) { const h = new Date(now + 5.5 * 3600e3).getUTCHours(); return h >= 9 && h < 20; }
function isRetired(name) { try { return !!succession().get(name)?.retired; } catch { return false; } }
function loadRetiredBooksAfterHours() {
  if (!loadInBackground || workingHours()) return;
  let companies = [];
  try { companies = localListCompanies().companies || []; } catch { return; }
  for (const c of companies) {
    if (cache.has(c.key) || refreshing.has(c.key) || /testing/i.test(c.name) || !isRetired(c.name)) continue;
    refreshInBackground(c.key);
    return; 
  }
}
setInterval(loadRetiredBooksAfterHours, 5 * 60 * 1000).unref();

function localResolveWarehouses(firm) { const { companies } = localListCompanies(); if (!firm || firm === '__combined__') { const names = new Set(combinedCompanyNames()); const picked = companies.filter((company) => names.has(company.name)); return (picked.length ? picked : companies).map((company) => localGetWarehouse(company.key)); } return [localGetWarehouse(firm)]; }
function withOlderBooks(current) {
  const { companies } = localListCompanies();
  let succ = null;
  try { succ = succession(); } catch { succ = null; }
  return addOlderBooks(current, {
    companies,
    firstOf: (c) => (cache.get(c.key)?.wh?.voucherMinDate) || succ?.get(c.name)?.first || '',
    isLoaded: (key) => cache.has(key),
    get: (key) => localGetWarehouse(key),
    load: (key) => { if (!cache.has(key) && !refreshing.has(key) && !(loadInBackground && workingHours())) refreshInBackground(key); },
  });
}
configureLocalWarehouse({ listCompanies: localListCompanies, getWarehouse: localGetWarehouse, resolveWarehouses: localResolveWarehouses, addOlderBooks: withOlderBooks, levelRate: tallyLevelRate,
  loadedBook: (firm) => (cache.get(firm) || [...cache.values()].find((h) => h.wh?.name === firm))?.wh || null });
function listCompaniesMarked() {
  const disc = listCompanies();
  let succ;
  try { succ = succession(); } catch { return disc; }
  const companies = (disc.companies || []).map((c) => { const e = succ.get(c.name); return e?.retired ? { ...c, retired: true, oldBooks: true, successor: e.successor } : c; })
    .sort((a, b) => Number(!!a.retired) - Number(!!b.retired));
  return { ...disc, companies };
}
export function markWarehousesStale() { for (const hit of cache.values()) { hit.mtime = -1; hit.builtAt = 0; } }
let reloads = 0;
export const booksReloading = () => reloads > 0;
/** Reads every open book again now, for a setting that changes how bills are counted. The old totals stay on screen until each book is ready. */
export async function reloadBooks() {
  reloads += 1;
  try {
    for (const key of [...cache.keys()]) {
      await refreshing.get(key); // a read that began before the change still has the old setting
      const hit = cache.get(key);
      if (hit) { hit.mtime = -1; hit.builtAt = 0; }
      await refreshInBackground(key);
    }
  } finally { reloads -= 1; }
}
export { listCompaniesMarked as listCompanies, getWarehouse, resolveWarehouses, periodBooks };
