import { csvCell } from './csvCell.mjs';
import * as Store from './retailerStore.mjs';
import * as Retailer from './retailer360.mjs';
import * as Prestige from './retailer-prestige/prestigeEngine.mjs';
import * as Bulk from './bulkFormulaEditor.mjs';
import * as FormulaValidation from './formulaValidation.mjs';
import {openMetaDb, ensureSchemaOnce} from './metaDbRuntime.mjs';

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS formula_import_export_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      direction TEXT NOT NULL,       -- 'export' | 'import'
      field TEXT NOT NULL,
      firm TEXT,
      format TEXT,                   -- 'csv' | 'xlsx'
      row_count INTEGER,
      batch_id TEXT,                 -- set for imports that actually applied
      author TEXT,
      created_at TEXT NOT NULL
    );
  `);
}
let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }
export function logEvent({ direction, field, firm, format, rowCount, batchId, author }) {
  db().prepare(`INSERT INTO formula_import_export_log (direction, field, firm, format, row_count, batch_id, author, created_at)
    VALUES (?,?,?,?,?,?,?,?)`).run(direction, field, firm || null, format || null, rowCount || 0, batchId || null, author || null, new Date().toISOString());
}
export function listImportExportLog(limit = 100) {
  return db().prepare('SELECT * FROM formula_import_export_log ORDER BY created_at DESC LIMIT ?').all(limit);
}

export const COLUMNS = [
  { key: 'firm', header: 'Firm', width: 24 },
  { key: 'ledgerName', header: 'Retailer (Ledger Name)', width: 34 },
  { key: 'computedValue', header: 'Computed Value', width: 16 },
  { key: 'effectiveValue', header: 'Effective Value', width: 16 },
  { key: 'overrideValue', header: 'Override Value (blank = no override)', width: 20 },
  { key: 'formulaInputs', header: 'Formula Inputs', width: 60 },
  { key: 'author', header: 'Override Author', width: 18 },
  { key: 'reason', header: 'Override Reason', width: 30 },
  { key: 'createdAt', header: 'Override Created', width: 22 },
  { key: 'updatedAt', header: 'Override Updated', width: 22 },
  { key: 'formulaVersion', header: 'Formula Version (weights last updated)', width: 24 },
];
/** Which column of an import file holds what. Only "Override Value" is the value: the app's own export also has Override Author, Reason, Created and Updated. */
export function importHeaderIndex(headerRow) {
  const at = {};
  headerRow.forEach((h, i) => {
    const norm = String(h ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
    const key = norm.startsWith('firm') ? 'firm'
      : norm.startsWith('retailer') || norm.startsWith('ledger') ? 'ledgerName'
        : norm === 'override' || norm.startsWith('override value') ? 'overrideValue'
          : norm.startsWith('reason') || norm.startsWith('override reason') ? 'reason' : null;
    if (key && at[key] === undefined) at[key] = i;
  });
  if (at.overrideValue === undefined) throw Object.assign(new Error('This file has no "Override Value" column. Download the export or the template and fill that one.'), { status: 422 });
  return at;
}
export function importRowsOf(rowArrays) {
  if (!rowArrays.length) return [];
  const at = importHeaderIndex(rowArrays[0] || []);
  // A CSV file puts a quote mark in front of text that Excel would run as a formula.
  const text = (v) => (v == null ? '' : String(v).trim().replace(/^'(?=\s*[=+\-@])/, ''));
  const rows = [];
  for (let r = 1; r < rowArrays.length; r++) {
    const vals = rowArrays[r] || [];
    const get = (idx) => (idx == null ? undefined : vals[idx]);
    const firm = text(get(at.firm)), ledgerName = text(get(at.ledgerName));
    if (!firm && !ledgerName) continue;
    rows.push({ rowNumber: r + 1, firm, ledgerName, overrideValueRaw: get(at.overrideValue), reason: text(get(at.reason)) });
  }
  return rows;
}
export const IMPORT_COLUMNS = ['firm', 'ledgerName', 'overrideValue', 'reason'];

/** A stored time as the office reads it: India time, not the UTC code. */
const indiaTime = (iso) => {
  const t = iso ? new Date(iso) : null;
  if (!t || Number.isNaN(t.getTime())) return iso || '';
  return t.toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

export function fieldLabel(field) { return Bulk.FIELD_MAP[field]?.label || field; }


export function buildExportRows({ field, firm }) {
  const cfg = Bulk.FIELD_MAP[field];
  if (!cfg) return { ok: false, error: `Unknown field: ${field}` };
  const lastWeightsVersion = field !== 'prestige' ? (Store.listScoreWeightsHistory(1) || [])[0] : null;
  const formulaVersion = lastWeightsVersion
    ? `weights changed ${lastWeightsVersion.createdAt} by ${lastWeightsVersion.author || 'unknown'}`
    : (field === 'prestige' ? 'see Prestige tier configuration for version detail' : 'current (no recorded prior version)');
  const rows = [];

  if (field === 'prestige') {
    const firms = firm && firm !== '__combined__' ? [firm] : [...new Set(Retailer.listRetailers({ firm: '__combined__', limit: 100000 }).rows.map((r) => r.firm))];
    for (const f of firms) {
      for (const a of Prestige.listAssignments(f)) {
        const override = Store.getScoreOverride(a.firm, a.retailer_ledger_name);
        rows.push({
          firm: a.firm, ledgerName: a.retailer_ledger_name,
          computedValue: a.calculated_tier_key != null ? a.score : a.score,
          effectiveValue: a.score,
          overrideValue: override?.prestige_score_override ?? '',
          formulaInputs: `calculated tier: ${a.calculated_tier_key || '-'}, approved tier: ${a.approved_tier_key || '-'}, movement: ${a.movement || '-'}`,
          author: override?.author ?? '', reason: override?.note ?? '',
          createdAt: indiaTime(override?.created_at), updatedAt: indiaTime(override?.updated_at),
          formulaVersion,
        });
      }
    }
  } else {
    const { rows: retailers } = Retailer.listRetailers({ firm: firm || '__combined__', limit: 100000 });
    for (const r of retailers) {
      const override = Store.getScoreOverride(r.firm, r.ledgerName);
      const computed = field === 'risk' ? r.riskScoreComputed : field === 'opportunity' ? r.opportunityScoreComputed : r.creditLimitComputed;
      const effective = field === 'risk' ? r.riskScore : field === 'opportunity' ? r.opportunityScore : r.creditLimit;
      const factors = field === 'risk' ? r.riskFactors : field === 'opportunity' ? r.opportunityFactors : r.creditLimitFactors;
      rows.push({
        firm: r.firm, ledgerName: r.ledgerName,
        computedValue: computed, effectiveValue: effective,
        overrideValue: override?.[cfg.overrideField] ?? '',
        formulaInputs: Array.isArray(factors) ? factors.join('; ') : '',
        author: override?.author ?? '', reason: override?.note ?? '',
        createdAt: indiaTime(override?.created_at), updatedAt: indiaTime(override?.updated_at),
        formulaVersion,
      });
    }
  }
  return { ok: true, field, label: cfg.label, rows };
}

export const csvEscape = csvCell;
export function toCsv(rows) {
  const header = COLUMNS.map((c) => csvEscape(c.header)).join(',');
  const body = rows.map((r) => COLUMNS.map((c) => csvEscape(r[c.key])).join(',')).join('\n');
  return header + '\n' + body + (body ? '\n' : '');
}


export function validateImportRows({ field, rawRows }) {
  const cfg = Bulk.FIELD_MAP[field];
  if (!cfg) return { ok: false, error: `Unknown field: ${field}` };

  const allRetailers = Retailer.listRetailers({ firm: '__combined__', limit: 100000 }).rows;
  const validKeys = new Set(allRetailers.map((r) => `${r.firm}::${r.ledgerName}`));
  const seen = new Set();
  const stored = { of: (firm, ledgerName) => Store.getScoreOverride(firm, ledgerName) };

  const results = rawRows.map((row) => {
    const errors = [];
    const key = `${row.firm}::${row.ledgerName}`;

    if (!row.firm) errors.push('Firm is required.');
    if (!row.ledgerName) errors.push('Retailer (Ledger Name) is required.');
    if (row.firm && row.ledgerName && !validKeys.has(key)) {
      errors.push(`No retailer found matching firm "${row.firm}" and ledger name "${row.ledgerName}" exactly (invalid retailer / cross-firm mismatch).`);
    }
    if (row.firm && row.ledgerName && validKeys.has(key) && seen.has(key)) {
      errors.push('Duplicate row for this (Firm, Retailer) pair in the same file.');
    }
    seen.add(key);

    const raw = row.overrideValueRaw;
    const isBlank = raw === undefined || raw === null || String(raw).trim() === '';
    const valueCheck = FormulaValidation.validateOverrideValue(field, raw);
    if (!valueCheck.ok) errors.push(...valueCheck.errors.map((e) => `Override Value "${raw}": ${e.message}`));
    const value = valueCheck.value;

    const valid = errors.length === 0;
    // The app's own export lists every shop, so most rows of it are not a change.
    const now = valid ? stored.of(row.firm, row.ledgerName) : null;
    const was = now?.[cfg.overrideField] ?? null;
    const unchanged = valid && (isBlank ? was === null : was !== null && Number(was) === Number(value)) && (!row.reason || row.reason === String(now?.note ?? '').trim());
    return { ...row, value, clear: isBlank, valid, errors, unchanged };
  });

  return {
    ok: true, field, label: cfg.label,
    rows: results,
    validCount: results.filter((r) => r.valid).length,
    changeCount: results.filter((r) => r.valid && !r.unchanged).length,
    errorCount: results.filter((r) => !r.valid).length,
  };
}


export function applyImportBatch({ field, validatedRows, author }) {
  const invalid = validatedRows.filter((r) => !r.valid);
  if (invalid.length > 0) return { ok: false, error: `${invalid.length} row(s) failed validation -- fix and re-validate before applying.` };
  if (validatedRows.length === 0) return { ok: false, error: 'No rows to apply.' };
  const changed = validatedRows.filter((r) => !r.unchanged);
  if (changed.length === 0) return { ok: false, error: 'Nothing to change: every row in the file is the same as now.' };
  const items = changed.map((r) => ({
    firm: r.firm, ledgerName: r.ledgerName, value: r.clear ? null : r.value,
    ...(r.reason ? { note: r.reason } : {}),
  }));
  const result = Bulk.applyDirectValues({ field, items, author });
  if (result.ok) logEvent({ direction: 'import', field, format: 'file', rowCount: result.count, batchId: result.batchId, author });
  return result;
}

export function rollbackImportBatch(batchId, author) {
  return Bulk.rollbackBatch(batchId, author);
}

export const HISTORY_COLUMNS = [
  { key: 'created_at', header: 'Date', width: 22 },
  { key: 'firm', header: 'Firm', width: 24 },
  { key: 'ledger_name', header: 'Retailer (Ledger Name)', width: 34 },
  { key: 'field', header: 'Field', width: 16 },
  { key: 'operation', header: 'Operation', width: 16 },
  { key: 'previous_value', header: 'Previous Value', width: 16 },
  { key: 'new_value', header: 'New Value', width: 16 },
  { key: 'author', header: 'Author', width: 18 },
  { key: 'note', header: 'Reason', width: 30 },
  { key: 'batch_id', header: 'Batch ID', width: 30 },
  { key: 'rolled_back_at', header: 'Rolled Back At', width: 22 },
];
export function historyToCsv(rows) {
  const header = HISTORY_COLUMNS.map((c) => csvEscape(c.header)).join(',');
  const body = rows.map((r) => HISTORY_COLUMNS.map((c) => csvEscape(r[c.key])).join(',')).join('\n');
  return header + '\n' + body + (body ? '\n' : '');
}
