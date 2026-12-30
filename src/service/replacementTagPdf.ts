import { printable, withAnyScript } from '../utils/pdfAnyScript';
import type { Complaint, ReplacementTag } from './api';
import { profile } from '../../server/lib/companyProfileCore.mjs';

export interface TagInfo {
  c: Complaint; tag: ReplacementTag; productName: string; productType: string; model: string; centreName?: string;
}

export function tagRows(t: TagInfo): [string, string][] {
  return [
    ['Customer', t.c.customerName], ['Customer no.', t.c.customerMobile], ['Address', [t.c.address, t.c.city, t.c.pincode].filter(Boolean).join(', ')],
    ['Product', t.productName], ['Model', t.model], ['Product type', t.productType], ['Quantity', String(t.tag.quantity || 1)], ['Serial no.', t.c.serialNumber],
    ['Dealer bill no.', t.c.billNumber || ''], ['Warranty card no.', t.c.warrantyCardNumber || ''], ['Dealer', t.c.dealerName], ['Bill date', dmy(t.c.purchaseDate)],
    ['Old complaint no.', t.c.complaintNumber], ['Old complaint date', dmy(t.c.createdAt)],
    ['Approved by', (t.tag.decidedBy || '').toUpperCase()], ['Approved on', dmy(t.tag.decidedAt)], ['Service centre', t.centreName || ''], ['Reason', t.tag.reason],
  ];
}

const clean = (s: unknown) => printable(String(s ?? '').replace(/₹/g, 'Rs.')).replace(/\s{2,}/g, ' ').trim();
const dmy = (ms: number) => { if (!ms) return ''; const d = new Date(ms); return `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`; };

export const tagFileName = (t: TagInfo) => `Replacement-Tag-${clean(t.tag.tagNumber).replace(/[^\w-]+/g, '-')}-${clean(t.c.customerName).replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').slice(0, 30)}.pdf`;

