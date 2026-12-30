import { printable, withAnyScript } from '../../utils/pdfAnyScript';
import { profile } from '../../../server/lib/companyProfileCore.mjs';

export interface PdfColumn { label: string; width: number; right?: boolean }
export interface PdfSection { title: string; note?: string; columns: PdfColumn[]; rows: string[][]; total?: string[] }
export interface PdfReport { firmName: string; kind: string; when: string; name: string; sums: [string, string][]; sections: PdfSection[]; foot?: string }

const clean = (s: string) => printable(String(s || '').replace(/₹/g, 'Rs. ')).replace(/\(\s*\)|\[\s*\]/g, '').replace(/\s{2,}/g, ' ').trim();
export const pdfMoney = (n: number) => `${n < -0.004 ? '-' : ''}${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export async function tablePdf({ firmName, kind, when, name, sums, sections, foot }: PdfReport): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const doc = withAnyScript(await PDFDocument.create());
  doc.setTitle(clean(`${kind} - ${name}`)); doc.setAuthor(clean(firmName || profile().app.name));
  const font = await doc.embedFont(StandardFonts.Helvetica); const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28, H = 841.89, M = 40, ROW = 16;
  const ink = rgb(0.16, 0.12, 0.2), soft = rgb(0.42, 0.38, 0.46), rule = rgb(0.85, 0.83, 0.88), plum = rgb(0.48, 0.28, 0.53);
  let page = doc.addPage([W, H]); const pages = [page]; let y = H - M;
  const fit = (s: string, width: number, size: number, f = font) => {
    let t = clean(s);
    if (f.widthOfTextAtSize(t, size) <= width) return t;
    while (t.length > 1 && f.widthOfTextAtSize(`${t}...`, size) > width) t = t.slice(0, -1);
    return `${t}...`;
  };
  const text = (s: string, x: number, size = 9.5, f = font, color = ink) => page.drawText(clean(s), { x, y, size, font: f, color });
  const right = (s: string, xr: number, size = 9.5, f = font, color = ink) => { const t = clean(s); page.drawText(t, { x: xr - f.widthOfTextAtSize(t, size), y, size, font: f, color }); };
  const newPage = () => { page = doc.addPage([W, H]); pages.push(page); y = H - M; text(fit(`${name} - continued`, W - 2 * M, 10, bold), M, 10, bold, soft); y -= 24; };

  y -= 4; text(fit(firmName || kind, W - 2 * M, 16, bold), M, 16, bold, plum); y -= 20;
  text(fit(kind, W - 2 * M - 150, 11), M, 11, font, soft); right(when, W - M, 10, font, soft); y -= 22;
  text(fit(name, W - 2 * M, 13.5, bold), M, 13.5, bold); y -= 14;
  if (sums.length) {
    const boxW = (W - 2 * M) / sums.length; const top = y;
    sums.forEach(([label, value], i) => {
      const x = M + i * boxW + (i ? 4 : 0);
      page.drawRectangle({ x, y: top - 44, width: boxW - (i ? 4 : 0), height: 44, color: rgb(0.97, 0.96, 0.98), borderColor: rule, borderWidth: 0.6 });
      y = top - 16; text(fit(label, boxW - 12, 8.5), x + 8, 8.5, font, soft);
      y = top - 33; text(fit(value, boxW - 18, 10.5, bold), x + 8, 10.5, bold);
    });
    y = top - 68;
  } else y -= 12;

  for (const s of sections) {
    const unit = (W - 2 * M - 8) / s.columns.reduce((a, c) => a + c.width, 0);
    const cells: { x: number; w: number }[] = []; let at = M + 4;
    for (const c of s.columns) { cells.push({ x: at, w: c.width * unit }); at += c.width * unit; }
    const put = (row: string[], f = font, size = 9.5) => row.forEach((v, i) => {
      const { x, w } = cells[i]; const t = fit(v, w - 6, size, f);
      if (s.columns[i].right) right(t, x + w - 2, size, f); else text(t, x, size, f);
    });
    const head = () => { page.drawRectangle({ x: M, y: y - 6, width: W - 2 * M, height: 20, color: rgb(0.93, 0.91, 0.95) }); put(s.columns.map((c) => c.label), bold, 9); y -= 20; };
    if (y < M + 110) newPage();
    text(s.title, M, 11.5, bold); if (s.note) right(s.note, W - M, 8.5, font, soft); y -= 20;
    head();
    s.rows.forEach((row, i) => {
      const need = s.total && i === s.rows.length - 1 ? ROW : 0;
      if (y < M + 24 + need) { newPage(); head(); }
      put(row);
      page.drawLine({ start: { x: M, y: y - 5 }, end: { x: W - M, y: y - 5 }, thickness: 0.3, color: rule });
      y -= ROW;
    });
    if (!s.rows.length) { text('Nothing to show.', M + 4, 9.5, font, soft); y -= ROW; }
    if (s.total) { if (y < M + 24) newPage(); put(s.total, bold); y -= ROW; }
    y -= 14;
  }
  if (foot) { if (y < 36) newPage(); text(foot, M, 9, font, soft); }
  const made = new Date().toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  pages.forEach((p, i) => p.drawText(clean(`Made on ${made}  ·  Page ${i + 1} of ${pages.length}`), { x: M, y: 22, size: 8, font, color: soft }));
  return doc.save();
}
