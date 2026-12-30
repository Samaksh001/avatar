import { normName } from '../util.mjs';
import { booksInUse } from '../priceBook/engine.mjs';
import { interCompanyTest } from '../priceBook/firms.mjs';
import * as PriceBook from '../priceBook/store.mjs';
import { normalizePhone, mineAddressNumbers } from '../whatsappIdentity.mjs';
import { partyAgeing } from '../creditControl.mjs';
import { bookWindows, companyFamily } from '../companyFamily.mjs';
import { ledgerBalance } from '../reports.mjs';
import { sameLedgers } from '../ledgerIdentity.mjs';
import * as Store from './store.mjs';
import { cityReader } from '../geoMarket/engine.mjs';

const r2 = (n) => Math.round(n * 100) / 100;
const ymd = (v) => String(v || '').replace(/-/g, '');
const daysBetween = (a, b) => Math.round((Date.parse(`${a.slice(0, 4)}-${a.slice(4, 6)}-${a.slice(6, 8)}`) - Date.parse(`${b.slice(0, 4)}-${b.slice(4, 6)}-${b.slice(6, 8)}`)) / 864e5);
const todayYmd = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).replace(/-/g, '');

export function gradeOf(ledgerName) {
  const all = [...String(ledgerName || '').matchAll(/\(([ABCD])\)/gi)];
  return all.length ? all[all.length - 1][1].toUpperCase() : '';
}

function productTest(products) {
  if (!products) return null;
  if (products.sheet) {
    const ids = new Set(PriceBook.listProducts().filter((p) => p.sheet === products.sheet && (!products.section || p.section === products.section)).map((p) => p.id));
    const names = new Set(PriceBook.listLinks().filter((l) => ids.has(l.product_id)).map((l) => normName(l.tally_name)));
    return (name) => names.has(normName(name));
  }
  const words = normName(products.text || '').split(' ').filter(Boolean);
  if (!words.length) return null;
  return (name) => { const n = normName(name); return words.every((w) => n.includes(w)); };
}

export function buildAudience(filters = {}) {
  const from = ymd(filters.from) || '20000101';
  const to = ymd(filters.to) || todayYmd();
  const { used } = booksInUse();
  const isOwn = interCompanyTest();
  const optedOut = new Set(Store.listOptOuts().map((o) => o.phone));
  const ageing = partyAgeing('__combined__');
  const bought = productTest(filters.bought);
  const today = todayYmd();
  const cityOf = cityReader(); 
  const rows = [];
  const windows = bookWindows(used.map((w) => ({ name: w.name, first: w.voucherMinDate })));
  for (const wh of used) {
    if (windows.get(wh.name).newest !== wh.name) continue;
    if (filters.firms?.length && !filters.firms.some((f) => companyFamily(f) === companyFamily(wh.name))) continue;
    const facts = new Map();
    for (const book of used) {
     if (windows.get(book.name).newest !== wh.name) continue;
     const bookTo = windows.get(book.name).to || '99991231';
     const moved = book === wh ? null : sameLedgers(book, wh);
     const keys = new Map(); 
     for (const it of book.items) {
      if (it.cls !== 'SALES' && it.cls !== 'CREDIT_NOTE') continue;
      if (it.date > bookTo) continue;
      let k = keys.get(it.party);
      if (k === undefined) { const n = normName(it.party); keys.set(it.party, k = moved?.get(n)?.norm || n); }
      let f = facts.get(k);
      if (!f) { f = { sales: 0, lastBill: '', firstBill: '', boughtValue: 0 }; facts.set(k, f); }
      if (it.cls === 'SALES') {
        if (it.date > f.lastBill) f.lastBill = it.date;
        if (!f.firstBill || it.date < f.firstBill) f.firstBill = it.date;
      }
      if (it.date >= from && it.date <= to) {
        const v = it.cls === 'CREDIT_NOTE' ? -it.mag : it.mag;
        f.sales += v;
        if (bought && it.cls === 'SALES' && bought(it.name)) f.boughtValue += it.mag;
      }
     }
    }
    for (const l of wh.ledgersArr) {
      const k = l.norm;
      const f = facts.get(k);
      if (!l.isCustomer && !f) continue;
      if (isOwn(l.name)) continue;
      const ag = ageing.get(`${wh.name}::${k}`) || ageing.get(`${wh.key}::${k}`);
      let maxOverdueDays = 0;
      for (const b of ag?.bills || []) if (b.overdue && b.overdueDays > maxOverdueDays) maxOverdueDays = b.overdueDays;
      const phoneRaw = l.mobile || l.phone || mineAddressNumbers(l.address || '', 1)[0] || '';
      const phone = normalizePhone(phoneRaw);
      rows.push({
        firm: wh.name, ledger: l.name, salesman: l.salesmen || '', grade: gradeOf(l.name), place: cityOf(wh, l.name), 
        address: l.address || '', phone: phone.valid ? phone.normalized : '', optedOut: phone.valid && optedOut.has(phone.normalized),
        sales: r2(f?.sales || 0), lastBill: f?.lastBill || '', firstBill: f?.firstBill || '', inactiveDays: f?.lastBill ? daysBetween(today, f.lastBill) : null,
        outstanding: r2(Math.max(0, -ledgerBalance(wh, l))), overdue: r2(ag?.overdueTotal || 0), maxOverdueDays,
        boughtValue: r2(f?.boughtValue || 0),
      });
    }
  }
  return filterRows(rows, filters);
}

