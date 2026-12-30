import { ensureCentreVisitSchema } from '../centreVisits.mjs';
import { openMetaDb, ensureSchemaOnce } from '../metaDbRuntime.mjs';

function ensureSchema(d) {
  d.exec(`CREATE TABLE IF NOT EXISTS spares_snapshot (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      built_at TEXT NOT NULL,
      as_of TEXT,
      took_ms INTEGER,
      model_json TEXT NOT NULL,
      raw_json TEXT);
    CREATE TABLE IF NOT EXISTS spares_book_cache (
      book TEXT PRIMARY KEY,
      mtime REAL NOT NULL,
      from_ymd TEXT NOT NULL,
      to_ymd TEXT NOT NULL,
      json TEXT NOT NULL,
      saved_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS spares_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_by TEXT,
      updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS spares_alerts (
      scope TEXT NOT NULL,
      key TEXT NOT NULL,
      since TEXT NOT NULL,
      PRIMARY KEY (scope, key));
    CREATE TABLE IF NOT EXISTS spares_alert_runs (
      day TEXT PRIMARY KEY,
      at TEXT NOT NULL);`);
}
function db() { const d = openMetaDb(); ensureSchemaOnce(d, ensureSchema); return d; }
const now = () => new Date().toISOString();
const err = (message, status = 400) => Object.assign(new Error(message), { status });

let memo = null; 
export function latestSnapshot({ withRaw = false } = {}) {
  const row = db().prepare(`SELECT id, built_at, as_of, took_ms${withRaw ? ', raw_json' : ''} FROM spares_snapshot ORDER BY id DESC LIMIT 1`).get();
  if (!row) return null;
  if (!memo || memo.id !== row.id) {
    const m = db().prepare('SELECT model_json FROM spares_snapshot WHERE id=?').get(row.id);
    memo = { id: row.id, model: JSON.parse(m.model_json) };
  }
  return { id: row.id, builtAt: row.built_at, asOf: row.as_of, tookMs: row.took_ms, model: memo.model, raw: withRaw && row.raw_json ? JSON.parse(row.raw_json) : undefined };
}
export function saveSnapshot({ asOf, tookMs, model, raw }) {
  const d = db();
  const r = d.prepare('INSERT INTO spares_snapshot (built_at, as_of, took_ms, model_json, raw_json) VALUES (?,?,?,?,?)').run(now(), asOf || null, tookMs || null, JSON.stringify(model), raw ? JSON.stringify(raw) : null);
  d.prepare('DELETE FROM spares_snapshot WHERE id NOT IN (SELECT id FROM spares_snapshot ORDER BY id DESC LIMIT 3)').run();
  d.prepare('UPDATE spares_snapshot SET raw_json=NULL WHERE id<>?').run(r.lastInsertRowid);
  memo = { id: Number(r.lastInsertRowid), model };
  return Number(r.lastInsertRowid);
}
export function replaceModel(id, model) {
  db().prepare('UPDATE spares_snapshot SET model_json=? WHERE id=?').run(JSON.stringify(model), id);
  memo = { id, model };
}

export function bookCache(book) {
  const r = db().prepare('SELECT * FROM spares_book_cache WHERE book=?').get(book);
  return r ? { mtime: r.mtime, from: r.from_ymd, to: r.to_ymd, data: JSON.parse(r.json) } : null;
}
export function saveBookCache(book, { mtime, from, to, data }) {
  db().prepare(`INSERT INTO spares_book_cache (book, mtime, from_ymd, to_ymd, json, saved_at) VALUES (?,?,?,?,?,?)
    ON CONFLICT(book) DO UPDATE SET mtime=excluded.mtime, from_ymd=excluded.from_ymd, to_ymd=excluded.to_ymd, json=excluded.json, saved_at=excluded.saved_at`)
    .run(book, mtime, from, to, JSON.stringify(data), now());
}

