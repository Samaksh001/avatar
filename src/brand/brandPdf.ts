import { printable, withAnyScript } from '../utils/pdfAnyScript';
import { displayDate } from '../utils/format';
import type { BrandBill, BrandLine } from './brandApi';

const money = (n: number) => `${n < 0 ? '-' : ''}${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const clean = (s: string) => printable(String(s || '').replace(/₹/g, 'Rs.')).replace(/\s{2,}/g, ' ').trim();

export async function brandPdf({ firm, shop, brands, heading, period, rows }: {
  firm: string; shop: string; brands: string; heading: string; period: string; rows: (BrandBill & { items: BrandLine[] })[];
}): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const doc = withAnyScript(await PDFDocument.create());
  doc.setTitle(clean(`${heading} - ${shop}`));
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28, H = 841.89, M = 40;
  const ink = rgb(0.16, 0.12, 0.2), soft = rgb(0.42, 0.38, 0.46), rule = rgb(0.85, 0.83, 0.88), plum = rgb(0.48, 0.28, 0.53);
  const col = { item: M + 4, qtyR: 380, ownR: 465, totalR: W - M - 4 };
  let page = doc.addPage([W, H]); const pages = [page]; let y = H - M;
  const text = (s: string, x: number, size = 9.5, f = font, color = ink) => page.drawText(clean(s), { x, y, size, font: f, color });
  const right = (s: string, xr: number, size = 9.5, f = font, color = ink) => { const t = clean(s); page.drawText(t, { x: xr - f.widthOfTextAtSize(t, size), y, size, font: f, color }); };
  const fit = (s: string, width: number, size: number) => { let t = clean(s); while (t.length > 1 && font.widthOfTextAtSize(t, size) > width) t = t.slice(0, -1); return t; };
  const header = () => {
    page.drawRectangle({ x: M, y: y - 6, width: W - 2 * M, height: 20, color: rgb(0.93, 0.91, 0.95) });
    text('Bill and items', col.item, 9, bold); right('Qty', col.qtyR, 9, bold); right('These items', col.ownR, 9, bold); right('Full bill', col.totalR, 9, bold);
    y -= 20;
  };
  const room = (need: number) => { if (y >= M + need) return; page = doc.addPage([W, H]); pages.push(page); y = H - M; text(`${shop} - continued`, M, 10, bold, soft); y -= 22; header(); };

  y -= 4; text(firm, M, 16, bold, plum); y -= 20;
  text(heading, M, 11, font, soft); right(period, W - M, 10, font, soft); y -= 22;
  text(shop, M, 13.5, bold); y -= 17;
  text(`Only ${brands} items are listed. "Full bill" is the whole bill, with every company's items.`, M, 9, font, soft); y -= 24;
  header();
  for (const b of rows) {
    room(60);
    text(`${displayDate(b.date)}   ${b.kind === 'Return' ? 'Return ' : ''}${b.no || '-'}`, col.item, 9.5, bold); right(money(b.own), col.ownR, 9.5, bold); right(money(b.total), col.totalR, 9.5, bold);
    y -= 14;
    for (const l of b.items) { room(40); text(fit(l.name, 250, 8.5), col.item + 10, 8.5); right(`${l.qty} ${l.unit}`, col.qtyR, 8.5); right(money(l.amount), col.ownR, 8.5, font, soft); y -= 12.5; }
    page.drawLine({ start: { x: M, y: y + 6 }, end: { x: W - M, y: y + 6 }, thickness: 0.3, color: rule });
    y -= 7;
  }
  if (rows.length > 1) {
    room(40); y -= 4;
    text('Total', col.item, 10.5, bold); right(money(rows.reduce((s, r) => s + r.own, 0)), col.ownR, 10.5, bold); right(money(rows.reduce((s, r) => s + r.total, 0)), col.totalR, 10.5, bold);
  }
  const made = new Date().toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  pages.forEach((p, i) => p.drawText(clean(`Made on ${made}  ·  Page ${i + 1} of ${pages.length}`), { x: M, y: 22, size: 8, font, color: soft }));
  return doc.save();
}
