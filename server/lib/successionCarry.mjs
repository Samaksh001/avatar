import { openMetaDb } from './metaDbRuntime.mjs';

const today = (now) => { const d = new Date(now); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`; };

export const CARRY_KINDS = [
  { kind: 'price links', table: 'pb_links', where: 'tally_name NOT IN (SELECT tally_name FROM pb_links WHERE firm = @to)' },
  { kind: 'targets', table: 'sales_targets', where: 'period_end >= @today' },
  { kind: 'shop profiles', table: 'retailer_profiles' },
  { kind: 'shop notes', table: 'retailer_notes' },
  { kind: 'shop tags', table: 'retailer_tags' },
  { kind: 'open promises', table: 'collection_promises', where: "promise_status = 'Open'" },
];

function ensure(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS succession_carried (
    kind TEXT NOT NULL, from_firm TEXT NOT NULL, to_firm TEXT NOT NULL,
    rows INTEGER NOT NULL DEFAULT 0, carried_at TEXT NOT NULL,
    PRIMARY KEY (kind, from_firm, to_firm))`);
}
const isTable = (db, name) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);

function copyRows(db, table, from, to, where, params) {
  const cols = db.prepare(`PRAGMA table_info("${table}")`).all().map((c) => c.name).filter((c) => c !== 'id');
  if (!cols.includes('firm')) return 0;
  const list = cols.map((c) => `"${c}"`).join(', ');
  const picked = cols.map((c) => (c === 'firm' ? '@to' : `"${c}"`)).join(', ');
  const sql = `INSERT OR IGNORE INTO "${table}" (${list}) SELECT ${picked} FROM "${table}" WHERE firm = @from${where ? ` AND ${where}` : ''}`;
  return db.prepare(sql).run({ from, to, ...params }).changes;
}

export function carrySetupToSuccessors(pairs, { db = openMetaDb(), now = Date.now() } = {}) {
  ensure(db);
  const done = [];
  const was = db.prepare('SELECT 1 FROM succession_carried WHERE kind = ? AND from_firm = ? AND to_firm = ?');
  const mark = db.prepare('INSERT OR IGNORE INTO succession_carried (kind, from_firm, to_firm, rows, carried_at) VALUES (?,?,?,?,?)');
  for (const { from, to } of pairs || []) {
    if (!from || !to || from === to) continue;
    for (const k of CARRY_KINDS) {
      if (was.get(k.kind, from, to) || !isTable(db, k.table)) continue;
      const rows = db.transaction(() => {
        const n = copyRows(db, k.table, from, to, k.where, k.where?.includes('@today') ? { today: today(now) } : {});
        mark.run(k.kind, from, to, n, new Date(now).toISOString());
        return n;
      })();
      if (rows) done.push({ from, to, kind: k.kind, rows });
    }
  }
  return done;
}

export function accessCarriedOnce({ db = openMetaDb(), now = () => Date.now() } = {}) {
  ensure(db);
  const was = db.prepare('SELECT 1 FROM succession_carried WHERE kind = ? AND from_firm = ? AND to_firm = ?');
  const mark = db.prepare('INSERT OR IGNORE INTO succession_carried (kind, from_firm, to_firm, rows, carried_at) VALUES (?,?,?,1,?)');
  return {
    was: (userId, from, to) => !!was.get(`access:${userId}`, from, to),
    mark: (userId, from, to) => { mark.run(`access:${userId}`, from, to, new Date(now()).toISOString()); },
  };
}

export function carriedLog({ db = openMetaDb() } = {}) {
  ensure(db);
  return db.prepare("SELECT kind, from_firm, to_firm, rows, carried_at FROM succession_carried WHERE kind NOT LIKE 'access:%' ORDER BY carried_at DESC").all();
}
