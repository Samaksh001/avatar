import { Worker } from 'node:worker_threads';
import { readBillsNow } from './billMirrorRead.mjs';
import { syncBillLifecycleInTurns } from './billLifecycle.mjs';
import * as Store from './billLifecycleStore.mjs';
import * as Plan from './dispatchPlanStore.mjs';
import { db as noticesConnection } from './iamDirectory.mjs';
import { runRestockWatch } from './restockWatch.mjs';
import { inTurns } from './slices.mjs';

const READ_LIMIT_MS = 10 * 60_000;
export async function readBillsInWorker(db, keys, { limitMs = READ_LIMIT_MS, url = new URL('./billMirrorReadWorker.mjs', import.meta.url) } = {}) {
  let late = false;
  try {
    return await new Promise((resolve, reject) => {
      const worker = new Worker(url, { workerData: { path: db.name, pendingKeys: keys } });
      const timer = setTimeout(() => { late = true; worker.terminate(); reject(new Error('reading the bills took over ten minutes; trying again on the next run')); }, limitMs);
      worker.once('message', (bills) => { clearTimeout(timer); resolve(bills); });
      worker.once('error', (e) => { clearTimeout(timer); reject(e); });
      worker.once('exit', (code) => { clearTimeout(timer); reject(new Error(`bill reader stopped with code ${code}`)); });
    });
  } catch (e) {
    if (late) throw e;
    console.warn(`  Bill snapshot: the reader thread failed (${e.message}); reading here`);
    return readBillsNow(db, keys);
  }
}

async function savesWithoutTheCopying(work) {
  const conns = [...new Set([Store.connection(), Plan.connection(), noticesConnection()])].filter((c) => c.name && c.name !== ':memory:');
  const was = conns.map((c) => c.pragma('wal_autocheckpoint', { simple: true }));
  try {
    conns.forEach((c) => c.pragma('wal_autocheckpoint = 0'));
    return await work();
  } finally {
    if (conns[0]) await copyLogInWorker(conns[0].name);
    conns.forEach((c, i) => c.pragma(`wal_autocheckpoint = ${Number(was[i])}`));
  }
}
export function copyLogInWorker(file) {
  return new Promise((resolve) => {
    const worker = new Worker(new URL('./metaCheckpointWorker.mjs', import.meta.url), { workerData: { file } });
    const timer = setTimeout(() => { worker.terminate(); resolve(false); }, READ_LIMIT_MS);
    const done = (ok) => { clearTimeout(timer); resolve(ok); };
    worker.once('error', (e) => { console.warn(`  Bill snapshot: log copy skipped (${e.message})`); done(false); });
    worker.once('exit', (code) => done(code === 0));
  });
}

export function billSnapshotJob({ companies, restock, read = readBillsInWorker, now = Date.now, everyMs = 30 * 60_000 }) {
  const restockLastRun = new Map();
  let running = false;
  return async function run() {
    if (running) return false;
    running = true;
    try {
      for (const c of companies()) {
        try { await syncBillLifecycleInTurns(c.key, { read, run: (steps) => savesWithoutTheCopying(() => inTurns('bill snapshots', steps)) }); } catch (e) { console.warn(`  Bill snapshot (${c.key}) warning: ${e.message}`); }
        if (now() - (restockLastRun.get(c.key) || 0) < everyMs) continue;
        restockLastRun.set(c.key, now());
        try { await inTurns('back-in-stock check', restockSteps(c.key, restock)); } catch (e) { console.warn(`  Back-in-stock check (${c.key}) warning: ${e.message}`); }
      }
    } catch (e) { console.warn(`  Bill snapshot warning: ${e.message}`); } finally { running = false; }
    return true;
  };
}
function* restockSteps(key, restock) { yield; runRestockWatch({ firm: key, deps: restock(key) }); }
