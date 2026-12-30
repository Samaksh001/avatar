import { resolveWarehouses } from '../warehouseRuntime.mjs';
import { inRange } from '../reports.mjs';
import { normName, ymd, isAvatarRootGroup } from '../util.mjs';

function monthsAgoYmd(todayYmd8, months) {
  const y = +todayYmd8.slice(0, 4), m = +todayYmd8.slice(4, 6), d = +todayYmd8.slice(6, 8);
  const dt = new Date(y, m - 1, d);
  dt.setMonth(dt.getMonth() - months);
  return `${dt.getFullYear()}${String(dt.getMonth() + 1).padStart(2, '0')}${String(dt.getDate()).padStart(2, '0')}`;
}
function monthKey(d8) { return d8.slice(0, 6); }

function emptyPeriod() {
  return { salesValue: 0, creditNoteValue: 0, avatarValue: 0, wholesaleValue: 0, saleCount: 0, activeMonths: new Set(), categories: new Set(), avatarCategories: new Set() };
}

export function buildPrestigeFacts(firm, { periodMonths = 12, asOf } = {}) {
  const whs = resolveWarehouses(firm || '__combined__');
  const today = asOf || ymd(new Date().toISOString());
  const periodStart = monthsAgoYmd(today, periodMonths);
  const previousStart = monthsAgoYmd(today, periodMonths * 2);
  const previousEnd = periodStart;

  const facts = new Map(); 

  for (const wh of whs) {
    const wfirm = wh.name;
    for (const l of wh.isPeriodView ? [] : wh.ledgersArr) {
      if (!l.isCustomer) continue;
      const key = wfirm + '::' + l.norm;
      facts.set(key, {
        firm: wfirm, ledgerName: l.name, mobile: l.mobile || '', salesman: l.salesmen || '', gstin: l.gstin || '',
        firstSaleDate: '', lastSaleDate: l.lastSaleDate || '',
        period: emptyPeriod(), previous: emptyPeriod(),
      });
    }

    for (const v of wh.vouchers) {
      const key = wfirm + '::' + v.partyNorm;
      const f = facts.get(key);
      if (!f) continue; 
      if (v.cls === 'SALES') {
        if (!f.firstSaleDate || v.date < f.firstSaleDate) f.firstSaleDate = v.date;
        if (v.date > f.lastSaleDate) f.lastSaleDate = v.date;
        if (inRange(v.date, { from: periodStart, to: today })) {
          f.period.salesValue += v.mag; f.period.saleCount++; f.period.activeMonths.add(monthKey(v.date));
        } else if (inRange(v.date, { from: previousStart, to: previousEnd })) {
          f.previous.salesValue += v.mag; f.previous.saleCount++;
        }
      } else if (v.cls === 'CREDIT_NOTE') {
        if (inRange(v.date, { from: periodStart, to: today })) f.period.creditNoteValue += v.mag;
        else if (inRange(v.date, { from: previousStart, to: previousEnd })) f.previous.creditNoteValue += v.mag;
      }
    }

    for (const it of wh.items) {
      if (it.cls !== 'SALES') continue;
      const key = wfirm + '::' + normName(it.party);
      const f = facts.get(key);
      if (!f) continue;
      const bucket = inRange(it.date, { from: periodStart, to: today }) ? f.period : (inRange(it.date, { from: previousStart, to: previousEnd }) ? f.previous : null);
      if (!bucket) continue;
      const isAvatar = isAvatarRootGroup(it.rootStockGroup);
      if (isAvatar) { bucket.avatarValue += it.mag; if (it.category) bucket.avatarCategories.add(it.category); }
      else bucket.wholesaleValue += it.mag;
      if (it.category) bucket.categories.add(it.category);
    }
  }

  for (const f of facts.values()) {
    for (const p of [f.period, f.previous]) {
      p.netSales = Math.round((p.salesValue - p.creditNoteValue) * 100) / 100;
      p.activeMonthCount = p.activeMonths.size;
      p.categoryCount = p.categories.size;
      p.avatarCategoryCount = p.avatarCategories.size;
      const lineTotal = p.avatarValue + p.wholesaleValue;
      p.avatarShare = lineTotal > 0 ? Math.round((p.avatarValue / lineTotal) * 1000) / 10 : 0;
    }
    f.monthsSinceFirstSale = f.firstSaleDate ? monthsBetween(f.firstSaleDate, today) : null;
  }

  return { firm: firm || '__combined__', today, periodStart, periodEnd: today, previousStart, previousEnd, periodMonths, facts };
}

function monthsBetween(fromYmd8, toYmd8) {
  const fy = +fromYmd8.slice(0, 4), fm = +fromYmd8.slice(4, 6);
  const ty = +toYmd8.slice(0, 4), tm = +toYmd8.slice(4, 6);
  return (ty - fy) * 12 + (tm - fm);
}

export function factKey(firm, ledgerName) { return firm + '::' + normName(ledgerName); }
