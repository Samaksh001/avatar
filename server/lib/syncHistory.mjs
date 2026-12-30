import { openMetaDb } from './metaDbRuntime.mjs';

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS sync_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      captured_at TEXT NOT NULL,
      sync_status TEXT,
      sync_started_at TEXT,
      sync_finished_at TEXT,
      sync_error TEXT,
      voucher_min_date TEXT,
      voucher_max_date TEXT,
      counts_json TEXT,
      failed_batches_json TEXT,
      reconciliation_json TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_sync_history_firm ON sync_history(firm, captured_at);
  `);
}

const MAX_BATCHES = 50;
function capBatches(list) {
  const a = Array.isArray(list) ? list : [];
  return a.length > MAX_BATCHES ? [...a.slice(0, MAX_BATCHES), { entity_type: 'more', status: 'failed', error_message: `${a.length - MAX_BATCHES} more not kept` }] : a;
}
export function recordSyncSnapshot(snapshot) {
  const db = openMetaDb();
  ensureSchema(db);
  try {
    const last = db.prepare(
      'SELECT sync_finished_at, counts_json FROM sync_history WHERE firm = ? ORDER BY captured_at DESC, id DESC LIMIT 1'
    ).get(snapshot.firm);

    if (last) {
      if (snapshot.syncFinishedAt && last.sync_finished_at === snapshot.syncFinishedAt) return;
      if (!snapshot.syncFinishedAt && last.counts_json === JSON.stringify(snapshot.counts)) return;
    }

    db.prepare(`
      INSERT INTO sync_history (firm, captured_at, sync_status, sync_started_at, sync_finished_at, sync_error,
        voucher_min_date, voucher_max_date, counts_json, failed_batches_json, reconciliation_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      snapshot.firm, new Date().toISOString(), snapshot.syncStatus || null,
      snapshot.syncStartedAt || null, snapshot.syncFinishedAt || null, snapshot.syncError || null,
      snapshot.voucherMinDate || null, snapshot.voucherMaxDate || null,
      JSON.stringify(snapshot.counts || {}), JSON.stringify(capBatches(snapshot.failedBatches)),
      JSON.stringify(snapshot.reconciliation || null),
    );
  } finally {
    db.close();
  }
}

export function getSyncHistory(firm, limit = 20) {
  const db = openMetaDb();
  ensureSchema(db);
  const rows = db.prepare(
    'SELECT * FROM sync_history WHERE firm = ? ORDER BY captured_at DESC, id DESC LIMIT ?'
  ).all(firm, limit);
  db.close();

  const parsed = rows.map((r) => ({
    capturedAt: r.captured_at,
    syncStatus: r.sync_status,
    syncStartedAt: r.sync_started_at,
    syncFinishedAt: r.sync_finished_at,
    syncError: r.sync_error,
    voucherMinDate: r.voucher_min_date,
    voucherMaxDate: r.voucher_max_date,
    counts: JSON.parse(r.counts_json || '{}'),
    failedBatches: capBatches(JSON.parse(r.failed_batches_json || '[]')),
    reconciliation: JSON.parse(r.reconciliation_json || 'null'),
  }));

  for (let i = 0; i < parsed.length; i++) {
    const prev = parsed[i + 1]; 
    if (!prev) { parsed[i].deltas = {}; continue; }
    const deltas = {};
    for (const key of Object.keys(parsed[i].counts)) {
      const cur = parsed[i].counts[key] || 0;
      const old = prev.counts[key] || 0;
      if (cur !== old) deltas[key] = cur - old;
    }
    parsed[i].deltas = deltas;
  }
  return parsed;
}

export function getFailedBatchDetail(db) {
  return db.prepare(`
    SELECT entity_type, status, error_message, COUNT(*) occurrences,
           SUM(failed_count) failed_count, MAX(updated_at) last_seen
    FROM sync_batches
    WHERE status != 'success'
    GROUP BY entity_type, status, error_message
    ORDER BY last_seen DESC
  `).all();
}
