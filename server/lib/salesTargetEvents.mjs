import {openMetaDb, ensureSchemaOnce} from './metaDbRuntime.mjs';
import { indiaYmdOf, round2, normName } from './util.mjs';

export const EVENT_TYPES = [
  'order_created', 'order_edited', 'order_cancelled', 'packing_completed', 'dispatched', 'tally_sale', 'credit_note', 'manual_reconciliation',
];

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS sales_target_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_type TEXT NOT NULL,
      source_type TEXT NOT NULL,
      source_id TEXT NOT NULL,
      firm TEXT NOT NULL,
      salesman TEXT,
      retailer_ledger_name TEXT,
      city TEXT,
      event_date TEXT NOT NULL,
      amount_impact REAL NOT NULL,
      quantity_impact REAL,
      direction TEXT NOT NULL,
      reversal_of_event_id INTEGER,
      group_key TEXT,
      metadata_json TEXT,
      author TEXT,
      reason TEXT,
      created_at TEXT NOT NULL,
      UNIQUE(event_type, source_type, source_id, direction)
    );
    CREATE INDEX IF NOT EXISTS idx_ste_firm_salesman ON sales_target_events(firm, salesman, event_date);
    CREATE INDEX IF NOT EXISTS idx_ste_firm_city ON sales_target_events(firm, city, event_date);
    CREATE INDEX IF NOT EXISTS idx_ste_source ON sales_target_events(source_type, source_id);
    CREATE INDEX IF NOT EXISTS idx_ste_group ON sales_target_events(group_key);

    CREATE TABLE IF NOT EXISTS sales_target_periods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      scope_type TEXT NOT NULL,
      scope_value TEXT NOT NULL,
      period_start TEXT NOT NULL,
      period_end TEXT NOT NULL,
      closed_at TEXT NOT NULL,
      closed_by TEXT,
      reason TEXT,
      UNIQUE(firm, scope_type, scope_value, period_start, period_end)
    );
  `);
  try { db.prepare('ALTER TABLE sales_target_events ADD COLUMN group_key TEXT').run(); } catch {  }
}
let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }
export function _useDb(d) { _db = d; ensureSchema(_db); }
function now() { return new Date().toISOString(); }

export function recordEvent({ eventType, sourceType, sourceId, firm, salesman, retailerLedgerName, city, eventDate, amountImpact, quantityImpact, direction = 'credit', reversalOfEventId, groupKey, metadata, author, reason }) {
  if (!EVENT_TYPES.includes(eventType)) return { ok: false, error: `unknown event_type "${eventType}"` };
  if (!firm || !sourceType || sourceId == null) return { ok: false, error: 'firm, sourceType and sourceId are required' };
  const existing = db().prepare('SELECT * FROM sales_target_events WHERE event_type=? AND source_type=? AND source_id=? AND direction=?').get(eventType, sourceType, String(sourceId), direction);
  if (existing) return { ok: true, event: existing, duplicate: true };
  const info = db().prepare(`INSERT INTO sales_target_events
    (event_type, source_type, source_id, firm, salesman, retailer_ledger_name, city, event_date, amount_impact, quantity_impact, direction, reversal_of_event_id, group_key, metadata_json, author, reason, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(eventType, sourceType, String(sourceId), firm, salesman || null, retailerLedgerName || null, city || null, eventDate,
      round2(Number(amountImpact) || 0), quantityImpact != null ? Number(quantityImpact) : null, direction, reversalOfEventId || null,
      groupKey || null, metadata ? JSON.stringify(metadata) : null, author || null, reason || null, now());
  return { ok: true, event: db().prepare('SELECT * FROM sales_target_events WHERE id = ?').get(info.lastInsertRowid) };
}

export function sumGroupImpact(groupKey) {
  const row = db().prepare('SELECT COALESCE(SUM(amount_impact),0) AS amt, COALESCE(SUM(quantity_impact),0) AS qty FROM sales_target_events WHERE group_key = ?').get(groupKey);
  return { amount: round2(row.amt || 0), quantity: round2(row.qty || 0) };
}

