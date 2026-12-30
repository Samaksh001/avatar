import { openMetaDb, ensureSchemaOnce, inOneSave } from './metaDbRuntime.mjs';

export const HOLD_REASONS = Object.freeze([
  { code: 'stock_pending', label: 'Stock not ready' },
  { code: 'payment_pending', label: 'Payment pending' },
  { code: 'credit_approval', label: 'Credit approval needed' },
  { code: 'party_requested', label: 'Party asked us to hold' },
  { code: 'transport', label: 'Transport / vehicle issue' },
  { code: 'order_incomplete', label: 'Order incomplete' },
  { code: 'management_hold', label: 'Management hold' },
  { code: 'other', label: 'Other' },
]);
export const ROLL_REASONS = Object.freeze([
  { code: 'no_stock', label: 'Stock not available' },
  { code: 'no_vehicle', label: 'No vehicle / transport full' },
  { code: 'cut_off', label: 'Missed the dispatch cut-off' },
  { code: 'party_requested', label: 'Party asked for a later date' },
  { code: 'payment_pending', label: 'Payment pending' },
  { code: 'other', label: 'Other' },
]);
const HOLD_CODES = new Set(HOLD_REASONS.map((r) => r.code));
const ROLL_CODES = new Set(ROLL_REASONS.map((r) => r.code));
export const isHoldReason = (code) => HOLD_CODES.has(String(code || ''));
export const isRollReason = (code) => ROLL_CODES.has(String(code || ''));

