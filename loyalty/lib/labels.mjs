import { fill } from './brand.mjs';
import QRCode from 'qrcode';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import JSZip from 'jszip';
import * as Docx from 'docx';

export const PRESETS = {
  'a4-4x10': { name: 'A4 sheet · 4 × 10 (51 × 28 mm)', paperW: 210, paperH: 297, cols: 4, rows: 10, labelW: 51, labelH: 28, pitchX: 52.5, pitchY: 29.7, left: 0, top: 0, qr: 25, pad: 1.5 },
  'a4-3x8': { name: 'A4 sheet · 3 × 8 (63.5 × 33.9 mm)', paperW: 210, paperH: 297, cols: 3, rows: 8, labelW: 63.5, labelH: 33.9, pitchX: 66, pitchY: 33.9, left: 7.2, top: 13, qr: 27, pad: 2 },
  'roll-50x25': { name: 'Label printer roll · 50 × 25 mm', paperW: 50, paperH: 25, cols: 1, rows: 1, labelW: 50, labelH: 25, pitchX: 50, pitchY: 25, left: 0, top: 0, qr: 21, pad: 1.5 },
};
export const DEFAULT_PRESET = 'a4-4x10';
const NUM_KEYS = ['paperW', 'paperH', 'cols', 'rows', 'labelW', 'labelH', 'pitchX', 'pitchY', 'left', 'top', 'qr', 'pad'];

// Reads ?preset=…&left=…&startRow=…; anything not given comes from the preset.
export function layoutFrom(q = {}) {
  const preset = PRESETS[q.preset] ? q.preset : DEFAULT_PRESET;
  const L = { preset, ...PRESETS[preset] };
  for (const k of NUM_KEYS) if (q[k] !== undefined && q[k] !== '' && Number.isFinite(+q[k])) L[k] = +q[k];
  L.cols = Math.round(L.cols); L.rows = Math.round(L.rows);
  // Printer nudge: moves everything, for printers that print a little off.
  L.dx = clampNum(q.dx, -10, 10); L.dy = clampNum(q.dy, -10, 10);
  L.startRow = Math.max(1, Math.round(+q.startRow || 1)); L.startCol = Math.max(1, Math.round(+q.startCol || 1));
  L.guides = q.guides === '1' || q.guides === true; L.test = q.test === '1' || q.test === true;
  return L;
}
const clampNum = (v, lo, hi) => { const n = +v; return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : 0; };

// Says what is wrong with a sheet, in plain words.
export function problems(L) {
  const out = [];
  if (L.cols < 1 || L.cols > 20 || L.rows < 1 || L.rows > 50) out.push('Columns must be 1–20 and rows 1–50.');
  if (L.startRow > L.rows || L.startCol > L.cols) out.push('The start position is outside the sheet.');
  if (L.qr + 2 * L.pad > L.labelH + 0.05) out.push(`A ${L.qr} mm QR with ${L.pad} mm padding does not fit a ${L.labelH} mm tall label.`);
  if (L.qr + 2 * L.pad > L.labelW - 8) out.push('The label is too narrow for the QR and its text.');
  if (L.pitchX < L.labelW - 0.01 || L.pitchY < L.labelH - 0.01) out.push('The pitch (label + gap) must be at least the label size.');
  const right = L.left + (L.cols - 1) * L.pitchX + L.labelW, bottom = L.top + (L.rows - 1) * L.pitchY + L.labelH;
  if (right > L.paperW + 0.05) out.push(`The labels run ${(right - L.paperW).toFixed(1)} mm past the right edge of the paper.`);
  if (bottom > L.paperH + 0.05) out.push(`The labels run ${(bottom - L.paperH).toFixed(1)} mm past the bottom of the paper.`);
  return out;
}

export const perPage = (L) => L.cols * L.rows;
// Where each label goes: page, row, column and its top-left corner in mm.
export function placements(count, L) {
  const out = [];
  let slot = (L.startRow - 1) * L.cols + (L.startCol - 1);
  for (let i = 0; i < count; i++, slot++) {
    const page = Math.floor(slot / perPage(L)), onPage = slot % perPage(L);
    const row = Math.floor(onPage / L.cols), col = onPage % L.cols;
    out.push({ i, page, row, col, x: L.left + L.dx + col * L.pitchX, y: L.top + L.dy + row * L.pitchY });
  }
  return out;
}

