import {openMetaDb, ensureSchemaOnce} from './metaDbRuntime.mjs';
import { addActivity } from './retailerStore.mjs';
import { getProfile, gpsProblem, upsertProfile } from './retailerStore.mjs';
import { isShop } from './warehouseRuntime.mjs';
import * as Iam from './iamDirectory.mjs';
import { todayIndiaYmd, indiaYmdOf, normName } from './util.mjs';
import { visitRunning, endedOnLaterDay } from './visitRunning.mjs';
import { homeCompanies, companyTag } from './companyFamily.mjs';
import { orderOfVisit, putOrderOnVisit } from './visitOrders.mjs';
let visitPhotoStorage = null;
export function configureVisitPhotoStorage(storage) { visitPhotoStorage = storage || null; }
export function resolveVisitPhotoPath(relativePath) { return visitPhotoStorage?.resolve(relativePath) || null; }
function saveVisitPhoto(firm, visitId, dataUrl) { return visitPhotoStorage?.save(firm, visitId, dataUrl) || { ok: false, error: 'Visit photo storage is local-only' }; }
function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      user_name TEXT,
      salesman TEXT,
      firm TEXT,
      date TEXT NOT NULL,
      check_in_time TEXT,
      check_out_time TEXT,
      check_in_lat REAL, check_in_lng REAL,
      check_out_lat REAL, check_out_lng REAL,
      total_minutes INTEGER DEFAULT 0,
      day_status TEXT DEFAULT 'Present',
      late_minutes INTEGER DEFAULT 0,
      early_checkout_minutes INTEGER DEFAULT 0,
      note TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(user_id, date)
    );
    CREATE INDEX IF NOT EXISTS idx_att_date ON attendance(date);

    CREATE TABLE IF NOT EXISTS retailer_visits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      retailer_ledger_name TEXT NOT NULL,
      salesman TEXT,
      user_id INTEGER,
      user_name TEXT,
      visit_date TEXT NOT NULL,
      time_in TEXT,
      time_out TEXT,
      duration_minutes INTEGER,
      lat REAL, lng REAL,
      distance_from_retailer_m REAL,
      order_created INTEGER DEFAULT 0,
      order_ref TEXT,
      no_order_reason TEXT,
      long_visit_reason TEXT,
      note TEXT,
      photo_path TEXT,
      review_flag TEXT,
      review_status TEXT DEFAULT 'OK',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_rv_firm ON retailer_visits(firm, visit_date);
    CREATE INDEX IF NOT EXISTS idx_rv_salesman ON retailer_visits(salesman);
  `);
  for (const [col, ddl] of [
    ['accuracy_m', 'REAL'], ['end_accuracy_m', 'REAL'], ['location_mismatch_reason', 'TEXT'],
    ['reviewed_by', 'TEXT'], ['reviewed_at', 'TEXT'], ['review_note', 'TEXT'], ['order_said', 'INTEGER'],
  ]) {
    try { db.prepare(`ALTER TABLE retailer_visits ADD COLUMN ${col} ${ddl}`).run(); } catch {  }
  }
  try { db.prepare('ALTER TABLE attendance ADD COLUMN resumed_at TEXT').run(); } catch {  }
  db.exec(`

    CREATE TABLE IF NOT EXISTS field_force_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      min_visit_minutes INTEGER DEFAULT 3,
      long_visit_minutes INTEGER DEFAULT 45,
      instant_order_minutes INTEGER DEFAULT 2,
      max_distance_m REAL DEFAULT 300,
      work_start TEXT DEFAULT '09:30',
      work_end TEXT DEFAULT '18:30',
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS field_force_audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT,
      module TEXT NOT NULL DEFAULT 'Field Force',
      action TEXT NOT NULL,
      entity TEXT,
      entity_id INTEGER,
      before_json TEXT,
      after_json TEXT,
      note TEXT,
      author TEXT DEFAULT 'admin',
      created_at TEXT NOT NULL
    );
  `);
  const s = db.prepare('SELECT id FROM field_force_settings WHERE id = 1').get();
  if (!s) db.prepare('INSERT INTO field_force_settings (id, updated_at) VALUES (1, ?)').run(new Date().toISOString());
}

let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }
export function _useDb(d) { _db = d; ensureSchema(d); }
const now = () => new Date().toISOString();
const todayYmd = () => todayIndiaYmd();
const indiaClock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function indiaMinutesOfDay(at) {
  const parts = indiaClock.formatToParts(at);
  const h = Number(parts.find((x) => x.type === 'hour')?.value || 0), m = Number(parts.find((x) => x.type === 'minute')?.value || 0);
  return h * 60 + m;
}
function safeClientIso(value, { min } = {}) {
  if (!value) return now();
  const parsed = new Date(value);
  const ms = parsed.getTime();
  const minMs = min ? new Date(min).getTime() : Date.now() - (7 * 864e5);
  if (!Number.isFinite(ms) || ms < minMs || ms > Date.now() + 5 * 60_000) return now();
  return parsed.toISOString();
}
function safeClientDate(value, timestamp) {
  return /^\d{8}$/.test(String(value || '')) ? String(value) : (indiaYmdOf(timestamp) || todayYmd());
}

export function audit(entry) {
  db().prepare(`INSERT INTO field_force_audit_log (firm, module, action, entity, entity_id, before_json, after_json, note, author, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(
    entry.firm || null, entry.module || 'Field Force', entry.action, entry.entity || null, entry.entityId || null,
    entry.before ? JSON.stringify(entry.before) : null, entry.after ? JSON.stringify(entry.after) : null,
    entry.note || null, entry.author || 'admin', now());
}
export function listAudit(limit = 300) { return db().prepare('SELECT * FROM field_force_audit_log ORDER BY created_at DESC LIMIT ?').all(limit); }

