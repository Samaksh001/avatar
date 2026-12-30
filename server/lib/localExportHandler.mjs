import fs from 'node:fs';
import path from 'node:path';
import { DATA_ROOT } from '../appPaths.mjs';
import * as CustomerDocuments from './customerDocuments.mjs';
import * as CustomerOps from './customerOperationsStore.mjs';
import * as StatementService from './account-confirmation/statementSnapshotService.mjs';
import * as AcctStore from './account-confirmation/accountConfirmationStore.mjs';

const SERVICE_COMPLAINT_UPLOAD_DIR = path.join(DATA_ROOT, 'uploads', 'service-complaints');

const MAX_DOWNLOAD_BYTES = 1.25 * 1024 * 1024;

function readFileBase64(filePath) {
  const stat = fs.statSync(filePath);
  if (stat.size > MAX_DOWNLOAD_BYTES) return { ok: false, error: `File is ${Math.round(stat.size / 1024 / 1024)}MB, larger than the ${MAX_DOWNLOAD_BYTES / 1024 / 1024}MB Local Action transfer limit.` };
  return { ok: true, contentBase64: fs.readFileSync(filePath).toString('base64') };
}

export async function defaultExportHandler(payload, { actor } = {}) {
  const { reportKey, parameters = {} } = payload;
  switch (reportKey) {
    case 'customer-operations-document-generate': {
      const r = await CustomerDocuments.generateOperationalPdf({ firm: parameters.firm, kind: parameters.kind, entityId: parameters.entityId, author: parameters.author || actor });
      if (!r.ok) return { ok: false, error: r.error };
      return { ok: true, documentId: r.id, filename: r.filename, kind: r.kind };
    }
    case 'customer-operations-document-download': {
      const doc = CustomerDocuments.getOperationalDocument({ firm: parameters.firm, id: parameters.id });
      if (!doc) return { ok: false, error: 'Document not found.' };
      const read = readFileBase64(doc.file_path);
      if (!read.ok) return read;
      return { ok: true, filename: doc.filename, contentType: 'application/pdf', contentBase64: read.contentBase64 };
    }
    case 'customer-operations-complaint-attachment-download': {
      const attachment = CustomerOps.complaintAttachment(parameters.firm, parameters.id);
      if (!attachment) return { ok: false, error: 'Attachment not found.' };
      const read = readFileBase64(path.join(SERVICE_COMPLAINT_UPLOAD_DIR, attachment.storage_path));
      if (!read.ok) return read;
      return { ok: true, filename: attachment.filename, contentType: attachment.mime_type || 'application/octet-stream', contentBase64: read.contentBase64 };
    }
    case 'account-confirmation-snapshot-generate': {
      const p = parameters;
      const r = await StatementService.generateSnapshot({
        firm: p.firm, retailerLedgerName: p.retailerLedgerName, cutoffDate: p.cutoffDate, periodStart: p.periodStart,
        generatedBy: p.generatedBy || actor, forceStale: p.forceStale, staleOverrideReason: p.staleOverrideReason, supersedesId: p.supersedesId,
      });
      if (!r.ok) return { ok: false, error: r.error };
      const row = AcctStore.getSnapshot(r.snapshotId);
      const entries = AcctStore.listEntries(r.snapshotId);
      const read = readFileBase64(row.pdf_path);
      if (!read.ok) return read;
      return {
        ok: true,
        snapshot: {
          statementNumber: row.statement_number, firm: row.firm, retailerLedgerName: row.retailer_ledger_name, retailerId: row.retailer_id,
          periodStart: row.period_start, periodEnd: row.period_end, cutoffDate: row.cutoff_date, cutoffTime: row.cutoff_time,
          sourceSyncCapturedAt: row.source_sync_captured_at, sourceSyncAgeHours: row.source_sync_age_hours,
          openingBalancePaise: row.opening_balance_paise, closingBalancePaise: row.closing_balance_paise,
          totalDebitPaise: row.total_debit_paise, totalCreditPaise: row.total_credit_paise, entryCount: row.entry_count,
          contentHash: row.content_hash, pdfHash: row.pdf_hash, generatedBy: row.generated_by, generatedAt: row.generated_at,
          supersedesId: row.supersedes_id, staleOverrideReason: row.stale_override_reason,
        },
        entries: entries.map((e) => ({
          seq: e.seq, entryDate: e.entry_date, voucherType: e.voucher_type, voucherNumber: e.voucher_number, description: e.description,
          debitPaise: e.debit_paise, creditPaise: e.credit_paise, runningBalancePaise: e.running_balance_paise,
        })),
        filename: `${row.statement_number}.pdf`, contentType: 'application/pdf', contentBase64: read.contentBase64,
      };
    }
    default:
      return { ok: false, error: `Unsupported local export reportKey: ${reportKey}` };
  }
}
