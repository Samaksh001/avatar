import { printable, withAnyScript } from '../utils/pdfAnyScript';
import { displayDate, inrDrCr, sumMoney } from '../utils/format';
import { profile } from '../../server/lib/companyProfileCore.mjs';

export interface StatementLine { date: string; voucherNo: string; voucherType: string; debit: number; credit: number; amount: number; balance: number; voucherId?: number; firm?: string;  narration?: string }
export interface Statement { opening: number; closing: number; totalDebit: number; totalCredit: number; lines: StatementLine[] }

const money = (n: number) => (Math.abs(n) < 0.005 ? '0.00' : Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const balance = (n: number) => inrDrCr(n, { money, zero: '0.00', nil: 0.5 });
const clean = (s: string) => printable(String(s || '').replace(/₹/g, 'Rs.')).replace(/\(\s*\)|\[\s*\]/g, '').replace(/\s{2,}/g, ' ').trim();

export interface SalesPdfLine { date: string; no: string; type: string; amount: number }
export async function salesListPdf({ ledgerName, firmName, lines }: { ledgerName: string; firmName: string; lines: SalesPdfLine[] }): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const doc = withAnyScript(await PDFDocument.create());
  doc.setTitle(clean(`Bills - ${ledgerName}`));
  doc.setAuthor(clean(firmName || profile().app.name));
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28, H = 841.89, M = 40;
  const ink = rgb(0.16, 0.12, 0.2), soft = rgb(0.42, 0.38, 0.46), rule = rgb(0.85, 0.83, 0.88), plum = rgb(0.48, 0.28, 0.53);
  const col = { date: M + 4, no: M + 80, type: M + 190, amtR: W - M - 4 };
  const sorted = [...lines].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const total = sorted.reduce((s, l) => s + (Number(l.amount) || 0), 0);
  const dates = sorted.map((l) => l.date).filter(Boolean).sort();

  let page = doc.addPage([W, H]);
  const pages = [page];
  let y = H - M;
  const text = (s: string, x: number, yy: number, size = 9.5, f = font, color = ink) => page.drawText(clean(s), { x, y: yy, size, font: f, color });
  const right = (s: string, xr: number, yy: number, size = 9.5, f = font, color = ink) => { const t = clean(s); page.drawText(t, { x: xr - f.widthOfTextAtSize(t, size), y: yy, size, font: f, color }); };
  const fit = (s: string, width: number, size = 9.5) => { let t = clean(s); while (t.length > 1 && font.widthOfTextAtSize(t, size) > width) t = t.slice(0, -2); return t; };

  text(firmName || 'Bills', M, y - 4, 16, bold, plum);
  y -= 24;
  text('Bills', M, y, 11, font, soft);
  if (dates.length) right(`${displayDate(dates[0])} to ${displayDate(dates[dates.length - 1])}`, W - M, y, 10, font, soft);
  y -= 22;
  text(ledgerName, M, y, 13.5, bold);
  y -= 18;
  text(`${sorted.length} bill${sorted.length === 1 ? '' : 's'}  ·  Total Rs. ${money(total)}`, M, y, 10.5, bold, ink);
  y -= 24;

  const header = () => {
    page.drawRectangle({ x: M, y: y - 6, width: W - 2 * M, height: 20, color: rgb(0.93, 0.91, 0.95) });
    text('Date', col.date, y, 9, bold); text('Bill no.', col.no, y, 9, bold); text('Type', col.type, y, 9, bold); right('Amount (Rs.)', col.amtR, y, 9, bold);
    y -= 20;
  };
  header();
  for (const l of sorted) {
    if (y < M + 40) { page = doc.addPage([W, H]); pages.push(page); y = H - M; text(`${ledgerName} - continued`, M, y, 10, bold, soft); y -= 22; header(); }
    text(displayDate(l.date), col.date, y);
    text(fit(l.no || '-', col.type - col.no - 8), col.no, y);
    text(fit(l.type || 'Sale', col.amtR - col.type - 90), col.type, y);
    right(money(l.amount), col.amtR, y);
    page.drawLine({ start: { x: M, y: y - 5 }, end: { x: W - M, y: y - 5 }, thickness: 0.3, color: rule });
    y -= 16;
  }
  if (y < M + 50) { page = doc.addPage([W, H]); pages.push(page); y = H - M; }
  y -= 6;
  text('Total', col.type, y, 10.5, bold);
  right(money(total), col.amtR, y, 10.5, bold);

  const made = new Date().toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  pages.forEach((p, i) => p.drawText(clean(`Made on ${made}  ·  Page ${i + 1} of ${pages.length}`), { x: M, y: 22, size: 8, font, color: soft }));
  return doc.save();
}