export function saysZeroButOwes(fields, all) {
  const dues = ['outstanding', 'overdue'].filter((f) => fields.includes(f));
  const rows = dues.length ? all() : [];
  const owing = new Map(dues.map((f) => [f, new Set(rows.filter((r) => r.phone && r[f] > 0).map((r) => r.phone))]));
  return (row, phone = row.phone) => dues.some((f) => !(row[f] > 0) && owing.get(f).has(phone));
}

export function filterRows(rows, f = {}) {
  const towns = String(f.towns || '').split(',').map((t) => normName(t)).filter(Boolean);
  const grades = (f.grades || []).map((g) => String(g).toUpperCase());
  const salesmen = (f.salesmen || []).map((s) => normName(s));
  const words = normName(f.search || '').split(' ').filter(Boolean);
  const num = (v) => (v === '' || v == null ? null : Number(v));
  return rows.filter((r) => {
    if (num(f.minSales) != null && r.sales < num(f.minSales)) return false;
    if (num(f.maxSales) != null && r.sales > num(f.maxSales)) return false;
    if (towns.length && !towns.some((t) => normName(`${r.ledger} ${r.address} ${r.place}`).includes(t))) return false;
    if (grades.length && !grades.includes(r.grade || 'NONE')) return false;
    if (salesmen.length && !salesmen.includes(normName(r.salesman))) return false;
    if (num(f.minOutstanding) != null && r.outstanding < num(f.minOutstanding)) return false;
    if (num(f.minOverdue) != null && r.overdue < num(f.minOverdue)) return false;
    if (num(f.minOverdueDays) != null && r.maxOverdueDays < num(f.minOverdueDays)) return false;
    if (f.bought && (f.bought.text || f.bought.sheet)) {
      if ((f.bought.mode || 'bought') === 'bought' ? !(r.boughtValue > 0) : r.boughtValue > 0) return false;
    }
    if (f.lastBillBefore && !(r.lastBill && r.lastBill < ymd(f.lastBillBefore))) return false;
    if (f.lastBillAfter && !(r.lastBill && r.lastBill >= ymd(f.lastBillAfter))) return false;
    if (num(f.inactiveDays) != null && !(r.inactiveDays != null && r.inactiveDays >= num(f.inactiveDays))) return false;
    if (words.length && !words.every((w) => normName(`${r.ledger} ${r.place} ${r.salesman}`).includes(w))) return false;
    if (f.withPhoneOnly && !r.phone) return false;
    return true;
  });
}
