import { round2, normName, todayIndiaYmd } from './util.mjs';
import { isTestingCompany } from './companyFamily.mjs';
import { todayNorm } from './ledgerIdentity.mjs';
import { addDays, salesmanLookup, matchesSearch, windowFor, MIN_AMOUNT, qtyOf } from './optionalOrders.mjs';

export const TALLY_SOURCE = 'Tally';
export const TALLY_ORDER_DAYS = 30;
export const TALLY_ORDER_LIMIT = 1500;

const MARKER = /Avatar source order:\s*([^|]+?)\s*(?:\||$)/i;
export function sourceMarkerOf(narration) {
  const m = MARKER.exec(String(narration || ''));
  return m ? m[1].trim() : '';
}

const companyOf = (o) => String(o?.tally_company_name || o?.firm || '');
const appSourceId = (o) => String(o?.source_order_id || o?.order_number || (o?.id != null ? `BI-${o.id}` : ''));
const isoDay = (d) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;

export function tallyOrderRows(whs, appOrders = [], { asOf, days = TALLY_ORDER_DAYS, search = '', combined = false, limit = TALLY_ORDER_LIMIT } = {}) {
  const today = /^\d{8}$/.test(String(asOf || '')) ? String(asOf) : todayIndiaYmd();
  const from = addDays(today, -(Math.max(1, Number(days) || TALLY_ORDER_DAYS) - 1));
  const billsFrom = windowFor(today).from;
  const markers = new Set(); const numbers = new Set(); const books = new Map((whs || []).map((wh) => [wh.name, wh]));
  for (const o of appOrders || []) {
    const company = companyOf(o);
    if (!company) continue;
    const src = appSourceId(o);
    if (src) markers.add(`${company}\u001f${src}`);
    if (o.firm && o.firm !== company && src) markers.add(`${o.firm}\u001f${src}`);
    if (o.tally_voucher_number) numbers.add(`${company}\u001f${String(o.tally_voucher_number).trim()}\u001f${todayNorm(books.get(company), o.retailer_ledger_name)}`);
  }
  const salesmanOf = salesmanLookup(whs);
  const rows = []; let duplicates = 0; let older = 0; let notCustomers = 0;
  const take = (wh, v, kind) => {
    if (isNonCustomer(wh, v.party)) { notCustomers++; return; }
    const marker = sourceMarkerOf(v.narration);
    const claimed = marker
      ? markers.has(`${wh.name}\u001f${marker}`)
      : numbers.has(`${wh.name}\u001f${String(v.no || '').trim()}\u001f${normName(v.party)}`);
    if (claimed) { duplicates++; return; }
    if (!matchesSearch(search, v.party, v.no, v.type)) return;
    const key = v.key || `${wh.name}:${kind}:${v.no}:${v.date}:${normName(v.party)}:${v.amount}`;
    rows.push({
      id: `tally:${key}`,
      tally_key: key,
      tally_kind: kind, 
      voucher_type: v.type || (kind === 'order' ? 'Sales Order' : ''),
      source: TALLY_SOURCE,
      readOnly: true,
      firm: wh.name,
      tally_company_name: wh.name,
      order_number: v.no || '',
      tally_voucher_number: v.no || '',
      retailer_ledger_name: v.party || '',
      salesman: salesmanOf(wh.name, v.party) || '',
      order_date: v.date, 
      created_at: `${isoDay(v.date)}T00:00:00.000Z`,
      status: 'In Tally',
      tally_export_status: 'In Tally',
      total_amount: round2(v.amount || 0),
      item_count: v.itemCount || 0,
      narration: v.narration || '',
      app_source_order: marker || null,
      created_by: 'Tally',
    });
  };
  for (const wh of whs || []) {
    if (combined && isTestingCompany(wh.name)) continue;
    for (const so of wh.salesOrders || []) {
      if (!so.date || so.date < from) { older++; continue; }
      take(wh, { ...so, type: 'Sales Order' }, 'order');
    }
    for (const b of wh.optionalBills || []) {
      if (!b.date || b.amount < MIN_AMOUNT) continue;
      if (b.date < billsFrom) { older++; continue; }
      take(wh, { no: b.no, key: b.externalKey, date: b.date, party: b.party, amount: b.amount, narration: b.narration, type: b.type, itemCount: (b.items || []).length }, 'optional');
    }
  }
  rows.sort((a, b) => (a.order_date === b.order_date ? a.retailer_ledger_name.localeCompare(b.retailer_ledger_name) : a.order_date < b.order_date ? 1 : -1));
  const cut = rows.length > limit;
  return { rows: cut ? rows.slice(0, limit) : rows, from, billsFrom, today, duplicates, older, notCustomers, truncated: cut, total: rows.length };
}

export function isNonCustomer(wh, party) {
  try {
    const g = wh?.ledgerGroupOf ? wh.ledgerGroupOf(party) : null;
    const root = String(g?.root || '');
    if (!root || root === '(Ungrouped)') return false;
    return !/sundry\s*debtors/i.test(`${root} ${g?.path || ''}`);
  } catch { return false; }
}

const num = (v) => { const n = Number(String(v ?? '').replace(/[^0-9.-]/g, '').replace(/\.$/, '')); return Number.isFinite(n) ? n : 0; };

export function tallyOrderDetail(whs, key) {
  const k = String(key || '');
  if (!k) return { ok: false, error: 'Which Tally order?' };
  for (const wh of whs || []) {
    const salesman = (party) => salesmanLookup([wh])(wh.name, party) || '';
    const so = (wh.salesOrders || []).find((o) => o.key === k);
    if (so) {
      const items = (wh.soItems || []).filter((l) => l.sales_order_external_key === k).map((l) => {
        const qty = Math.abs(num(l.quantity));
        const amount = Math.abs(num(l.amount));
        return { item: l.item_name || '', qty: round2(qty), unit: l.unit || '', rate: round2(Math.abs(num(l.rate)) || (qty ? amount / qty : 0)), amount: round2(amount) };
      });
      return {
        ok: true,
        order: {
          firm: wh.name, key: k, kind: 'order', type: 'Sales Order', number: so.no || '', date: so.date, party: so.party || '', salesman: salesman(so.party),
          amount: round2(so.amount || 0), narration: so.narration || '', appSourceOrder: sourceMarkerOf(so.narration) || null,
        },
        items,
      };
    }
    const b = (wh.optionalBills || []).find((o) => o.externalKey === k);
    if (b) {
      const items = (b.items || []).map((it) => ({ item: it.name || '', qty: round2(Math.abs(it.qty || 0)), unit: it.unit || '', rate: round2(it.qty ? Math.abs(it.amount || 0) / Math.abs(it.qty) : 0), amount: round2(Math.abs(it.amount || 0)) }));
      return {
        ok: true,
        order: {
          firm: wh.name, key: k, kind: 'optional', type: b.type || 'Optional bill', number: b.no || '', date: b.date, party: b.party || '', salesman: salesman(b.party),
          amount: round2(b.amount || 0), narration: b.narration || '', appSourceOrder: sourceMarkerOf(b.narration) || null, qty: qtyOf(b.items),
        },
        items,
      };
    }
  }
  return { ok: false, error: 'That Tally order is not in the synced books.' };
}