export const PLAN_STATUSES = Object.freeze(['PLANNED', 'HELD', 'DISPATCHED', 'CANCELLED']);

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS bill_dispatch_plan (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      external_key TEXT NOT NULL,
      voucher_number TEXT,
      party_ledger_name TEXT,
      salesman TEXT,
      tally_voucher_date TEXT,
      original_planned_date TEXT NOT NULL,
      planned_dispatch_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PLANNED',
      reason_code TEXT,
      reason_note TEXT,
      reason_by TEXT,
      reason_at TEXT,
      roll_count INTEGER NOT NULL DEFAULT 0,
      unexplained INTEGER NOT NULL DEFAULT 0,
      actual_dispatch_date TEXT,
      dispatched_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(firm, external_key)
    );
    CREATE INDEX IF NOT EXISTS idx_dispatchplan_firm_date ON bill_dispatch_plan(firm, planned_dispatch_date);
    CREATE INDEX IF NOT EXISTS idx_dispatchplan_status ON bill_dispatch_plan(firm, status);

    CREATE TABLE IF NOT EXISTS bill_dispatch_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      external_key TEXT NOT NULL,
      event TEXT NOT NULL,
      from_date TEXT,
      to_date TEXT,
      reason_code TEXT,
      note TEXT,
      author TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_dispatchevent_key ON bill_dispatch_events(firm, external_key);
  `);
}

let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }
export const connection = () => db();
export function _useDb(d) { _db = d; ensureSchema(_db); }
const now = () => new Date().toISOString();

export function today() {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}
export function addDays(yyyymmdd, days) {
  const s = String(yyyymmdd || '');
  if (!/^\d{8}$/.test(s)) return s;
  const d = new Date(Number(s.slice(0, 4)), Number(s.slice(4, 6)) - 1, Number(s.slice(6, 8)));
  d.setDate(d.getDate() + Number(days || 0));
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}
export function heldDateFor(plannedDate) {
  return addDays(plannedDate, 1);
}
export function rolledDateFor(today, { held = false } = {}) {
  return addDays(today, held ? 2 : 1);
}

function logEvent(e) {
  db().prepare('INSERT INTO bill_dispatch_events (firm, external_key, event, from_date, to_date, reason_code, note, author, created_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(e.firm, e.externalKey, e.event, e.fromDate || null, e.toDate || null, e.reasonCode || null, e.note || null, e.author || 'system', now());
}
export function listEvents(firm, externalKey) {
  return db().prepare('SELECT * FROM bill_dispatch_events WHERE firm = ? AND external_key = ? ORDER BY id').all(firm, externalKey);
}

export function getPlan(firm, externalKey) {
  return db().prepare('SELECT * FROM bill_dispatch_plan WHERE firm = ? AND external_key = ?').get(firm, externalKey) || null;
}
export function listPlans(firm, { status, onDate, upToDate } = {}) {
  const where = []; const args = [];
  if (firm && firm !== '__combined__') { where.push('firm = ?'); args.push(firm); }
  if (status) { where.push('status = ?'); args.push(status); }
  if (onDate) { where.push('planned_dispatch_date = ?'); args.push(onDate); }
  if (upToDate) { where.push('planned_dispatch_date <= ?'); args.push(upToDate); }
  const sql = `SELECT * FROM bill_dispatch_plan${where.length ? ' WHERE ' + where.join(' AND ') : ''} ORDER BY planned_dispatch_date, party_ledger_name`;
  return db().prepare(sql).all(...args);
}


export function seedPlan({ firm, externalKey, voucherNumber, party, salesman, voucherDate }) {
  const existing = getPlan(firm, externalKey);
  const ts = now();
  if (existing) {
    db().prepare("UPDATE bill_dispatch_plan SET voucher_number = ?, party_ledger_name = ?, salesman = COALESCE(NULLIF(?, ''), salesman), tally_voucher_date = ?, updated_at = ? WHERE id = ?")
      .run(voucherNumber || existing.voucher_number, party || existing.party_ledger_name, salesman || '', voucherDate || existing.tally_voucher_date, ts, existing.id);
    return { ...getPlan(firm, externalKey), seeded: false };
  }
  const planned = /^\d{8}$/.test(String(voucherDate || '')) ? String(voucherDate) : today();
  inOneSave(db(), () => {
    db().prepare(`INSERT INTO bill_dispatch_plan (firm, external_key, voucher_number, party_ledger_name, salesman, tally_voucher_date, original_planned_date, planned_dispatch_date, status, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,'PLANNED',?,?)`)
      .run(firm, externalKey, voucherNumber || '', party || '', salesman || '', voucherDate || '', planned, planned, ts, ts);
    logEvent({ firm, externalKey, event: 'PLANNED', toDate: planned, note: 'Seeded from the optional bill date in Tally.' });
  });
  return { ...getPlan(firm, externalKey), seeded: true };
}

export function holdPlan({ firm, externalKey, reasonCode, note, author }) {
  const plan = getPlan(firm, externalKey);
  if (!plan) return { ok: false, error: 'no dispatch plan for this bill' };
  if (plan.status === 'DISPATCHED') return { ok: false, error: 'this bill has already been dispatched' };
  if (!isHoldReason(reasonCode)) return { ok: false, error: 'a hold reason is required' };
  const from = plan.planned_dispatch_date;
  const to = heldDateFor(from);
  const ts = now();
  db().prepare(`UPDATE bill_dispatch_plan SET status = 'HELD', planned_dispatch_date = ?, reason_code = ?, reason_note = ?, reason_by = ?, reason_at = ?, unexplained = 0, updated_at = ? WHERE id = ?`)
    .run(to, reasonCode, String(note || '').slice(0, 500), author || null, ts, ts, plan.id);
  logEvent({ firm, externalKey, event: 'HELD', fromDate: from, toDate: to, reasonCode, note, author });
  return { ok: true, plan: getPlan(firm, externalKey) };
}

export function releasePlan({ firm, externalKey, note, author }) {
  const plan = getPlan(firm, externalKey);
  if (!plan) return { ok: false, error: 'no dispatch plan for this bill' };
  if (plan.status !== 'HELD') return { ok: false, error: 'this bill is not on hold' };
  const ts = now();
  db().prepare(`UPDATE bill_dispatch_plan SET status = 'PLANNED', reason_code = NULL, reason_note = NULL, updated_at = ? WHERE id = ?`).run(ts, plan.id);
  logEvent({ firm, externalKey, event: 'RELEASED', fromDate: plan.planned_dispatch_date, toDate: plan.planned_dispatch_date, note, author });
  return { ok: true, plan: getPlan(firm, externalKey) };
}

export function reschedulePlan({ firm, externalKey, toDate, reasonCode, note, author }) {
  const plan = getPlan(firm, externalKey);
  if (!plan) return { ok: false, error: 'no dispatch plan for this bill' };
  if (plan.status === 'DISPATCHED') return { ok: false, error: 'this bill has already been dispatched' };
  if (!/^\d{8}$/.test(String(toDate || ''))) return { ok: false, error: 'a dispatch date (YYYYMMDD) is required' };
  const from = plan.planned_dispatch_date;
  const ts = now();
  const code = isRollReason(reasonCode) || isHoldReason(reasonCode) ? reasonCode : null;
  db().prepare(`UPDATE bill_dispatch_plan SET planned_dispatch_date = ?, reason_code = COALESCE(?, reason_code), reason_note = COALESCE(?, reason_note), reason_by = ?, reason_at = ?, unexplained = 0, updated_at = ? WHERE id = ?`)
    .run(String(toDate), code, note ? String(note).slice(0, 500) : null, author || null, ts, ts, plan.id);
  logEvent({ firm, externalKey, event: 'RESCHEDULED', fromDate: from, toDate: String(toDate), reasonCode: code, note, author });
  return { ok: true, plan: getPlan(firm, externalKey) };
}

export function explainRoll({ firm, externalKey, reasonCode, note, author }) {
  const plan = getPlan(firm, externalKey);
  if (!plan) return { ok: false, error: 'no dispatch plan for this bill' };
  if (!isRollReason(reasonCode) && !isHoldReason(reasonCode)) return { ok: false, error: 'a reason is required' };
  const ts = now();
  db().prepare('UPDATE bill_dispatch_plan SET reason_code = ?, reason_note = ?, reason_by = ?, reason_at = ?, unexplained = 0, updated_at = ? WHERE id = ?')
    .run(reasonCode, String(note || '').slice(0, 500), author || null, ts, ts, plan.id);
  logEvent({ firm, externalKey, event: 'EXPLAINED', fromDate: plan.planned_dispatch_date, toDate: plan.planned_dispatch_date, reasonCode, note, author });
  return { ok: true, plan: getPlan(firm, externalKey) };
}

export function rollForward(firm, { asOf } = {}) {
  const moved = [];
  for (const some of rollForwardSteps(firm, { asOf })) moved.push(...some);
  return moved;
}
const ROLL_BATCH = 100;
export function* rollForwardSteps(firm, { asOf } = {}) {
  const day = asOf || today();
  const missed = (p) => (p.status === 'PLANNED' || p.status === 'HELD') && p.planned_dispatch_date < day;
  const stale = listPlans(firm).filter(missed);
  for (let i = 0; i < stale.length; i += ROLL_BATCH) {
    const batch = stale.slice(i, i + ROLL_BATCH);
    yield inOneSave(db(), () => {
      const ts = now();
      const moved = [];
      for (const { firm: f, external_key: key } of batch) {
        const p = getPlan(f, key);
        if (!p || !missed(p)) continue;
        const to = rolledDateFor(day, { held: p.status === 'HELD' });
        db().prepare('UPDATE bill_dispatch_plan SET planned_dispatch_date = ?, roll_count = roll_count + 1, unexplained = CASE WHEN reason_code IS NULL THEN 1 ELSE unexplained END, updated_at = ? WHERE id = ?')
          .run(to, ts, p.id);
        logEvent({ firm: p.firm, externalKey: p.external_key, event: 'ROLLED', fromDate: p.planned_dispatch_date, toDate: to, reasonCode: p.reason_code, note: 'Not dispatched on its planned day; carried forward automatically.' });
        moved.push({ ...getPlan(p.firm, p.external_key), rolledFrom: p.planned_dispatch_date });
      }
      return moved;
    });
  }
}

export function markDispatched({ firm, externalKey, actualDate }) {
  const plan = getPlan(firm, externalKey);
  if (!plan || plan.status === 'DISPATCHED') return plan;
  const ts = now();
  inOneSave(db(), () => {
    db().prepare(`UPDATE bill_dispatch_plan SET status = 'DISPATCHED', actual_dispatch_date = ?, dispatched_at = ?, unexplained = 0, updated_at = ? WHERE id = ?`)
      .run(actualDate || today(), ts, ts, plan.id);
    logEvent({ firm, externalKey, event: 'DISPATCHED', fromDate: plan.planned_dispatch_date, toDate: actualDate || today() });
  });
  return getPlan(firm, externalKey);
}

export function markCancelled({ firm, externalKey, note }) {
  const plan = getPlan(firm, externalKey);
  if (!plan || plan.status === 'DISPATCHED' || plan.status === 'CANCELLED') return plan;
  const ts = now();
  inOneSave(db(), () => {
    db().prepare(`UPDATE bill_dispatch_plan SET status = 'CANCELLED', updated_at = ? WHERE id = ?`).run(ts, plan.id);
    logEvent({ firm, externalKey, event: 'CANCELLED', fromDate: plan.planned_dispatch_date, note });
  });
  return getPlan(firm, externalKey);
}
