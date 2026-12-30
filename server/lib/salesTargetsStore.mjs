import { realYmd } from './realDate.mjs';
import {openMetaDb, ensureSchemaOnce} from './metaDbRuntime.mjs';

export const SCOPE_TYPES = ['salesman', 'city'];
export const METRICS = ['total_sales', 'avatar_sales', 'collection'];
export const BRAND_METRIC_PREFIX = 'brand:';
export const isBrandMetric = (metric) => typeof metric === 'string' && metric.startsWith(BRAND_METRIC_PREFIX) && metric.length > BRAND_METRIC_PREFIX.length;
export const brandOfMetric = (metric) => (isBrandMetric(metric) ? metric.slice(BRAND_METRIC_PREFIX.length) : null);
export const COUNT_STAGES = ['tally_sales', 'order_created', 'packing_completed', 'approved', 'dispatched'];

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS sales_targets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      scope_type TEXT NOT NULL,
      scope_value TEXT NOT NULL,
      metric TEXT NOT NULL,
      period_start TEXT NOT NULL,
      period_end TEXT NOT NULL,
      target_amount REAL NOT NULL,
      count_stage TEXT NOT NULL DEFAULT 'tally_sales',
      note TEXT,
      set_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(firm, scope_type, scope_value, metric, period_start, period_end, count_stage)
    );
    CREATE INDEX IF NOT EXISTS idx_target_firm ON sales_targets(firm);
    CREATE INDEX IF NOT EXISTS idx_target_scope ON sales_targets(scope_type, scope_value);
    CREATE INDEX IF NOT EXISTS idx_target_period ON sales_targets(period_start, period_end);

    CREATE TABLE IF NOT EXISTS sales_targets_audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT,
      action TEXT NOT NULL,
      entity_id INTEGER,
      note TEXT,
      author TEXT DEFAULT 'admin',
      created_at TEXT NOT NULL
    );
  `);
  try { db.prepare("ALTER TABLE sales_targets ADD COLUMN count_stage TEXT NOT NULL DEFAULT 'tally_sales'").run(); } catch {  }

  const existing = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='sales_targets'").get();
  const needsWiderKey = existing?.sql
    && /UNIQUE\s*\([^)]*\)/i.test(existing.sql)
    && !/UNIQUE\s*\([^)]*count_stage[^)]*\)/i.test(existing.sql);
  const halfDone = !db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='sales_targets'").get()
    && db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='sales_targets__rebuilt'").get();
  if (halfDone) {
    db.exec('ALTER TABLE sales_targets__rebuilt RENAME TO sales_targets');
  } else if (needsWiderKey) {
    db.exec('DROP TABLE IF EXISTS sales_targets__rebuilt');
    db.exec(`
      CREATE TABLE sales_targets__rebuilt (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        firm TEXT NOT NULL,
        scope_type TEXT NOT NULL,
        scope_value TEXT NOT NULL,
        metric TEXT NOT NULL,
        period_start TEXT NOT NULL,
        period_end TEXT NOT NULL,
        target_amount REAL NOT NULL,
        count_stage TEXT NOT NULL DEFAULT 'tally_sales',
        note TEXT,
        set_by TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(firm, scope_type, scope_value, metric, period_start, period_end, count_stage)
      );
      INSERT INTO sales_targets__rebuilt
        (id, firm, scope_type, scope_value, metric, period_start, period_end, target_amount, count_stage, note, set_by, created_at, updated_at)
        SELECT id, firm, scope_type, scope_value, metric, period_start, period_end, target_amount,
               COALESCE(count_stage, 'tally_sales'), note, set_by, created_at, updated_at
        FROM sales_targets;
    `);
    db.exec('DROP TABLE sales_targets');
    db.exec('ALTER TABLE sales_targets__rebuilt RENAME TO sales_targets');
  }
  if (halfDone || needsWiderKey) {
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_target_firm ON sales_targets(firm);
      CREATE INDEX IF NOT EXISTS idx_target_scope ON sales_targets(scope_type, scope_value);
      CREATE INDEX IF NOT EXISTS idx_target_period ON sales_targets(period_start, period_end);
    `);
  }
}

let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }
export function _useDb(d) { _db = d; ensureSchema(_db); }
const now = () => new Date().toISOString();

function audit(entry) {
  db().prepare('INSERT INTO sales_targets_audit_log (firm, action, entity_id, note, author, created_at) VALUES (?,?,?,?,?,?)')
    .run(entry.firm || null, entry.action, entry.entityId || null, entry.note || null, entry.author || 'admin', now());
}
export function listAudit(limit = 300) { return db().prepare('SELECT * FROM sales_targets_audit_log ORDER BY created_at DESC LIMIT ?').all(limit); }