export async function replacementTagPdf(t: TagInfo): Promise<Uint8Array> {
  const [{ PDFDocument, StandardFonts, rgb }, QR] = await Promise.all([import('pdf-lib'), import('qrcode')]);
  const doc = withAnyScript(await PDFDocument.create());
  doc.setTitle(clean(`Replacement Tag ${t.tag.tagNumber}`));
  const { app, company } = profile();
  const maker = company.legalName || (app.name === 'Avatar' ? 'Avatar Electrical Products' : app.name);
  doc.setAuthor(maker);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 420, H = 595, M = 24; 
  const page = doc.addPage([W, H]);
  const ink = rgb(0.1, 0.1, 0.12), soft = rgb(0.38, 0.38, 0.42), line = rgb(0.2, 0.2, 0.22), red = rgb(0.85, 0.12, 0.14);

  const text = (s: unknown, x: number, y: number, size = 9, f = font, color = ink) => page.drawText(clean(s), { x, y, size, font: f, color });
  const fit = (s: unknown, width: number, size: number, f = font) => { let v = clean(s); while (v.length > 1 && f.widthOfTextAtSize(v, size) > width) v = v.slice(0, -1); return v; };
  const hline = (y: number, x1 = M, x2 = W - M) => page.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness: 0.8, color: line });
  const vline = (x: number, y1: number, y2: number) => page.drawLine({ start: { x, y: y1 }, end: { x, y: y2 }, thickness: 0.8, color: line });

  let top = H - M;
  try {
    if (!app.logo && maker !== 'Avatar Electrical Products') throw new Error('No logo is set, so the name is printed.');
    const bytes = await (await fetch(app.logo || '/brand/avatar-logo.png')).arrayBuffer();
    const logo = await (app.logo.startsWith('data:image/jpeg') ? doc.embedJpg(bytes) : doc.embedPng(bytes));
    const lw = app.logo ? 52 * (logo.width / logo.height) : 128, lh = lw * (logo.height / logo.width);
    page.drawImage(logo, { x: M, y: top - lh - 4, width: lw, height: lh });
    if (app.logo) text(fit(maker, 190, 13, bold), M + lw + 8, top - 34, 13, bold);
  } catch {
    if (maker === 'Avatar Electrical Products') { text('AVATAR', M, top - 30, 22, bold, red); text('Electrical Products', M, top - 44, 10, font, soft); }
    else text(fit(maker, 250, 18, bold), M, top - 32, 18, bold, ink);
  }
  const qrText = [`${app.name.toUpperCase()} REPLACEMENT TAG ${t.tag.tagNumber}`, `Complaint ${t.c.complaintNumber}`, t.c.customerName, t.productName, t.tag.decidedBy && `Approved by ${t.tag.decidedBy} ${dmy(t.tag.decidedAt)}`].map(clean).filter(Boolean).join(' | ');
  const qrPng = await doc.embedPng(await QR.toDataURL(qrText, { margin: 0, width: 240, errorCorrectionLevel: 'M' }));
  const qs = 66;
  page.drawImage(qrPng, { x: 168, y: top - qs, width: qs, height: qs });
  const nx = 250;
  vline(nx - 6, top - 4, top - 58);
  text('NOTE:', nx, top - 14, 9, bold);
  text('DO NOT STICK THIS TAG ON THE PRODUCT', nx, top - 30, 7.2);
  text('& SEND THIS TAG ALONG WITH CHALLAN', nx, top - 42, 7.2);
  top -= qs + 18;
  const title = `Replacement Tag No: ${t.tag.tagNumber}`;
  text(title, (W - bold.widthOfTextAtSize(clean(title), 13)) / 2, top, 13, bold, red);
  top -= 12;

  const rowH = 22, mid = W / 2 + 10;
  const rows: ([string, string] | [string, string, string, string] | ['§', string])[] = [
    ['§', 'CUSTOMER DETAILS'],
    ['Customer Name:', t.c.customerName, 'Customer No.:', t.c.customerMobile],
    ['Address:', [t.c.address, t.c.city].filter(Boolean).join(', '), 'Pincode:', t.c.pincode || ''],
    ['§', `PRODUCT DETAILS: ${clean(t.productName).toUpperCase()}`],
    ['Model:', t.model, 'Product Type:', t.productType],
    ['Quantity:', String(t.tag.quantity || 1), 'Product Sr No.:', t.c.serialNumber],
    ['Dealer Bill No:', t.c.billNumber || '', 'Warranty Card No:', t.c.warrantyCardNumber || ''],
    ['Dealer:', t.c.dealerName, 'Bill Date:', dmy(t.c.purchaseDate)],
    ['Old Complaint No:', t.c.complaintNumber, 'Old Complaint Date:', dmy(t.c.createdAt)],
    ['Replacement Approval Authority:', (t.tag.decidedBy || '').toUpperCase()],
    ['Replacement Approval Date:', dmy(t.tag.decidedAt)],
  ];
  if (t.centreName || t.tag.reason) rows.push(['Service Centre / Reason:', [t.centreName, t.tag.reason].filter(Boolean).join(' - ')]);
  const tableTop = top;
  hline(top);
  for (const r of rows) {
    const y = top - rowH;
    if (r[0] === '§') {
      text(r[1], M + 6, y + 7.5, 9.5, bold);
    } else if (r.length === 4) {
      const [a, av, b, bv] = r;
      const aw = bold.widthOfTextAtSize(a, 8.5) + 4, bw = bold.widthOfTextAtSize(b, 8.5) + 4;
      text(a, M + 6, y + 7.5, 8.5, bold); text(fit(av, mid - M - 14 - aw, 9), M + 6 + aw, y + 7.5, 9);
      vline(mid, top, y);
      text(b, mid + 6, y + 7.5, 8.5, bold); text(fit(bv, W - M - mid - 12 - bw, 9), mid + 6 + bw, y + 7.5, 9);
    } else {
      const [a, av] = r as [string, string];
      const aw = bold.widthOfTextAtSize(a, 8.5) + 4;
      text(a, M + 6, y + 7.5, 8.5, bold); text(fit(av, W - 2 * M - 12 - aw, 9), M + 6 + aw, y + 7.5, 9);
    }
    hline(y);
    top = y;
  }
  const stampH = 50;
  vline(mid, top, top - stampH); hline(top - stampH);
  text('Dealer Stamp and Signature', mid + 8, top - stampH + 7, 8.5, bold);
  top -= stampH;
  text('Note for Dealers:', M + 6, top - 15, 9, bold);
  hline(top - 21);
  let ny = top - 21;
  for (const n of ['1.', '2.', '3.']) { ny -= 20; text(n, M + 6, ny + 6, 8.5); page.drawLine({ start: { x: M + 20, y: ny + 5 }, end: { x: W - M - 8, y: ny + 5 }, thickness: 0.5, color: soft }); }
  ny -= 34;
  text('Dealer Stamp and Signature', mid + 8, ny + 6, 8.5, bold);
  hline(ny);
  vline(M, tableTop, ny); vline(W - M, tableTop, ny);
  text(`Made by the ${app.name} Service app on ${dmy(Date.now())}`, M, M - 8, 6.5, font, soft);
  return doc.save();
}

export async function shareOrDownloadTag(t: TagInfo) {
  const bytes = await replacementTagPdf(t);
  const name = tagFileName(t);
  const bridge = (window as unknown as { AvatarNative?: { shareFile?: (b64: string, name: string, mime: string, text: string) => void } }).AvatarNative;
  if (bridge?.shareFile) {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    bridge.shareFile(btoa(bin), name, 'application/pdf', `Replacement Tag ${t.tag.tagNumber}`);
    return 'shared';
  }
  if (/AvatarSalesApp\//.test(navigator.userAgent)) throw new Error('this app version cannot share files. Update the app, or take a screenshot of the tag.');
  const file = new File([bytes as BlobPart], name, { type: 'application/pdf' });
  const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
  if (nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file], title: `Replacement Tag ${t.tag.tagNumber}` }); return 'shared'; } catch (e) { if ((e as Error)?.name === 'AbortError') return 'cancelled'; }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return 'downloaded';
}
