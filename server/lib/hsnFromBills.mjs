import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import Database from 'better-sqlite3';

function readLines(dbPath, lines, budgetMs, got) {
  const started = Date.now();
  const db = new Database(dbPath, { readonly: true, fileMustExist: true });
  try {
    const cols = "CASE WHEN json_valid(raw_json) THEN json_extract(raw_json, '$.GSTHSNNAME') END AS h, CASE WHEN json_valid(raw_json) THEN json_extract(raw_json, '$.GSTHSNDESCRIPTION') END AS d";
    const byKey = db.prepare(`SELECT ${cols} FROM voucher_items WHERE external_key = ? LIMIT 1`);
    const byId = db.prepare(`SELECT ${cols} FROM voucher_items WHERE id = ? LIMIT 1`);
    for (const [name, externalKey] of lines) {
      if (Date.now() - started > budgetMs) break;
      const rowId = /^row:(\d+)$/.exec(String(externalKey || ''));
      const row = rowId ? byId.get(Number(rowId[1])) : externalKey ? byKey.get(externalKey) : null;
      const hsn = String(row?.h ?? '').trim();
      got(name, hsn ? { hsn, description: String(row?.d ?? '').trim() } : null);
    }
  } finally {
    try { db.close(); } catch {  }
  }
}

const hsnRead = new WeakMap(); 
export function hsnKnown(wh) {
  let known = hsnRead.get(wh);
  if (!known) { known = new Map(); hsnRead.set(wh, known); }
  return known;
}
const linesOf = (need) => [...need].map(([name, line]) => [name, line.externalKey]);

export function readHsnFromBills(wh, need, budgetMs = 300) {
  const known = hsnKnown(wh);
  let read = 0;
  if (need.size && wh.dbPath) {
    try { readLines(wh.dbPath, linesOf(need), budgetMs, (name, hsn) => { known.set(name, hsn); read += 1; }); }
    catch (e) { console.warn(`[accounts] HSN from bills not read for ${wh.name}: ${e.message}`); }
  }
  return { known, read, left: Math.max(0, need.size - read) };
}

const reading = new WeakMap(); 
export const hsnIsReading = (wh) => reading.has(wh);
export function readHsnInBackground(wh, need) {
  if (reading.has(wh)) return reading.get(wh);
  const known = hsnKnown(wh);
  const lines = linesOf(need).filter(([name]) => !known.has(name));
  if (!lines.length || !wh.dbPath) return Promise.resolve();
  const job = new Promise((done) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { hsnLines: lines, dbPath: wh.dbPath } });
    worker.unref();
    worker.on('message', (batch) => { for (const [name, hsn] of batch) known.set(name, hsn); });
    worker.once('error', (e) => { console.warn(`[accounts] HSN from bills not read for ${wh.name}: ${e.message}`); done(); });
    worker.once('exit', () => done());
  }).finally(() => reading.delete(wh));
  reading.set(wh, job);
  return job;
}

if (!isMainThread && workerData?.hsnLines) {
  let batch = [];
  const send = () => { if (batch.length) parentPort.postMessage(batch); batch = []; };
  readLines(workerData.dbPath, workerData.hsnLines, Infinity, (name, hsn) => { batch.push([name, hsn]); if (batch.length >= 50) send(); });
  send();
}
