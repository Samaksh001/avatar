import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';

const VERSION = 1;
export function slimBooksOn() {
  const v = process.env.AVATAR_SLIM_BOOKS;
  return v === '1' || (v !== '0' && process.platform === 'linux');
}

const safe = (key) => String(key).replace(/[^A-Za-z0-9 ._-]+/g, '_');
export function slimFilesFor(meta) {
  const dir = path.join(path.dirname(path.dirname(meta.dbPath)), '.slim-books');
  const base = path.join(dir, safe(meta.key));
  return { dir, db: `${base}.db`, manifest: `${base}.json` };
}
const stampOf = (file) => { const s = fs.statSync(file); return { size: s.size, mtimeMs: s.mtimeMs }; };
const sameStamp = (a, b) => !!a && !!b && a.size === b.size && a.mtimeMs === b.mtimeMs;

export function slimCopyFor(meta) {
  if (!slimBooksOn() || !meta?.dbPath) return null;
  try {
    const f = slimFilesFor(meta);
    const m = JSON.parse(fs.readFileSync(f.manifest, 'utf8'));
    if (m.version !== VERSION || !sameStamp(m.source, stampOf(meta.dbPath))) return null;
    if (stampOf(f.db).size !== m.slimSize) return null;
    return f.db;
  } catch { return null; }
}

function roomFor(dir, sourceSize) {
  try { const s = fs.statfsSync(dir); return s.bavail * s.bsize >= sourceSize * 0.5 + 2 * 1024 ** 3; } catch { return true; }
}

export function makeSlimCopy(meta) {
  const f = slimFilesFor(meta);
  fs.mkdirSync(f.dir, { recursive: true });
  const before = stampOf(meta.dbPath);
  if (!roomFor(f.dir, before.size)) return Promise.reject(new Error('not enough free disk for the copy'));
  fs.rmSync(f.manifest, { force: true });
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./slimBooksWorker.mjs', import.meta.url), { workerData: { sourcePath: meta.dbPath, destPath: f.db } });
    let result = null;
    worker.once('message', (r) => { result = r; });
    worker.once('error', reject);
    worker.once('exit', (code) => {
      if (code !== 0 || !result) return reject(new Error(`the copy stopped with code ${code}`));
      if (!sameStamp(before, stampOf(meta.dbPath))) { fs.rmSync(f.db, { force: true }); return reject(new Error('the mirror changed while it was copied')); }
      const manifest = { version: VERSION, company: meta.name, source: before, slimSize: result.slimSize, rows: result.rows, tables: result.tables, nulled: result.nulled, ms: result.ms, madeAt: new Date().toISOString() };
      fs.writeFileSync(`${f.manifest}.part`, JSON.stringify(manifest, null, 1));
      fs.renameSync(`${f.manifest}.part`, f.manifest);
      resolve(manifest);
    });
  });
}
