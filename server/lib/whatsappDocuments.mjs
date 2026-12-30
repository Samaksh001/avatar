import fs from 'node:fs';
import path from 'node:path';
import { brandText } from './companyProfileCore.mjs';
import PDFDocument from 'pdfkit';
import { withHindi } from './pdfHindi.mjs';
import { loadSettings } from '../config.mjs';
import * as Warehouse from './warehouseRuntime.mjs';
import * as Reports from './reports.mjs';
import * as Store from './whatsappStore.mjs';
import { statementPreview } from './whatsappDocumentsCore.mjs';

export { statementPreview };

const MONEY = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function safeName(value) {
  return String(value || 'statement')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90) || 'statement';
}

function documentRoot() {
  const { dataPath } = loadSettings();
  return path.join(path.dirname(dataPath), 'whatsapp-documents');
}

function drawMoney(doc, value, x, y, width, options = {}) {
  doc.text(MONEY.format(Number(value || 0)), x, y, { width, align: 'right', ...options });
}

function addStatementPageHeader(doc, data) {
  doc.fillColor('#173c32').font('Helvetica-Bold').fontSize(18).text(brandText('Avatar Account Statement'));
  doc.moveDown(0.35);
  doc.fillColor('#111827').fontSize(11).text(data.retailerLedgerName);
  doc.font('Helvetica').fontSize(9).fillColor('#4b5563')
    .text(`Company: ${data.firm}`)
    .text(`Period: ${data.periodFrom} to ${data.periodTo}`);
  doc.moveDown(0.6);
}

function addTotals(doc, data) {
  const y = doc.y;
  const boxes = [
    ['Opening', data.opening],
    ['Debit', data.totalDebit],
    ['Credit', data.totalCredit],
    ['Closing', data.closing],
  ];
  const width = 125;
  for (let i = 0; i < boxes.length; i += 1) {
    const x = 42 + i * 132;
    doc.roundedRect(x, y, width, 44, 3).fillAndStroke('#f4f7f5', '#d7e1dc');
    doc.fillColor('#52645d').font('Helvetica').fontSize(8).text(boxes[i][0], x + 8, y + 7);
    doc.fillColor('#10251f').font('Helvetica-Bold').fontSize(10);
    drawMoney(doc, boxes[i][1], x + 8, y + 23, width - 16);
  }
  doc.y = y + 56;
}

function addTableHeader(doc, y) {
  doc.rect(42, y, 512, 20).fill('#173c32');
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(7.5);
  doc.text('DATE', 47, y + 6, { width: 48 });
  doc.text('TYPE / NUMBER', 98, y + 6, { width: 118 });
  doc.text('DEBIT', 300, y + 6, { width: 65, align: 'right' });
  doc.text('CREDIT', 371, y + 6, { width: 65, align: 'right' });
  doc.text('BALANCE', 442, y + 6, { width: 105, align: 'right' });
  return y + 20;
}

function addFooter(doc) {
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i += 1) {
    doc.switchToPage(i);
    doc.font('Helvetica').fontSize(7).fillColor('#6b7280')
      .text('Read-only statement generated from the local Tally mirror. Verify against Tally for statutory use.',
        42, 790, { width: 440 });
    doc.text(`Page ${i + 1} of ${range.count}`, 485, 790, { width: 70, align: 'right' });
  }
}

export async function generateStatementPdf({
  conversationId,
  identity,
  from,
  to,
  author = 'system',
}) {
  const data = statementPreview({ identity, from, to });
  const companyDir = path.join(documentRoot(), safeName(identity.firm), 'statements');
  fs.mkdirSync(companyDir, { recursive: true });
  const filename = `${safeName(identity.retailerLedgerName)}-${data.periodFrom}-${data.periodTo}-${Date.now()}.pdf`;
  const filePath = path.join(companyDir, filename);

  await new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 42, bufferPages: true, info: {
      Title: `Account statement - ${data.retailerLedgerName}`,
      Author: brandText('Avatar Business Intelligence'),
    } });
    withHindi(doc);
    const output = fs.createWriteStream(filePath, { flags: 'wx' });
    output.on('finish', resolve);
    output.on('error', reject);
    doc.on('error', reject);
    doc.pipe(output);

    addStatementPageHeader(doc, data);
    addTotals(doc, data);
    let y = addTableHeader(doc, doc.y);
    doc.font('Helvetica').fontSize(7.5);
    for (const line of data.lines) {
      if (y > 760) {
        doc.addPage();
        addStatementPageHeader(doc, data);
        y = addTableHeader(doc, doc.y);
      }
      if (Math.floor((y - 20) / 22) % 2 === 1) doc.rect(42, y, 512, 22).fill('#f8faf9');
      doc.fillColor('#1f2937').font('Helvetica').fontSize(7.5);
      doc.text(line.date || '', 47, y + 7, { width: 48 });
      doc.text(`${line.voucherType || ''}${line.voucherNo ? ` / ${line.voucherNo}` : ''}`, 98, y + 7, {
        width: 194,
        ellipsis: true,
      });
      if (line.debit) drawMoney(doc, line.debit, 300, y + 7, 65);
      if (line.credit) drawMoney(doc, line.credit, 371, y + 7, 65);
      drawMoney(doc, line.balance, 442, y + 7, 105);
      doc.moveTo(42, y + 22).lineTo(554, y + 22).strokeColor('#e5e7eb').stroke();
      y += 22;
    }
    if (!data.lines.length) {
      doc.fillColor('#6b7280').fontSize(9).text('No posted transactions in this period.', 42, y + 14);
    }
    addFooter(doc);
    doc.end();
  });

  const documentId = Store.addDocument({
    conversationId,
    firm: identity.firm,
    retailerLedgerId: identity.retailerLedgerId,
    retailerLedgerName: identity.retailerLedgerName,
    kind: 'ledger_statement',
    periodFrom: data.periodFrom,
    periodTo: data.periodTo,
    filename,
    filePath,
    status: 'generated',
    author,
  });
  return { ok: true, documentId, filename, filePath, data };
}

export function getDocumentForDownload(id) {
  const row = Store.getDocument(id);
  if (!row) return null;
  const root = path.resolve(documentRoot());
  const resolved = path.resolve(row.file_path);
  if (!resolved.startsWith(`${root}${path.sep}`) || !fs.existsSync(resolved)) return null;
  return { ...row, file_path: resolved };
}