export async function statementPdf({ ledgerName, firmName, from, to, statement }: { ledgerName: string; firmName: string; from: string; to: string; statement: Statement }): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const doc = withAnyScript(await PDFDocument.create());
  doc.setTitle(clean(`Statement - ${ledgerName}`));
  doc.setAuthor(clean(firmName || profile().app.name));
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28, H = 841.89, M = 40;
  const ink = rgb(0.16, 0.12, 0.2), soft = rgb(0.42, 0.38, 0.46), line = rgb(0.85, 0.83, 0.88), plum = rgb(0.48, 0.28, 0.53);
  const col = { date: M, part: M + 70, debitR: M + 330, creditR: M + 415, balR: W - M };

  let page = doc.addPage([W, H]);
  let y = H - M;
  const pages = [page];
  const text = (s: string, x: number, yy: number, size = 9.5, f = font, color = ink) => page.drawText(clean(s), { x, y: yy, size, font: f, color });
  const right = (s: string, xr: number, yy: number, size = 9.5, f = font, color = ink) => {
    const t = clean(s); page.drawText(t, { x: xr - f.widthOfTextAtSize(t, size), y: yy, size, font: f, color });
  };
  const fit = (s: string, width: number, size = 9.5) => {
    let t = clean(s);
    while (t.length > 1 && font.widthOfTextAtSize(t, size) > width) t = t.slice(0, -2) + '…';
    return t.replace(/…$/, '...');
  };

  text(firmName || 'Account statement', M, y - 4, 16, bold, plum);
  y -= 24;
  text('Account statement', M, y, 11, font, soft);
  right(`${displayDate(from)} to ${displayDate(to)}`, W - M, y, 10, font, soft);
  y -= 22;
  text(ledgerName, M, y, 13.5, bold);
  y -= 22;

  const boxH = 46, boxW = (W - 2 * M) / 4;
  const sums: [string, string][] = [
    ['Opening balance', balance(statement.opening)],
    ['Bills (Dr)', money(statement.totalDebit)],
    ['Payments (Cr)', money(statement.totalCredit)],
    ['Closing balance', balance(statement.closing)],
  ];
  sums.forEach(([label, value], i) => {
    const x = M + i * boxW;
    page.drawRectangle({ x: x + (i ? 4 : 0), y: y - boxH, width: boxW - 4, height: boxH, color: rgb(0.97, 0.96, 0.98), borderColor: line, borderWidth: 0.6 });
    text(label, x + 10, y - 16, 8.5, font, soft);
    text(`Rs. ${value}`, x + 10, y - 34, 10.5, bold, i === 3 && statement.closing < -0.5 ? rgb(0.7, 0.15, 0.15) : ink);
  });
  y -= boxH + 22;

  const header = () => {
    page.drawRectangle({ x: M, y: y - 6, width: W - 2 * M, height: 20, color: rgb(0.93, 0.91, 0.95) });
    text('Date', col.date + 4, y, 9, bold);
    text('Particulars', col.part, y, 9, bold);
    right('Debit', col.debitR, y, 9, bold);
    right('Credit', col.creditR, y, 9, bold);
    right('Balance', col.balR - 4, y, 9, bold);
    y -= 20;
  };
  header();

  const opening = statement.lines.length ? statement.lines[0].balance - statement.lines[0].amount : statement.opening;
  text('Opening balance', col.part, y, 9.5, font, soft);
  right(balance(opening), col.balR - 4, y);
  y -= 16;

  for (const l of statement.lines) {
    if (y < M + 40) {
      page = doc.addPage([W, H]); pages.push(page); y = H - M;
      text(clean(`${ledgerName} - continued`), M, y, 10, bold, soft); y -= 22;
      header();
    }
    text(displayDate(l.date), col.date + 4, y);
    page.drawText(fit([l.voucherType, l.voucherNo].filter(Boolean).join(' ') || 'Entry', col.debitR - col.part - 60), { x: col.part, y, size: 9.5, font, color: ink });
    if (l.debit) right(money(l.debit), col.debitR, y);
    if (l.credit) right(money(l.credit), col.creditR, y);
    right(balance(l.balance), col.balR - 4, y);
    page.drawLine({ start: { x: M, y: y - 5 }, end: { x: W - M, y: y - 5 }, thickness: 0.3, color: line });
    y -= 16;
  }
  if (y < M + 50) { page = doc.addPage([W, H]); pages.push(page); y = H - M; }
  y -= 6;
  text('Closing balance', col.part, y, 10.5, bold);
  right(balance(statement.closing), col.balR - 4, y, 10.5, bold);
  y -= 28;
  text('Please check this statement and confirm. Thank you.', M, y, 9.5, font, soft);

  const made = new Date().toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  pages.forEach((p, i) => {
    const footer = clean(`Made on ${made}  ·  Page ${i + 1} of ${pages.length}`);
    p.drawText(footer, { x: M, y: 22, size: 8, font, color: soft });
  });
  return doc.save();
}

