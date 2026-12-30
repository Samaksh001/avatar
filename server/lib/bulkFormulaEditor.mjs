import * as Store from './retailerStore.mjs';
import * as Retailer from './retailer360.mjs';
import * as Prestige from './retailer-prestige/prestigeEngine.mjs';
import { OVERRIDE_FIELD_MAP as FIELD_MAP } from './formulaValidation.mjs';

export const BULK_FIELDS = Object.keys(FIELD_MAP);
export { FIELD_MAP };
export const BULK_OPERATIONS = ['set', 'increase_amount', 'decrease_amount', 'increase_percent', 'decrease_percent', 'clear'];

function currentEffectiveScores(items, field) {
  const map = new Map();
  const firms = [...new Set(items.map((i) => i.firm))];
  if (field === 'prestige') {
    for (const firm of firms) {
      for (const a of Prestige.listAssignments(firm)) map.set(`${a.firm}::${a.retailer_ledger_name}`, a.score);
    }
  } else {
    for (const firm of firms) {
      const { rows } = Retailer.listRetailers({ firm, limit: 100000 });
      for (const r of rows) {
        const val = field === 'risk' ? r.riskScore : field === 'opportunity' ? r.opportunityScore : r.creditLimit;
        map.set(`${r.firm}::${r.ledgerName}`, val);
      }
    }
  }
  return map;
}

function computeNewValue(current, operation, amount, minV, maxV) {
  if (operation === 'clear') return null;
  const cur = Number(current) || 0;
  const amt = Number(amount);
  let next;
  switch (operation) {
    case 'set': next = amt; break;
    case 'increase_amount': next = cur + amt; break;
    case 'decrease_amount': next = cur - amt; break;
    case 'increase_percent': next = cur * (1 + amt / 100); break;
    case 'decrease_percent': next = cur * (1 - amt / 100); break;
    default: throw new Error(`Unknown operation: ${operation}`);
  }
  next = Math.round(next * 100) / 100;
  if (minV != null) next = Math.max(minV, next);
  if (maxV != null) next = Math.min(maxV, next);
  return next;
}

function validate(field, operation, amount) {
  const cfg = FIELD_MAP[field];
  if (!cfg) return `Unknown field: ${field}`;
  if (!BULK_OPERATIONS.includes(operation)) return `Unknown operation: ${operation}`;
  if (operation !== 'clear' && (amount === undefined || amount === null || !Number.isFinite(Number(amount)))) return 'Amount is required for this operation.';
  return null;
}

export function previewBulkAdjustment({ items, field, operation, amount }) {
  const err = validate(field, operation, amount);
  if (err) return { ok: false, error: err };
  if (!Array.isArray(items) || items.length === 0) return { ok: false, error: 'No retailers selected.' };
  const cfg = FIELD_MAP[field];
  const currentMap = currentEffectiveScores(items, field);
  const preview = items.map(({ firm, ledgerName }) => {
    const current = currentMap.get(`${firm}::${ledgerName}`) ?? null;
    const next = computeNewValue(current, operation, amount, cfg.min, cfg.max);
    return { firm, ledgerName, current, next };
  });
  return { ok: true, field, label: cfg.label, operation, amount: amount ?? null, preview };
}

export function applyBulkAdjustment({ items, field, operation, amount, author, note }) {
  const err = validate(field, operation, amount);
  if (err) return { ok: false, error: err };
  if (!Array.isArray(items) || items.length === 0) return { ok: false, error: 'No retailers selected.' };
  const cfg = FIELD_MAP[field];
  const effectiveMap = currentEffectiveScores(items, field);
  const batchId = Store.newBatchId();
  let count = 0;
  for (const { firm, ledgerName } of items) {
    const effective = effectiveMap.get(`${firm}::${ledgerName}`) ?? null;
    const next = computeNewValue(effective, operation, amount, cfg.min, cfg.max);
    const existingOverride = Store.getScoreOverride(firm, ledgerName);
    const previousOverrideValue = existingOverride ? existingOverride[cfg.overrideField] : null;
    Store.recordBatchEntry(batchId, { firm, ledgerName, field: cfg.overrideField, previousValue: previousOverrideValue, newValue: next, operation, note, author });
    Store.upsertScoreOverride(firm, ledgerName, { [cfg.overrideField]: next, ...(note !== undefined ? { note } : {}) }, author);
    if (field === 'prestige') Prestige.recalculateOne({ firm, retailerLedgerName: ledgerName, author });
    count++;
  }
  if (field !== 'prestige') Retailer.snapshotRetailerItems(items, { trigger: 'override_applied', author, reason: note, batchId });
  return { ok: true, batchId, field, operation, count };
}

export function rollbackBatch(batchId, author) {
  const entries = Store.getBatchEntries(batchId).filter((e) => !e.rolled_back_at);
  if (entries.length === 0) return { ok: false, error: 'Batch not found or already fully rolled back.' };
  let count = 0;
  const nonPrestigeItems = [];
  for (const e of entries) {
    Store.upsertScoreOverride(e.firm, e.ledger_name, { [e.field]: e.previous_value }, author);
    Store.markBatchEntryRolledBack(e.id);
    if (e.field === 'prestige_score_override') Prestige.recalculateOne({ firm: e.firm, retailerLedgerName: e.ledger_name, author });
    else nonPrestigeItems.push({ firm: e.firm, ledgerName: e.ledger_name });
    count++;
  }
  if (nonPrestigeItems.length > 0) Retailer.snapshotRetailerItems(nonPrestigeItems, { trigger: 'rollback', author, reason: `Rollback of batch ${batchId}`, batchId });
  return { ok: true, count };
}

export function listBatches(limit) { return Store.listScoreOverrideBatches(limit); }

export function applyDirectValues({ field, items, author, note }) {
  const cfg = FIELD_MAP[field];
  if (!cfg) return { ok: false, error: `Unknown field: ${field}` };
  if (!Array.isArray(items) || items.length === 0) return { ok: false, error: 'No rows to apply.' };
  const batchId = Store.newBatchId();
  let count = 0;
  for (const { firm, ledgerName, value, note: itemNote } of items) {
    const effectiveNote = itemNote !== undefined ? itemNote : note;
    const existingOverride = Store.getScoreOverride(firm, ledgerName);
    const previousOverrideValue = existingOverride ? existingOverride[cfg.overrideField] : null;
    Store.recordBatchEntry(batchId, { firm, ledgerName, field: cfg.overrideField, previousValue: previousOverrideValue, newValue: value, operation: 'import_set', note: effectiveNote, author });
    Store.upsertScoreOverride(firm, ledgerName, { [cfg.overrideField]: value, ...(effectiveNote !== undefined && effectiveNote !== '' ? { note: effectiveNote } : {}) }, author);
    if (field === 'prestige') Prestige.recalculateOne({ firm, retailerLedgerName: ledgerName, author });
    count++;
  }
  if (field !== 'prestige') Retailer.snapshotRetailerItems(items, { trigger: 'import_applied', author, reason: note, batchId });
  return { ok: true, batchId, field, count };
}
