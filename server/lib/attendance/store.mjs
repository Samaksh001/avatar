import { openMetaDb, ensureSchemaOnce } from '../metaDbRuntime.mjs';
import { STATUSES, STAFF_KINDS, normaliseRules, isDate, isMonth, monthDates, DEFAULT_RULES } from './engine.mjs';
import { getUser } from '../iamDirectory.mjs';
import { firmChoice } from '../companyProfileCore.mjs';

let cached;
function ensureSchema(d) {
  d.exec(`CREATE TABLE IF NOT EXISTS att_staff (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'office',
      company TEXT,
      user_id INTEGER,
      mobile TEXT,
      monthly_salary REAL NOT NULL DEFAULT 0,
      da_per_tour_day REAL NOT NULL DEFAULT 0,
      conveyance_per_day REAL NOT NULL DEFAULT 0,
      salary_ledger TEXT,
      tour_ledger TEXT,
      join_date TEXT,
      leave_date TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      sort INTEGER NOT NULL DEFAULT 0,
      note TEXT,
      updated_by TEXT,
      updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS att_marks (
      staff_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      status TEXT NOT NULL,
      in_time TEXT,
      out_time TEXT,
      note TEXT,
      updated_by TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (staff_id, date));
    CREATE INDEX IF NOT EXISTS idx_att_marks_date ON att_marks(date);
    CREATE TABLE IF NOT EXISTS att_holidays (date TEXT PRIMARY KEY, name TEXT, updated_by TEXT, updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS att_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_by TEXT, updated_at TEXT NOT NULL);`);
}
function db() { if (!cached) cached = openMetaDb(); ensureSchemaOnce(cached, ensureSchema); return cached; }
export function _useDb(d) { cached = d; ensureSchema(d); }

const now = () => new Date().toISOString();
const err = (message, status = 400) => Object.assign(new Error(message), { status });
const money = (v, what) => {
  if (v === null || v === undefined || v === '') return 0;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 1e8) throw err(`${what} must be rupees, 0 or more.`);
  return Math.round(n * 100) / 100;
};
const hhmm = (v) => {
  const s = String(v || '').trim();
  if (!s) return null;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) throw err('Times must be like 09:30.');
  return s;
};
const optDate = (v, what) => {
  const s = String(v || '').trim();
  if (!s) return null;
  if (!isDate(s)) throw err(`${what} must be a date (YYYY-MM-DD).`);
  return s;
};
const text = (v, max = 200) => { const s = String(v ?? '').trim().slice(0, max); return s || null; };

function staffOut(r) {
  return {
    id: r.id, name: r.name, kind: r.kind, company: r.company || '', userId: r.user_id || null, mobile: r.mobile || '',
    monthlySalary: r.monthly_salary || 0, daPerTourDay: r.da_per_tour_day || 0, conveyancePerDay: r.conveyance_per_day || 0,
    salaryLedger: r.salary_ledger || '', tourLedger: r.tour_ledger || '',
    joinDate: r.join_date || '', leaveDate: r.leave_date || '', active: !!r.active, sort: r.sort || 0, note: r.note || '',
    updatedBy: r.updated_by || '', updatedAt: r.updated_at,
  };
}

export function listStaff({ includeInactive = false } = {}) {
  const rows = db().prepare(`SELECT * FROM att_staff ${includeInactive ? '' : 'WHERE active = 1'} ORDER BY kind, sort, name COLLATE NOCASE`).all();
  return rows.map(staffOut);
}

export function getStaff(id) {
  const r = db().prepare('SELECT * FROM att_staff WHERE id = ?').get(Number(id));
  return r ? staffOut(r) : null;
}