export interface OrderPdfLine { name: string; qty: number; unit?: string | null; rate: number; amount: number; wrote?: string | null }

export function salesmanWords(note?: string | null): string | null {
  const m = /Salesman wrote "([^"]*)"/.exec(String(note || ''));
  return m ? m[1].replace(/\s*›\s*/g, ' / ').trim() || null : null;
}
export function salesmanNoteOf(history?: Array<{ note?: string | null }> | null): string | null {
  const notes = (history || []).map((h) => /^Salesman's note:\s*([\s\S]*)$/.exec(String(h?.note || ''))?.[1]?.trim()).filter(Boolean) as string[];
  return notes.length ? notes[notes.length - 1] : null;
}
export const ORDER_OPEN_STATUSES = new Set(['Draft', 'Submitted', 'Payment Hold', 'Shortage Pending']);
export async function orderPdf({ firmName, orderNo, orderDate, retailer, salesman, status, lines, total, salesmanNote, heading = 'Order', note = 'This is the order as placed. The bill follows once the order is approved and may differ from it.' }: {
  firmName: string; orderNo: string; orderDate: string; retailer: string; salesman?: string | null; status?: string; lines: OrderPdfLine[]; total: number; salesmanNote?: string | null; heading?: string; note?: string;
}): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const doc = withAnyScript(await PDFDocument.create());
  doc.setTitle(clean(`${heading} ${orderNo} - ${retailer}`));
  doc.setAuthor(clean(firmName || profile().app.name));
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28, H = 841.89, M = 40;
  const ink = rgb(0.16, 0.12, 0.2), soft = rgb(0.42, 0.38, 0.46), rule = rgb(0.85, 0.83, 0.88), plum = rgb(0.48, 0.28, 0.53);
  const col = { no: M + 4, item: M + 28, qtyR: M + 345, rateR: M + 425, amtR: W - M - 4 };

  let page = doc.addPage([W, H]);
  const pages = [page];
  let y = H - M;
  const text = (s: string, x: number, yy: number, size = 9.5, f = font, color = ink) => page.drawText(clean(s), { x, y: yy, size, font: f, color });
  const right = (s: string, xr: number, yy: number, size = 9.5, f = font, color = ink) => { const t = clean(s); page.drawText(t, { x: xr - f.widthOfTextAtSize(t, size), y: yy, size, font: f, color }); };
  const fit = (s: string, width: number, size = 9.5) => { let t = clean(s); while (t.length > 1 && font.widthOfTextAtSize(t, size) > width) t = t.slice(0, -2); return t; };

  text(firmName || 'Order', M, y - 4, 16, bold, plum);
  y -= 24;
  text(`${heading} ${orderNo}`, M, y, 11, font, soft);
  right(orderDate, W - M, y, 10, font, soft);
  y -= 22;
  text(retailer, M, y, 13.5, bold);
  y -= 17;
  text([status ? `Status: ${status}` : '', salesman ? `Salesman: ${salesman}` : ''].filter(Boolean).join('   ·   '), M, y, 9.5, font, soft);
  y -= 26;

  const header = () => {
    page.drawRectangle({ x: M, y: y - 6, width: W - 2 * M, height: 20, color: rgb(0.93, 0.91, 0.95) });
    text('#', col.no, y, 9, bold); text('Item', col.item, y, 9, bold); right('Qty', col.qtyR, y, 9, bold); right('Rate', col.rateR, y, 9, bold); right('Amount (Rs.)', col.amtR, y, 9, bold);
    y -= 20;
  };
  header();
  lines.forEach((l, i) => {
    if (y < M + 40) { page = doc.addPage([W, H]); pages.push(page); y = H - M; text(`${heading} ${orderNo} - continued`, M, y, 10, bold, soft); y -= 22; header(); }
    text(String(i + 1), col.no, y);
    text(fit(l.name, col.qtyR - col.item - 50), col.item, y);
    right(`${Number(l.qty || 0).toLocaleString('en-IN')}${l.unit ? ` ${l.unit}` : ''}`, col.qtyR, y);
    right(money(l.rate), col.rateR, y);
    right(money(l.amount), col.amtR, y);
    if (l.wrote) { y -= 11; text(fit(`Salesman wrote: ${l.wrote}`, W - 2 * M - 30, 8), col.item, y, 8, font, soft); }
    page.drawLine({ start: { x: M, y: y - 5 }, end: { x: W - M, y: y - 5 }, thickness: 0.3, color: rule });
    y -= 16;
  });
  if (y < M + 60) { page = doc.addPage([W, H]); pages.push(page); y = H - M; }
  y -= 6;
  text(`Total (${lines.length} item${lines.length === 1 ? '' : 's'})`, col.item, y, 10.5, bold);
  right(money(total), col.amtR, y, 10.5, bold);
  y -= 28;
  const said = clean(String(salesmanNote || '')).replace(/\s+/g, ' ').trim();
  if (said) {
    const width = W - 2 * M; const rows: string[] = []; let cur = '';
    for (const word of said.split(' ')) { const next = cur ? `${cur} ${word}` : word; if (cur && font.widthOfTextAtSize(next, 9.5) > width) { rows.push(cur); cur = word; } else cur = next; }
    if (cur) rows.push(cur);
    if (y < M + 40 + rows.length * 13) { page = doc.addPage([W, H]); pages.push(page); y = H - M; }
    text("Salesman's note", M, y, 10, bold);
    y -= 14;
    for (const r of rows) { text(fit(r, width), M, y, 9.5, font, ink); y -= 13; }
    y -= 10;
  }
  const written = lines.map((l) => l.wrote).filter(Boolean) as string[];
  if (written.length) {
    if (y < M + 40 + written.length * 12) { page = doc.addPage([W, H]); pages.push(page); y = H - M; }
    text('What the salesman wrote', M, y, 10, bold);
    y -= 14;
    for (const w of written) { text(fit(w, W - 2 * M), M, y, 9, font, soft); y -= 12; }
    y -= 10;
  }
  if (note) text(note, M, y, 9, font, soft);

  const made = new Date().toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  pages.forEach((p, i) => p.drawText(clean(`Made on ${made}  ·  Page ${i + 1} of ${pages.length}`), { x: M, y: 22, size: 8, font, color: soft }));
  return doc.save();
}

