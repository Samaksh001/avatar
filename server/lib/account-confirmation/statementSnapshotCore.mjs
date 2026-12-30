import { resolveWarehouses } from '../warehouseRuntime.mjs';
import { ledgerStatement } from '../reports.mjs';
import { sha256Hex } from '../../../cloud/shared/syncSha256.mjs';
import { encodeRetailerId } from '../retailer360FactsCore.mjs';
import * as Store from './accountConfirmationStore.mjs';
import { syncFreshnessHours, staleSyncRefusal } from './statementReadCore.mjs';
import { buildStatementPdfBytes } from './statementPdfCore.mjs';

function fyStartFor(dateObj) {
  const y = dateObj.getMonth() >= 3 ? dateObj.getFullYear() : dateObj.getFullYear() - 1;
  return `${y}0401`;
}
function sortKeysDeep(value) {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (value && typeof value === 'object') {
    const sorted = {};
    for (const key of Object.keys(value).sort()) sorted[key] = sortKeysDeep(value[key]);
    return sorted;
  }
  return value;
}
function canonicalize(obj) { return JSON.stringify(sortKeysDeep(obj)); }

export function computeStatementSync({ firm, retailerLedgerName, cutoffDate, periodStart, generatedBy, forceStale, staleOverrideReason, supersedesId }) {
  if (!firm || firm === '__combined__' || !retailerLedgerName) return { ok: false, error: 'A specific real firm (not combined) and retailerLedgerName are required — a statement is always issued by one real company.' };
  const settings = Store.getSettings();
  const freshness = syncFreshnessHours(firm);
  const stale = freshness.hours == null || freshness.hours > settings.stale_sync_threshold_hours;
  if (stale && !forceStale) return staleSyncRefusal(freshness, settings.stale_sync_threshold_hours);
  if (stale && forceStale && !String(staleOverrideReason || '').trim()) return { ok: false, code: 'stale_sync_reason', error: 'Write why you are going ahead with the older figures.' };

  const today = new Date();
  const cutoff = cutoffDate || `${today.getFullYear()}${String(today.getMonth() + 1).padStart(2, '0')}${String(today.getDate()).padStart(2, '0')}`;
  const from = periodStart || fyStartFor(today);
  const whs = resolveWarehouses(firm);
  const statement = ledgerStatement(whs, { ledger: retailerLedgerName, range: { from, to: cutoff } });
  const retailerId = encodeRetailerId(firm, retailerLedgerName);
  const now = new Date();
  const cutoffTime = now.toTimeString().slice(0, 8);
  const statementNumber = `AC-${[...firm.replace(/[^\p{L}\p{N}]/gu, '')].slice(0, 4).join('').toUpperCase()}-${cutoff}-${Store.nextStatementSequence(firm)}`;

  const entries = statement.lines.map((l, i) => ({
    seq: i + 1, entryDate: l.date, voucherType: l.voucherType, voucherNumber: l.voucherNo, description: l.voucherType,
    debitPaise: Math.round(l.debit * 100), creditPaise: Math.round(l.credit * 100), runningBalancePaise: Math.round(l.balance * 100),
  }));
  const openingBalancePaise = Math.round(statement.opening * 100);
  const closingBalancePaise = Math.round(statement.closing * 100);
  const contentForHash = canonicalize({
    firm, retailerLedgerName, cutoffDate: cutoff, periodStart: from, openingBalancePaise, closingBalancePaise,
    totalDebitPaise: Math.round(statement.totalDebit * 100), totalCreditPaise: Math.round(statement.totalCredit * 100),
    entries: entries.map((e) => ({ ...e })),
  });
  const contentHash = sha256Hex(contentForHash);

  const snapshot = {
    statementNumber, firm, retailerLedgerName, retailerId, periodStart: from, periodEnd: cutoff, cutoffDate: cutoff, cutoffTime,
    sourceSyncCapturedAt: freshness.capturedAt, sourceSyncAgeHours: freshness.hours,
    openingBalancePaise, closingBalancePaise, totalDebitPaise: Math.round(statement.totalDebit * 100), totalCreditPaise: Math.round(statement.totalCredit * 100),
    entryCount: entries.length, contentHash, generatedBy: generatedBy || 'system', generatedAt: now.toISOString(),
    supersedesId: supersedesId || null, staleOverrideReason: stale ? staleOverrideReason : null,
  };

  return {
    ok: true, snapshot, entries, staleSyncHours: freshness.hours,
    pdfInput: { statementNumber, firm, retailerLedgerName, cutoff, cutoffTime, from, statement, staleWarning: stale },
  };
}

export async function generateSnapshotPdf(pdfInput) {
  const pdfBytes = await buildStatementPdfBytes(pdfInput);
  return { pdfBytes, filename: `${pdfInput.statementNumber}.pdf`, contentType: 'application/pdf' };
}