// Many batches on one run of sheets (a label job): the groups print in order,
// each label carrying its own product name, continuing on the same sheet.
// groups: [{ product, codes: [code…] }]; urlOf(code) and prettyOf(code) from the server.
export function pagesFor(groups, L, urlOf, prettyOf) {
  const all = [];
  for (const g of groups) for (const c of g.codes) all.push([g.product, c]);
  const places = placements(all.length, L);
  const pages = [];
  all.forEach(([product, c], i) => {
    const url = urlOf(c);
    (pages[places[i].page] ||= []).push({ url, place: places[i], qr: qrPath(url), text: labelText(product, prettyOf(c)) });
  });
  for (let i = 0; i < pages.length; i++) pages[i] ||= [];
  return pages;
}

// What goes on each label: the right-hand text block, fitted by line.
export function labelText(product, prettyCode) {
  const words = String(product || '').replace(/\s+/g, ' ').trim().split(' ');
  const lines = []; let cur = '';
  for (const w of words) { if ((cur + ' ' + w).trim().length > 16 && cur) { lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim(); }
  if (cur) lines.push(cur);
  const prod = lines.slice(0, 2); if (lines.length > 2) prod[1] = prod[1].slice(0, 14) + '…';
  return { brand: fill('%BRAND%'), product: prod, code: prettyCode, hint: 'Scan: warranty' };
}

// QR as one path in a unit square per module (horizontal runs merged).
export function qrPath(url) {
  const m = QRCode.create(url, { errorCorrectionLevel: 'M' }).modules;
  const n = m.size; let d = '';
  for (let y = 0; y < n; y++) {
    let x = 0;
    while (x < n) {
      if (!m.get(y, x)) { x++; continue; }
      let e = x; while (e < n && m.get(y, e)) e++;
      d += `M${x} ${y}h${e - x}v1h${x - e}z`; x = e;
    }
  }
  return { d, n };
}

// Text block sizes (pt) and positions (mm from the label's top-left), shared by every output.
function textBlock(L) {
  const tx = L.pad + L.qr + Math.max(1.2, L.pad), tw = L.labelW - tx - L.pad;
  const s = Math.min(1, L.labelH / 28, tw / 21.5);
  return { tx, tw, brand: 8.2 * s, prod: 6.2 * s, code: 7.6 * s, hint: 5.6 * s };
}
const PT = 25.4 / 72; // mm per point

export function svgPage(items, L, { forPrint = false } = {}) {
  const T = textBlock(L);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let body = '';
  if (L.guides || L.test) {
    for (let r = 0; r < L.rows; r++) for (let c = 0; c < L.cols; c++) {
      body += `<rect x="${(L.left + L.dx + c * L.pitchX).toFixed(3)}" y="${(L.top + L.dy + r * L.pitchY).toFixed(3)}" width="${L.labelW}" height="${L.labelH}" rx="1.2" fill="none" stroke="#9a94b0" stroke-width="0.15" stroke-dasharray="${L.test ? '0' : '0.8 0.6'}"/>`;
    }
  }
  for (const it of items) {
    const { x, y } = it.place; const t = it.text;
    body += `<g transform="translate(${x.toFixed(3)} ${y.toFixed(3)})"><clipPath id="c${it.place.i}"><rect width="${L.labelW}" height="${L.labelH}"/></clipPath><g clip-path="url(#c${it.place.i})">`;
    if (!L.test) {
      const qy = (L.labelH - L.qr) / 2;
      body += `<g transform="translate(${L.pad} ${qy.toFixed(3)}) scale(${(L.qr / it.qr.n).toFixed(5)})"><path d="${it.qr.d}" fill="#000"/></g>`;
    } else {
      body += `<rect x="${L.pad}" y="${((L.labelH - L.qr) / 2).toFixed(3)}" width="${L.qr}" height="${L.qr}" fill="none" stroke="#5b2ea6" stroke-width="0.3"/><text x="${(L.pad + L.qr / 2).toFixed(2)}" y="${(L.labelH / 2 + 1).toFixed(2)}" font-size="3" text-anchor="middle" font-family="Arial" fill="#5b2ea6">QR ${L.qr} mm</text>`;
    }
    const lines = [[t.brand, T.brand, 'bold', '0.6'], ...t.product.map((p) => [p, T.prod, 'normal', '0']), [t.code, T.code, 'bold', '0'], [t.hint, T.hint, 'normal', '0']];
    const total = lines.reduce((a, l) => a + l[1] * PT * 1.25, 0);
    let ty = (L.labelH - total) / 2;
    for (const [s, size, weight, ls] of lines) {
      ty += size * PT * 1.25;
      body += `<text x="${T.tx.toFixed(3)}" y="${(ty - size * PT * 0.3).toFixed(3)}" font-family="${weight === 'bold' && s === t.code ? 'Consolas, monospace' : 'Arial, Helvetica, sans-serif'}" font-size="${(size * PT).toFixed(3)}" font-weight="${weight}" letter-spacing="${ls}" fill="#000">${esc(s)}</text>`;
    }
    body += '</g></g>';
  }
  const size = forPrint ? `width="${L.paperW}mm" height="${L.paperH}mm"` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" version="1.1" ${size} viewBox="0 0 ${L.paperW} ${L.paperH}"><rect width="${L.paperW}" height="${L.paperH}" fill="#fff"/>${body}</svg>`;
}

// ---------- PDF (vector, exact size: print at 100%) ----------
export async function pdf(itemsByPage, L, title) {
  const doc = await PDFDocument.create();
  doc.setTitle(fill(title)); doc.setCreator(fill('%APP% Loyalty'));
  const bold = await doc.embedFont(StandardFonts.HelveticaBold), reg = await doc.embedFont(StandardFonts.Helvetica), mono = await doc.embedFont(StandardFonts.CourierBold);
  const mm = (v) => (v * 72) / 25.4;
  const T = textBlock(L);
  for (const items of itemsByPage) {
    const page = doc.addPage([mm(L.paperW), mm(L.paperH)]);
    const H = mm(L.paperH);
    if (L.guides || L.test) {
      for (let r = 0; r < L.rows; r++) for (let c = 0; c < L.cols; c++) {
        page.drawRectangle({ x: mm(L.left + L.dx + c * L.pitchX), y: H - mm(L.top + L.dy + r * L.pitchY + L.labelH), width: mm(L.labelW), height: mm(L.labelH), borderColor: rgb(0.6, 0.58, 0.69), borderWidth: 0.4, borderDashArray: L.test ? undefined : [2, 1.5] });
      }
    }
    for (const it of items) {
      const { x, y } = it.place; const t = it.text;
      const qy = y + (L.labelH - L.qr) / 2;
      if (!L.test) {
        const s = mm(L.qr) / it.qr.n;
        page.drawSvgPath(it.qr.d, { x: mm(x + L.pad), y: H - mm(qy), scale: s, color: rgb(0, 0, 0), borderWidth: 0 });
      } else {
        page.drawRectangle({ x: mm(x + L.pad), y: H - mm(qy + L.qr), width: mm(L.qr), height: mm(L.qr), borderColor: rgb(0.36, 0.18, 0.65), borderWidth: 0.8 });
      }
      const lines = [[t.brand, T.brand, bold], ...t.product.map((p) => [p, T.prod, reg]), [t.code, T.code, mono], [t.hint, T.hint, reg]];
      const total = lines.reduce((a, l) => a + l[1] * PT * 1.25, 0);
      let ty = y + (L.labelH - total) / 2;
      for (const [s, size, font] of lines) {
        ty += size * PT * 1.25;
        let fs = size; const maxW = mm(T.tw);
        while (fs > 4 && font.widthOfTextAtSize(s, fs) > maxW) fs -= 0.2;
        page.drawText(s, { x: mm(x + T.tx), y: H - mm(ty - size * PT * 0.3), size: fs, font, color: rgb(0, 0, 0) });
      }
    }
  }
  return Buffer.from(await doc.save());
}

// ---------- Word (.docx): a fixed table, exact row heights ----------
export async function docx(itemsByPage, L, title) {
  const tw = (mm) => Math.round(mm * 56.6929); // twips
  const none = { style: Docx.BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  const line = { style: L.test ? Docx.BorderStyle.SINGLE : Docx.BorderStyle.DASHED, size: 2, color: '9A94B0' };
  const cellBorders = (show) => { const b = show ? line : none; return { top: b, bottom: b, left: b, right: b }; };
  const gapX = L.pitchX - L.labelW, gapY = L.pitchY - L.labelH;
  const colW = []; for (let c = 0; c < L.cols; c++) { colW.push(tw(L.labelW)); if (c < L.cols - 1 && gapX > 0.01) colW.push(tw(gapX)); }
  const T = textBlock(L);
  const sections = [];
  for (const items of itemsByPage) {
    const bySlot = new Map(items.map((it) => [`${it.place.row}:${it.place.col}`, it]));
    const rows = [];
    for (let r = 0; r < L.rows; r++) {
      const cells = [];
      for (let c = 0; c < L.cols; c++) {
        const it = bySlot.get(`${r}:${c}`);
        let children = [new Docx.Paragraph({ children: [] })];
        if (it) {
          const png = L.test ? null : await QRCode.toBuffer(it.url, { errorCorrectionLevel: 'M', margin: 0, width: 600 });
          const px = (L.qr / 25.4) * 96;
          const q = new Docx.Table({
            width: { size: tw(L.labelW - 2 * L.pad), type: Docx.WidthType.DXA }, layout: Docx.TableLayoutType.FIXED,
            columnWidths: [tw(L.qr + 0.6), tw(L.labelW - 2 * L.pad - L.qr - 0.6)],
            borders: { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none },
            rows: [new Docx.TableRow({ height: { value: tw(L.labelH - 2 * L.pad), rule: Docx.HeightRule.EXACT }, children: [
              new Docx.TableCell({ verticalAlign: Docx.VerticalAlign.CENTER, borders: cellBorders(false), margins: { top: 0, bottom: 0, left: 0, right: 0 }, children: [new Docx.Paragraph({ spacing: { before: 0, after: 0 }, children: png ? [new Docx.ImageRun({ type: 'png', data: png, transformation: { width: px, height: px } })] : [new Docx.TextRun({ text: `QR ${L.qr} mm`, size: 12 })] })] }),
              new Docx.TableCell({ verticalAlign: Docx.VerticalAlign.CENTER, borders: cellBorders(false), margins: { top: 0, bottom: 0, left: tw(1), right: 0 }, children: [
                new Docx.Paragraph({ spacing: { before: 0, after: 0, line: 220 }, children: [new Docx.TextRun({ text: it.text.brand, bold: true, size: Math.round(T.brand * 2), font: 'Arial', characterSpacing: 10 })] }),
                ...it.text.product.map((p) => new Docx.Paragraph({ spacing: { before: 0, after: 0, line: 200 }, children: [new Docx.TextRun({ text: p, size: Math.round(T.prod * 2), font: 'Arial' })] })),
                new Docx.Paragraph({ spacing: { before: 20, after: 0, line: 220 }, children: [new Docx.TextRun({ text: it.text.code, bold: true, size: Math.round(T.code * 2), font: 'Consolas' })] }),
                new Docx.Paragraph({ spacing: { before: 0, after: 0, line: 180 }, children: [new Docx.TextRun({ text: it.text.hint, size: Math.round(T.hint * 2), font: 'Arial' })] }),
              ] }),
            ] })],
          });
          children = [q, new Docx.Paragraph({ spacing: { before: 0, after: 0, line: 20, lineRule: 'exact' }, children: [] })];
        }
        cells.push(new Docx.TableCell({ width: { size: tw(L.labelW), type: Docx.WidthType.DXA }, borders: cellBorders(L.guides || L.test), margins: { top: tw(L.pad), bottom: 0, left: tw(L.pad), right: tw(L.pad) }, children }));
        if (c < L.cols - 1 && gapX > 0.01) cells.push(new Docx.TableCell({ width: { size: tw(gapX), type: Docx.WidthType.DXA }, borders: cellBorders(false), children: [new Docx.Paragraph({ children: [] })] }));
      }
      rows.push(new Docx.TableRow({ height: { value: tw(L.labelH), rule: Docx.HeightRule.EXACT }, cantSplit: true, children: cells }));
      if (r < L.rows - 1 && gapY > 0.01) rows.push(new Docx.TableRow({ height: { value: tw(gapY), rule: Docx.HeightRule.EXACT }, children: colW.map((w) => new Docx.TableCell({ width: { size: w, type: Docx.WidthType.DXA }, borders: cellBorders(false), children: [new Docx.Paragraph({ spacing: { before: 0, after: 0, line: 20, lineRule: 'exact' }, children: [] })] })) }));
    }
    sections.push({
      properties: { page: { size: { width: tw(L.paperW), height: tw(L.paperH) }, margin: { top: tw(L.top + L.dy), left: tw(L.left + L.dx), right: 0, bottom: 0, header: 0, footer: 0 } } },
      children: [
        new Docx.Table({ layout: Docx.TableLayoutType.FIXED, columnWidths: colW, borders: { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none }, rows }),
        new Docx.Paragraph({ spacing: { before: 0, after: 0, line: 20, lineRule: 'exact' }, children: [new Docx.TextRun({ text: '', size: 2 })] }),
      ],
    });
  }
  const doc = new Docx.Document({ title, creator: fill('%APP% Loyalty'), sections });
  return Docx.Packer.toBuffer(doc);
}

// ---------- CorelDRAW: one SVG per page, zipped ----------
export async function svgZip(itemsByPage, L, base) {
  const zip = new JSZip();
  itemsByPage.forEach((items, i) => zip.file(`${base}-page-${String(i + 1).padStart(2, '0')}.svg`, `<?xml version="1.0" encoding="UTF-8"?>\n` + svgPage(items, L, { forPrint: true })));
  zip.file('READ ME.txt', 'Open or import each SVG in CorelDRAW, then Save As .cdr if you need. Pages are exact size: print at 100% (Actual size), never "Fit".\r\n');
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
