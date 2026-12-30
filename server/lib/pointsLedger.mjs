import {openMetaDb, ensureSchemaOnce} from './metaDbRuntime.mjs';
import * as Iam from './iamDirectory.mjs';
import * as ProductTasks from './productTaskEngine.mjs';

export const EVENT_TYPES = ['task_completed', 'gift_redeemed', 'redemption_reversed', 'manual_adjustment'];

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS points_ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      firm TEXT,
      event_type TEXT NOT NULL,
      source_type TEXT NOT NULL,
      source_id TEXT NOT NULL,
      points_impact INTEGER NOT NULL,
      reason TEXT,
      author TEXT,
      created_at TEXT NOT NULL,
      UNIQUE(event_type, source_type, source_id)
    );
    CREATE INDEX IF NOT EXISTS idx_points_ledger_user ON points_ledger(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_points_ledger_firm ON points_ledger(firm, created_at);
  `);
}
let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }
export function _useDb(d) { _db = d; ensureSchema(_db); }
function now() { return new Date().toISOString(); }

export function recordPoints({ userId, firm, eventType, sourceType, sourceId, pointsImpact, reason, author }) {
  if (!EVENT_TYPES.includes(eventType)) return { ok: false, error: `unknown event_type "${eventType}"` };
  if (!userId || !sourceType || sourceId == null) return { ok: false, error: 'userId, sourceType and sourceId are required' };
  const impact = Math.round(Number(pointsImpact) || 0);
  if (impact === 0) return { ok: false, error: 'pointsImpact must be non-zero' };
  const existing = db().prepare('SELECT * FROM points_ledger WHERE event_type=? AND source_type=? AND source_id=?').get(eventType, sourceType, String(sourceId));
  if (existing) return { ok: true, entry: existing, duplicate: true };
  const info = db().prepare(`INSERT INTO points_ledger (user_id, firm, event_type, source_type, source_id, points_impact, reason, author, created_at)
    VALUES (?,?,?,?,?,?,?,?,?)`)
    .run(userId, firm || null, eventType, sourceType, String(sourceId), impact, reason || null, author || null, now());
  return { ok: true, entry: db().prepare('SELECT * FROM points_ledger WHERE id = ?').get(info.lastInsertRowid) };
}

export function getBalance(userId) {
  const row = db().prepare('SELECT COALESCE(SUM(points_impact),0) AS balance FROM points_ledger WHERE user_id = ?').get(userId);
  return Math.round(row.balance || 0);
}

export function listLedger({ userId, firm, limit = 200 } = {}) {
  const clauses = ['1=1']; const params = {};
  if (userId) { clauses.push('user_id = @userId'); params.userId = userId; }
  if (firm && firm !== '__combined__') { clauses.push('firm = @firm'); params.firm = firm; }
  return db().prepare(`SELECT * FROM points_ledger WHERE ${clauses.join(' AND ')} ORDER BY id DESC LIMIT @limit`)
    .all({ ...params, limit: Math.min(2000, Number(limit) || 200) });
}

export function getLeaderboard({ firm, periodStart, periodEnd, limit = 100 } = {}) {
  const clauses = ['1=1']; const params = {};
  if (firm && firm !== '__combined__') { clauses.push('firm = @firm'); params.firm = firm; }
  if (periodStart) { clauses.push('substr(created_at,1,10) >= @periodStart'); params.periodStart = `${periodStart.slice(0, 4)}-${periodStart.slice(4, 6)}-${periodStart.slice(6, 8)}`; }
  if (periodEnd) { clauses.push('substr(created_at,1,10) <= @periodEnd'); params.periodEnd = `${periodEnd.slice(0, 4)}-${periodEnd.slice(4, 6)}-${periodEnd.slice(6, 8)}`; }
  // Earned leaves out points that were undone later, and gift points that only came back.
  const rows = db().prepare(`SELECT user_id, SUM(points_impact) AS net, SUM(CASE WHEN points_impact > 0 AND event_type <> 'redemption_reversed'
      AND NOT EXISTS (SELECT 1 FROM points_ledger x WHERE x.event_type = 'redemption_reversed' AND x.source_type = p.source_type AND x.source_id = p.source_id || ':reversed')
      THEN points_impact ELSE 0 END) AS earned
    FROM points_ledger p WHERE ${clauses.join(' AND ')} GROUP BY user_id`).all(params);
  const users = new Map(Iam.listUsers().map((u) => [u.id, u]));
  const ranked = rows
    .map((r) => {
      const u = users.get(r.user_id);
      return { userId: r.user_id, name: u?.name || `User ${r.user_id}`, role: u?.role || null, pointsEarned: Math.round(r.earned || 0), pointsBalance: Math.round(r.net || 0) };
    })
    .filter((r) => r.role === 'Salesman' || r.role === 'Senior Salesman')
    .sort((a, b) => b.pointsEarned - a.pointsEarned)
    .slice(0, Math.min(500, Number(limit) || 100))
    .map((r, i) => ({ ...r, rank: i + 1 }));
  return ranked;
}

const isTakenBack = (entry) => !!db().prepare("SELECT 1 FROM points_ledger WHERE event_type = 'redemption_reversed' AND source_type = ? AND source_id = ?").get(entry.source_type, `${entry.source_id}:reversed`);
/** Entries of one finished task, newest first. A task done again after its points were taken back is "id#2", "id#3"... */
function entriesOf(sourceType, sourceId) {
  return db().prepare("SELECT * FROM points_ledger WHERE event_type = 'task_completed' AND source_type = ? AND (source_id = ? OR source_id LIKE ?) ORDER BY id DESC")
    .all(sourceType, String(sourceId), `${sourceId}#%`);
}
/** Gives the points of a finished task once. After they were taken back they can be given again. */
export function awardFor(input) {
  const before = entriesOf(input.sourceType, input.sourceId);
  const live = before.find((e) => !isTakenBack(e));
  if (live) return { ok: true, entry: live, duplicate: true };
  return recordPoints({ ...input, eventType: 'task_completed', sourceId: before.length ? `${input.sourceId}#${before.length + 1}` : input.sourceId });
}
export function takeBackFor({ sourceType, sourceId, reason, author }) {
  const live = entriesOf(sourceType, sourceId).find((e) => !isTakenBack(e));
  return live ? reversePoints(live.id, { reason, author }) : { ok: true, nothing: true };
}

