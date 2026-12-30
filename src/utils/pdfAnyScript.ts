import type { PDFDocument, PDFPage } from 'pdf-lib';

/* The letters built into a PDF are Latin only. A name in Hindi (or any other script) is drawn by the
 * browser, which has the right letters on every phone and computer, and put on the page as a sharp picture. */
const OTHER = /[^\x20-\x7E\xA0-\xFF\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026]/;
const FAMILY = '"Nirmala UI", "Noto Sans Devanagari", "Kohinoor Devanagari", Mangal, Helvetica, Arial, sans-serif';
const SCALE = 4;

/** Leaves out only what cannot be printed at all. */
// eslint-disable-next-line no-control-regex
export const printable = (s: string) => s.replace(/[\u0000-\u001f\u007f-\u009f\u200b\ufeff]/g, '');

let pen: CanvasRenderingContext2D | null = null;
const fontCss = (size: number, bold: boolean) => `${bold ? 'bold ' : ''}${size}px ${FAMILY}`;
function widthOf(text: string, size: number, bold: boolean): number {
  pen ||= document.createElement('canvas').getContext('2d');
  if (!pen) return text.length * size * 0.55;
  pen.font = fontCss(size * SCALE, bold);
  return pen.measureText(text).width / SCALE;
}

/** Makes one PDF able to print any script. Call it once, right after PDFDocument.create(). */
export function withAnyScript(doc: PDFDocument): PDFDocument {
  const later: { page: PDFPage; text: string; x: number; y: number; size: number; bold: boolean; css: string }[] = [];
  const { embedFont, addPage, save } = doc;
  doc.embedFont = async (...args: Parameters<PDFDocument['embedFont']>) => {
    const font = await embedFont.apply(doc, args);
    const width = font.widthOfTextAtSize.bind(font);
    font.widthOfTextAtSize = (t, size) => (OTHER.test(t) ? widthOf(t, size, /bold/i.test(font.name)) : width(t, size));
    return font;
  };
  doc.addPage = (...args: Parameters<PDFDocument['addPage']>) => {
    const page = addPage.apply(doc, args);
    const draw = page.drawText.bind(page);
    page.drawText = (t, o = {}) => {
      if (!OTHER.test(t)) return draw(t, o);
      const c: any = o.color || { red: 0, green: 0, blue: 0 };
      const part = (n: number) => Math.round((n || 0) * 255);
      later.push({ page, text: t, x: o.x ?? 0, y: o.y ?? 0, size: o.size ?? 12, bold: /bold/i.test(o.font?.name || ''), css: `rgb(${part(c.red)},${part(c.green)},${part(c.blue)})` });
    };
    return page;
  };
  doc.save = async (...args: Parameters<PDFDocument['save']>) => {
    for (const j of later.splice(0)) {
      const w = widthOf(j.text, j.size, j.bold) + 2, up = j.size * 1.25, down = j.size * 0.5;
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(w * SCALE); canvas.height = Math.ceil((up + down) * SCALE);
      const c = canvas.getContext('2d')!;
      c.font = fontCss(j.size * SCALE, j.bold); c.fillStyle = j.css; c.textBaseline = 'alphabetic';
      c.fillText(j.text, 0, up * SCALE);
      const img = await doc.embedPng(canvas.toDataURL('image/png'));
      j.page.drawImage(img, { x: j.x, y: j.y - down, width: canvas.width / SCALE, height: canvas.height / SCALE });
    }
    return save.apply(doc, args);
  };
  return doc;
}
