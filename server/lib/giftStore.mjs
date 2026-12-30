import {openMetaDb, ensureSchemaOnce} from './metaDbRuntime.mjs';
import * as Points from './pointsLedger.mjs';

export const REWARD_TYPES = ['single_product', 'choice_of_products', 'category'];
export const REDEMPTION_STATUSES = ['Requested', 'Approved', 'Rejected', 'Fulfilled'];

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS gifts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT,
      name TEXT NOT NULL,
      description TEXT,
      points_cost INTEGER NOT NULL,
      reward_type TEXT NOT NULL,
      category_name TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS gift_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      gift_id INTEGER NOT NULL,
      item_name TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_gift_items_gift ON gift_items(gift_id);

    CREATE TABLE IF NOT EXISTS gift_redemptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      gift_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      firm TEXT,
      points_spent INTEGER NOT NULL,
      chosen_item_name TEXT,
      status TEXT NOT NULL DEFAULT 'Requested',
      note TEXT,
      requested_at TEXT NOT NULL,
      decided_by TEXT,
      decided_at TEXT,
      decision_note TEXT,
      fulfilled_at TEXT,
      deduction_ledger_id INTEGER,
      refund_ledger_id INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_gift_redemptions_user ON gift_redemptions(user_id);
    CREATE INDEX IF NOT EXISTS idx_gift_redemptions_status ON gift_redemptions(status);
  `);
}
let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }
export function _useDb(d) { _db = d; ensureSchema(_db); }
function now() { return new Date().toISOString(); }

function giftOut(row) {
  if (!row) return null;
  const items = row.reward_type !== 'category' ? db().prepare('SELECT item_name FROM gift_items WHERE gift_id = ?').all(row.id).map((r) => r.item_name) : [];
  return { ...row, active: !!row.active, items };
}

const COST_ERROR = 'Points for a gift must be a whole number, 1 or more.';
const costOk = (v) => (typeof v === 'number' || (typeof v === 'string' && !!v.trim())) && Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 10000000;

export function createGift({ firm, name, description, pointsCost, rewardType, categoryName, items, createdBy }) {
  name = String(name ?? '').trim();
  if (!name) return { ok: false, error: 'name is required' };
  if (!REWARD_TYPES.includes(rewardType)) return { ok: false, error: `rewardType must be one of ${REWARD_TYPES.join(', ')}` };
  if (!costOk(pointsCost)) return { ok: false, status: 400, error: COST_ERROR };
  if (rewardType === 'category' && !categoryName) return { ok: false, error: 'categoryName is required for a category gift' };
  if (rewardType !== 'category' && (!Array.isArray(items) || !items.length)) return { ok: false, error: 'items is required for single_product/choice_of_products gifts' };
  if (rewardType === 'single_product' && items.length !== 1) return { ok: false, error: 'single_product gifts must have exactly one item' };
  const ts = now();
  const info = db().prepare(`INSERT INTO gifts (firm, name, description, points_cost, reward_type, category_name, active, created_by, created_at, updated_at)
    VALUES (?,?,?,?,?,?,1,?,?,?)`)
    .run(firm || null, name, description || null, Math.round(Number(pointsCost)), rewardType, rewardType === 'category' ? categoryName : null, createdBy || 'admin', ts, ts);
  if (rewardType !== 'category') {
    const stmt = db().prepare('INSERT INTO gift_items (gift_id, item_name) VALUES (?,?)');
    for (const item of items) stmt.run(info.lastInsertRowid, item);
  }
  return { ok: true, gift: getGift(info.lastInsertRowid) };
}

export function getGift(id) { return giftOut(db().prepare('SELECT * FROM gifts WHERE id = ?').get(id)); }

export function listGifts({ firm, activeOnly } = {}) {
  let rows = db().prepare('SELECT * FROM gifts ORDER BY points_cost ASC').all();
  if (firm && firm !== '__combined__') rows = rows.filter((g) => !g.firm || g.firm === firm);
  if (activeOnly) rows = rows.filter((g) => g.active);
  return rows.map(giftOut);
}

export function updateGift(id, { name, description, pointsCost, active }) {
  const gift = db().prepare('SELECT * FROM gifts WHERE id = ?').get(id);
  if (!gift) return { ok: false, error: 'gift not found' };
  if (pointsCost != null && !costOk(pointsCost)) return { ok: false, status: 400, error: COST_ERROR };
  if (name != null && !String(name).trim()) return { ok: false, status: 400, error: 'Write the gift name.' };
  db().prepare('UPDATE gifts SET name = COALESCE(?,name), description = COALESCE(?,description), points_cost = COALESCE(?,points_cost), active = COALESCE(?,active), updated_at = ? WHERE id = ?')
    .run(name || null, description ?? null, pointsCost != null ? Math.round(Number(pointsCost)) : null, active != null ? (active ? 1 : 0) : null, now(), id);
  return { ok: true, gift: getGift(id) };
}

export function requestRedemption({ giftId, userId, firm, chosenItemName, note }) {
  const gift = db().prepare('SELECT * FROM gifts WHERE id = ?').get(giftId);
  if (!gift) return { ok: false, error: 'gift not found' };
  if (!gift.active) return { ok: false, error: 'this gift is no longer available' };
  const pending = db().prepare("SELECT * FROM gift_redemptions WHERE gift_id = ? AND user_id = ? AND status = 'Requested' ORDER BY id DESC LIMIT 1").get(giftId, userId);
  if (pending) return { ok: true, redemption: pending, alreadyRequested: true };
  if (gift.reward_type === 'choice_of_products') {
    const options = db().prepare('SELECT item_name FROM gift_items WHERE gift_id = ?').all(giftId).map((r) => r.item_name);
    if (!chosenItemName || !options.includes(chosenItemName)) return { ok: false, error: 'chosenItemName must be one of this gift\'s real options' };
  }
  if (gift.reward_type === 'category' && !chosenItemName) return { ok: false, error: 'chosenItemName is required for a category gift (which real item is being claimed)' };
  if (!costOk(gift.points_cost)) return { ok: false, status: 400, error: 'The points for this gift are wrong. Ask the office to correct them.' };
  const balance = Points.getBalance(userId);
  if (balance < gift.points_cost) return { ok: false, error: `insufficient points: balance ${balance}, this gift costs ${gift.points_cost}` };
  const ts = now();
  const info = db().prepare(`INSERT INTO gift_redemptions (gift_id, user_id, firm, points_spent, chosen_item_name, status, note, requested_at)
    VALUES (?,?,?,?,?,'Requested',?,?)`)
    .run(giftId, userId, firm || gift.firm || null, gift.points_cost, chosenItemName || (gift.reward_type === 'single_product' ? (giftOut(gift).items[0] || null) : null), note || null, ts);
  const redemptionId = info.lastInsertRowid;
  const deduction = Points.recordPoints({
    userId, firm: firm || gift.firm, eventType: 'gift_redeemed', sourceType: 'gift_redemption', sourceId: redemptionId,
    pointsImpact: -gift.points_cost, reason: `Redeemed: ${gift.name}`, author: null,
  });
  if (deduction.ok && deduction.entry) db().prepare('UPDATE gift_redemptions SET deduction_ledger_id = ? WHERE id = ?').run(deduction.entry.id, redemptionId);
  return { ok: true, redemption: getRedemption(redemptionId) };
}

export function getRedemption(id) { return db().prepare('SELECT * FROM gift_redemptions WHERE id = ?').get(id) || null; }

export function listRedemptions({ userId, firm, status } = {}) {
  let rows = db().prepare('SELECT * FROM gift_redemptions ORDER BY id DESC').all();
  if (userId) rows = rows.filter((r) => r.user_id === Number(userId));
  if (firm && firm !== '__combined__') rows = rows.filter((r) => !r.firm || r.firm === firm);
  if (status) rows = rows.filter((r) => r.status === status);
  return rows;
}

export function decideRedemption({ redemptionId, decision, decidedBy, note }) {
  const redemption = getRedemption(redemptionId);
  if (!redemption) return { ok: false, error: 'redemption not found' };
  if (redemption.status !== 'Requested') return { ok: false, error: `cannot decide a redemption already in status "${redemption.status}"` };
  if (decision !== 'Approved' && decision !== 'Rejected') return { ok: false, error: 'decision must be Approved or Rejected' };
  db().prepare('UPDATE gift_redemptions SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?')
    .run(decision, decidedBy || null, now(), note || null, redemptionId);
  if (decision === 'Rejected' && redemption.deduction_ledger_id) {
    const refund = Points.reversePoints(redemption.deduction_ledger_id, { reason: `Redemption rejected: ${note || ''}`.trim(), author: decidedBy });
    if (refund.ok && refund.entry) db().prepare('UPDATE gift_redemptions SET refund_ledger_id = ? WHERE id = ?').run(refund.entry.id, redemptionId);
  }
  return { ok: true, redemption: getRedemption(redemptionId) };
}

export function markFulfilled({ redemptionId, fulfilledBy }) {
  const redemption = getRedemption(redemptionId);
  if (!redemption) return { ok: false, error: 'redemption not found' };
  if (redemption.status !== 'Approved') return { ok: false, error: 'only an Approved redemption can be marked Fulfilled' };
  db().prepare('UPDATE gift_redemptions SET status = ?, fulfilled_at = ? WHERE id = ?').run('Fulfilled', now(), redemptionId);
  return { ok: true, redemption: getRedemption(redemptionId) };
}
