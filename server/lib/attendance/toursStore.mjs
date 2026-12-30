import { openMetaDb, ensureSchemaOnce } from '../metaDbRuntime.mjs';
import { isDate, isMonth } from './engine.mjs';
import { normTown, townOfDay } from './toursEngine.mjs';

let cached;
function ensureSchema(d) {
  d.exec(`CREATE TABLE IF NOT EXISTS att_fares (
      staff_id INTEGER NOT NULL,
      town TEXT NOT NULL,
      ta REAL NOT NULL DEFAULT 0,
      da REAL NOT NULL DEFAULT 0,
      hotel REAL NOT NULL DEFAULT 0,
      note TEXT,
      updated_by TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (staff_id, town));
    CREATE TABLE IF NOT EXISTS att_tours (
      staff_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      town TEXT NOT NULL,
      ta REAL, da REAL, hotel REAL,
      source TEXT NOT NULL DEFAULT 'office',
      note TEXT,
      updated_by TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (staff_id, date));
    CREATE INDEX IF NOT EXISTS idx_att_tours_date ON att_tours(date);`);
}
function db() { if (!cached) cached = openMetaDb(); ensureSchemaOnce(cached, ensureSchema); return cached; }
export function _useDb(d) { cached = d; ensureSchema(d); }

const now = () => new Date().toISOString();
const err = (message, status = 400) => Object.assign(new Error(message), { status });
const amount = (v, what, { blank = 0 } = {}) => {
  if (v === null || v === undefined || v === '') return blank;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 1e6) throw err(`${what} must be rupees, 0 or more.`);
  return Math.round(n * 100) / 100;
};
const staffRow = (id) => {
  const s = db().prepare('SELECT id, name, kind, user_id FROM att_staff WHERE id = ?').get(Number(id));
  if (!s) throw err('That person is not on the Attendance staff list.', 404);
  return s;
};

export function listFares(staffId) {
  return db().prepare('SELECT town, ta, da, hotel, note, updated_by, updated_at FROM att_fares WHERE staff_id = ? ORDER BY town').all(Number(staffId))
    .map((r) => ({ town: r.town, ta: r.ta, da: r.da, hotel: r.hotel, note: r.note || '', updatedBy: r.updated_by || '', updatedAt: r.updated_at }));
}
export function faresByStaff() {
  const out = new Map();
  for (const r of db().prepare('SELECT staff_id, town, ta, da, hotel FROM att_fares').all()) {
    const l = out.get(r.staff_id) || []; l.push({ town: r.town, ta: r.ta, da: r.da, hotel: r.hotel }); out.set(r.staff_id, l);
  }
  return out;
}

/** Blank stays blank. Text with no letter or digit is refused, so it never clears a saved day by itself. */
function townOf(v) {
  const town = normTown(v);
  if (!town && String(v ?? '').trim()) throw err(`"${String(v).trim().slice(0, 40)}" is not a town name. Use letters.`);
  return town;
}

export function saveFares(staffId, fares = [], { by = 'admin' } = {}) {
  staffRow(staffId);
  if (!Array.isArray(fares)) throw err('Send the fare list as a list.');
  const seen = new Set();
  const rows = [];
  for (const f of fares) {
    const town = townOf(f?.town);
    if (!town) continue;
    if (seen.has(town)) throw err(`${town} is on the list twice.`);
    seen.add(town);
    rows.push({ town, ta: amount(f.ta, `T.A. for ${town}`), da: amount(f.da, `D.A. for ${town}`), hotel: amount(f.hotel, `Hotel for ${town}`), note: String(f.note || '').trim().slice(0, 200) || null });
  }
  const ts = now();
  db().transaction(() => {
    db().prepare('DELETE FROM att_fares WHERE staff_id = ?').run(Number(staffId));
    const ins = db().prepare('INSERT INTO att_fares (staff_id, town, ta, da, hotel, note, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?)');
    for (const r of rows) ins.run(Number(staffId), r.town, r.ta, r.da, r.hotel, r.note, by, ts);
  })();
  return { saved: rows.length, fares: listFares(staffId) };
}

export function toursForMonth(month) {
  if (!isMonth(month)) throw err('Month must be YYYY-MM.');
  return db().prepare('SELECT staff_id, date, town, ta, da, hotel, source, note, updated_by, updated_at FROM att_tours WHERE date >= ? AND date <= ? ORDER BY date')
    .all(`${month}-01`, `${month}-31`)
    .map((r) => ({ staffId: r.staff_id, date: r.date, town: r.town, ta: r.ta, da: r.da, hotel: r.hotel, source: r.source, note: r.note || '', updatedBy: r.updated_by || '', updatedAt: r.updated_at }));
}