export function recordDeltaEvent({ groupKey, eventType, sourceType, sourceId, firm, salesman, retailerLedgerName, city, eventDate, targetAmount, targetQuantity, author, reason, metadata }) {
  if (!groupKey) return { ok: false, error: 'groupKey is required' };
  const current = sumGroupImpact(groupKey);
  const amountDelta = round2(Number(targetAmount || 0) - current.amount);
  const hasQty = targetQuantity != null;
  const quantityDelta = hasQty ? round2(Number(targetQuantity || 0) - current.quantity) : null;
  if (Math.abs(amountDelta) < 0.005 && (!hasQty || Math.abs(quantityDelta) < 0.005)) {
    return { ok: true, skipped: 'no change since the group was last recorded', groupKey, current };
  }
  const deltaSourceId = `${sourceId}:${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return recordEvent({
    eventType, sourceType, sourceId: deltaSourceId, firm, salesman, retailerLedgerName, city, eventDate,
    amountImpact: amountDelta, quantityImpact: hasQty ? quantityDelta : null, direction: 'delta', groupKey,
    metadata: { ...(metadata || {}), groupKey, previousAmount: current.amount, previousQuantity: current.quantity, targetAmount: round2(Number(targetAmount || 0)), targetQuantity: hasQty ? round2(Number(targetQuantity || 0)) : null },
    author, reason,
  });
}

export function reverseEvent(originalEventId, { reason, author } = {}) {
  const original = db().prepare('SELECT * FROM sales_target_events WHERE id = ?').get(originalEventId);
  if (!original) return { ok: false, error: 'original event not found' };
  if (original.direction === 'reversal') return { ok: false, error: 'cannot reverse a reversal event' };
  return recordEvent({
    eventType: original.event_type, sourceType: original.source_type, sourceId: original.source_id,
    firm: original.firm, salesman: original.salesman, retailerLedgerName: original.retailer_ledger_name, city: original.city,
    eventDate: now().slice(0, 10).replace(/-/g, ''), amountImpact: -original.amount_impact,
    quantityImpact: original.quantity_impact != null ? -original.quantity_impact : null,
    direction: 'reversal', reversalOfEventId: originalEventId, author, reason,
    metadata: { reversedEventId: originalEventId },
  });
}

export function listEvents({ firm, scopeType, scopeValue, eventTypes, dateFrom, dateTo, limit = 500 } = {}) {
  const clauses = ['1=1']; const params = {};
  if (firm && firm !== '__combined__') { clauses.push('firm = @firm'); params.firm = firm; }
  if (scopeType === 'salesman' && scopeValue) { clauses.push('LOWER(TRIM(salesman)) = LOWER(TRIM(@scopeValue))'); params.scopeValue = scopeValue; }
  if (scopeType === 'city' && scopeValue) { clauses.push('LOWER(TRIM(city)) = LOWER(TRIM(@scopeValue))'); params.scopeValue = scopeValue; }
  if (dateFrom) { clauses.push('event_date >= @dateFrom'); params.dateFrom = dateFrom; }
  if (dateTo) { clauses.push('event_date <= @dateTo'); params.dateTo = dateTo; }
  let rows = db().prepare(`SELECT * FROM sales_target_events WHERE ${clauses.join(' AND ')} ORDER BY event_date DESC, id DESC LIMIT @limit`).all({ ...params, limit: Math.min(5000, Number(limit) || 500) });
  if (eventTypes && eventTypes.length) rows = rows.filter((r) => eventTypes.includes(r.event_type));
  return rows;
}

export function sumEvents({ firm, scopeType, scopeValue, periodStart, periodEnd, eventTypes }) {
  const rows = listEvents({ firm, scopeType, scopeValue, eventTypes, dateFrom: periodStart, dateTo: periodEnd, limit: 5000 });
  const gross = round2(rows.filter((r) => r.amount_impact > 0).reduce((a, r) => a + r.amount_impact, 0));
  const deductions = round2(-rows.filter((r) => r.amount_impact < 0).reduce((a, r) => a + r.amount_impact, 0));
  const net = round2(gross - deductions);
  return { gross, deductions, net, eventCount: rows.length, events: rows };
}

export function isPeriodClosed({ firm, scopeType, scopeValue, periodStart, periodEnd }) {
  return !!db().prepare('SELECT 1 FROM sales_target_periods WHERE firm=? AND scope_type=? AND scope_value=? AND period_start=? AND period_end=?')
    .get(firm, scopeType, scopeValue, periodStart, periodEnd);
}
export function closePeriod({ firm, scopeType, scopeValue, periodStart, periodEnd, closedBy, reason }) {
  try {
    db().prepare('INSERT INTO sales_target_periods (firm, scope_type, scope_value, period_start, period_end, closed_at, closed_by, reason) VALUES (?,?,?,?,?,?,?,?)')
      .run(firm, scopeType, scopeValue, periodStart, periodEnd, now(), closedBy || null, reason || null);
    return { ok: true };
  } catch (e) {
    if (String(e.message || '').includes('UNIQUE')) return { ok: false, error: 'This period is already closed for this scope.' };
    throw e;
  }
}
export function reopenPeriod({ firm, scopeType, scopeValue, periodStart, periodEnd }) {
  db().prepare('DELETE FROM sales_target_periods WHERE firm=? AND scope_type=? AND scope_value=? AND period_start=? AND period_end=?')
    .run(firm, scopeType, scopeValue, periodStart, periodEnd);
  return { ok: true };
}
export function listClosedPeriods(firm) {
  return db().prepare('SELECT * FROM sales_target_periods WHERE firm = ? ORDER BY period_start DESC').all(firm);
}

const orderGroupKey = (orderId) => `order:${orderId}`;
export function recordOrderCreated(order) {
  return recordEvent({
    eventType: 'order_created', sourceType: 'order', sourceId: order.id, firm: order.firm,
    salesman: order.salesman || null, retailerLedgerName: order.retailer_ledger_name,
    eventDate: order.order_date, amountImpact: Number(order.total_amount || 0), quantityImpact: Number(order.total_qty || 0),
    groupKey: orderGroupKey(order.id), metadata: { orderNumber: order.order_number },
  });
}
export function recordOrderEdited(order, { before, after, editSource, author, reason } = {}) {
  return recordDeltaEvent({
    groupKey: orderGroupKey(order.id), eventType: 'order_edited', sourceType: 'order', sourceId: `${order.id}:edit`,
    firm: order.firm, salesman: order.salesman || null, retailerLedgerName: order.retailer_ledger_name,
    eventDate: now().slice(0, 10).replace(/-/g, ''), targetAmount: Number(order.total_amount || 0), targetQuantity: Number(order.total_qty || 0),
    author, reason, metadata: { orderNumber: order.order_number, editSource: editSource || 'item_edit', before, after },
  });
}
const packingGroupKey = (orderId) => `dispatch:${orderId}:packing`;
const dispatchGroupKey = (orderId) => `dispatch:${orderId}:dispatch`;
export function recordOrderCancelled(order, { reason, author } = {}) {
  const result = recordDeltaEvent({
    groupKey: orderGroupKey(order.id), eventType: 'order_cancelled', sourceType: 'order', sourceId: `${order.id}:cancel`,
    firm: order.firm, salesman: order.salesman || null, retailerLedgerName: order.retailer_ledger_name,
    eventDate: now().slice(0, 10).replace(/-/g, ''), targetAmount: 0, targetQuantity: 0,
    author, reason: reason || 'Order cancelled', metadata: { orderNumber: order.order_number },
  });
  const packing = recordDeltaEvent({
    groupKey: packingGroupKey(order.id), eventType: 'packing_completed', sourceType: 'dispatch', sourceId: `${order.id}:cancel`,
    firm: order.firm, salesman: order.salesman || null, retailerLedgerName: order.retailer_ledger_name,
    eventDate: now().slice(0, 10).replace(/-/g, ''), targetAmount: 0, targetQuantity: 0,
    author, reason: reason || 'Order cancelled (packing reversed)', metadata: { orderNumber: order.order_number },
  });
  const dispatch = recordDeltaEvent({
    groupKey: dispatchGroupKey(order.id), eventType: 'dispatched', sourceType: 'dispatch', sourceId: `${order.id}:cancel`,
    firm: order.firm, salesman: order.salesman || null, retailerLedgerName: order.retailer_ledger_name,
    eventDate: now().slice(0, 10).replace(/-/g, ''), targetAmount: 0, targetQuantity: 0,
    author, reason: reason || 'Order cancelled (dispatch reversed)', metadata: { orderNumber: order.order_number },
  });
  return { ok: result.ok, event: result.event, skipped: result.skipped, packingReversal: packing, dispatchReversal: dispatch };
}
export function recordPackingCompleted({ order, dispatch, packedQty }) {
  const totalQty = Number(dispatch.total_qty || order.total_qty || 0);
  const share = totalQty > 0 ? Math.min(1, Number(packedQty || 0) / totalQty) : (Number(packedQty || 0) > 0 ? 1 : 0);
  const targetAmount = round2(Number(order.total_amount || 0) * share);
  return recordDeltaEvent({
    groupKey: packingGroupKey(order.id), eventType: 'packing_completed', sourceType: 'dispatch', sourceId: `${order.id}:packing`,
    firm: order.firm, salesman: order.salesman || null, retailerLedgerName: order.retailer_ledger_name,
    eventDate: indiaYmdOf(dispatch.packed_at || now()), targetAmount, targetQuantity: Number(packedQty || 0),
    metadata: { orderNumber: order.order_number, totalQty },
  });
}
export function recordDispatched({ order, dispatch, dispatchedQty }) {
  const totalQty = Number(dispatch.total_qty || order.total_qty || 0);
  const share = totalQty > 0 ? Math.min(1, Number(dispatchedQty || 0) / totalQty) : (Number(dispatchedQty || 0) > 0 ? 1 : 0);
  const targetAmount = round2(Number(order.total_amount || 0) * share);
  return recordDeltaEvent({
    groupKey: dispatchGroupKey(order.id), eventType: 'dispatched', sourceType: 'dispatch', sourceId: `${order.id}:dispatch`,
    firm: order.firm, salesman: order.salesman || null, retailerLedgerName: order.retailer_ledger_name,
    eventDate: indiaYmdOf(dispatch.dispatched_at || now()), targetAmount, targetQuantity: Number(dispatchedQty || 0),
    metadata: { orderNumber: order.order_number, totalQty },
  });
}
export function recordTallySale({ firm, externalKey, voucherNumber, voucherDate, party, salesman, city, amount, quantity }) {
  if (!externalKey) return { ok: false, error: 'externalKey (Tally voucher GUID) is required' };
  return recordEvent({
    eventType: 'tally_sale', sourceType: 'tally_voucher', sourceId: externalKey, firm,
    salesman: salesman || null, retailerLedgerName: party, city: city || null,
    eventDate: voucherDate, amountImpact: round2(Number(amount) || 0), quantityImpact: quantity != null ? Number(quantity) : null,
    metadata: { voucherNumber },
  });
}
export function recordCreditNote({ firm, externalKey, voucherNumber, party, salesman, city, date, amount, quantity, replacementReference }) {
  const sourceId = externalKey || voucherNumber;
  if (!sourceId) return { ok: false, error: 'externalKey or voucherNumber is required' };
  return recordEvent({
    eventType: 'credit_note', sourceType: 'tally_voucher', sourceId, firm,
    salesman: salesman || null, retailerLedgerName: party, city: city || null,
    eventDate: date, amountImpact: -Math.abs(round2(amount)), quantityImpact: quantity != null ? -Math.abs(Number(quantity)) : null, direction: 'credit',
    metadata: { voucherNumber, replacementReference: replacementReference || null },
  });
}

export function linkReplacementReference(eventId, { replacementReference, author } = {}) {
  const event = db().prepare('SELECT * FROM sales_target_events WHERE id = ?').get(eventId);
  if (!event) return { ok: false, error: 'event not found' };
  if (event.event_type !== 'credit_note') return { ok: false, error: 'Replacement linkage only applies to credit_note events' };
  let metadata = {};
  try { metadata = JSON.parse(event.metadata_json || '{}'); } catch {  }
  metadata.replacementReference = replacementReference || null;
  metadata.replacementLinkedBy = author || null;
  metadata.replacementLinkedAt = now();
  db().prepare('UPDATE sales_target_events SET metadata_json = ? WHERE id = ?').run(JSON.stringify(metadata), eventId);
  return { ok: true, event: db().prepare('SELECT * FROM sales_target_events WHERE id = ?').get(eventId) };
}
