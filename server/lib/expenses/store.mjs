import { openMetaDb, ensureSchemaOnce } from '../metaDbRuntime.mjs';
import { HEADS, headOf } from './heads.mjs';
import { firmChoice } from '../companyProfileCore.mjs';

/** 'combined' (the sheet is for all firms) or one firm's key. */
const sheetFirm = (v) => firmChoice(v) || 'combined';
export const DEFAULT_SETTINGS = { target: 3.5, floor: 3, ceiling: 4, incrementPct: 10 };

let cached;
function ensureSchema(d) {
  d.exec(`CREATE TABLE IF NOT EXISTS exp_statements (
      id INTEGER PRIMARY KEY AUTOINCREMENT, as_on TEXT NOT NULL UNIQUE, period_from TEXT NOT NULL,
      sales REAL NOT NULL, source_file TEXT, updated_by TEXT, updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS exp_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT, statement_id INTEGER NOT NULL, head TEXT NOT NULL, label TEXT,
      firm TEXT NOT NULL DEFAULT 'combined', amount REAL, unknown INTEGER NOT NULL DEFAULT 0, note TEXT,
      updated_by TEXT, updated_at TEXT NOT NULL, UNIQUE(statement_id, head, firm));
    CREATE TABLE IF NOT EXISTS exp_salesman_costs (
      id INTEGER PRIMARY KEY AUTOINCREMENT, statement_id INTEGER NOT NULL, salesman TEXT NOT NULL,
      salary REAL, tour REAL, travel REAL, other REAL, note TEXT, updated_by TEXT, updated_at TEXT NOT NULL,
      UNIQUE(statement_id, salesman));
    CREATE TABLE IF NOT EXISTS exp_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);`);
}
function db() { if (!cached) cached = openMetaDb(); ensureSchemaOnce(cached, ensureSchema); return cached; }
export function _useDb(d) { cached = d; ensureSchema(d); }

const now = () => new Date().toISOString();
const err = (message, status = 400) => Object.assign(new Error(message), { status });
const money = (v) => { if (v === null || v === undefined || v === '') return null; const n = Number(v); if (!Number.isFinite(n) || n < 0 || n > 1e11) throw err('Amounts must be rupees, 0 or more.'); return Math.round(n * 100) / 100; };
export const realYmd = (v) => { const s = String(v || ''); if (!/^\d{8}$/.test(s)) return false; const d = new Date(Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8))); return d.toISOString().slice(0, 10).replace(/-/g, '') === s; };
const ymd = (v) => { const s = String(v || '').replace(/-/g, ''); if (!realYmd(s)) throw err(v ? `"${String(v).slice(0, 20)}" is not a real date.` : 'Enter both dates.'); return s; };
const show = (s) => `${s.slice(6, 8)}-${s.slice(4, 6)}-${s.slice(0, 4)}`;