export interface ShortagePdfLine { bill: string; date: string; item: string; ordered: number; sent: number; short: number; value: number | null } 
export async function shortagePdf({ firmName, retailer, lines }: { firmName: string; retailer: string; lines: ShortagePdfLine[] }): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const doc = withAnyScript(await PDFDocument.create());
  doc.setTitle(clean(`Items still to come - ${retailer}`));
  doc.setAuthor(clean(firmName || profile().app.name));
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28, H = 841.89, M = 40;
  const ink = rgb(0.16, 0.12, 0.2), soft = rgb(0.42, 0.38, 0.46), rule = rgb(0.85, 0.83, 0.88), plum = rgb(0.48, 0.28, 0.53);
  const col = { item: M + 4, ordR: M + 330, sentR: M + 385, shortR: M + 440, valR: W - M - 4 };
  const bills = new Map<string, ShortagePdfLine[]>();
  for (const l of lines) { const list = bills.get(l.bill) || []; list.push(l); bills.set(l.bill, list); }
  const total = sumMoney(lines.map((l) => l.value));
  const showMoney = total !== null;

  let page = doc.addPage([W, H]);
  const pages = [page];
  let y = H - M;
  const text = (s: string, x: number, yy: number, size = 9.5, f = font, color = ink) => page.drawText(clean(s), { x, y: yy, size, font: f, color });
  const right = (s: string, xr: number, yy: number, size = 9.5, f = font, color = ink) => { const t = clean(s); page.drawText(t, { x: xr - f.widthOfTextAtSize(t, size), y: yy, size, font: f, color }); };
  const fit = (s: string, width: number, size = 9.5) => { let t = clean(s); while (t.length > 1 && font.widthOfTextAtSize(t, size) > width) t = t.slice(0, -2); return t; };
  const qty = (n: number) => (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-IN');
  const newPage = () => { page = doc.addPage([W, H]); pages.push(page); y = H - M; text(`${retailer} - continued`, M, y, 10, bold, soft); y -= 22; };

  text(firmName || 'Items still to come', M, y - 4, 16, bold, plum);
  y -= 24;
  text('Items still to come', M, y, 11, font, soft);
  y -= 22;
  text(retailer, M, y, 13.5, bold);
  y -= 18;
  text(`${lines.length} item${lines.length === 1 ? '' : 's'} on ${bills.size} bill${bills.size === 1 ? '' : 's'}${showMoney ? `  ·  Value Rs. ${money(total || 0)}` : ''}`, M, y, 10.5, bold);
  y -= 26;

  for (const [bill, list] of bills) {
    if (y < M + 80) newPage();
    page.drawRectangle({ x: M, y: y - 6, width: W - 2 * M, height: 20, color: rgb(0.93, 0.91, 0.95) });
    text(`Bill ${bill}${list[0].date ? `  ·  ${list[0].date}` : ''}`, col.item, y, 9.5, bold);
    right('Ordered', col.ordR, y, 8.5, bold); right('Sent', col.sentR, y, 8.5, bold); right('Short', col.shortR, y, 8.5, bold); if (showMoney) right('Value (Rs.)', col.valR, y, 8.5, bold);
    y -= 20;
    for (const l of list) {
      if (y < M + 40) newPage();
      text(fit(l.item, col.ordR - col.item - 60), col.item, y);
      right(qty(l.ordered), col.ordR, y); right(qty(l.sent), col.sentR, y); right(qty(l.short), col.shortR, y, 9.5, bold); if (showMoney) right(money(l.value || 0), col.valR, y);
      page.drawLine({ start: { x: M, y: y - 5 }, end: { x: W - M, y: y - 5 }, thickness: 0.3, color: rule });
      y -= 16;
    }
    y -= 10;
  }
  if (y < M + 50) newPage();
  text('These items were on your order but did not go with the bill.', M, y, 9, font, soft);

  const made = new Date().toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  pages.forEach((p, i) => p.drawText(clean(`Made on ${made}  ·  Page ${i + 1} of ${pages.length}`), { x: M, y: 22, size: 8, font, color: soft }));
  return doc.save();
}