export function saveTours(list = [], { by = 'admin', source = 'office' } = {}) {
  if (!Array.isArray(list) || !list.length) throw err('Nothing to save.');
  if (list.length > 2000) throw err('Too many days at once.');
  const ts = now();
  let saved = 0, removed = 0;
  db().transaction(() => {
    for (const t of list) {
      staffRow(t.staffId);
      if (!isDate(String(t.date || ''))) throw err('Each day needs a date (YYYY-MM-DD).');
      const town = townOf(t.town);
      if (!town) { removed += db().prepare('DELETE FROM att_tours WHERE staff_id = ? AND date = ?').run(Number(t.staffId), t.date).changes; continue; }
      db().prepare(`INSERT INTO att_tours (staff_id, date, town, ta, da, hotel, source, note, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(staff_id, date) DO UPDATE SET town = excluded.town, ta = excluded.ta, da = excluded.da, hotel = excluded.hotel, source = excluded.source, note = excluded.note, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
        .run(Number(t.staffId), t.date, town, amount(t.ta, 'T.A.', { blank: null }), amount(t.da, 'D.A.', { blank: null }), amount(t.hotel, 'Hotel', { blank: null }), String(t.source || source).slice(0, 20), String(t.note || '').trim().slice(0, 200) || null, by, ts);
      saved++;
    }
  })();
  return { saved, removed };
}

const WEEKDAYS = /\b(MONDAY|TUESDAY|WEDNESDAY|THURSDAY|FRIDAY|SATURDAY|SUNDAY|MON|TUE|WED|THU|FRI|SAT|SUN)\b/g;
export function townFromRouteGroup(group, salesmanName = '') {
  const g = normTown(group);
  if (!WEEKDAYS.test(g)) return '';
  WEEKDAYS.lastIndex = 0;
  const firstName = normTown(salesmanName).split(' ')[0];
  return g.replace(WEEKDAYS, ' ').replace(firstName ? new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${firstName}(?![\\p{L}\\p{M}\\p{N}])`, 'gu') : /$^/, ' ').replace(/\s+/g, ' ').trim();
}

function shopsByDay(staff, month) {
  if (!staff?.user_id) return new Map();
  const ymd0 = `${month.replace('-', '')}01`, ymd1 = `${month.replace('-', '')}31`;
  const byDay = new Map();
  const add = (day, firm, party) => { if (!party) return; const l = byDay.get(day) || []; l.push({ firm, party }); byDay.set(day, l); };
  try {
    for (const v of db().prepare('SELECT firm, retailer_ledger_name, visit_date FROM retailer_visits WHERE user_id = ? AND visit_date >= ? AND visit_date <= ?').all(staff.user_id, ymd0, ymd1)) {
      const d = String(v.visit_date); add(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, v.firm, v.retailer_ledger_name);
    }
  } catch {  }
  try {
    for (const o of db().prepare("SELECT firm, retailer_ledger_name, created_at FROM orders WHERE salesman_user_id = ? AND created_at >= ? AND created_at <= ? AND status != 'Cancelled'").all(staff.user_id, `${month}-01T00:00:00`, `${month}-31T23:59:59`)) {
      add(new Date(Date.parse(o.created_at) + 5.5 * 3600e3).toISOString().slice(0, 10), o.firm, o.retailer_ledger_name);
    }
  } catch {  }
  for (const day of byDay.keys()) if (!day.startsWith(month)) byDay.delete(day);
  return byDay;
}
export function shopCitiesForMonth(staff, month, deps) {
  const out = new Map();
  for (const [day, list] of shopsByDay(staff, month)) {
    const n = new Map();
    for (const k of new Set(list.map((x) => JSON.stringify([x.firm, x.party])))) {
      const [firm, party] = JSON.parse(k);
      let town = ''; try { town = deps.shopInfo(firm, party)?.town || ''; } catch { town = ''; }
      if (town) n.set(town, (n.get(town) || 0) + 1);
    }
    out.set(day, [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t]) => t));
  }
  return out;
}
export function visitTownsForMonth(staff, month, fares, deps) {
  const out = new Map();
  for (const [day, list] of shopsByDay(staff, month)) {
    const seen = new Set();
    const shops = [];
    for (const { firm, party } of list) {
      const k = `${firm}|${party}`; if (seen.has(k)) continue; seen.add(k);
      let info = null; try { info = deps.shopInfo(firm, party); } catch { info = null; }
      const fromGroup = townFromRouteGroup(info?.group, staff.name);
      shops.push({ town: info?.town || '', candidates: [fromGroup].filter(Boolean) });
    }
    const t = townOfDay(shops, fares);
    if (t) out.set(day, t);
  }
  return out;
}