export function saveStaff(body = {}, { by = 'admin' } = {}) {
  const name = text(body.name, 80);
  if (!name) throw err('Write the person\'s name.');
  const kind = String(body.kind || 'office');
  if (!STAFF_KINDS[kind]) throw err('Staff type must be office, sales or dispatch.');
  const row = {
    name, kind,
    company: staffCompany(body),
    user_id: body.userId ? Number(body.userId) || null : null,
    mobile: text(body.mobile, 20),
    monthly_salary: money(body.monthlySalary, 'Monthly salary'),
    da_per_tour_day: money(body.daPerTourDay, 'DA per tour day'),
    conveyance_per_day: money(body.conveyancePerDay, 'Conveyance per day'),
    salary_ledger: text(body.salaryLedger, 120),
    tour_ledger: text(body.tourLedger, 120),
    join_date: optDate(body.joinDate, 'Joining date'),
    leave_date: optDate(body.leaveDate, 'Leaving date'),
    active: body.active === false ? 0 : 1,
    sort: Number(body.sort) || 0,
    note: text(body.note, 300),
    updated_by: by, updated_at: now(),
  };
  if (row.join_date && row.leave_date && row.leave_date < row.join_date) throw err('The leaving date is before the joining date.');
  const d = db();
  if (body.id && !d.prepare('SELECT 1 FROM att_staff WHERE id = ?').get(Number(body.id))) throw err('That person is not on the staff list.', 404);
  if (row.active) {
    if (body.userId) {
      const login = row.user_id ? getUser(row.user_id) : null;
      if (!login || login.active === false || login.active === 0) throw err('That login is not on the user list, or it is switched off.');
      const linked = d.prepare('SELECT name FROM att_staff WHERE user_id = ? AND active = 1 AND id <> ?').get(row.user_id, Number(body.id) || 0);
      if (linked) throw err(`That login is already linked to ${linked.name}.`, 409);
    }
    const dupe = d.prepare('SELECT id FROM att_staff WHERE lower(name) = lower(?) AND coalesce(company, \'\') = coalesce(?, \'\') AND active = 1 AND id <> ?').get(name, row.company, Number(body.id) || 0);
    if (dupe) throw err(`${name} is already on the list${row.company ? ` for ${row.company}` : ''}. Add a surname or a place so you can tell them apart.`, 409);
  }
  if (body.id) {
    const id = Number(body.id);
    const cols = Object.keys(row);
    d.prepare(`UPDATE att_staff SET ${cols.map((c) => `${c} = @${c}`).join(', ')} WHERE id = @id`).run({ ...row, id });
    return getStaff(id);
  }
  const cols = Object.keys(row);
  const info = d.prepare(`INSERT INTO att_staff (${cols.join(', ')}) VALUES (${cols.map((c) => `@${c}`).join(', ')})`).run(row);
  return getStaff(info.lastInsertRowid);
}

/** One of the firms, or blank. A person already on the list keeps the company he has. */
function staffCompany(body) {
  const asked = text(body.company, 80);
  if (!asked) return asked;
  const old = body.id ? db().prepare('SELECT company FROM att_staff WHERE id = ?').get(Number(body.id)) : null;
  return old?.company === asked ? asked : firmChoice(asked) || null;
}

export function addStaffMany(list = [], { by = 'admin' } = {}) {
  const added = [];
  const skipped = [];
  const tx = db().transaction(() => {
    for (const p of Array.isArray(list) ? list.slice(0, 300) : []) {
      try { added.push(saveStaff({ ...p, id: undefined }, { by })); }
      catch (e) { if (e.status === 409) skipped.push(p.name); else throw e; }
    }
  });
  tx();
  return { added, skipped };
}

export function marksForMonth(month) {
  if (!isMonth(month)) throw err('Month must be YYYY-MM.');
  return db().prepare('SELECT staff_id, date, status, in_time, out_time, note, updated_by, updated_at FROM att_marks WHERE date BETWEEN ? AND ? ORDER BY date')
    .all(`${month}-01`, `${month}-31`)
    .map((r) => ({ staffId: r.staff_id, date: r.date, status: r.status, inTime: r.in_time || '', outTime: r.out_time || '', note: r.note || '', updatedBy: r.updated_by || '', updatedAt: r.updated_at }));
}