export function getSettings() { return db().prepare('SELECT * FROM field_force_settings WHERE id = 1').get(); }
const SETTING_NUMBERS = {
  min_visit_minutes: ['Min visit minutes', 0, 600], long_visit_minutes: ['Long visit minutes', 1, 1440],
  instant_order_minutes: ['Instant order minutes', 0, 600], max_distance_m: ['Max GPS distance', 1, 100000],
};
const SETTING_TIMES = { work_start: 'Work start', work_end: 'Work end' };
function settingsProblem(f) {
  const bad = (field, error) => ({ ok: false, status: 400, field, error });
  for (const [k, [label, min, max]] of Object.entries(SETTING_NUMBERS)) {
    if (!(k in f)) continue;
    const n = typeof f[k] === 'string' && !f[k].trim() ? NaN : Number(f[k]);
    if (f[k] === null || typeof f[k] === 'boolean' || !Number.isFinite(n) || n < min || n > max) return bad(k, `${label} must be a number from ${min} to ${max}.`);
    f[k] = n;
  }
  for (const [k, label] of Object.entries(SETTING_TIMES)) {
    if (!(k in f)) continue;
    const m = String(f[k] ?? '').trim().match(/^(\d{1,2}):([0-5]\d)$/);
    if (!m || Number(m[1]) > 23) return bad(k, `${label} must be a time like 09:30.`);
    f[k] = `${m[1].padStart(2, '0')}:${m[2]}`;
  }
  const next = { ...getSettings(), ...f };
  if (Number(next.long_visit_minutes) <= Number(next.min_visit_minutes)) return bad('long_visit_minutes', 'Long visit minutes must be more than min visit minutes.');
  if (minutesOfDay(next.work_end) <= minutesOfDay(next.work_start)) return bad('work_end', 'Work end must be later than work start.');
  return null;
}
export function saveSettings(patch) {
  const allowed = [...Object.keys(SETTING_NUMBERS), ...Object.keys(SETTING_TIMES)];
  const f = Object.fromEntries(Object.entries(patch || {}).filter(([k]) => allowed.includes(k)));
  const problem = settingsProblem(f);
  if (problem) return problem;
  if (Object.keys(f).length) {
    db().prepare(`UPDATE field_force_settings SET ${Object.keys(f).map((k) => `${k} = @${k}`).join(', ')}, updated_at = @ts WHERE id = 1`).run({ ...f, ts: now() });
    audit({ action: 'Settings updated', entity: 'settings', after: f, author: patch.author });
  }
  return { ok: true, settings: getSettings() };
}

