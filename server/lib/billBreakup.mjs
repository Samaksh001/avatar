import { round2 } from './util.mjs';
import { hsnSummary, invoiceFromRaw, inWords, readRawVoucher } from './taxInvoicePdf.mjs';

const GOODS = new Set(['SALES', 'PURCHASE', 'CREDIT_NOTE', 'DEBIT_NOTE']);

export function breakupFromRaw(raw, firmName, cls) {
  const inv = invoiceFromRaw(raw, firmName, () => ({}), cls);
  if (!inv?.items?.length) return null;
  const h = hsnSummary(inv);
  const lines = inv.items.map((it) => ({
    name: it.name, hsn: it.hsn, qty: it.qty, unit: it.unit || it.per || '', per: it.per || '',
    rate: it.rate, disc: it.disc, gst: h.tax > 0 ? round2(it.igst || it.cgst + it.sgst) : 0, amount: round2(it.amount),
  }));
  const itemsTotal = round2(lines.reduce((s, l) => s + l.amount, 0));
  const charges = inv.charges.filter((c) => round2(c.amount) !== 0).map((c) => ({ name: c.name, amount: round2(c.amount) }));
  const total = round2(inv.total);
  const tax = h.tax > 0 ? {
    inter: h.inter, taxable: round2(h.taxable), total: h.tax,
    rows: h.rows.map((r) => ({ hsn: r.hsn, taxable: r.taxable, rate: h.inter ? r.i : round2(r.c + r.s), cgst: r.cg, sgst: r.sg, igst: r.ig, tax: r.tax })),
  } : null;
  const units = new Set(lines.map((l) => l.unit.toLowerCase().replace(/[.s]+$/, '')));
  const v = raw?.VOUCHER || raw || {};
  const text = (x) => (x == null ? '' : typeof x === 'object' ? String(x['#text'] ?? '') : String(x)).trim();
  const listed = (x) => (Array.isArray(x) ? x : x == null ? [] : [x]);
  const goodsLedgers = [...new Set(listed(v['ALLINVENTORYENTRIES.LIST'] || v['INVENTORYENTRIES.LIST']).flatMap((it) => listed(it['ACCOUNTINGALLOCATIONS.LIST']).map((a) => text(a.LEDGERNAME))).filter(Boolean))];
  return {
    lines, itemsTotal, charges, total, tax,
    qty: units.size === 1 ? { n: Math.round(lines.reduce((s, l) => s + l.qty, 0) * 10000) / 10000, unit: lines[0].unit } : null,
    priceLevel: text(v.PRICELEVEL), goodsLedger: goodsLedgers.join(', '),
    gap: round2(total - itemsTotal - charges.reduce((s, c) => s + c.amount, 0)),
    words: inWords(total),
    sellerGstin: inv.seller.gstin, buyerGstin: inv.buyer.gstin, placeOfSupply: inv.placeOfSupply, terms: inv.terms, irn: inv.irn, ackNo: inv.ackNo,
  };
}

export function billBreakup(wh, v) {
  if (!GOODS.has(v?.cls)) return null;
  try {
    const raw = readRawVoucher(wh.dbPath, v.externalKey);
    return raw ? breakupFromRaw(raw, wh.name, v.cls) : null;
  } catch (e) { console.warn('[bill breakup]', String(e?.message || e)); return null; }
}