export const DEFAULT_LEDGER_ALIAS = Object.freeze({});
export function settings() {
  const out = { ledgerAlias: { ...DEFAULT_LEDGER_ALIAS } };
  for (const r of db().prepare('SELECT key, value FROM spares_settings').all()) { try { out[r.key] = JSON.parse(r.value); } catch {  } }
  return out;
}
const DAYS = (v, lo, hi, what) => { const n = Number(v); if (!Number.isFinite(n) || n < lo || n > hi) throw err(`${what} must be ${lo} to ${hi} days.`); return Math.round(n); };
export function saveSettings(body = {}, { by } = {}) {
  const put = db().prepare(`INSERT INTO spares_settings (key, value, updated_by, updated_at) VALUES (?,?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_by=excluded.updated_by, updated_at=excluded.updated_at`);
  const at = now();
  if (body.centreLead && typeof body.centreLead === 'object') {
    const clean = {};
    for (const [id, days] of Object.entries(body.centreLead)) if (days !== '' && days != null) clean[String(id).slice(0, 60)] = DAYS(days, 1, 60, 'Refill time');
    put.run('centreLead', JSON.stringify(clean), by || null, at);
  }
  if (body.centreCycleDays != null) put.run('centreCycleDays', JSON.stringify(DAYS(body.centreCycleDays, 7, 90, 'Days between refills')), by || null, at);
  if (body.backLeadDays != null) put.run('backLeadDays', JSON.stringify(DAYS(body.backLeadDays, 1, 90, 'Buying time')), by || null, at);
  if (body.backCycleDays != null) put.run('backCycleDays', JSON.stringify(DAYS(body.backCycleDays, 7, 90, 'Days between buying')), by || null, at);
  return { ok: true };
}

export function rollAlerts(scope, keys, day) {
  const d = db();
  const was = new Set(d.prepare('SELECT key FROM spares_alerts WHERE scope=?').all(scope).map((r) => r.key));
  const nowSet = new Set(keys);
  const fresh = [...nowSet].filter((k) => !was.has(k));
  d.transaction(() => {
    const del = d.prepare('DELETE FROM spares_alerts WHERE scope=? AND key=?');
    for (const k of was) if (!nowSet.has(k)) del.run(scope, k);
    const ins = d.prepare('INSERT OR IGNORE INTO spares_alerts (scope, key, since) VALUES (?,?,?)');
    for (const k of fresh) ins.run(scope, k, day);
  })();
  return fresh;
}
export function alertSince() { return new Map(db().prepare('SELECT scope, key, since FROM spares_alerts').all().map((r) => [`${r.scope}|${r.key}`, r.since])); }
export function alertRunDone(day) { return !!db().prepare('SELECT 1 FROM spares_alert_runs WHERE day=?').get(day); }
export function markAlertRun(day) { db().prepare('INSERT OR REPLACE INTO spares_alert_runs (day, at) VALUES (?,?)').run(day, now()); }

export function serviceData() {
  const d = db();
  const has = (t) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t);
  const out = { centres: [], history: [], app: [], counts: [] };
  if (has('service_centres')) ensureCentreVisitSchema(d); // a book of centres made before the company column
  if (has('service_centres')) out.centres = d.prepare('SELECT id, ledger_name, city, company, tally_ledger, tally_firm, active FROM service_centres WHERE active=1').all();
  if (has('service_complaint_history')) out.history = d.prepare('SELECT centre, date, family, outcome, part, SUM(units) units FROM service_complaint_history GROUP BY centre, date, family, outcome, part').all();
  if (has('service_complaints')) out.app = d.prepare("SELECT service_centre_id cid, substr(replace(created_at,'-',''),1,8) date, product_name product, COUNT(*) n FROM service_complaints WHERE status<>'Cancelled' AND service_centre_id IS NOT NULL GROUP BY 1,2,3").all();
  if (has('service_centre_stock') && has('service_spares')) out.counts = d.prepare('SELECT s.service_centre_id cid, p.item_name spare, p.category, s.quantity qty, p.unit_value unit_value, s.updated_at FROM service_centre_stock s JOIN service_spares p ON p.id=s.spare_id WHERE p.active=1').all();
  return out;
}