export const MAX_ADJUST = 10000;
/** Points given or taken by hand in the office. */
export function adjustPoints({ userId, points, reason, firm, sourceId, author }) {
  const bad = (error) => ({ ok: false, status: 400, error });
  const pts = Number(points), why = String(reason || '').trim();
  const person = Iam.listUsers().find((u) => Number(u.id) === Number(userId) && u.active);
  if (!person) return bad('Pick the salesman from the list.');
  if (!Number.isInteger(pts) || !pts) return bad('Write how many points, as a whole number.');
  if (Math.abs(pts) > MAX_ADJUST) return bad(`You can add or remove ${MAX_ADJUST.toLocaleString('en-IN')} points at most at one time.`);
  if (!why) return bad('Say why, so the salesman can see it.');
  return recordPoints({ userId: person.id, firm, eventType: 'manual_adjustment', sourceType: 'manual', sourceId, pointsImpact: pts, reason: why.slice(0, 300), author });
}
/** Undo from the points list. A gift is undone at its request, so the request and the points always agree. */
export const getEntry = (id) => db().prepare('SELECT * FROM points_ledger WHERE id = ?').get(id) || null;
export function undoEntry(entryId, { reason, author } = {}) {
  const entry = getEntry(entryId);
  if (entry?.source_type === 'gift_redemption') return { ok: false, status: 400, error: 'These points are for a gift. Reject the gift request instead and the points come back.' };
  return reversePoints(entryId, { reason, author });
}

export function reversePoints(originalEntryId, { reason, author } = {}) {
  const original = db().prepare('SELECT * FROM points_ledger WHERE id = ?').get(originalEntryId);
  if (!original) return { ok: false, error: 'original ledger entry not found' };
  if (original.event_type === 'redemption_reversed') return { ok: false, error: 'cannot reverse a reversal entry' };
  return recordPoints({
    userId: original.user_id, firm: original.firm, eventType: 'redemption_reversed',
    sourceType: original.source_type, sourceId: `${original.source_id}:reversed`,
    pointsImpact: -original.points_impact, reason: reason || `Reversal of ledger entry #${original.id}`, author,
  });
}


function freshenPoints(firm, refresh) {
  const run = refresh || ((scope) => ProductTasks.refreshActiveTasks(scope));
  try { run(firm); } catch {  }
}

export function leaderboardWithFreshPoints({ firm, periodStart, periodEnd, limit, refresh } = {}) {
  freshenPoints(firm, refresh);
  return getLeaderboard({ firm, periodStart, periodEnd, limit });
}

export function balanceWithFreshPoints(userId, { firm, refresh } = {}) {
  freshenPoints(firm, refresh);
  return getBalance(userId);
}

export function ledgerWithFreshPoints({ userId, firm, limit, refresh } = {}) {
  freshenPoints(firm, refresh);
  return listLedger({ userId, firm, limit });
}