/** The day of a mark must be real and not in the future. Planned leave and offs may be marked ahead. */
const PLANNED = new Set(['L', 'WO', 'HO']);
const todayIndia = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
export function saveMarks(marks = [], { by = 'admin', today = todayIndia() } = {}) {
  if (!Array.isArray(marks) || !marks.length) throw err('Nothing to save.');
  if (marks.length > 5000) throw err('Too many marks at once.');
  const d = db();
  const known = new Set(d.prepare('SELECT id FROM att_staff').all().map((r) => r.id));
  const up = d.prepare(`INSERT INTO att_marks (staff_id, date, status, in_time, out_time, note, updated_by, updated_at)
    VALUES (@staff_id, @date, @status, @in_time, @out_time, @note, @updated_by, @updated_at)
    ON CONFLICT(staff_id, date) DO UPDATE SET status = excluded.status, in_time = excluded.in_time, out_time = excluded.out_time,
      note = excluded.note, updated_by = excluded.updated_by, updated_at = excluded.updated_at`);
  const del = d.prepare('DELETE FROM att_marks WHERE staff_id = ? AND date = ?');
  let saved = 0, cleared = 0;
  const t = now();
  d.transaction(() => {
    for (const m of marks) {
      const staffId = Number(m?.staffId);
      if (!known.has(staffId)) throw err('A mark is for someone not on the staff list.');
      if (!isDate(m.date)) throw err('A mark has no proper date.');
      const status = String(m.status || '').toUpperCase();
      if (!status) { cleared += del.run(staffId, m.date).changes; continue; }
      if (!STATUSES[status]) throw err(`"${m.status}" is not a mark. Use ${Object.keys(STATUSES).join(', ')}.`);
      if (m.date > today && !PLANNED.has(status)) throw err(`${m.date} has not come yet. Only leave, weekly off or holiday can be marked ahead.`);
      const inTime = hhmm(m.inTime), outTime = hhmm(m.outTime);
      if (inTime && outTime && outTime <= inTime) throw err(`Out time ${outTime} must be after in time ${inTime}.`);
      up.run({ staff_id: staffId, date: m.date, status, in_time: inTime, out_time: outTime, note: text(m.note, 200), updated_by: by, updated_at: t });
      saved++;
    }
  })();
  return { saved, cleared };
}

export function holidaysForMonth(month) {
  if (!isMonth(month)) throw err('Month must be YYYY-MM.');
  return db().prepare('SELECT date, name FROM att_holidays WHERE date BETWEEN ? AND ? ORDER BY date').all(`${month}-01`, `${month}-31`);
}

export function saveHoliday({ date, name, remove } = {}, { by = 'admin' } = {}) {
  if (!isDate(date)) throw err('Holiday date must be YYYY-MM-DD.');
  if (remove) { db().prepare('DELETE FROM att_holidays WHERE date = ?').run(date); return { ok: true }; }
  db().prepare('INSERT INTO att_holidays (date, name, updated_by, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(date) DO UPDATE SET name = excluded.name, updated_by = excluded.updated_by, updated_at = excluded.updated_at')
    .run(date, text(name, 80) || 'Holiday', by, now());
  return { ok: true };
}

export function rules() {
  const r = db().prepare('SELECT value, updated_by, updated_at FROM att_settings WHERE key = \'rules\'').get();
  let saved = {};
  try { saved = r ? JSON.parse(r.value) : {}; } catch { saved = {}; }
  return { rules: normaliseRules(saved), confirmed: !!saved.confirmed, updatedBy: r?.updated_by || '', updatedAt: r?.updated_at || '' };
}

export function saveRules(body = {}, { by = 'admin' } = {}) {
  const next = normaliseRules({ ...rules().rules, ...body });
  const value = { ...next, confirmed: body.confirmed === undefined ? rules().confirmed : !!body.confirmed };
  db().prepare('INSERT INTO att_settings (key, value, updated_by, updated_at) VALUES (\'rules\', ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at')
    .run(JSON.stringify(value), by, now());
  return rules();
}

export { DEFAULT_RULES, monthDates };