function salesmanGroupForUser(userId) {
  try {
    const p = Iam.listSalesmanProfiles().find((x) => x.userId === userId && x.active);
    return p ? (p.linkedLedgerGroup || p.salesmanName || null) : null;
  } catch { return null; }
}

export function personNameOf(row, names, loginByGroup) {
  return names.get(Number(row.user_id)) || row.user_name || names.get(Number(loginByGroup.get(normName(row.salesman)))) || row.salesman || null;
}
export function withPersonNames(rows) {
  let names = new Map(), loginByGroup = new Map();
  try { names = new Map(Iam.listUsers().map((u) => [Number(u.id), u.name])); loginByGroup = Iam.salesmanProfileIndex(); } catch {  }
  return rows.map((r) => ({ ...r, user_name: personNameOf(r, names, loginByGroup) }));
}

function minutesOfDay(hhmm) { const [h, m] = String(hhmm || '0:0').split(':').map(Number); return h * 60 + (m || 0); }

function noLocationNote(note, reason) {
  const why = String(reason || '').trim().slice(0, 200);
  return why ? [note, `Checked in without location: ${why}`].filter(Boolean).join(' · ') : note;
}
function tellSeniorNoLocation({ userId, userName, firm, reason }) {
  try {
    const seniors = Iam.listSeniorMappings().filter((m) => Number(m.junior_user_id) === Number(userId)).map((m) => Number(m.senior_user_id));
    const message = `${userName || 'A salesman'} checked in without location. Reason: ${String(reason).slice(0, 200)}`;
    if (seniors.length) for (const id of seniors) Iam.notify({ userId: id, firm: firm || null, title: 'Check-in without location', message, module: 'Field Force', entityType: 'attendance', priority: 'Normal' });
    else Iam.notify({ roleTarget: 'Admin', firm: firm || null, title: 'Check-in without location', message, module: 'Field Force', entityType: 'attendance', priority: 'Normal' });
  } catch {  }
}

