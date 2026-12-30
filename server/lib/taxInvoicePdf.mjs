import Database from 'better-sqlite3';
import PDFDocument from 'pdfkit';
import { withHindi } from './pdfHindi.mjs';
import QRCode from 'qrcode';
import { classifyType } from './util.mjs';

const PAPER = { SALES: 'invoice', CREDIT_NOTE: 'credit', DEBIT_NOTE: 'debit' };
export const paperKind = (cls) => (Object.hasOwn(PAPER, cls ?? '') ? PAPER[cls] : null);

const t = (x) => (x == null ? '' : typeof x === 'object' ? String(x['#text'] ?? '') : String(x)).trim();
const list = (x) => (Array.isArray(x) ? x : x == null ? [] : [x]);
const lines = (x, key) => list(x?.[key]).map(t).filter(Boolean);
const num = (s) => { const m = String(s || '').replace(/,/g, '').match(/-?\d+(\.\d+)?/); return m ? Number(m[0]) : 0; };
const money = (n) => Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qtyText = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(3).replace(/0+$/, '').replace(/\.$/, ''));
const tallyDate = (d) => { const s = String(d || ''); if (!/^\d{8}$/.test(s)) return s; const dt = new Date(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T12:00:00`); return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' }); };

const LETTERHEAD = {};

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
function twoDigits(n) { return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`; }
function threeDigits(n) { const h = Math.floor(n / 100), r = n % 100; return [h ? `${ONES[h]} Hundred` : '', r ? twoDigits(r) : ''].filter(Boolean).join(' '); }
export function inWords(amount) {
  const rupees = Math.floor(Math.abs(amount)), paise = Math.round((Math.abs(amount) - rupees) * 100);
  const parts = [];
  let n = rupees;
  const crore = Math.floor(n / 1e7); n %= 1e7;
  const lakh = Math.floor(n / 1e5); n %= 1e5;
  const thousand = Math.floor(n / 1e3); n %= 1e3;
  if (crore) parts.push(`${threeDigits(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (n) parts.push(threeDigits(n));
  const words = parts.join(' ') || 'Zero';
  return `Indian Rupee ${words}${paise ? ` And ${twoDigits(paise)} paisa` : ''} Only`;
}

export const sellerGstin = (raw) => t((raw?.VOUCHER || raw || {}).CMPGSTIN);
function billedQty(text, per) {
  const parts = text.split('=').map((x) => ({ qty: num(x), unit: (x.match(/[a-zA-Z.]+\s*$/) || [''])[0].trim() }));
  const bare = (u) => u.toLowerCase().replace(/[.s]+$/, '');
  return (per && parts.find((x) => x.unit && bare(x.unit) === bare(per.trim()))) || parts[0];
}

const GOODS_LEDGER = /sale|purchase|return/i;
/**
 * Some exports list the sales or purchase ledger beside the item lines, so the goods would show twice.
 * That ledger is left out when the bill only adds up without it; a paisa difference stays visible as "Rounding".
 */
export function withoutGoodsLedger(charges, items, total) {
  const goods = items.reduce((a, i) => a + i.amount, 0);
  const sum = (list) => list.reduce((a, c) => a + c.amount, 0);
  const slack = Math.max(1, items.length * 0.5);
  const twice = sum(charges) + goods - total;
  if (!items.length || Math.abs(twice) <= slack || Math.abs(twice - goods) > slack) return charges;
  const named = charges.filter((c) => GOODS_LEDGER.test(c.name) && !TAX_LINE.test(c.name));
  const same = (list) => list.length > 0 && Math.abs(sum(list) - goods) <= slack;
  const one = charges.find((c) => same([c]));
  const out = same(named) ? named : one ? [one] : null;
  if (!out) return charges;
  const kept = charges.filter((c) => !out.includes(c));
  const left = Math.round((total - goods - sum(kept)) * 100) / 100;
  return left ? [...kept, { name: 'Rounding', amount: left }] : kept;
}

export function invoiceFromRaw(raw, firmName, letterhead = null, cls = null) {
  const v = raw?.VOUCHER || raw || {};
  const items = list(v['ALLINVENTORYENTRIES.LIST'] || v['INVENTORYENTRIES.LIST']).map((it) => {
    const rates = list(it['RATEDETAILS.LIST']);
    const rateOf = (head) => num(t(rates.find((r) => t(r.GSTRATEDUTYHEAD).toUpperCase().startsWith(head))?.GSTRATE));
    const rateText = t(it.RATE);
    const said = billedQty(t(it.BILLEDQTY) || t(it.ACTUALQTY), rateText.split('/')[1] || '');
    return {
      name: t(it.STOCKITEMNAME), hsn: t(it.GSTHSNNAME), qty: said.qty, unit: (t(it.BILLEDQTY) && said.unit) || (rateText.split('/')[1] || ''),
      rate: num(rateText), per: rateText.split('/')[1] || '', disc: num(t(it.DISCOUNT)), amount: num(t(it.AMOUNT)),
      batch: t(list(it['BATCHALLOCATIONS.LIST'])[0]?.BATCHNAME),
      cgst: rateOf('CGST'), sgst: rateOf('SGST'), igst: rateOf('IGST'),
    };
  }).filter((i) => i.name);
  const ledgers = list(v['LEDGERENTRIES.LIST'] || v['ALLLEDGERENTRIES.LIST']).map((l) => ({ name: t(l.LEDGERNAME), amount: num(t(l.AMOUNT)), party: t(l.ISPARTYLEDGER) === 'Yes' }));
  const party = t(v.PARTYLEDGERNAME) || t(v.PARTYNAME);
  const total = Math.abs(ledgers.find((l) => l.party || l.name === party)?.amount || num(t(v.AMOUNT)));
  const partyAmount = ledgers.find((l) => l.party || l.name === party)?.amount ?? -1;
  const goods = items.reduce((a, i) => a + i.amount, 0);
  const side = (partyAmount || -goods) < 0 ? 1 : -1;
  for (const i of items) i.amount = i.amount * side || 0;
  const charges = withoutGoodsLedger(ledgers.filter((l) => !(l.party || l.name === party)).map((l) => ({ name: l.name, amount: l.amount * side })), items, total);
  const type = t(v.VOUCHERTYPENAME);
  const kind = paperKind(cls || classifyType(type));
  const gstin = t(v.CMPGSTIN);
  const address = lines(v['ADDRESS.LIST'], 'ADDRESS');
  const toUs = !!gstin && t(v.CONSIGNEEGSTIN) === gstin && t(v.PARTYGSTIN) !== gstin;
  const shop = { name: party, address, pin: t(v.PARTYPINCODE), gstin: t(v.PARTYGSTIN), state: t(v.STATENAME) };
  return {
    seller: {
      name: t(v.DISPATCHFROMNAME) || firmName, address: lines(v['DISPATCHFROMADDRESS.LIST'], 'DISPATCHFROMADDRESS'),
      pin: t(v.DISPATCHFROMPINCODE), state: t(v.CMPGSTSTATE) || t(v.DISPATCHFROMSTATENAME), gstin, pan: gstin.length >= 12 ? gstin.slice(2, 12) : '', ...(letterhead ? letterhead(gstin) || {} : LETTERHEAD[gstin] || {}),
    },
    kind, reference: t(v.REFERENCE),
    no: t(v.VOUCHERNUMBER), date: t(v.DATE), type, terms: t(v.BASICDUEDATEOFPYMT), narration: t(v.NARRATION),
    buyer: toUs ? shop : { name: t(v.BASICBUYERNAME) || party, address: lines(v['BASICBUYERADDRESS.LIST'], 'BASICBUYERADDRESS').length ? lines(v['BASICBUYERADDRESS.LIST'], 'BASICBUYERADDRESS') : address, pin: t(v.PARTYPINCODE), gstin: t(v.PARTYGSTIN), state: t(v.STATENAME) },
    consignee: toUs ? shop : { name: party, address, pin: t(v.CONSIGNEEPINCODE) || t(v.PARTYPINCODE), gstin: t(v.CONSIGNEEGSTIN) || t(v.PARTYGSTIN), state: t(v.CONSIGNEESTATENAME) || t(v.STATENAME) },
    placeOfSupply: t(v.PLACEOFSUPPLY), irn: t(v.IRN), ackNo: t(v.IRNACKNO), ackDate: t(v.IRNACKDATE), qr: t(v.IRNQRCODE),
    items, charges, total,
  };
}

export function readRawVoucher(dbPath, externalKey) {
  if (!dbPath || !externalKey) return null;
  const db = new Database(dbPath, { readonly: true, fileMustExist: true });
  try {
    const row = db.prepare('SELECT raw_json FROM vouchers WHERE external_key = ? LIMIT 1').get(externalKey);
    return row?.raw_json ? JSON.parse(row.raw_json) : null;
  } finally { db.close(); }
}

const TAX_LINE = /cgst|sgst|utgst|igst|\bcess\b/i;
const ROUND_LINE = /round|r\s*\/\s*off\b|\brnd\b/i;
export function hsnSummary(inv) {
  const items = inv?.items || [];
  const charges = inv?.charges || [];
  const charged = (re) => charges.filter((c) => re.test(c.name)).reduce((a, c) => a + c.amount, 0);
  const inter = charged(/igst/i) > 0;
  const intra = charged(/cgst|sgst|utgst/i);
  const taxCharged = inter ? charged(/igst/i) : intra;
  const noTax = !inter && !intra;
  const others = charges.filter((c) => !TAX_LINE.test(c.name) && !ROUND_LINE.test(c.name));
  const itemsTotal = items.reduce((a, i) => a + i.amount, 0);
  const build = (adjustment) => {
    const byHsn = new Map();
    for (const it of items) {
      const hsn = it.hsn || '-', k = `${hsn}|${it.igst || it.cgst + it.sgst}`; 
      const row = byHsn.get(k) || { hsn, taxable: 0, c: noTax ? 0 : it.cgst, s: noTax ? 0 : it.sgst, i: it.igst };
      row.taxable += it.amount + (itemsTotal ? (adjustment * it.amount) / itemsTotal : 0);
      byHsn.set(k, row);
    }
    const p2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
    const rows = [...byHsn.values()].map((r) => {
      const taxable = p2(r.taxable);
      const cg = inter ? 0 : p2((taxable * r.c) / 100), sg = inter ? 0 : p2((taxable * r.s) / 100), ig = inter ? p2((taxable * r.i) / 100) : 0;
      return { ...r, taxable, cg, sg, ig, tax: p2(cg + sg + ig) };
    });
    return { rows, inter, adjustment, taxable: rows.reduce((a, r) => a + r.taxable, 0), tax: rows.reduce((a, r) => a + r.tax, 0) };
  };
  const plain = build(0);
  if (noTax) return plain;
  const tries = others.length ? [plain, build(others.reduce((a, c) => a + c.amount, 0)), build(others.filter((c) => c.amount < 0).reduce((a, c) => a + c.amount, 0))] : [plain];
  const best = tries.reduce((b, t) => (Math.abs(t.tax - taxCharged) < Math.abs(b.tax - taxCharged) - 0.005 ? t : b), plain);
  const heads = inter ? [['ig', charged(/igst/i)]] : [['cg', charged(/cgst/i)], ['sg', charged(/sgst|utgst/i)]];
  const rows = best.rows.map((r) => ({ ...r }));
  for (const [k, total] of heads) {
    const shares = shareToPaisa(total, rows.map((r) => Math.abs(r[k])), rows.map((r) => Math.abs(r.taxable)));
    if (shares) rows.forEach((r, i) => { r[k] = shares[i]; });
  }
  for (const r of rows) r.tax = Math.round((r.cg + r.sg + r.ig) * 100) / 100;
  return { ...best, rows, tax: Math.round(rows.reduce((a, r) => a + r.tax * 100, 0)) / 100 };
}

function shareToPaisa(total, weights, fallback) {
  const paise = Math.round((Number(total) || 0) * 100);
  if (!weights.length) return null;
  let w = weights;
  if (!(w.reduce((a, x) => a + x, 0) > 0)) w = fallback || [];
  const sum = w.reduce((a, x) => a + x, 0);
  if (!(sum > 0)) return null;
  const sign = paise < 0 ? -1 : 1, abs = Math.abs(paise);
  const exact = w.map((x) => (abs * x) / sum);
  const out = exact.map((x) => Math.floor(x + 1e-9));
  let left = abs - out.reduce((a, x) => a + x, 0);
  const order = exact.map((x, i) => [x - out[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let j = 0; left > 0 && order.length; j = (j + 1) % order.length, left--) out[order[j][1]]++;
  return out.map((p) => (sign * p) / 100);
}

export async function voucherPdf(wh, v, { letterhead = null, forShop = false } = {}) {
  if (!paperKind(v?.cls)) {
    return { status: 422, error: forShop
      ? 'There is no PDF for this entry. Bills, credit notes and debit notes from Avatar have one.'
      : `This entry (${v?.clsLabel || 'Other'}) is not a bill we gave. Only our own sales bills, credit notes and debit notes have a PDF.` };
  }
  const raw = readRawVoucher(wh?.dbPath, v.externalKey);
  if (!raw) return { status: 404, error: forShop ? 'This bill is not ready yet.' : 'The Tally copy of this bill is not on the server yet.' };
  const inv = invoiceFromRaw(raw, wh.name, letterhead, v.cls);
  return { pdf: await taxInvoicePdf(forShop ? { ...inv, narration: '' } : inv), kind: inv.kind };
}

export async function taxInvoicePdf(inv) {
  if (!inv?.kind) throw new Error('This voucher is not a bill, credit note or debit note we gave, so it has no PDF.');
  const titleOf = { credit: 'Credit Note', debit: 'Debit Note', invoice: 'Tax Invoice' };
  const docTitle = titleOf[inv.kind];
  const doc = new PDFDocument({ size: 'A4', margin: 28, info: { Title: `${docTitle} ${inv.no}`, Author: inv.seller.name } });
  withHindi(doc);
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  const L = 28, R = 567, W = R - L;
  const ink = '#111827', soft = '#4b5563', line = '#9ca3af';
  const box = (x, y, w, h) => doc.lineWidth(0.6).strokeColor(line).rect(x, y, w, h).stroke();
  const text = (s, x, y, o = {}) => doc.font(o.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(o.size || 8).fillColor(o.color || ink).text(s, x, y, { width: o.width, align: o.align || 'left', lineBreak: o.lineBreak !== false });

  // Long and Hindi names take more than one line, so every line is measured and the next one starts below it.
  const tall = (ln, w) => doc.font(ln.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(ln.size || 8).heightOfString(String(ln.s), { width: w });
  const step = (ln, w) => Math.max(ln.gap || 10.5, tall(ln, w) + 1.2);
  const stackH = (rows, w) => rows.reduce((a, ln) => a + step(ln, w), 0);
  const stack = (rows, x, y0, w) => { let at = y0; for (const ln of rows) { text(ln.s, x, at, { ...ln, width: w }); at += step(ln, w); } };

  text(inv.irn ? `${docTitle.toUpperCase()}  (e-Invoice)` : docTitle.toUpperCase(), L, 28, { bold: true, size: 13, width: W, align: 'center' });
  let y = 50;
  if (inv.irn) {
    box(L, y, W, 92);
    text(`IRN : ${inv.irn}`, L + 6, y + 8, { width: W - 110, size: 7.5 });
    text(`Ack No. : ${inv.ackNo}`, L + 6, y + 34, { size: 8 });
    text(`Ack Date : ${tallyDate(inv.ackDate)}`, L + 6, y + 48, { size: 8 });
    if (inv.qr) {
      try { const png = await QRCode.toBuffer(inv.qr, { errorCorrectionLevel: 'L', margin: 0, width: 240 }); doc.image(png, R - 88, y + 4, { width: 84, height: 84 }); } catch {  }
    }
    y += 98;
  }
  const half = W / 2;
  const s = inv.seller;
  const sellerLines = [...s.address, s.pin ? `Pin code : ${s.pin}` : '', s.phone ? `Phone no. : ${s.phone}` : '', s.mobile ? `Mobile no. : ${s.mobile}` : '', s.gstin ? `GSTIN : ${s.gstin}` : '', s.state ? `State : ${s.state}` : '', s.email ? `E-Mail : ${s.email}` : ''].filter(Boolean);
  const cells = inv.kind === 'credit' || inv.kind === 'debit'
    ? [[`${docTitle} No.`, inv.no], ['Dated', tallyDate(inv.date)], ['Reference', inv.reference || ''], ['Place of supply', inv.placeOfSupply || '']]
    : [['Invoice No.', inv.no], ['Dated', tallyDate(inv.date)], ['Mode/Terms of Payment', inv.terms || ''], ['Place of supply', inv.placeOfSupply || '']];
  const inner = half - 12;
  const sellerRows = [{ s: s.name, bold: true, size: 10, gap: 14 }, ...sellerLines.map((ln) => ({ s: ln, color: soft }))];
  const cellRows = cells.flatMap(([k, val]) => [{ s: k, color: soft, size: 7.5, gap: 9 }, { s: val || '-', bold: true, size: 9, gap: 13 }]);
  const sellerH = 10 + Math.max(stackH(sellerRows, inner), stackH(cellRows, inner));
  box(L, y, half, sellerH); box(L + half, y, half, sellerH);
  stack(sellerRows, L + 6, y + 6, inner);
  stack(cellRows, L + half + 6, y + 6, inner);
  y += sellerH;
  const partyBlock = (title, p) => [title, p.name, ...p.address, p.pin ? `Pincode : ${p.pin}` : '', p.gstin ? `GSTIN/UIN : ${p.gstin}` : '', p.state ? `State Name : ${p.state}` : ''].filter(Boolean);
  const buyer = partyBlock('Buyer (Bill to)', inv.buyer), cons = partyBlock('Consignee (Ship to)', inv.consignee);
  const partyRows = (rows) => rows.map((ln, i) => ({ s: ln, bold: i === 1, color: i === 0 ? soft : ink, size: i === 1 ? 9 : 8 }));
  const buyerRows = partyRows(buyer), consRows = partyRows(cons);
  const ph = 10 + Math.max(stackH(buyerRows, inner), stackH(consRows, inner));
  box(L, y, half, ph); box(L + half, y, half, ph);
  stack(buyerRows, L + 6, y + 5, inner);
  stack(consRows, L + half + 6, y + 5, inner);
  y += ph + 6;

  const cols = [['Sr', 20, 'left'], ['Description of Goods', 205, 'left'], ['HSN/SAC', 58, 'left'], ['Quantity', 60, 'right'], ['Rate', 55, 'right'], ['per', 30, 'left'], ['Disc. %', 40, 'right'], ['Amount', 71, 'right']];
  const head = () => { box(L, y, W, 16); let x = L; for (const [h, w, a] of cols) { text(h, x + 3, y + 4, { bold: true, size: 7.5, width: w - 6, align: a }); x += w; } y += 16; };
  head();
  inv.items.forEach((it, i) => {
    const descH = doc.font('Helvetica').fontSize(8).heightOfString(it.name, { width: cols[1][1] - 6 });
    const h = Math.max(14, descH + 4) + (it.batch ? 9 : 0);
    if (y + h > 760) { doc.addPage(); y = 28; head(); }
    const vals = [String(i + 1), it.name, it.hsn, `${qtyText(it.qty)} ${it.unit}`.trim(), money(it.rate), it.per, it.disc ? String(it.disc) : '', money(it.amount)];
    let x = L;
    cols.forEach(([, w, a], c) => { text(vals[c], x + 3, y + 3, { width: w - 6, align: a, bold: c === 7 }); x += w; });
    if (it.batch) text(`Batch : ${it.batch}`, L + cols[0][1] + 3, y + 3 + descH, { size: 6.5, color: soft });
    y += h;
  });
  doc.lineWidth(0.6).strokeColor(line).moveTo(L, y).lineTo(R, y).stroke();
  const taxable = inv.items.reduce((a, i) => a + i.amount, 0);
  const adjusted = hsnSummary(inv).adjustment !== 0;
  const sub = [[adjusted ? 'Total of items' : 'Taxable value', taxable], ...inv.charges.map((c) => [c.name, c.amount])];
  for (const [k, val] of sub) {
    if (y > 770) { doc.addPage(); y = 28; }
    text(k, L + 300, y + 3, { width: 150, align: 'right', color: soft }); text(money(val), R - 100, y + 3, { width: 97, align: 'right' }); y += Math.max(13, tall({ s: k }, 150) + 3.8);
  }
  const byUnit = new Map(); // strips and pieces are not added together
  for (const i of inv.items) byUnit.set(i.unit || '', (byUnit.get(i.unit || '') || 0) + i.qty);
  const qtyTotal = [...byUnit].map(([unit, n]) => `${qtyText(n)} ${unit}`.trim()).join(' + ');
  box(L, y, W, 18);
  text('Total', L + 300, y + 5, { bold: true, width: 150, align: 'right' });
  text(qtyTotal, L + 6, y + 5, { color: soft, width: 310, lineBreak: false }); text(money(inv.total), R - 100, y + 5, { bold: true, width: 97, align: 'right', size: 9 });
  y += 24;
  if (y > 700) { doc.addPage(); y = 28; }
  text(inv.kind === 'credit' ? 'Amount credited (in words)' : 'Amount Chargeable (in words)', L, y, { color: soft }); text(inWords(inv.total), L, y + 10, { bold: true, width: W }); y += 30;

  const { rows: hsnRows, inter } = hsnSummary(inv);
  const byHsn = new Map(hsnRows.map((r) => [r.hsn, r]));
  const hcols = inter ? [['HSN/SAC', 140], ['Taxable Value', 120], ['IGST Rate', 80], ['IGST Amount', 100], ['Total Tax', 99]] : [['HSN/SAC', 110], ['Taxable Value', 95], ['CGST Rate', 55], ['CGST Amount', 80], ['SGST Rate', 55], ['SGST Amount', 80], ['Total Tax', 64]];
  if (y > 720) { doc.addPage(); y = 28; }
  box(L, y, W, 15); let hx = L; for (const [h, w] of hcols) { text(h, hx + 3, y + 4, { bold: true, size: 7.5, width: w - 6, align: 'right' }); hx += w; } y += 15;
  let tTax = 0, tC = 0, tS = 0, tT = 0;
  for (const r of byHsn.values()) {
    const { cg, sg, ig } = r;
    const vals = inter ? [r.hsn, money(r.taxable), `${r.i}%`, money(ig), money(ig)] : [r.hsn, money(r.taxable), `${r.c}%`, money(cg), `${r.s}%`, money(sg), money(cg + sg)];
    hx = L; hcols.forEach(([, w], c) => { text(vals[c], hx + 3, y + 3, { width: w - 6, align: 'right' }); hx += w; });
    y += 13; tT += r.taxable; tC += cg; tS += sg; tTax += cg + sg + ig;
  }
  doc.lineWidth(0.6).strokeColor(line).moveTo(L, y).lineTo(R, y).stroke();
  const totals = inter ? ['Total', money(tT), '', money(tTax), money(tTax)] : ['Total', money(tT), '', money(tC), '', money(tS), money(tTax)];
  hx = L; hcols.forEach(([, w], c) => { text(totals[c], hx + 3, y + 3, { width: w - 6, align: 'right', bold: true }); hx += w; });
  y += 18;
  text('Tax Amount (in words)', L, y, { color: soft }); text(inWords(tTax), L, y + 10, { bold: true, width: W }); y += 30;
  if (inv.narration) {
    const nh = tall({ s: inv.narration }, W);
    if (y + nh > 740) { doc.addPage(); y = 28; }
    text(inv.narration, L, y, { width: W, color: soft }); y += nh + 7;
  }
  if (y > 740) { doc.addPage(); y = 28; }
  if (s.gstin) text(`Company's GST No. : ${s.gstin}${s.pan ? `     Company's PAN : ${s.pan}` : ''}`, L, y, { size: 7.5 });
  y += 14;
  text('Declaration', L, y, { bold: true, size: 7.5 });
  text(`We declare that this ${docTitle.toLowerCase()} shows the actual price of the goods described and that all particulars are true and correct.`, L, y + 10, { width: half - 10, size: 7.5, color: soft });
  text(`for ${s.name}`, L + half, y, { bold: true, width: half, align: 'right' });
  text('Authorised Signatory', L + half, y + 34, { width: half, align: 'right', color: soft });
  text(`This is a Computer Generated ${docTitle}`, L, 796, { width: W, align: 'center', size: 7, color: soft });
  doc.end();
  return done;
}
