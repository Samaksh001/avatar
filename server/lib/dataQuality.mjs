import * as SH from './syncHistory.mjs';
import { daysSinceYMD } from './util.mjs';

export function deriveVerdict(wh) {
  const failed = wh.batchAgg.reduce((a, b) => a + (b.failed || 0), 0);
  const status = wh.syncRun ? wh.syncRun.status : 'unknown';
  const daysBehind = wh.voucherMaxDate ? daysSinceYMD(wh.voucherMaxDate) : null;
  if (status === 'running') {
    return { code: 'SYNCING', note: 'A sync is currently in progress for this company. The sync agent mirrors data by wiping tables before reloading them, so figures may show as zero or incomplete until it finishes — this is expected, not data loss. Refresh in a minute.' };
  }
  if (status === 'failed') return { code: 'FAILED', note: 'Last sync did not complete successfully.' };
  if (status === 'partial' || failed > 0 || skippedEntities(wh).length > 0 || (daysBehind !== null && daysBehind > 2)) {
    return { code: 'REVIEW_REQUIRED', note: 'Sync had partial failures, skipped entities, or stale voucher data and should be audited. REVIEW_REQUIRED does not mean the data is wrong — it means verify before relying on it.' };
  }
  return { code: 'OK', note: 'Sync completed successfully with no skipped or failed entities detected.' };
}
export function skippedEntities(wh) {
  const out = [];
  const c = wh.counts;
  if (!c.cost_centres) out.push({ entity: 'cost_centres', reason: 'Not safely available in export — skipped. Not fatal; cost-centre reports are disabled.' });
  if (!c.cost_categories) out.push({ entity: 'cost_categories', reason: 'Not safely available in export — skipped. Not fatal.' });
  if (!c.purchase_orders) out.push({ entity: 'purchase_orders', reason: 'No purchase order data synced.' });
  if (!c.budgets) out.push({ entity: 'budgets', reason: 'No budget data synced.' });
  return out;
}
export function qualityWarnings(wh) {
  const w = [];
  const daysBehind = wh.voucherMaxDate ? daysSinceYMD(wh.voucherMaxDate) : null;
  if (daysBehind !== null && daysBehind > 2) {
    w.push(`Voucher data is ${daysBehind} day(s) behind — last available voucher is dated ${wh.voucherMaxDate}. Check "Sync History" below for the reason (often a response-size guard aborting the most recent date range before it could be saved).`);
  }
  if (wh.unmatchedLedgerNames?.length) {
    const names = wh.unmatchedLedgerNames;
    w.push(`${names.length} name(s) on bills match no ledger in Tally today, not even by Tally's ID: ${names.slice(0, 5).join(', ')}${names.length > 5 ? '...' : ''}. ${wh.ledgersArr.filter((l) => l.closingOnly).length} ledgers use Tally's own closing balance because of it.`);
  }
  if (wh.reconciliation) {
    w.push(`Sync self-check (mirror reconciliation) flagged an issue: ${wh.reconciliation.error}`);
  }
  if (wh.failedBatches && wh.failedBatches.length > 0) {
    const entities = [...new Set(wh.failedBatches.map((b) => b.entity_type))];
    w.push(`This sync had failed/partial batches for: ${entities.join(', ')}. See "Sync History" below for exact error messages.`);
  }
  const populatedTB = wh.trialBalance.filter((t) => t.debit || t.credit || t.closing).length;
  if (populatedTB < wh.trialBalance.length) w.push(`Trial Balance: ${wh.trialBalance.length} lines synced, only ${populatedTB} carry amounts — remainder are group headers.`);
  if ((wh.counts.receivables || 0) < 100) w.push(`Dedicated receivables table is sparse (${wh.counts.receivables} rows); Outstanding is derived from ledger closing balances of customer ledgers instead.`);
  const h = wh.hierarchyDiagnostics();
  const lgIncomplete = h.ledgerGroups.unresolvedParents > 0 || h.ledgerGroups.groupsWithParent === 0;
  const sgIncomplete = h.stockGroups.unresolvedParents > 0 || h.stockGroups.groupsWithParent === 0;
  if (lgIncomplete || sgIncomplete) {
    w.push('Some Tally group hierarchy data is unavailable. Fallback grouping is being used (root = direct group where the parent chain is missing).');
  }
  w.push('Customer/supplier classification is inferred from sales/purchase activity; Outstanding is derived from ledger closing-balance signs.');
  return w;
}
function buildCompanyDataQuality(wh) {
  return {
    company: wh.name, key: wh.key, dbSizeMB: Math.round((wh.sizeBytes / 1048576) * 10) / 10,
    lastSyncedAt: wh.lastSyncedAt,
    syncRun: wh.syncRun ? { status: wh.syncRun.status, startedAt: wh.syncRun.started_at, finishedAt: wh.syncRun.finished_at, type: wh.syncRun.sync_type, error: wh.syncRun.error_message } : null,
    verdict: deriveVerdict(wh),
    counts: wh.counts,
    batches: wh.batchAgg.map((b) => ({ entity: b.entity_type, raw: b.raw, parsed: b.parsed, normalized: b.normalized, saved: b.saved, failed: b.failed, splits: b.splits, batches: b.batches })),
    failedTotal: wh.batchAgg.reduce((a, b) => a + (b.failed || 0), 0),
    skipped: skippedEntities(wh),
    warnings: qualityWarnings(wh),
    hierarchy: wh.hierarchyDiagnostics(),
    coverage: (wh.syncCoverage || []).map((c) => ({
      entity: c.entity_type, status: c.status, from: c.from_date, to: c.to_date,
      records: c.record_count, error: c.error_message || null,
    })),
    coverageFailed: (wh.syncCoverage || []).filter((c) => c.status === 'failed').map((c) => c.entity_type),
    freshness: {
      voucherMinDate: wh.voucherMinDate, voucherMaxDate: wh.voucherMaxDate,
      daysBehind: wh.voucherMaxDate ? daysSinceYMD(wh.voucherMaxDate) : null,
      latestVoucherDate: wh.latestVoucherDate,
      balancesCoverTo: wh.balancesCoverTo,
    },
    failedBatchDetail: wh.failedBatches,
    reconciliation: wh.reconciliation,
    syncHistory: SH.getSyncHistory(wh.name, 20),
  };
}
const reportCache = new WeakMap();
export function getDataQualityReport(whs) {
  return { companies: whs.map((wh) => { let r = reportCache.get(wh); if (!r) { r = buildCompanyDataQuality(wh); reportCache.set(wh, r); } return { ...r }; }) };
}
export function getDataQualitySummary(whs) {
  return { companies: whs.map((wh) => ({ company: wh.name, key: wh.key, lastSyncedAt: wh.lastSyncedAt, verdict: deriveVerdict(wh) })) };
}