export function checkIn({ userId, userName, firm, lat, lng, note, clientAt, clientDate, noGpsReason }) {
  if (!userId) return { ok: false, error: 'userId required' };
  const badPlace = gpsProblem(lat, lng);
  if (badPlace) return { ok: false, status: 400, error: badPlace };
  const withoutLocation = (lat == null || lng == null) && String(noGpsReason || '').trim();
  if (withoutLocation) note = noLocationNote(note, noGpsReason);
  const told = (res) => { if (withoutLocation && res?.ok) tellSeniorNoLocation({ userId, userName, firm, reason: noGpsReason }); return res; };
  const ts = safeClientIso(clientAt);
  const date = safeClientDate(clientDate, ts);
  const existing = db().prepare('SELECT * FROM attendance WHERE user_id = ? AND date = ?').get(userId, date);
  if (existing && existing.check_in_time && existing.check_out_time) {
    const resumedAt = safeClientIso(clientAt, { min: existing.check_out_time });
    const line = `Checked in again at ${new Date(resumedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })}${note ? `: ${note}` : ''}`;
    db().prepare('UPDATE attendance SET check_out_time=NULL, check_out_lat=NULL, check_out_lng=NULL, early_checkout_minutes=0, resumed_at=?, note=?, updated_at=? WHERE id=?')
      .run(resumedAt, [existing.note, line].filter(Boolean).join(' · ').slice(0, 500), now(), existing.id);
    const row = db().prepare('SELECT * FROM attendance WHERE id = ?').get(existing.id);
    audit({ firm, action: 'Attendance check-in again', entity: 'attendance', entityId: existing.id, before: { checkOutTime: existing.check_out_time }, after: { resumedAt, lat: lat ?? null, lng: lng ?? null }, author: userName });
    return told({ ok: true, attendance: row, resumed: true });
  }
  if (existing && existing.check_in_time) return { ok: false, error: 'Already checked in today', attendance: existing };
  const recordedAt = now();
  const s = getSettings();
  const checkInDate = new Date(ts);
  const nowMin = indiaMinutesOfDay(checkInDate);
  const lateMinutes = Math.max(0, nowMin - minutesOfDay(s.work_start));
  if (existing) {
    db().prepare('UPDATE attendance SET check_in_time=?, check_in_lat=?, check_in_lng=?, late_minutes=?, day_status=?, note=?, updated_at=? WHERE id=?')
      .run(ts, lat ?? null, lng ?? null, lateMinutes, lateMinutes > 0 ? 'Late' : 'Present', note || null, ts, existing.id);
  } else {
    db().prepare(`INSERT INTO attendance (user_id, user_name, salesman, firm, date, check_in_time, check_in_lat, check_in_lng, late_minutes, day_status, note, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(userId, userName || null, salesmanGroupForUser(userId), firm || null, date, ts, lat ?? null, lng ?? null, lateMinutes, lateMinutes > 0 ? 'Late' : 'Present', note || null, recordedAt, recordedAt);
  }
  const row = db().prepare('SELECT * FROM attendance WHERE user_id = ? AND date = ?').get(userId, date);
  audit({ firm, action: 'Attendance check-in', entity: 'attendance', entityId: row.id, after: { lateMinutes, withoutLocation: !!withoutLocation }, author: userName });
  return told({ ok: true, attendance: row });
}

export function checkOut({ userId, lat, lng, clientAt, clientDate }) {
  if (!userId) return { ok: false, error: 'userId required' };
  const badPlace = gpsProblem(lat, lng);
  if (badPlace) return { ok: false, status: 400, error: badPlace };
  const requestedTs = safeClientIso(clientAt);
  const date = safeClientDate(clientDate, requestedTs);
  const cur = db().prepare('SELECT * FROM attendance WHERE user_id = ? AND date = ?').get(userId, date);
  if (!cur || !cur.check_in_time) return { ok: false, error: 'Not checked in today' };
  if (cur.check_out_time) return { ok: false, error: 'Already checked out', attendance: cur };
  const ts = safeClientIso(clientAt, { min: cur.resumed_at || cur.check_in_time });
  const s = getSettings();
  const totalMinutes = cur.resumed_at
    ? (Number(cur.total_minutes) || 0) + Math.round((new Date(ts) - new Date(cur.resumed_at)) / 60000)
    : Math.round((new Date(ts) - new Date(cur.check_in_time)) / 60000);
  const checkOutDate = new Date(ts);
  const nowMin = indiaMinutesOfDay(checkOutDate);
  const earlyMinutes = Math.max(0, minutesOfDay(s.work_end) - nowMin);
  db().prepare('UPDATE attendance SET check_out_time=?, check_out_lat=?, check_out_lng=?, total_minutes=?, early_checkout_minutes=?, updated_at=? WHERE id=?')
    .run(ts, lat ?? null, lng ?? null, totalMinutes, earlyMinutes, ts, cur.id);
  const row = db().prepare('SELECT * FROM attendance WHERE id = ?').get(cur.id);
  audit({ firm: cur.firm, action: 'Attendance check-out', entity: 'attendance', entityId: cur.id, after: { totalMinutes, earlyMinutes }, author: cur.user_name });
  return { ok: true, attendance: row };
}

export function myAttendanceToday(userId) {
  return db().prepare('SELECT * FROM attendance WHERE user_id = ? AND date = ?').get(userId, todayYmd()) || null;
}
function presentFromVisits(marked) {
  const has = new Set(marked.filter((a) => a.check_in_time).map((a) => `${a.user_id}|${a.date}`));
  const days = new Map();
  for (const v of db().prepare('SELECT * FROM retailer_visits WHERE user_id IS NOT NULL ORDER BY id').all()) {
    const k = `${v.user_id}|${v.visit_date}`;
    if (!v.visit_date || has.has(k)) continue;
    const l = days.get(k) || []; l.push(v); days.set(k, l);
  }
  const today = todayYmd();
  return [...days.values()].map((l) => {
    const v = l[0];
    const start = l.map((x) => x.time_in || x.created_at).filter(Boolean).sort()[0] || null;
    const ends = l.map((x) => x.time_out).filter((t) => t && indiaYmdOf(t) === v.visit_date).sort();
    const out = v.visit_date === today ? null : (ends[ends.length - 1] || null);
    const first = l.find((x) => (x.time_in || x.created_at) === start) || v;
    return {
      id: -v.id, user_id: v.user_id, user_name: v.user_name, salesman: v.salesman, firm: v.firm, date: v.visit_date,
      check_in_time: start, check_out_time: out, resumed_at: null,
      check_in_lat: first.lat ?? null, check_in_lng: first.lng ?? null, check_out_lat: null, check_out_lng: null,
      total_minutes: start && out ? Math.max(0, Math.round((new Date(out) - new Date(start)) / 60000)) : 0,
      day_status: 'Present', late_minutes: 0, early_checkout_minutes: 0, note: 'No check-in: present from his shop visits',
      from_visits: 1, created_at: v.created_at, updated_at: v.updated_at,
    };
  });
}
export function listAttendance({ month, date, salesman } = {}) {
  const marked = db().prepare('SELECT * FROM attendance').all();
  let rows = [...marked, ...presentFromVisits(marked)]
    .sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.check_in_time || '').localeCompare(String(a.check_in_time || '')));
  if (month) rows = rows.filter((r) => r.date.startsWith(month.replace(/-/g, '')));
  if (date) rows = rows.filter((r) => r.date === date.replace(/-/g, ''));
  if (salesman) rows = rows.filter((r) => r.salesman === salesman);
  return rows;
}

const SHORT_REASONS = ['Shop closed', 'Owner unavailable', 'No requirement', 'Wrong location', 'Urgent call', 'Other'];
const LONG_REASONS = ['Payment issue', 'Negotiation', 'Complaint discussion', 'Owner not convinced', 'Stock issue', 'Other'];
const LOCATION_REASONS = ['Retailer has relocated', 'GPS drift / weak signal', 'Visited from outside the shop premises', 'Other'];
export const VISIT_REASONS = { short: SHORT_REASONS, long: LONG_REASONS, location: LOCATION_REASONS };

export function suspiciousAccuracy(accuracyM) {
  return accuracyM != null && accuracyM <= 0;
}

export function haversineM(lat1, lng1, lat2, lng2) {
  const R = 6371000, toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1), dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

const STARTED_JUST_NOW_MS = 10 * 60_000;
const TOO_ROUGH_M = 1000;

export function startVisit({ firm, retailerLedgerName, userId, userName, lat, lng, accuracy, note, clientStartedAt, clientVisitDate }) {
  if (!firm || !retailerLedgerName) return { ok: false, error: 'firm and retailerLedgerName required' };
  const badPlace = gpsProblem(lat, lng);
  if (badPlace) return { ok: false, status: 400, error: badPlace };
  if (lat != null && lng != null) { lat = Number(lat); lng = Number(lng); } else { lat = null; lng = null; }
  accuracy = accuracy == null || accuracy === '' || !Number.isFinite(Number(accuracy)) ? null : Number(accuracy);
  const ts = safeClientIso(clientStartedAt);
  const running = userId ? db().prepare('SELECT * FROM retailer_visits WHERE user_id = ? AND firm = ? AND retailer_ledger_name = ? AND visit_date = ? AND time_out IS NULL ORDER BY id DESC LIMIT 1')
    .get(userId, firm, retailerLedgerName, safeClientDate(clientVisitDate, ts)) : null;
  if (running) {
    return { ok: true, id: running.id, alreadyRunning: true, distanceFromRetailerM: running.distance_from_retailer_m, accuracyM: running.accuracy_m,
      firstGpsCaptured: false, farFromShop: false, gpsMissing: running.lat == null || running.lng == null, gpsSourceUnverified: false, suspiciousAccuracy: false };
  }
  // One visit at a time. A visit that waited on the phone for signal is still taken, so no work is lost.
  const other = Date.now() - Date.parse(ts) < STARTED_JUST_NOW_MS ? openVisitFor(userId) : null;
  if (other) return { ok: false, status: 409, error: `End your visit at ${other.retailer_ledger_name} first.`, runningVisit: { id: other.id, firm: other.firm, retailerLedgerName: other.retailer_ledger_name } };
  const recordedAt = now();
  let distance = null;
  let firstGpsCaptured = false;
  const profile = getProfile(firm, retailerLedgerName);
  const hasKnownLocation = profile?.gps_latitude != null && profile?.gps_longitude != null;
  if (lat != null && lng != null && hasKnownLocation) {
    distance = haversineM(lat, lng, profile.gps_latitude, profile.gps_longitude);
  } else if (lat != null && lng != null && !hasKnownLocation && !(accuracy > TOO_ROUGH_M)) {
    const saved = upsertProfile(firm, retailerLedgerName, { gps_latitude: lat, gps_longitude: lng, gps_source: 'self_reported' });
    firstGpsCaptured = !!saved?.ok;
    distance = firstGpsCaptured ? 0 : null;
  }
  // The shop's saved place is not touched here: the office moves it when it checks the visit (reviewVisit).
  const farFromShop = distance != null && distance > getSettings().max_distance_m;
  const gpsSourceUnverified = firstGpsCaptured || profile?.gps_source === 'self_reported' || profile?.gps_source === 'visit_moved';
  const r = db().prepare(`INSERT INTO retailer_visits (firm, retailer_ledger_name, salesman, user_id, user_name, visit_date, time_in, lat, lng, accuracy_m, distance_from_retailer_m, note, review_status, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'OK',?,?)`)
    .run(firm, retailerLedgerName, salesmanGroupForUser(userId), userId || null, userName || null, safeClientDate(clientVisitDate, ts), ts, lat ?? null, lng ?? null, accuracy ?? null, distance, note || null, recordedAt, recordedAt);
  audit({ firm, action: 'Visit started', entity: 'visit', entityId: r.lastInsertRowid, after: { retailer: retailerLedgerName }, author: userName });
  return {
    ok: true, id: r.lastInsertRowid, distanceFromRetailerM: distance, accuracyM: accuracy ?? null,
    firstGpsCaptured, farFromShop, gpsMissing: lat == null || lng == null, gpsSourceUnverified,
    suspiciousAccuracy: suspiciousAccuracy(accuracy),
  };
}

const joinNotes = (before, after) => { const a = String(before || '').trim(), b = String(after || '').trim(); return a && b ? (a.includes(b) ? a : `${a} · ${b}`) : (a || b || null); };

export function endVisit(id, { orderCreated, orderRef, noOrderReason, longVisitReason, locationMismatchReason, note, author, clientEndedAt, endAccuracy, photoDataUrl } = {}) {
  const cur = db().prepare('SELECT * FROM retailer_visits WHERE id = ?').get(id);
  if (!cur) return { ok: false, error: 'visit not found' };
  if (cur.time_out) return { ok: false, error: 'visit already ended' };
  const ts = safeClientIso(clientEndedAt, { min: cur.time_in });
  const s = getSettings();
  const lateEnd = endedOnLaterDay(cur.time_in, ts);
  const duration = lateEnd ? null : Math.max(0, Math.round((new Date(ts) - new Date(cur.time_in)) / 60000));
  const saidYes = !!orderCreated;
  const order = orderOfVisit(db(), { ...cur, time_out: ts }, orderRef);
  const hasOrder = !!order;
  const isLocationMismatch = cur.distance_from_retailer_m != null && cur.distance_from_retailer_m > s.max_distance_m;

  let flag = null;
  if ((hasOrder || saidYes) && duration != null && duration < s.instant_order_minutes) flag = 'Instant Order';
  if (isLocationMismatch) flag = flag ? `${flag} + Location Mismatch` : 'Location Mismatch';
  if (lateEnd) flag = flag ? `${flag} + Ended on a later day` : 'Ended on a later day';

  let photoPath = cur.photo_path || null;
  if (photoDataUrl) {
    const saved = saveVisitPhoto(cur.firm, id, photoDataUrl);
    if (!saved.ok) return { ok: false, error: saved.error };
    photoPath = saved.relativePath;
  }

  db().prepare(`UPDATE retailer_visits SET time_out=?, duration_minutes=?, order_created=?, order_said=?, order_ref=?, no_order_reason=?, long_visit_reason=?, location_mismatch_reason=?, note=?,
    end_accuracy_m=?, photo_path=COALESCE(?, photo_path), review_flag=?, review_status=?, updated_at=? WHERE id=?`)
    .run(ts, duration, hasOrder ? 1 : 0, saidYes ? 1 : 0, order?.order_number || orderRef || null, hasOrder ? null : noOrderReason || null, longVisitReason || null, locationMismatchReason || null, joinNotes(cur.note, note),
      endAccuracy ?? null, photoPath, flag, flag ? 'Pending Review' : 'OK', ts, id);
  const next = db().prepare('SELECT * FROM retailer_visits WHERE id = ?').get(id);
  audit({ firm: cur.firm, action: `Visit ended${flag ? ` (flagged: ${flag})` : ''}`, entity: 'visit', entityId: id, after: { duration, hasOrder, flag }, author });
  try { addActivity(cur.firm, cur.retailer_ledger_name, { module: 'Visit', action: hasOrder ? 'Visit — order created' : saidYes ? 'Visit — said yes to an order, no order found' : `Visit — no order${noOrderReason ? ` (${noOrderReason})` : ''}`, status: flag || 'OK', note, author: author || cur.user_name }); } catch {  }
  if (flag) {
    try { Iam.notify({ roleTarget: 'Admin', firm: cur.firm, title: 'Visit flagged for review', message: `${cur.user_name || cur.salesman || '?'} @ ${cur.retailer_ledger_name}: ${flag}${locationMismatchReason ? ` — "${locationMismatchReason}"` : ''}`, module: 'Field Force', entityType: 'visit', entityId: id, priority: 'High', party: cur.retailer_ledger_name }); } catch {  }
  }
  return { ok: true, visit: next };
}

export const orderMadeForShop = (order) => putOrderOnVisit(db(), order);

export const REVIEW_STATUSES =['OK', 'Not OK', 'Pending Review'];
export function reviewVisit(id, { status, author, note, moveShopHere } = {}) {
  const cur = db().prepare('SELECT * FROM retailer_visits WHERE id = ?').get(id);
  if (!cur) return { ok: false, error: 'visit not found' };
  if (moveShopHere) {
    if (status !== 'OK') return { ok: false, status: 400, error: 'Mark the visit OK to move the shop here.' };
    if (cur.lat == null || cur.lng == null) return { ok: false, status: 400, error: 'This visit has no location to use.' };
    const before = getProfile(cur.firm, cur.retailer_ledger_name);
    const moved = upsertProfile(cur.firm, cur.retailer_ledger_name, { gps_latitude: cur.lat, gps_longitude: cur.lng, gps_source: 'admin_verified' });
    if (!moved.ok) return moved;
    audit({ firm: cur.firm, action: 'Shop location moved after a visit check', entity: 'visit', entityId: id,
      before: { lat: before?.gps_latitude ?? null, lng: before?.gps_longitude ?? null, source: before?.gps_source || null }, after: { lat: cur.lat, lng: cur.lng, retailer: cur.retailer_ledger_name }, author });
    note = [note, 'Shop location moved here'].filter(Boolean).join(' · ');
  }
  const next = status || 'Reviewed';
  const ts = now();
  const back = next === 'Pending Review';
  db().prepare('UPDATE retailer_visits SET review_status = ?, reviewed_by = ?, reviewed_at = ?, review_note = ?, updated_at = ? WHERE id = ?')
    .run(next, back ? null : (author || null), back ? null : ts, back ? null : (note ? String(note).slice(0, 500) : null), ts, id);
  audit({ firm: cur.firm, action: `Visit review → ${next}`, entity: 'visit', entityId: id, before: { status: cur.review_status }, after: { status: next, note: note || null }, author });
  return { ok: true, visit: db().prepare('SELECT * FROM retailer_visits WHERE id = ?').get(id) };
}
export function visitReviewStates(ids) {
  const list = [...new Set((ids || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 1000);
  if (!list.length) return new Map();
  const rows = db().prepare(`SELECT id, review_status, reviewed_by, reviewed_at FROM retailer_visits WHERE id IN (${list.map(() => '?').join(',')})`).all(...list);
  return new Map(rows.map((r) => [r.id, r]));
}

export function getVisit(id) { return db().prepare('SELECT * FROM retailer_visits WHERE id = ?').get(id) || null; }
export function runningVisitsFor(userId, firm) {
  if (!userId) return [];
  const rows = firm && firm !== '__combined__'
    ? db().prepare('SELECT * FROM retailer_visits WHERE user_id = ? AND firm = ? AND time_out IS NULL ORDER BY id DESC LIMIT 50').all(userId, firm)
    : db().prepare('SELECT * FROM retailer_visits WHERE user_id = ? AND time_out IS NULL ORDER BY id DESC LIMIT 50').all(userId);
  return rows.filter((v) => visitRunning({ endedAt: v.time_out, visitDate: v.visit_date, startedAt: v.time_in || v.created_at }));
}
export function openVisitFor(userId, firm) { return runningVisitsFor(userId, firm)[0] || null; }

export function setVisitPhotoPath(id, relativePath) {
  const cur = db().prepare('SELECT * FROM retailer_visits WHERE id = ?').get(id);
  if (!cur) return { ok: false, error: 'visit not found' };
  db().prepare('UPDATE retailer_visits SET photo_path=?, updated_at=? WHERE id=?').run(relativePath, now(), id);
  return { ok: true, visit: db().prepare('SELECT * FROM retailer_visits WHERE id = ?').get(id) };
}

export function listVisits({ firm, flagOnly, retailer, salesman, month, from, to } = {}) {
  let rows = firm && firm !== '__combined__'
    ? db().prepare('SELECT * FROM retailer_visits WHERE firm = ? ORDER BY created_at DESC').all(firm)
    : db().prepare('SELECT * FROM retailer_visits ORDER BY created_at DESC').all();
  if (flagOnly) rows = rows.filter((r) => r.review_flag);
  if (retailer) { const mine = isShop(firm, retailer); rows = rows.filter((r) => mine(r.retailer_ledger_name)); }
  if (salesman) rows = rows.filter((r) => r.salesman === salesman);
  if (month) rows = rows.filter((r) => r.visit_date.startsWith(month.replace(/-/g, '')));
  if (from) rows = rows.filter((r) => r.visit_date >= from);
  if (to) rows = rows.filter((r) => r.visit_date <= to);
  return rows;
}

export function getOverview({ firm, from, to, userIds = null } = {}) {
  const mineOnly = Array.isArray(userIds) ? new Set(userIds.map(Number)) : null;
  const visits = withPersonNames(listVisits({ firm, from, to }).filter((v) => !mineOnly || mineOnly.has(Number(v.user_id))));
  const allAtt = listAttendance({});
  const home = firm && firm !== '__combined__' ? homeCompanies([...listVisits({}), ...allAtt.filter((a) => !a.from_visits)]) : null;
  const attendance = allAtt.filter((a) => (!mineOnly || mineOnly.has(Number(a.user_id))) && (!home || home.get(Number(a.user_id)) === companyTag(firm)));
  const today = todayYmd();
  const todayAtt = attendance.filter((a) => a.date === today);
  const productive = visits.filter((v) => v.order_created);
  const bySalesman = new Map();
  for (const v of visits) {
    const k = v.user_id ?? v.user_name ?? '(Unknown)'; 
    let a = bySalesman.get(k);
    if (!a) { a = { salesman: v.user_name || '(Unknown)', visits: 0, productive: 0, flagged: 0, totalMinutes: 0 }; bySalesman.set(k, a); }
    a.visits++; if (v.order_created) a.productive++; if (v.review_flag) a.flagged++; a.totalMinutes += v.duration_minutes || 0;
  }
  return {
    cards: {
      presentToday: todayAtt.filter((a) => a.check_in_time).length,
      lateToday: todayAtt.filter((a) => a.day_status === 'Late').length,
      visitsToday: visits.filter((v) => v.visit_date === today).length,
      totalVisits: visits.length,
      productiveVisits: productive.length,
      productivePct: visits.length ? Math.round((productive.length / visits.length) * 100) : 0,
      pendingReview: visits.filter((v) => v.review_status === 'Pending Review').length,
      avgVisitMinutes: visits.length ? Math.round(visits.reduce((a, v) => a + (v.duration_minutes || 0), 0) / visits.length) : 0,
    },
    bySalesman: [...bySalesman.values()].map((a) => ({ ...a, productivePct: a.visits ? Math.round((a.productive / a.visits) * 100) : 0, avgMinutes: a.visits ? Math.round(a.totalMinutes / a.visits) : 0 })).sort((a, b) => b.visits - a.visits),
    noOrderReasons: Object.entries(visits.filter((v) => v.no_order_reason).reduce((m, v) => { m[v.no_order_reason] = (m[v.no_order_reason] || 0) + 1; return m; }, {})).map(([label, value]) => ({ label, value })),
  };
}
