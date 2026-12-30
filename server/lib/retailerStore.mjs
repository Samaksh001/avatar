import { createTableUnlessSynced, openMetaDb, ensureSchemaOnce } from './metaDbRuntime.mjs';
import * as FormulaHistory from './formulaHistory.mjs';
import * as FormulaValidation from './formulaValidation.mjs';
import { DEFAULT_RETAILER_SCORE_WEIGHTS } from './retailer360FactsCore.mjs';
import { activeIamLookupScope } from './iamLookupScope.mjs';
import { shopNames, shopNamesJson, todayShop } from './warehouseRuntime.mjs';

const underAnyName = (firm, name, read) => { let row = read(name); if (!row) for (const n of shopNames(firm, name)) if ((row = read(n))) break; return row || null; };
const byShop = (rows) => {
  const m = new Map(rows.map((r) => [r.firm + '::' + r.ledger_name, r]));
  for (const r of rows) { const k = r.firm + '::' + todayShop(r.firm, r.ledger_name); if (!m.has(k)) m.set(k, r); }
  return m;
};

const SCORE_WEIGHTS_FORMULA_KEY = 'score_weights:__global__';

function ensureSyncedRetailerTables(db) {
  createTableUnlessSynced(db, 'retailer_profiles', `
    CREATE TABLE retailer_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      ledger_name TEXT NOT NULL,
      owner_name TEXT,
      secondary_mobile TEXT,
      email TEXT,
      importance_level TEXT DEFAULT 'Normal',
      credit_behavior TEXT DEFAULT 'Unknown',
      birthday TEXT,
      anniversary TEXT,
      shop_opening_date TEXT,
      competitor_brands TEXT,
      gps_latitude REAL,
      gps_longitude REAL,
      gps_source TEXT,
      notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(firm, ledger_name)
    );
    CREATE INDEX idx_rp_firm ON retailer_profiles(firm, ledger_name);
  `);
  createTableUnlessSynced(db, 'retailer_notes', `
    CREATE TABLE retailer_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      ledger_name TEXT NOT NULL,
      note TEXT NOT NULL,
      author TEXT DEFAULT 'admin',
      pinned INTEGER DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX idx_rn_led ON retailer_notes(firm, ledger_name);
  `);
  createTableUnlessSynced(db, 'retailer_tags', `
    CREATE TABLE retailer_tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      ledger_name TEXT NOT NULL,
      tag TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(firm, ledger_name, tag)
    );
    CREATE INDEX idx_rt_led ON retailer_tags(firm, ledger_name);
  `);
  createTableUnlessSynced(db, 'retailer_activity_timeline', `
    CREATE TABLE retailer_activity_timeline (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      ledger_name TEXT NOT NULL,
      event_date TEXT NOT NULL,
      module TEXT NOT NULL,
      action TEXT NOT NULL,
      amount REAL,
      quantity REAL,
      status TEXT,
      note TEXT,
      author TEXT DEFAULT 'admin',
      created_at TEXT NOT NULL
    );
    CREATE INDEX idx_rat_led ON retailer_activity_timeline(firm, ledger_name);
  `);
  createTableUnlessSynced(db, 'retailer_score_overrides', `
    CREATE TABLE retailer_score_overrides (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      ledger_name TEXT NOT NULL,
      risk_score_override REAL,
      opportunity_score_override REAL,
      credit_limit REAL,
      prestige_score_override REAL,
      note TEXT,
      author TEXT DEFAULT 'admin',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(firm, ledger_name)
    );
    CREATE INDEX idx_rso_led ON retailer_score_overrides(firm, ledger_name);
  `);
  createTableUnlessSynced(db, 'score_weights', `
    CREATE TABLE score_weights (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      weights_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      updated_by TEXT
    );
  `);
}