export function settings() {
  const out = { ...DEFAULT_SETTINGS };
  for (const r of db().prepare('SELECT key, value FROM exp_settings').all()) if (r.key in out) out[r.key] = Number(r.value);
  return out;
}
export function saveSettings(input = {}) {
  const next = { ...settings() };
  for (const k of Object.keys(DEFAULT_SETTINGS)) if (input[k] !== undefined) next[k] = Number(input[k]);
  if (![next.floor, next.target, next.ceiling].every((n) => Number.isFinite(n) && n > 0 && n < 20) || !(next.floor <= next.target && next.target <= next.ceiling)) throw err('The band must read low ≤ target ≤ highest, each between 0 and 20%.');
  if (!(next.incrementPct >= 0 && next.incrementPct <= 100)) throw err('The increment must be 0 to 100%.');
  const up = db().prepare('INSERT INTO exp_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  db().transaction(() => { for (const [k, v] of Object.entries(next)) up.run(k, String(v)); })();
  return next;
}

export const DEFAULT_STRUCTURE = {
  teams: [],
  seniors: [],
};
const cleanNames = (list) => [...new Map((Array.isArray(list) ? list : []).map((n) => String(n || '').trim().slice(0, 80)).filter(Boolean).map((n) => [n.toLowerCase(), n])).values()].slice(0, 40);
export function cleanStructure(input = {}) {
  const teams = (Array.isArray(input.teams) ? input.teams : []).slice(0, 30).map((t) => ({ name: String(t?.name || '').trim().slice(0, 80), members: cleanNames(t?.members) })).filter((t) => t.name);
  const seniors = (Array.isArray(input.seniors) ? input.seniors : []).slice(0, 30).map((t) => {
    const target = t?.avatarTarget === '' || t?.avatarTarget == null ? null : Number(t.avatarTarget);
    if (target != null && !(Number.isFinite(target) && target >= 0 && target < 1e10)) throw err('The monthly target must be rupees a month, 0 or more.');
    return { name: String(t?.name || '').trim().slice(0, 80), members: cleanNames(t?.members), avatarTarget: target };
  }).filter((t) => t.name);
  const seen = new Set();
  for (const t of teams) { const k = t.name.toLowerCase(); if (seen.has(k)) throw err(`"${t.name}" is listed as a team twice.`); seen.add(k); }
  return { teams, seniors };
}
export function structure() {
  const r = db().prepare("SELECT value FROM exp_settings WHERE key = 'structure'").get();
  if (!r) return cleanStructure(DEFAULT_STRUCTURE);
  try { return cleanStructure(JSON.parse(r.value)); } catch { return cleanStructure(DEFAULT_STRUCTURE); }
}
export function saveStructure(input = {}) {
  const next = cleanStructure(input);
  db().prepare("INSERT INTO exp_settings (key, value) VALUES ('structure', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(next));
  return next;
}

export function ledgerMap() {
  const r = db().prepare("SELECT value FROM exp_settings WHERE key = 'ledgerMap'").get();
  try { const m = r ? JSON.parse(r.value) : {}; return m && typeof m === 'object' && !Array.isArray(m) ? m : {}; } catch { return {}; }
}
export function saveLedgerHead({ key, head, salesman, reset } = {}) {
  const k = String(key || '').trim();
  const bar = k.indexOf('|');
  if (bar < 1 || !k.slice(bar + 1).trim() || !firmChoice(k.slice(0, bar))) throw Object.assign(new Error('Which ledger? (firm|ledger name)'), { status: 400 });
  const m = ledgerMap();
  if (reset) delete m[k];
  else {
    if (!HEADS.some((h) => h.key === head)) throw Object.assign(new Error(`No such head: ${head}`), { status: 400 });
    m[k] = { head, ...(salesman !== undefined ? { salesman: String(salesman || '').trim() || null } : {}) };
  }
  db().prepare("INSERT INTO exp_settings (key, value) VALUES ('ledgerMap', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(m));
  return m;
}

export function listStatements() {
  const d = db();
  return d.prepare('SELECT * FROM exp_statements ORDER BY as_on DESC').all().map((s) => ({
    ...s,
    lines: d.prepare('SELECT head, label, firm, amount, unknown, note, updated_by, updated_at FROM exp_lines WHERE statement_id = ? ORDER BY id').all(s.id),
    salesmen: d.prepare('SELECT salesman, salary, tour, travel, other, note, updated_by, updated_at FROM exp_salesman_costs WHERE statement_id = ? ORDER BY salesman').all(s.id),
  }));
}
export const getStatement = (id) => listStatements().find((s) => s.id === Number(id)) || null;

export function importStatements(statements, { file = '', by = '', firm = 'combined' } = {}) {
  firm = sheetFirm(firm);
  const d = db(); const t = now(); const done = [];
  d.transaction(() => {
    for (const s of statements) {
      const old = d.prepare('SELECT id FROM exp_statements WHERE as_on = ?').get(s.asOn);
      let id = old?.id;
      if (id) d.prepare('UPDATE exp_statements SET period_from = ?, sales = ?, source_file = ?, updated_by = ?, updated_at = ? WHERE id = ?').run(s.from, s.sales, file, by, t, id);
      else id = Number(d.prepare('INSERT INTO exp_statements (as_on, period_from, sales, source_file, updated_by, updated_at) VALUES (?,?,?,?,?,?)').run(s.asOn, s.from, s.sales, file, by, t).lastInsertRowid);
      d.prepare("DELETE FROM exp_lines WHERE statement_id = ? AND (firm = 'combined' OR firm = ?)").run(id, firm);
      const ins = d.prepare('INSERT INTO exp_lines (statement_id, head, label, firm, amount, unknown, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(statement_id, head, firm) DO UPDATE SET amount = COALESCE(exp_lines.amount, 0) + COALESCE(excluded.amount, 0), unknown = MAX(exp_lines.unknown, excluded.unknown)');
      for (const l of s.lines) ins.run(id, l.head, l.sheetLabel || headOf(l.head).label, firm, l.amount, l.unknown ? 1 : 0, by, t);
      done.push({ id, asOn: s.asOn, firm, heads: s.lines.length, unknown: s.lines.filter((l) => l.unknown).map((l) => headOf(l.head, l.sheetLabel).label) });
    }
  })();
  return done;
}

export function saveStatement({ id, asOn, from, sales }, { by = '' } = {}) {
  const d = db(); const t = now(); const s = money(sales);
  if (!(s > 0)) throw err('Enter the sales figure the ratio is worked on.');
  const on = ymd(asOn), start = ymd(from);
  if (start > on) throw err('The first date must be before the last date.');
  if (id && !d.prepare('SELECT id FROM exp_statements WHERE id = ?').get(Number(id))) throw err('That statement is not saved.', 404);
  const same = d.prepare('SELECT id FROM exp_statements WHERE as_on = ?').get(on);
  if (same && same.id !== Number(id)) throw err(`There is already a statement as on ${show(on)}. Change that one, or delete it first.`);
  if (id) { d.prepare('UPDATE exp_statements SET as_on = ?, period_from = ?, sales = ?, updated_by = ?, updated_at = ? WHERE id = ?').run(on, start, s, by, t, Number(id)); return getStatement(id); }
  const nid = Number(d.prepare('INSERT INTO exp_statements (as_on, period_from, sales, updated_by, updated_at) VALUES (?,?,?,?,?)').run(on, start, s, by, t).lastInsertRowid);
  return getStatement(nid);
}

export function saveLine({ statementId, head, firm = 'combined', amount, unknown = false, note = '', remove = false }, { by = '' } = {}) {
  const d = db(); const st = d.prepare('SELECT id FROM exp_statements WHERE id = ?').get(Number(statementId));
  if (!st) throw err('That statement is not saved.', 404);
  firm = sheetFirm(firm);
  const key = String(head || '').trim(); if (!key) throw err('Choose a head.');
  const label = headOf(key, d.prepare('SELECT label FROM exp_lines WHERE statement_id = ? AND head = ?').get(st.id, key)?.label).label;
  if (remove) { d.prepare('DELETE FROM exp_lines WHERE statement_id = ? AND head = ? AND firm = ?').run(st.id, key, firm); return getStatement(st.id); }
  const a = unknown ? null : money(amount);
  d.prepare('INSERT INTO exp_lines (statement_id, head, label, firm, amount, unknown, note, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(statement_id, head, firm) DO UPDATE SET amount = excluded.amount, unknown = excluded.unknown, note = excluded.note, updated_by = excluded.updated_by, updated_at = excluded.updated_at')
    .run(st.id, key, label, firm, a, a == null ? 1 : 0, String(note || '').slice(0, 300), by, now());
  return getStatement(st.id);
}

export function saveSalesmanCosts({ statementId, rows }, { by = '' } = {}) {
  const d = db(); const st = d.prepare('SELECT id FROM exp_statements WHERE id = ?').get(Number(statementId));
  if (!st) throw err('That statement is not saved.', 404);
  const up = d.prepare('INSERT INTO exp_salesman_costs (statement_id, salesman, salary, tour, travel, other, note, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(statement_id, salesman) DO UPDATE SET salary = excluded.salary, tour = excluded.tour, travel = excluded.travel, other = excluded.other, note = excluded.note, updated_by = excluded.updated_by, updated_at = excluded.updated_at');
  const del = d.prepare('DELETE FROM exp_salesman_costs WHERE statement_id = ? AND salesman = ?');
  const t = now();
  d.transaction(() => {
    for (const r of Array.isArray(rows) ? rows.slice(0, 500) : []) {
      const name = String(r.salesman || '').trim(); if (!name) continue;
      const vals = [money(r.salary), money(r.tour), money(r.travel), money(r.other)];
      if (vals.every((v) => v == null)) del.run(st.id, name);
      else up.run(st.id, name, ...vals, String(r.note || '').slice(0, 300), by, t);
    }
  })();
  return getStatement(st.id);
}

/** Deletes one sheet and gives it back in the answer, so the page can undo it. */
export function deleteStatement(id) {
  const d = db();
  const deleted = getStatement(id);
  if (!deleted) throw err('That sheet is already deleted.', 404);
  d.transaction(() => { for (const t of ['exp_lines', 'exp_salesman_costs']) d.prepare(`DELETE FROM ${t} WHERE statement_id = ?`).run(Number(id)); d.prepare('DELETE FROM exp_statements WHERE id = ?').run(Number(id)); })();
  return { ok: true, deleted };
}
export function restoreStatement(x, { by = '' } = {}) {
  if (!x || typeof x !== 'object') throw err('There is no sheet to put back.');
  const d = db(); let id;
  d.transaction(() => {
    id = saveStatement({ asOn: x.as_on, from: x.period_from, sales: x.sales }, { by }).id;
    d.prepare('UPDATE exp_statements SET source_file = ? WHERE id = ?').run(String(x.source_file || '').slice(0, 200), id);
    for (const l of (Array.isArray(x.lines) ? x.lines : []).slice(0, 2000)) {
      saveLine({ statementId: id, head: l?.head, firm: l?.firm, amount: l?.amount, unknown: !!l?.unknown, note: l?.note }, { by });
      if (l?.label) d.prepare('UPDATE exp_lines SET label = ? WHERE statement_id = ? AND head = ?').run(String(l.label).slice(0, 120), id, String(l.head).trim());
    }
    saveSalesmanCosts({ statementId: id, rows: x.salesmen }, { by });
  })();
  return getStatement(id);
}

export const headCatalogue = () => HEADS.map(({ key, label, group, salesman, perFirm, service }) => ({ key, label, group, salesman: salesman || null, perFirm: !!perFirm, service: !!service }));

export function serviceTarget() {
  const r = db().prepare("SELECT value FROM exp_settings WHERE key = 'service_target'").get();
  const n = r ? Number(r.value) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}
export function saveServiceTarget(v) {
  if (v == null || v === '') { db().prepare("DELETE FROM exp_settings WHERE key = 'service_target'").run(); return null; }
  const n = Number(v);
  if (!(n > 0 && n < 50)) throw err('The target must be more than 0 and under 50%.');
  db().prepare("INSERT INTO exp_settings (key, value) VALUES ('service_target', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(String(n));
  return n;
}
