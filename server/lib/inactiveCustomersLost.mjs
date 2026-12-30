import { succession } from './companySuccession.mjs';
import { indiaYmdOf, normName, round2, subtractDaysYMD } from './util.mjs';
import { firstPhone } from './outstandingAgeing.mjs';
import { isSaleLine, saleValue } from './salesValue.mjs';
import { daysBetween } from './reports.mjs';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function lastFinancialYear(now = new Date()) {
  const d = new Date(now);
  const startYear = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1; 
  return { from: `${startYear - 1}0401`, to: `${startYear}0331`, label: `${MONTHS[3]} ${startYear - 1} – ${MONTHS[2]} ${startYear}` };
}

export function familySales(books, from, to) {
  const perBook = books.map((wh) => {
    const counts = new Map(), sums = new Map(), last = new Map();
    const add = (m, party, amount) => {
      let s = sums.get(m);
      if (!s) { s = new Map(); sums.set(m, s); }
      s.set(party, (s.get(party) || 0) + amount);
    };
    // Sales are before GST and less returns, from the item lines, as in the Sales report. Bills without lines count as they are.
    const lines = (wh?.items || []).filter(isSaleLine);
    const itemised = new Set(lines.map((i) => i.voucherId));
    for (const i of lines) if (i.date >= from && i.date <= to) add(i.date.slice(0, 6), normName(i.party), saleValue(i));
    for (const v of wh?.vouchers || []) {
      if (v.cls !== 'SALES' || !v.date) continue;
      if (v.date > (last.get(v.partyNorm) || '')) last.set(v.partyNorm, v.date);
      if (v.date < from || v.date > to) continue;
      const m = v.date.slice(0, 6);
      counts.set(m, (counts.get(m) || 0) + 1);
      if (!itemised.has(v.id)) add(m, v.partyNorm, Number(v.mag) || 0);
    }
    return { counts, sums, last };
  });
  const sales = new Map(), lastSale = new Map();
  const months = new Set(perBook.flatMap((b) => [...b.counts.keys(), ...b.sums.keys()]));
  for (const m of months) {
    let best = null;
    for (const b of perBook) if ((b.counts.get(m) || 0) > (best ? best.counts.get(m) || 0 : 0)) best = b;
    best = best || perBook.find((b) => b.sums.has(m)); // a month with returns only
    for (const [party, amount] of best?.sums.get(m) || []) sales.set(party, (sales.get(party) || 0) + amount);
  }
  for (const b of perBook) for (const [party, date] of b.last) if (date > (lastSale.get(party) || '')) lastSale.set(party, date);
  return { sales, lastSale };
}

export function withLostSales(result, whs, deps = {}, { sinceDays = 90, now = new Date() } = {}) {
  const fy = lastFinancialYear(now);
  let succ = new Map();
  try { succ = succession(); } catch {  }
  const booksRead = [], booksWaiting = [];
  const perFirm = new Map();
  for (const wh of whs) {
    const books = [wh];
    for (const e of succ.values()) {
      if (!e.retired || e.successor !== wh.name || !e.key) continue;
      if (!deps.isCompanyLoaded?.(e.key)) { booksWaiting.push(e.name); continue; }
      try { books.push(deps.getWarehouse(e.key)); booksRead.push(e.name); } catch { booksWaiting.push(e.name); }
    }
    perFirm.set(wh.name, { wh, ...familySales(books, fy.from, fy.to) });
  }
  const today = indiaYmdOf(new Date(now));
  const cutYmd = subtractDaysYMD(today, sinceDays);
  const rows = [];
  for (const r of result?.rows || []) {
    const fam = perFirm.get(r.firm);
    const norm = normName(r.name);
    const led = fam?.wh?.ledgers?.get?.(norm);
    let { lastSaleDate, inactiveDays } = r;
    let lastSaleInOldBooks = false;
    const famLast = fam?.lastSale.get(norm) || '';
    if (famLast > (lastSaleDate || '')) {
      if (famLast >= cutYmd) continue; 
      lastSaleDate = famLast; lastSaleInOldBooks = true;
      inactiveDays = daysBetween(famLast, today);
    }
    rows.push({
      ...r, lastSaleDate, inactiveDays, lastSaleInOldBooks,
      salesman: led?.salesmen || '', phone: firstPhone(led?.mobile, led?.phone),
      lastYearSales: round2(fam?.sales.get(norm) || 0),
    });
  }
  rows.sort((a, b) => b.lastYearSales - a.lastYearSales || (b.totalSales || 0) - (a.totalSales || 0));
  return { ...result, rows, total: { ...(result?.total || {}), count: rows.length }, lastYear: { ...fy, booksRead, booksWaiting } };
}