function ensureSchema(db) {
  ensureSyncedRetailerTables(db);
  db.exec(`
    -- Area 4.B1 (bulk formula editor): one row per (retailer, field) touched
    -- by a single bulk-adjustment call, recording the value BEFORE the
    -- change so the whole batch can be reverted exactly, not just re-applied
    -- with opposite math (which would drift for percent-based adjustments).
    CREATE TABLE IF NOT EXISTS score_override_batches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      batch_id TEXT NOT NULL,
      firm TEXT NOT NULL,
      ledger_name TEXT NOT NULL,
      field TEXT NOT NULL,
      previous_value REAL,
      new_value REAL,
      operation TEXT NOT NULL,
      note TEXT,
      author TEXT DEFAULT 'admin',
      created_at TEXT NOT NULL,
      rolled_back_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_sob_batch ON score_override_batches(batch_id);

    -- Area 4.B4 -- true point-in-time calculation snapshots for Risk/
    -- Opportunity/Credit (Prestige already has its own equivalent,
    -- retailer_prestige_snapshots, written on every recalculateAll() run --
    -- this table gives Risk/Opp/Credit the SAME capability, since those
    -- three are otherwise computed live on every read with nothing ever
    -- persisted). Written on MEANINGFUL calculation events (a weight
    -- change, an explicit "Recalculate & Snapshot" action, or an override
    -- being applied) -- not on every page load, since the underlying raw
    -- facts (outstanding, sales) drift continuously via sync and a
    -- per-render snapshot would be both meaningless (nothing "published"
    -- changed) and absurd in volume. This is what lets the system answer,
    -- going forward from when this table started existing: "why did this
    -- retailer have this Risk/Opportunity/Credit value on this date."
    CREATE TABLE IF NOT EXISTS retailer_formula_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      ledger_name TEXT NOT NULL,
      field TEXT NOT NULL,
      calculated_at TEXT NOT NULL,
      formula_version TEXT NOT NULL,
      weights_snapshot_json TEXT NOT NULL,
      input_snapshot_json TEXT,
      computed_value REAL,
      override_value REAL,
      effective_value REAL,
      trigger_type TEXT NOT NULL,
      author TEXT,
      reason TEXT,
      batch_id TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_rfs_lookup ON retailer_formula_snapshots(firm, ledger_name, field, calculated_at);
  `);
  try { db.prepare(`ALTER TABLE retailer_profiles ADD COLUMN gps_source TEXT`).run(); } catch {  }
  try { db.prepare(`ALTER TABLE retailer_score_overrides ADD COLUMN prestige_score_override REAL`).run(); } catch {  }
}

let _db = null;
function db() {
  if (!_db) _db = openMetaDb();
  ensureSchemaOnce(_db, ensureSchema);
  return _db;
}
const now = () => new Date().toISOString();

const PROFILE_FIELDS = [
  'owner_name', 'secondary_mobile', 'email', 'importance_level', 'credit_behavior',
  'birthday', 'anniversary', 'shop_opening_date', 'competitor_brands', 'gps_latitude', 'gps_longitude', 'gps_source', 'notes',
];

export function getProfile(firm, ledgerName) {
  const q = db().prepare('SELECT * FROM retailer_profiles WHERE firm = ? AND ledger_name = ?');
  return underAnyName(firm, ledgerName, (n) => q.get(firm, n));
}
export function getProfilesBulk(firm) {
  const rows = firm && firm !== '__combined__'
    ? db().prepare('SELECT * FROM retailer_profiles WHERE firm = ?').all(firm)
    : db().prepare('SELECT * FROM retailer_profiles').all();
  return byShop(rows);
}
/** Changes when a saved shop location changes. */
export function savedSpotsVersion(firm) {
  const sql = 'SELECT COUNT(*) n, MAX(updated_at) at FROM retailer_profiles WHERE gps_latitude IS NOT NULL';
  const r = firm ? db().prepare(sql + ' AND firm = ?').get(firm) : db().prepare(sql).get();
  return `${r.n}@${r.at || ''}`;
}
/** The reason a location cannot be right, or null. No location at all is allowed. */
export function gpsProblem(lat, lng) {
  const none = (v) => v == null || v === '';
  const fits = (v, max) => (typeof v === 'number' || (typeof v === 'string' && !!v.trim())) && Number.isFinite(Number(v)) && Math.abs(Number(v)) <= max;
  if ((!none(lat) && !fits(lat, 90)) || (!none(lng) && !fits(lng, 180))) return 'This location is not possible. Latitude is -90 to 90 and longitude is -180 to 180.';
  return none(lat) === none(lng) ? null : 'A location needs both latitude and longitude.';
}

