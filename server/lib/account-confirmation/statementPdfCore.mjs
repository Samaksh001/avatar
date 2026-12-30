import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { brandText } from '../companyProfileCore.mjs';

const MONEY = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const PAGE_WIDTH = 595.28; 
const PAGE_HEIGHT = 841.89;
const MARGIN = 42;

function hex(h) {
  const n = parseInt(h.replace('#', ''), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}
const COLOR = {
  titleGreen: hex('#173c32'), grayText: hex('#4b5563'), darkText: hex('#111827'),
  boxBg: hex('#f4f7f5'), boxBorder: hex('#d7e1dc'), boxLabel: hex('#52645d'), boxValue: hex('#10251f'),
  white: hex('#ffffff'), rowText: hex('#1f2937'), rowLine: hex('#e5e7eb'), footerGray: hex('#6b7280'), warnAmber: hex('#b45309'),
};

export async function buildStatementPdfBytes({ statementNumber, firm, retailerLedgerName, cutoff, cutoffTime, from, statement, staleWarning }) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Account Statement ${statementNumber}`);
  pdf.setAuthor(brandText('Avatar Business Intelligence'));
  const helv = await pdf.embedFont(StandardFonts.Helvetica);
  const helvBold = await pdf.embedFont(StandardFonts.HelveticaBold);

  let page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  const text = (str, x, yTop, { font = helv, size = 9, color = COLOR.rowText, width, align } = {}) => {
    const w = width != null ? font.widthOfTextAtSize(String(str), size) : 0;
    const drawX = align === 'right' && width != null ? x + width - w : x;
    page.drawText(String(str), { x: drawX, y: PAGE_HEIGHT - yTop, size, font, color });
  };

  text(brandText('Avatar Account Confirmation Statement'), MARGIN, MARGIN + 14, { font: helvBold, size: 16, color: COLOR.titleGreen });
  text(`Statement ID: ${statementNumber}`, MARGIN, MARGIN + 30, { size: 9, color: COLOR.grayText });
  let yTop = MARGIN + 48;
  text(retailerLedgerName, MARGIN, yTop, { font: helvBold, size: 12, color: COLOR.darkText });
  yTop += 16;
  for (const line of [`Company: ${firm}`, `Statement period: ${from} to ${cutoff}`, `Statement as of: ${cutoff} ${cutoffTime}`, 'Transactions after this cutoff are not included.']) {
    text(line, MARGIN, yTop, { size: 9, color: COLOR.grayText });
    yTop += 11;
  }
  if (staleWarning) {
    yTop += 4;
    text('NOTE: Source data freshness could not be fully verified at generation time — see internal record.', MARGIN, yTop, { font: helvBold, size: 8, color: COLOR.warnAmber });
    yTop += 10;
  }
  yTop += 10;

  const boxes = [['Opening', statement.opening], ['Total Debit', statement.totalDebit], ['Total Credit', statement.totalCredit], ['Closing (Amount Payable)', statement.closing]];
  const boxY = yTop;
  for (let i = 0; i < boxes.length; i += 1) {
    const x = MARGIN + i * 132;
    page.drawRectangle({ x, y: PAGE_HEIGHT - boxY - 44, width: 125, height: 44, color: COLOR.boxBg, borderColor: COLOR.boxBorder, borderWidth: 1 });
    text(boxes[i][0], x + 8, boxY + 14, { size: 8, color: COLOR.boxLabel });
    text(MONEY.format(boxes[i][1]), x + 8, boxY + 33, { font: helvBold, size: 10, color: COLOR.boxValue, width: 109, align: 'right' });
  }
  let y = boxY + 44 + 12;

  const drawHeaderRow = () => {
    page.drawRectangle({ x: MARGIN, y: PAGE_HEIGHT - y - 20, width: 512, height: 20, color: COLOR.titleGreen });
    text('DATE', 47, y + 14, { font: helvBold, size: 7.5, color: COLOR.white, width: 48 });
    text('TYPE / NUMBER', 98, y + 14, { font: helvBold, size: 7.5, color: COLOR.white, width: 150 });
    text('DEBIT', 300, y + 14, { font: helvBold, size: 7.5, color: COLOR.white, width: 65, align: 'right' });
    text('CREDIT', 371, y + 14, { font: helvBold, size: 7.5, color: COLOR.white, width: 65, align: 'right' });
    text('BALANCE', 442, y + 14, { font: helvBold, size: 7.5, color: COLOR.white, width: 105, align: 'right' });
    y += 20;
  };
  const addPage = () => {
    page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    y = MARGIN;
    drawHeaderRow();
  };
  drawHeaderRow();
  for (const l of statement.lines) {
    if (y > 750) addPage();
    text(l.date || '', 47, y + 14, { size: 7.5, color: COLOR.rowText });
    const typeNo = `${l.voucherType || ''}${l.voucherNo ? ` / ${l.voucherNo}` : ''}`;
    text(typeNo.length > 40 ? `${typeNo.slice(0, 39)}…` : typeNo, 98, y + 14, { size: 7.5, color: COLOR.rowText });
    if (l.debit) text(MONEY.format(l.debit), 300, y + 14, { size: 7.5, width: 65, align: 'right' });
    if (l.credit) text(MONEY.format(l.credit), 371, y + 14, { size: 7.5, width: 65, align: 'right' });
    text(MONEY.format(l.balance), 442, y + 14, { size: 7.5, width: 105, align: 'right' });
    page.drawLine({ start: { x: 42, y: PAGE_HEIGHT - (y + 20) }, end: { x: 554, y: PAGE_HEIGHT - (y + 20) }, thickness: 0.5, color: COLOR.rowLine });
    y += 20;
  }
  if (!statement.lines.length) text('No posted transactions in this period.', 42, y + 20, { size: 9, color: COLOR.footerGray });

  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    p.drawText('Electronic account-confirmation statement. Generated from the local Tally mirror.', { x: 42, y: PAGE_HEIGHT - 800 - 8, size: 7, font: helv, color: COLOR.footerGray });
    const label = `Page ${i + 1} of ${pages.length}`;
    const w = helv.widthOfTextAtSize(label, 7);
    p.drawText(label, { x: 480 + 74 - w, y: PAGE_HEIGHT - 800 - 8, size: 7, font: helv, color: COLOR.footerGray });
  });

  return pdf.save();
}
