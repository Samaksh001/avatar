import { normName, round2 } from './util.mjs';
import * as TaxInvoice from './taxInvoicePdf.mjs';

const CHARGE_WORDS = [
  [/cgst/i, 'CGST (tax)'], [/sgst|utgst/i, 'SGST (tax)'], [/igst/i, 'IGST (tax)'], [/\bcess\b/i, 'Cess (tax)'],
  [/\btcs\b/i, 'TCS (tax)'], [/\btds\b/i, 'TDS (tax)'],
  [/round|r\s*\/\s*off\b|\brnd\b/i, 'Round off'],
  [/scheme|coupon|coupan/i, 'Scheme'], [/discount|\bcd\b/i, 'Discount'],
  [/freight|cartage|transport|tempo/i, 'Freight'],
  [/bank charge|upi charge|boun[sc]e|bonse/i, 'Bank charges'],
  [/\bdiff/i, 'Rate difference'], [/bad debt/i, 'Written off'],
];
export function chargeWord(name, amount = 0) {
  const hit = CHARGE_WORDS.find(([re]) => re.test(String(name || '')));
  return hit ? hit[1] : amount < 0 ? 'Other deduction' : 'Other charge';
}

const title = (s) => String(s || '').replace(/\(.*?\)/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
function moneyPlace(name, group) {
  const n = String(name || '').replace(/\s+/g, ' ').trim();
  const g = `${group?.direct || ''} ${group?.root || ''} ${group?.path || ''}`;
  if (/cash.in.hand/i.test(g) || /^cash\b/i.test(n)) {
    const who = n.match(/^cash\s+(with|of|at)\s+(.+)$/i);
    if (!who) return { how: 'cash', who: '' };
    if (/office/i.test(who[2])) return { how: 'cash', who: 'at our office' };
    return { how: 'cash', who: `${/^at$/i.test(who[1]) ? 'at' : 'with'} ${title(who[2])}` };
  }
  if (/\bupi\b/i.test(n) && !/charge/i.test(n)) return { how: 'upi', who: '' };
  if (/bank/i.test(g) && !/charge/i.test(`${g} ${n}`)) {
    const bank = n.match(/^(.*?\bbank\b(?:\s+of\s+[a-z]+)?)/i);
    return { how: 'bank', who: bank ? title(bank[1]).replace(/\bOf\b/, 'of').replace(/^(Hdfc|Icici|Sbi|Pnb|Idbi|Rbl)\b/, (x) => x.toUpperCase()) : '' };
  }
  return null;
}
const PLACE_WORDS = { cash: 'Cash', upi: 'UPI', bank: 'Bank' };
const placeWord = (p) => `${PLACE_WORDS[p.how]}${p.who ? ` · ${p.who}` : ''}`;

const isParty = (name, group) => /^\d{5}/.test(String(name || '').trim()) || /sundry\s*(debtors|creditors)/i.test(`${group?.root || ''} ${group?.path || ''}`);

const GOODS = new Set(['SALES', 'PURCHASE', 'CREDIT_NOTE', 'DEBIT_NOTE']);

function goodsLines(wh, v) {
  try {
    if (!GOODS.has(v.cls)) return null;
    const raw = TaxInvoice.readRawVoucher(wh.dbPath, v.externalKey);
    if (!raw) return null;
    const inv = TaxInvoice.invoiceFromRaw(raw, wh.name, () => ({}), v.cls);
    if (!inv?.items?.length) return null;
    const lines = inv.items.map((it) => ({ name: it.name, qty: round2(Math.abs(Number(it.qty) || 0)), unit: it.unit || it.per || '', rate: round2(Number(it.rate) || 0), disc: round2(Number(it.disc) || 0), amount: round2(Number(it.amount) || 0) }));
    const charges = (inv.charges || []).filter((c) => round2(c.amount) !== 0).map((c) => ({ name: chargeWord(c.name, c.amount), amount: round2(c.amount) }));
    return { lines, itemsTotal: round2(lines.reduce((s, l) => s + l.amount, 0)), charges, total: round2(inv.total) };
  } catch { return null; }
}

function entryRows(wh, v, entries, own, mine) {
  const groupOf = (n) => (wh.ledgerGroupOf ? wh.ledgerGroupOf(n) : null);
  const others = entries.filter((e) => e.ledger && normName(e.ledger) !== mine).map((e) => { const g = groupOf(e.ledger); return { ...e, party: isParty(e.ledger, g), place: moneyPlace(e.ledger, g) }; });
  if (others.some((e) => e.party)) {
    const places = [...new Set(others.filter((e) => e.place).map((e) => placeWord(e.place)))];
    const name = places.length === 1 ? places[0] : places.length ? 'Payment' : 'Moved to or from another account';
    return own.map((e) => ({ name, amount: round2(Math.abs(e.amount)) }));
  }
  const side = own.reduce((s, e) => s + e.amount, 0) < 0 ? 1 : -1;
  const rows = new Map();
  for (const e of others) {
    const amount = e.amount * side;
    const name = e.place ? placeWord(e.place) : chargeWord(e.ledger, amount);
    rows.set(name, (rows.get(name) || 0) + amount);
  }
  return [...rows].map(([name, amount]) => ({ name, amount: round2(amount) })).filter((r) => r.amount !== 0);
}

export function shopReceipts(wh, ledger, since = '') {
  const mine = normName(ledger || '');
  if (!mine) return [];
  const receipts = (wh?.vouchers || []).filter((v) => v.cls === 'RECEIPT' && v.date >= since);
  const ids = new Set(receipts.map((v) => v.id));
  const own = new Map();
  for (const e of wh?.ledgerEntries || []) if (ids.has(e.voucherId) && normName(e.ledger) === mine) own.set(e.voucherId, (own.get(e.voucherId) || 0) + e.amount);
  return receipts
    .map((v) => ({ date: v.date, no: v.no, amount: round2(own.has(v.id) ? own.get(v.id) : normName(v.party || '') === mine ? Math.abs(Number(v.mag) || 0) : 0) }))
    .filter((r) => r.amount > 0); 
}

export function shopVoucher(wh, ledger, voucherId) {
  const v = wh?.voucherById?.get(Number(voucherId));
  const mine = normName(ledger || '');
  if (!v || !mine) return null;
  const isMine = normName(v.party || '') === mine;
  const entries = (wh.ledgerEntries || []).filter((e) => e.voucherId === v.id);
  const own = entries.filter((e) => normName(e.ledger) === mine);
  if (!isMine && !own.some((e) => e.postsToLedger)) return null;
  const items = !isMine ? [] : (wh.items || []).filter((i) => i.voucherId === v.id)
    .map((i) => ({ name: i.name, qty: round2(i.qty), unit: i.unit, rate: round2(i.rate), amount: round2(i.signed) }));
  const amount = own.length ? round2(Math.abs(own.reduce((s, e) => s + e.amount, 0))) : round2(Math.abs(Number(v.mag) || 0));
  const invoice = items.length ? goodsLines(wh, v) : null;
  return {
    bill: {
      voucher: { no: v.no, type: v.type, cls: v.cls, date: v.date, amount, mag: amount, ref: v.ref || '' },
      items,
      rows: items.length ? [] : entryRows(wh, v, entries, own, mine),
    },
    invoice,
    paper: isMine && items.length ? TaxInvoice.paperKind(v.cls) : null,
  };
}