export function upsertProfile(firm, ledgerName, patch) {
  if (!firm || !ledgerName) return { ok: false, error: 'firm and ledgerName required' };
  if (patch && ('gps_latitude' in patch || 'gps_longitude' in patch)) {
    const known = getProfile(firm, ledgerName);
    const lat = 'gps_latitude' in patch ? patch.gps_latitude : known?.gps_latitude, lng = 'gps_longitude' in patch ? patch.gps_longitude : known?.gps_longitude;
    const bad = gpsProblem(lat, lng);
    if (bad) return { ok: false, status: 400, error: bad };
    const num = (v) => (v == null || v === '' ? null : Number(v));
    patch = { ...patch, gps_latitude: num(lat), gps_longitude: num(lng) };
  }
  const ts = now();
  const existing = getProfile(firm, ledgerName);
  const fields = Object.fromEntries(Object.entries(patch || {}).filter(([k]) => PROFILE_FIELDS.includes(k)));
  if (existing) {
    if (Object.keys(fields).length === 0) return { ok: true, profile: existing };
    const sets = Object.keys(fields).map((k) => `${k} = @${k}`).join(', ');
    db().prepare(`UPDATE retailer_profiles SET ${sets}, updated_at = @updated_at WHERE id = @id`).run({ ...fields, updated_at: ts, id: existing.id });
  } else {
    const cols = PROFILE_FIELDS;
    const vals = Object.fromEntries(cols.map((c) => [c, fields[c] ?? null]));
    db().prepare(`INSERT INTO retailer_profiles (firm, ledger_name, ${cols.join(', ')}, created_at, updated_at)
      VALUES (@firm, @ledger_name, ${cols.map((c) => `@${c}`).join(', ')}, @created_at, @updated_at)`)
      .run({ firm, ledger_name: ledgerName, ...vals, created_at: ts, updated_at: ts });
  }
  return { ok: true, profile: getProfile(firm, ledgerName) };
}

export function listNotes(firm, ledgerName) {
  const q = db().prepare('SELECT * FROM retailer_notes WHERE firm = ? AND ledger_name = ?');
  return shopNames(firm, ledgerName).flatMap((n) => q.all(firm, n)).sort((a, b) => (b.pinned || 0) - (a.pinned || 0) || String(b.created_at).localeCompare(String(a.created_at)));
}
export function addNote(firm, ledgerName, note, author) {
  if (!note || !note.trim()) return { ok: false, error: 'note is empty' };
  const ts = now();
  const r = db().prepare('INSERT INTO retailer_notes (firm, ledger_name, note, author, created_at) VALUES (?,?,?,?,?)')
    .run(firm, ledgerName, note.trim(), author || 'admin', ts);
  addActivity(firm, ledgerName, { eventDate: ts.slice(0, 10).replace(/-/g, ''), module: 'Retailer', action: 'Note added', note: note.trim(), author });
  return { ok: true, id: r.lastInsertRowid };
}

export function listTags(firm, ledgerName) {
  const q = db().prepare('SELECT tag FROM retailer_tags WHERE firm = ? AND ledger_name = ?');
  return [...new Set(shopNames(firm, ledgerName).flatMap((n) => q.all(firm, n)).map((r) => r.tag))];
}
export function addTag(firm, ledgerName, tag) {
  if (!tag || !tag.trim()) return { ok: false, error: 'tag empty' };
  try { db().prepare('INSERT OR IGNORE INTO retailer_tags (firm, ledger_name, tag, created_at) VALUES (?,?,?,?)').run(firm, ledgerName, tag.trim(), now()); } catch {}
  return { ok: true };
}
export function removeTag(firm, ledgerName, tag) {
  for (const n of shopNames(firm, ledgerName)) db().prepare('DELETE FROM retailer_tags WHERE firm = ? AND ledger_name = ? AND tag = ?').run(firm, n, tag);
  return { ok: true };
}

