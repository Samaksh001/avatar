import fs from 'node:fs';
import crypto from 'node:crypto';
import * as Store from './accountConfirmationStore.mjs';
import { verifyChain } from './auditChainCore.mjs';
export { verifyChain };

function sha256(str) { return crypto.createHash('sha256').update(str, 'utf-8').digest('hex'); }

export function verifySnapshot(snapshotId) {
  const snapshot = Store.getSnapshot(Number(snapshotId));
  if (!snapshot) return { ok: false, error: 'Snapshot not found.' };
  const entries = Store.listEntries(snapshot.id);

  const contentForHash = canonicalize({
    firm: snapshot.firm, retailerLedgerName: snapshot.retailer_ledger_name,
    cutoffDate: snapshot.cutoff_date, periodStart: snapshot.period_start,
    openingBalancePaise: snapshot.opening_balance_paise, closingBalancePaise: snapshot.closing_balance_paise,
    totalDebitPaise: snapshot.total_debit_paise, totalCreditPaise: snapshot.total_credit_paise,
    entries: entries.map((e) => ({
      seq: e.seq, entryDate: e.entry_date, voucherType: e.voucher_type, voucherNumber: e.voucher_number, description: e.description,
      debitPaise: e.debit_paise, creditPaise: e.credit_paise, runningBalancePaise: e.running_balance_paise,
    })),
  });
  const recomputedContentHash = sha256(contentForHash);
  const contentIntact = recomputedContentHash === snapshot.content_hash;

  let pdfIntact = null; let recomputedPdfHash = null;
  if (snapshot.pdf_path) {
    if (fs.existsSync(snapshot.pdf_path)) {
      recomputedPdfHash = crypto.createHash('sha256').update(fs.readFileSync(snapshot.pdf_path)).digest('hex');
      pdfIntact = recomputedPdfHash === snapshot.pdf_hash;
    } else {
      pdfIntact = false; 
    }
  }

  return {
    ok: true, snapshotId: snapshot.id, statementNumber: snapshot.statement_number,
    contentIntact, storedContentHash: snapshot.content_hash, recomputedContentHash,
    pdfIntact, storedPdfHash: snapshot.pdf_hash, recomputedPdfHash,
    fullyIntact: contentIntact && pdfIntact !== false,
  };
}

function canonicalize(obj) { return JSON.stringify(sortKeysDeep(obj)); }
function sortKeysDeep(value) {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (value && typeof value === 'object') {
    const sorted = {};
    for (const key of Object.keys(value).sort()) sorted[key] = sortKeysDeep(value[key]);
    return sorted;
  }
  return value;
}

export function getEvidenceBundle(requestId) {
  const request = Store.getRequest(Number(requestId));
  if (!request) return { ok: false, error: 'Request not found.' };
  const snapshot = Store.getSnapshot(request.snapshot_id);
  const acceptances = Store.listAcceptancesForRequest(request.id);
  const disputes = Store.listDisputes({}).filter((d) => d.request_id === request.id)
    .map((d) => ({ ...d, items: Store.listDisputeItems(d.id), attachments: Store.listAttachments(d.id) }));
  const reconciliation = Store.listReconciliationActions(request.id);
  const chain = verifyChain(request.id);
  const snapshotIntegrity = snapshot ? verifySnapshot(snapshot.id) : null;

  return {
    ok: true, request, snapshot, acceptances, disputes, reconciliation,
    auditChain: chain.events, chainIntact: chain.chainIntact,
    snapshotIntegrity,
  };
}