function validate({ scopeType, scopeValue, metric, periodStart, periodEnd, targetAmount }) {
  if (!SCOPE_TYPES.includes(scopeType)) return `scopeType must be one of ${SCOPE_TYPES.join(', ')}`;
  if (typeof scopeValue !== 'string' || !scopeValue.trim()) return 'Pick the salesman or the city.';
  if (!METRICS.includes(metric) && !isBrandMetric(metric)) return `metric must be one of ${METRICS.join(', ')}, or brand:<brand name>`;
  if (isBrandMetric(metric) && metric.length > 120) return 'brand name is too long';
  if (!/^\d{8}$/.test(String(periodStart || ''))) return 'periodStart must be YYYYMMDD';
  if (!/^\d{8}$/.test(String(periodEnd || ''))) return 'periodEnd must be YYYYMMDD';
  if (!realYmd(periodStart) || !realYmd(periodEnd)) return 'This date is not on the calendar. Pick it again.';
  if (String(periodEnd) < String(periodStart)) return 'periodEnd must not be before periodStart';
  if (!(Number(targetAmount) > 0) || !Number.isFinite(Number(targetAmount))) return 'targetAmount must be a positive number';
  return null;
}

export function createTarget(input) {
  const err = validate(input);
  if (err) return { ok: false, error: err };
  const countStage = COUNT_STAGES.includes(input.countStage) ? input.countStage : 'tally_sales';
  const ts = now();
  try {
    const r = db().prepare(`INSERT INTO sales_targets (firm, scope_type, scope_value, metric, period_start, period_end, target_amount, count_stage, note, set_by, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(input.firm, input.scopeType, input.scopeValue.trim(), input.metric, input.periodStart, input.periodEnd,
        Number(input.targetAmount), countStage, input.note || null, input.setBy || null, ts, ts);
    const row = getTarget(r.lastInsertRowid);
    audit({ firm: input.firm, action: `Target set: ${input.metric} for ${input.scopeType}="${input.scopeValue}" (₹${input.targetAmount})`, entityId: row.id, author: input.setBy });
    return { ok: true, target: row };
  } catch (e) {
    if (String(e.message || '').includes('UNIQUE')) return { ok: false, error: 'A target already exists for this scope, metric, period and count stage — edit that one instead.' };
    throw e;
  }
}

export function getTarget(id) { return db().prepare('SELECT * FROM sales_targets WHERE id = ?').get(id) || null; }

export function listTargets({ firm, scopeType, metric } = {}) {
  let rows = db().prepare('SELECT * FROM sales_targets ORDER BY period_start DESC, id DESC').all();
  if (firm && firm !== '__combined__') rows = rows.filter((r) => r.firm === firm);
  if (scopeType) rows = rows.filter((r) => r.scope_type === scopeType);
  if (metric) rows = rows.filter((r) => r.metric === metric);
  return rows;
}

export function updateTarget(id, patch) {
  const cur = getTarget(id);
  if (!cur) return { ok: false, error: 'target not found' };
  const merged = {
    scopeType: patch.scopeType ?? cur.scope_type, scopeValue: patch.scopeValue ?? cur.scope_value, metric: patch.metric ?? cur.metric,
    periodStart: patch.periodStart ?? cur.period_start, periodEnd: patch.periodEnd ?? cur.period_end,
    targetAmount: patch.targetAmount ?? cur.target_amount,
  };
  const err = validate(merged);
  if (err) return { ok: false, error: err };
  const countStage = patch.countStage !== undefined ? (COUNT_STAGES.includes(patch.countStage) ? patch.countStage : cur.count_stage) : cur.count_stage;
  try {
    db().prepare(`UPDATE sales_targets SET scope_type=?, scope_value=?, metric=?, period_start=?, period_end=?, target_amount=?, count_stage=?, note=?, updated_at=? WHERE id=?`)
      .run(merged.scopeType, merged.scopeValue.trim(), merged.metric, merged.periodStart, merged.periodEnd, Number(merged.targetAmount), countStage,
        patch.note !== undefined ? patch.note : cur.note, now(), id);
  } catch (e) {
    if (String(e.message || '').includes('UNIQUE')) return { ok: false, error: 'Another target already exists for this exact scope, metric and period.' };
    throw e;
  }
  const next = getTarget(id);
  audit({ firm: cur.firm, action: `Target updated (₹${cur.target_amount} → ₹${next.target_amount})`, entityId: id, author: patch.author });
  return { ok: true, target: next };
}

export function deleteTarget(id, { author } = {}) {
  const cur = getTarget(id);
  if (!cur) return { ok: false, error: 'target not found' };
  db().prepare('DELETE FROM sales_targets WHERE id = ?').run(id);
  audit({ firm: cur.firm, action: `Target deleted: ${cur.metric} for ${cur.scope_type}="${cur.scope_value}"`, entityId: id, author });
  return { ok: true };
}