export function listActivity(firm, ledgerName) {
  const q = db().prepare('SELECT * FROM retailer_activity_timeline WHERE firm = ? AND ledger_name = ?');
  return shopNames(firm, ledgerName).flatMap((n) => q.all(firm, n)).sort((a, b) => String(b.event_date).localeCompare(String(a.event_date)) || String(b.created_at).localeCompare(String(a.created_at)));
}
const indiaYmdNow = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()).replace(/-/g, '');
export function addActivity(firm, ledgerName, ev) {
  const ts = now();
  db().prepare(`INSERT INTO retailer_activity_timeline (firm, ledger_name, event_date, module, action, amount, quantity, status, note, author, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(
    firm, ledgerName, ev.eventDate || indiaYmdNow(), ev.module || 'Retailer', ev.action || 'Event',
    ev.amount ?? null, ev.quantity ?? null, ev.status ?? null, ev.note ?? null, ev.author || 'admin', ts,
  );
  return { ok: true };
}

const SCORE_OVERRIDE_FIELDS = ['risk_score_override', 'opportunity_score_override', 'credit_limit', 'prestige_score_override', 'note'];
export function getScoreOverride(firm, ledgerName) {
  const q = db().prepare('SELECT * FROM retailer_score_overrides WHERE firm = ? AND ledger_name = ?');
  return underAnyName(firm, ledgerName, (n) => q.get(firm, n));
}
export function getScoreOverridesBulk(firm) {
  const rows = firm && firm !== '__combined__'
    ? db().prepare('SELECT * FROM retailer_score_overrides WHERE firm = ?').all(firm)
    : db().prepare('SELECT * FROM retailer_score_overrides').all();
  return byShop(rows);
}
export function upsertScoreOverride(firm, ledgerName, patch, author) {
  if (!firm || !ledgerName) return { ok: false, error: 'firm and ledgerName required' };
  const ts = now();
  const existing = getScoreOverride(firm, ledgerName);
  const fields = Object.fromEntries(Object.entries(patch || {}).filter(([k, v]) => SCORE_OVERRIDE_FIELDS.includes(k) && v !== undefined));
  if (existing) {
    if (Object.keys(fields).length === 0) return { ok: true, override: existing };
    const sets = Object.keys(fields).map((k) => `${k} = @${k}`).join(', ');
    db().prepare(`UPDATE retailer_score_overrides SET ${sets}, author = @author, updated_at = @updated_at WHERE id = @id`)
      .run({ ...fields, author: author || 'admin', updated_at: ts, id: existing.id });
  } else {
    const cols = SCORE_OVERRIDE_FIELDS;
    const vals = Object.fromEntries(cols.map((c) => [c, fields[c] ?? null]));
    db().prepare(`INSERT INTO retailer_score_overrides (firm, ledger_name, ${cols.join(', ')}, author, created_at, updated_at)
      VALUES (@firm, @ledger_name, ${cols.map((c) => `@${c}`).join(', ')}, @author, @created_at, @updated_at)`)
      .run({ firm, ledger_name: ledgerName, ...vals, author: author || 'admin', created_at: ts, updated_at: ts });
  }
  return { ok: true, override: getScoreOverride(firm, ledgerName) };
}
export function bulkUpsertScoreOverride(items, patch, author) {
  let count = 0;
  for (const { firm, ledgerName } of items || []) {
    const r = upsertScoreOverride(firm, ledgerName, patch, author);
    if (r.ok) count++;
  }
  return { ok: true, count };
}
export function newBatchId() { return `batch_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`; }
export function recordBatchEntry(batchId, { firm, ledgerName, field, previousValue, newValue, operation, note, author }) {
  db().prepare(`INSERT INTO score_override_batches
    (batch_id, firm, ledger_name, field, previous_value, new_value, operation, note, author, created_at)
    VALUES (@batchId, @firm, @ledgerName, @field, @previousValue, @newValue, @operation, @note, @author, @createdAt)`)
    .run({ batchId, firm, ledgerName, field, previousValue: previousValue ?? null, newValue: newValue ?? null, operation, note: note || null, author: author || 'admin', createdAt: now() });
}
export function listScoreOverrideBatches(limit = 50) {
  return db().prepare(`
    SELECT batch_id AS batchId, field, operation, author, note,
      MIN(created_at) AS createdAt, COUNT(*) AS itemCount,
      SUM(CASE WHEN rolled_back_at IS NOT NULL THEN 1 ELSE 0 END) AS rolledBackCount
    FROM score_override_batches GROUP BY batch_id ORDER BY MIN(created_at) DESC LIMIT ?
  `).all(limit);
}
export function getBatchEntries(batchId) {
  return db().prepare('SELECT * FROM score_override_batches WHERE batch_id = ?').all(batchId);
}

export function listOverrideHistory({ firm, ledgerName, field, dateFrom, dateTo, limit } = {}) {
  const clauses = [];
  const params = {};
  if (firm) { clauses.push('firm = @firm'); params.firm = firm; }
  if (ledgerName) { clauses.push('ledger_name IN (SELECT value FROM json_each(@names))'); params.names = shopNamesJson(firm, ledgerName); }
  if (field) { clauses.push('field = @field'); params.field = field; }
  if (dateFrom) { clauses.push('created_at >= @dateFrom'); params.dateFrom = dateFrom; }
  if (dateTo) { clauses.push('created_at <= @dateTo'); params.dateTo = dateTo; }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  params.limit = Math.min(5000, Number(limit) || 500);
  return db().prepare(`SELECT * FROM score_override_batches ${where} ORDER BY created_at DESC LIMIT @limit`).all(params);
}
export function markBatchEntryRolledBack(id) {
  db().prepare('UPDATE score_override_batches SET rolled_back_at = ? WHERE id = ?').run(now(), id);
}

export function recordFormulaSnapshot(s) {
  db().prepare(`INSERT INTO retailer_formula_snapshots
    (firm, ledger_name, field, calculated_at, formula_version, weights_snapshot_json, input_snapshot_json, computed_value, override_value, effective_value, trigger_type, author, reason, batch_id)
    VALUES (@firm,@ledgerName,@field,@calculatedAt,@formulaVersion,@weightsSnapshotJson,@inputSnapshotJson,@computedValue,@overrideValue,@effectiveValue,@triggerType,@author,@reason,@batchId)`)
    .run({
      firm: s.firm, ledgerName: s.ledgerName, field: s.field, calculatedAt: s.calculatedAt || now(),
      formulaVersion: s.formulaVersion, weightsSnapshotJson: JSON.stringify(s.weightsSnapshot || {}),
      inputSnapshotJson: s.inputSnapshot ? JSON.stringify(s.inputSnapshot) : null,
      computedValue: s.computedValue ?? null, overrideValue: s.overrideValue ?? null, effectiveValue: s.effectiveValue ?? null,
      triggerType: s.triggerType, author: s.author || null, reason: s.reason || null, batchId: s.batchId || null,
    });
}
export function recordFormulaSnapshotsBulk(snapshots) {
  const insert = db().transaction((rows) => { for (const s of rows) recordFormulaSnapshot(s); });
  insert(snapshots);
  return { ok: true, count: snapshots.length };
}
export function listFormulaSnapshots({ firm, ledgerName, field, dateFrom, dateTo, limit } = {}) {
  const clauses = [];
  const params = {};
  if (firm) { clauses.push('firm = @firm'); params.firm = firm; }
  if (ledgerName) { clauses.push('ledger_name IN (SELECT value FROM json_each(@names))'); params.names = shopNamesJson(firm, ledgerName); }
  if (field) { clauses.push('field = @field'); params.field = field; }
  if (dateFrom) { clauses.push('calculated_at >= @dateFrom'); params.dateFrom = dateFrom; }
  if (dateTo) { clauses.push('calculated_at <= @dateTo'); params.dateTo = dateTo; }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  params.limit = Math.min(5000, Number(limit) || 500);
  return db().prepare(`SELECT * FROM retailer_formula_snapshots ${where} ORDER BY calculated_at DESC LIMIT @limit`).all(params);
}
export function getFormulaSnapshotAsOf({ firm, ledgerName, field, asOf }) {
  return db().prepare(`SELECT * FROM retailer_formula_snapshots
    WHERE firm = ? AND ledger_name IN (SELECT value FROM json_each(?)) AND field = ? AND calculated_at <= ?
    ORDER BY calculated_at DESC LIMIT 1`).get(firm, shopNamesJson(firm, ledgerName), field, asOf) || null;
}
export function earliestFormulaSnapshotDate({ firm, ledgerName, field } = {}) {
  const clauses = [];
  const params = {};
  if (firm) { clauses.push('firm = @firm'); params.firm = firm; }
  if (ledgerName) { clauses.push('ledger_name IN (SELECT value FROM json_each(@names))'); params.names = shopNamesJson(firm, ledgerName); }
  if (field) { clauses.push('field = @field'); params.field = field; }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const row = db().prepare(`SELECT MIN(calculated_at) AS earliest FROM retailer_formula_snapshots ${where}`).get(params);
  return row?.earliest || null;
}

export function clearScoreOverride(firm, ledgerName, fields, author) {
  const patch = Object.fromEntries((fields || ['risk_score_override', 'opportunity_score_override', 'credit_limit', 'prestige_score_override']).map((f) => [f, null]));
  return upsertScoreOverride(firm, ledgerName, patch, author);
}

const DEFAULT_SCORE_WEIGHTS = DEFAULT_RETAILER_SCORE_WEIGHTS;
export function getScoreWeights() {
  const active = activeIamLookupScope();
  if (active) return { ...DEFAULT_SCORE_WEIGHTS, ...(active.reads.scoreWeights || {}) };
  const row = db().prepare('SELECT * FROM score_weights WHERE id = 1').get();
  if (!row) return { ...DEFAULT_SCORE_WEIGHTS };
  try { return { ...DEFAULT_SCORE_WEIGHTS, ...JSON.parse(row.weights_json) }; } catch { return { ...DEFAULT_SCORE_WEIGHTS }; }
}
export function getScoreWeightsMeta() {
  const row = db().prepare('SELECT * FROM score_weights WHERE id = 1').get();
  return { updatedAt: row?.updated_at || null, updatedBy: row?.updated_by || null };
}
export function setScoreWeights(patch, author, note) {
  const { note: _note, author: _author, ...weightCandidates } = patch || {};
  const validation = FormulaValidation.validateScoreWeights(weightCandidates);
  if (!validation.ok) return { ok: false, error: validation.errors.map((e) => e.message).join(' '), errors: validation.errors };

  const current = getScoreWeights();
  const next = { ...current };
  for (const k of Object.keys(DEFAULT_SCORE_WEIGHTS)) {
    if (patch[k] != null) next[k] = Number(patch[k]);
  }
  FormulaHistory.recordVersion(SCORE_WEIGHTS_FORMULA_KEY, current, { author, note });
  const ts = now();
  db().prepare(`INSERT INTO score_weights (id, weights_json, updated_at, updated_by) VALUES (1, @json, @ts, @author)
    ON CONFLICT(id) DO UPDATE SET weights_json = @json, updated_at = @ts, updated_by = @author`)
    .run({ json: JSON.stringify(next), ts, author: author || 'admin' });
  return { ok: true, weights: next };
}
export function defaultScoreWeights() { return { ...DEFAULT_SCORE_WEIGHTS }; }
export function listScoreWeightsHistory(limit) { return FormulaHistory.listVersions(SCORE_WEIGHTS_FORMULA_KEY, limit); }
export function rollbackScoreWeights(versionId, author) {
  const version = FormulaHistory.getVersion(versionId);
  if (!version || version.formulaKey !== SCORE_WEIGHTS_FORMULA_KEY) return { ok: false, error: 'version not found' };
  return setScoreWeights(version.snapshot, author, `Rolled back to version #${versionId} (${version.createdAt})`);
}
