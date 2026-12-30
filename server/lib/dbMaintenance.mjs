import { openMetaDb } from './metaDbRuntime.mjs';

const isTable = (db, name) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);

function keepIds(db) {
  const keep = new Set(db.prepare(`SELECT MAX(id) id FROM retailer_prestige_snapshots
    GROUP BY firm, rule_scope, retailer_ledger_name, substr(calculated_at, 1, 7)`).all().map((r) => r.id));
  if (isTable(db, 'retailer_tier_assignments')) for (const r of db.prepare('SELECT DISTINCT last_snapshot_id id FROM retailer_tier_assignments WHERE last_snapshot_id IS NOT NULL').all()) keep.add(r.id);
  if (isTable(db, 'retailer_tier_history')) for (const r of db.prepare('SELECT DISTINCT snapshot_id id FROM retailer_tier_history WHERE snapshot_id IS NOT NULL').all()) keep.add(r.id);
  return keep;
}

export function snapshotsToRemove({ db = openMetaDb(), keepDays = 45, now = Date.now() } = {}) {
  if (!isTable(db, 'retailer_prestige_snapshots')) return [];
  const cutoff = new Date(now - keepDays * 86400000).toISOString();
  const keep = keepIds(db);
  const viaIndex = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'idx_pps_retailer'").get() ? 'INDEXED BY idx_pps_retailer' : '';
  return db.prepare(`SELECT id FROM retailer_prestige_snapshots ${viaIndex} WHERE calculated_at < ? ORDER BY id`).pluck().all(cutoff).filter((id) => !keep.has(id));
}

export function removeSnapshotBatch(ids, { db = openMetaDb() } = {}) {
  if (!ids.length) return 0;
  const del = db.prepare('DELETE FROM retailer_prestige_snapshots WHERE id = ?');
  return db.transaction(() => { let n = 0; for (const id of ids) n += del.run(id).changes; return n; })();
}

export function pruneSnapshots(options = {}) {
  const db = options.db || openMetaDb();
  if (!isTable(db, 'retailer_prestige_snapshots')) return { removed: 0, kept: 0 };
  const removed = removeSnapshotBatch(snapshotsToRemove({ ...options, db }), { db });
  return { removed, kept: db.prepare('SELECT COUNT(*) n FROM retailer_prestige_snapshots').get().n };
}

export function freeMegabytes({ db = openMetaDb() } = {}) {
  return Math.round((db.pragma('freelist_count', { simple: true }) * db.pragma('page_size', { simple: true })) / 1048576);
}
export function compactIfWorthIt({ db = openMetaDb(), minFreeMb = 100 } = {}) {
  const freeMb = freeMegabytes({ db });
  if (freeMb < minFreeMb) return 0;
  db.exec('VACUUM');
  return freeMb;
}

export function msUntilIndiaHour(hour, now = Date.now()) {
  const IST = 5.5 * 3600_000;
  const local = new Date(now + IST);
  const next = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), hour) - IST;
  return next > now ? next - now : next + 86400_000 - now;
}
export function maintainMetaDb({ log = console.log, delayMs = null, atIndiaHour = 3, batch = 2000, pauseMs = 400 } = {}) {
  const first = delayMs ?? msUntilIndiaHour(atIndiaHour);
  const run = () => {
    let ids;
    const started = Date.now();
    try { ids = snapshotsToRemove(); } catch (e) { log(`  Database tidy skipped: ${e.message}`); return; }
    let removed = 0;
    const step = () => {
      try {
        if (ids.length) {
          removed += removeSnapshotBatch(ids.splice(0, batch));
          setTimeout(step, pauseMs).unref();
          return;
        }
        const free = freeMegabytes();
        if (removed) log(`  Database tidy: ${removed} old score snapshots removed in the background (${Math.round((Date.now() - started) / 1000)} s)`);
        if (free >= 100) log(`  Database: ${free} MB of the file is empty. To hand it back to the disk, run server/tools/compact-meta-db.mjs when the office is closed.`);
      } catch (e) { log(`  Database tidy stopped: ${e.message}`); }
    };
    step();
  };
  const timer = setTimeout(() => {
    run();
    if (delayMs == null) setInterval(run, 86400_000).unref?.();
  }, first);
  timer.unref?.();
  return timer;
}
