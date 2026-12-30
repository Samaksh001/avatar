import crypto from 'node:crypto';
import { brandText } from '../companyProfileCore.mjs';
import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import { withHindi } from '../pdfHindi.mjs';
import { resolveWarehouses } from '../warehouse.mjs';
import { ledgerStatement } from '../reports.mjs';
import { loadSettings } from '../../config.mjs';
import { encodeRetailerId } from '../retailer360.mjs';
import * as Store from './accountConfirmationStore.mjs';
import { syncFreshnessHours, staleSyncRefusal, getSnapshotWithEntries, listSnapshotsForRetailer } from './statementReadCore.mjs';
export { syncFreshnessHours, getSnapshotWithEntries, listSnapshotsForRetailer };

const MONEY = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function fyStartFor(dateObj) {
  const y = dateObj.getMonth() >= 3 ? dateObj.getFullYear() : dateObj.getFullYear() - 1;
  return `${y}0401`;
}
function safeName(v) { return String(v || 'statement').replace(/[<>:"/\\|?*\x00-\x1F]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 90) || 'statement'; }
function documentRoot() {
  const { dataPath } = loadSettings();
  return path.join(path.dirname(dataPath), 'account-confirmation-statements');
}

function canonicalize(obj) {
  return JSON.stringify(sortKeysDeep(obj));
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
function sha256(str) { return crypto.createHash('sha256').update(str, 'utf-8').digest('hex'); }

export async function generateSnapshot({ firm, retailerLedgerName, cutoffDate, periodStart, generatedBy, forceStale, staleOverrideReason, supersedesId }) {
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
  const contentHash = sha256(contentForHash);

  const snapshotId = Store.insertSnapshot({
    statementNumber, firm, retailerLedgerName, retailerId, periodStart: from, periodEnd: cutoff, cutoffDate: cutoff, cutoffTime,
    sourceSyncCapturedAt: freshness.capturedAt, sourceSyncAgeHours: freshness.hours,
    openingBalancePaise, closingBalancePaise, totalDebitPaise: Math.round(statement.totalDebit * 100), totalCreditPaise: Math.round(statement.totalCredit * 100),
    entryCount: entries.length, contentHash, generatedBy: generatedBy || 'system', generatedAt: now.toISOString(),
    supersedesId: supersedesId || null, staleOverrideReason: stale ? staleOverrideReason : null,
  });
  Store.insertEntries(snapshotId, entries);

  const pdf = await renderPdf({ statementNumber, firm, retailerLedgerName, cutoff, cutoffTime, from, statement, staleWarning: stale });
  Store.updateSnapshotPdfMeta(snapshotId, pdf.filePath, pdf.hash);
  return { ok: true, snapshotId, statementNumber, contentHash, staleSyncHours: freshness.hours, pdfPath: pdf.filePath, pdfHash: pdf.hash };
}

async function renderPdf({ statementNumber, firm, retailerLedgerName, cutoff, cutoffTime, from, statement, staleWarning }) {
  const companyDir = path.join(documentRoot(), safeName(firm));
  fs.mkdirSync(companyDir, { recursive: true });
  const filePath = path.join(companyDir, `${statementNumber}-${safeName(retailerLedgerName)}-${Date.now()}.pdf`);

  await new Promise((resolve, reject) => {
  const doc = new PDFDocument({ size: 'A4', margin: 42, bufferPages: true, info: { Title: `Account Statement ${statementNumber}`, Author: brandText('Avatar Business Intelligence') } });
  withHindi(doc);
  const output = fs.createWriteStream(filePath, { flags: 'wx' });
  output.on('finish', resolve);
  output.on('error', reject);
  doc.on('error', reject);
  doc.pipe(output);

  doc.fillColor('#173c32').font('Helvetica-Bold').fontSize(16).text(brandText('Avatar Account Confirmation Statement'));
  doc.font('Helvetica').fontSize(9).fillColor('#4b5563').text(`Statement ID: ${statementNumber}`);
  doc.moveDown(0.3);
  doc.fillColor('#111827').font('Helvetica-Bold').fontSize(12).text(retailerLedgerName);
  doc.font('Helvetica').fontSize(9).fillColor('#4b5563')
    .text(`Company: ${firm}`)
    .text(`Statement period: ${from} to ${cutoff}`)
    .text(`Statement as of: ${cutoff} ${cutoffTime}`)
    .text('Transactions after this cutoff are not included.');
  if (staleWarning) { doc.moveDown(0.2); doc.fillColor('#b45309').font('Helvetica-Bold').fontSize(8).text('NOTE: Source data freshness could not be fully verified at generation time — see internal record.'); }
  doc.moveDown(0.5);

  const y0 = doc.y;
  const boxes = [['Opening', statement.opening], ['Total Debit', statement.totalDebit], ['Total Credit', statement.totalCredit], ['Closing (Amount Payable)', statement.closing]];
  for (let i = 0; i < boxes.length; i++) {
    const x = 42 + i * 132;
    doc.roundedRect(x, y0, 125, 44, 3).fillAndStroke('#f4f7f5', '#d7e1dc');
    doc.fillColor('#52645d').font('Helvetica').fontSize(8).text(boxes[i][0], x + 8, y0 + 7, { width: 109 });
    doc.fillColor('#10251f').font('Helvetica-Bold').fontSize(10).text(MONEY.format(boxes[i][1]), x + 8, y0 + 23, { width: 109, align: 'right' });
  }
  doc.y = y0 + 56;

  let y = doc.y;
  const header = () => {
    doc.rect(42, y, 512, 20).fill('#173c32');
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(7.5);
    doc.text('DATE', 47, y + 6, { width: 48 }); doc.text('TYPE / NUMBER', 98, y + 6, { width: 150 });
    doc.text('DEBIT', 300, y + 6, { width: 65, align: 'right' }); doc.text('CREDIT', 371, y + 6, { width: 65, align: 'right' }); doc.text('BALANCE', 442, y + 6, { width: 105, align: 'right' });
    y += 20;
  };
  header();
  doc.font('Helvetica').fontSize(7.5);
  for (const l of statement.lines) {
    if (y > 750) { doc.addPage(); y = 42; header(); }
    doc.fillColor('#1f2937').font('Helvetica').fontSize(7.5);
    doc.text(l.date || '', 47, y + 6, { width: 48 });
    doc.text(`${l.voucherType || ''}${l.voucherNo ? ` / ${l.voucherNo}` : ''}`, 98, y + 6, { width: 194, ellipsis: true });
    if (l.debit) doc.text(MONEY.format(l.debit), 300, y + 6, { width: 65, align: 'right' });
    if (l.credit) doc.text(MONEY.format(l.credit), 371, y + 6, { width: 65, align: 'right' });
    doc.text(MONEY.format(l.balance), 442, y + 6, { width: 105, align: 'right' });
    doc.moveTo(42, y + 20).lineTo(554, y + 20).strokeColor('#e5e7eb').stroke();
    y += 20;
  }
  if (!statement.lines.length) doc.fillColor('#6b7280').fontSize(9).text('No posted transactions in this period.', 42, y + 10);
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0; // the footer stands below the margin; without this it starts a new page
    doc.font('Helvetica').fontSize(7).fillColor('#6b7280').text('Electronic account-confirmation statement. Generated from the local Tally mirror.', 42, 800, { width: 400 });
    doc.text(`Page ${i + 1} of ${range.count}`, 480, 800, { width: 74, align: 'right' });
  }
  doc.end();
  });

  const hash = crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
  return { filePath, hash };
}
