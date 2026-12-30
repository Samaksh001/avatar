import { countsAsSale, saleQty, saleValue, SALES_BASIS } from './salesValue.mjs';
import { normName, round2 } from './util.mjs';

const NO_TOWN = 'Town not known';
const inDates = (d, r) => (!r?.from || d >= r.from) && (!r?.to || d <= r.to);

export function productSales(whs, { item, range = null, keep = null, isOwnFirm = () => false, townsFor = () => () => '', billLimit = 40, only = {} } = {}) {
  const want = normName(item);
  const oldNames = new Map(); 
  for (const wh of whs) if (!wh.isPeriodView) oldNames.set(wh.name, wh.itemOldNames);
  const total = { qty: 0, value: 0 }; const bills = new Set(); const shops = new Set();
  const groups = { months: new Map(), shops: new Map(), towns: new Map(), salesmen: new Map() };
  const lines = new Map(); let lastSold = ''; let unit = '';
  const add = (map, key, name, it, bill, shop, more) => {
    let g = map.get(key);
    if (!g) { g = { key, name, qty: 0, value: 0, last: '', billSet: new Set(), shopSet: new Set(), ...more }; map.set(key, g); }
    g.qty += saleQty(it); g.value += saleValue(it);
    if (it.cls === 'SALES') { g.billSet.add(bill); g.shopSet.add(shop); if (it.date > g.last) g.last = it.date; }
  };
  for (const wh of whs) {
    const firm = wh.periodOf || wh.name;
    const today = oldNames.get(firm);
    const townOf = townsFor(wh); const towns = new Map();
    for (const it of wh.items) {
      const k = normName(it.name);
      if (k !== want && normName(wh.itemOldNames?.get(k) || today?.get(k) || '') !== want) continue;
      if (!countsAsSale(it, isOwnFirm) || !inDates(it.date || '', range)) continue;
      if (keep && !keep(it, wh)) continue;
      const party = it.party || '(No party)'; const pk = normName(party);
      const bill = `${wh.name}::${it.voucherId}`; const shop = `${firm}::${pk}`;
      if (!towns.has(pk)) { const l = wh.ledgers?.get(pk); let t = ''; try { t = l ? townOf(l) : ''; } catch { t = ''; } towns.set(pk, t || NO_TOWN); }
      const town = towns.get(pk); const salesman = wh.ledgerGroupOf?.(party)?.salesmen || 'No salesman';
      if ((only.shop && normName(only.shop) !== pk) || (only.town && normName(only.town) !== normName(town)) || (only.salesman && normName(only.salesman) !== normName(salesman))) continue;
      total.qty += saleQty(it); total.value += saleValue(it); unit ||= it.unit || '';
      if (it.cls === 'SALES') { bills.add(bill); shops.add(shop); if (it.date > lastSold) lastSold = it.date; }
      add(groups.months, String(it.date).slice(0, 6), String(it.date).slice(0, 6), it, bill, shop);
      add(groups.shops, shop, party, it, bill, shop, { firm, town });
      add(groups.towns, normName(town), town, it, bill, shop);
      add(groups.salesmen, normName(salesman), salesman, it, bill, shop);
      const line = lines.get(bill) || { firm: wh.name, voucherId: it.voucherId, no: it.voucherNo || it.no || '', date: it.date, party, isReturn: it.cls !== 'SALES', narration: wh.voucherById?.get(it.voucherId)?.narration || '', qty: 0, value: 0 };
      line.qty += saleQty(it); line.value += saleValue(it); lines.set(bill, line);
    }
  }
  const out = (map) => [...map.values()].map(({ billSet, shopSet, ...g }) => ({ ...g, qty: round2(g.qty), value: round2(g.value), bills: billSet.size, shops: shopSet.size }));
  const byValue = (a, b) => b.value - a.value || b.qty - a.qty || a.name.localeCompare(b.name);
  return {
    item, basis: SALES_BASIS, unit, lastSold,
    total: { qty: round2(total.qty), value: round2(total.value), bills: bills.size, shops: shops.size },
    months: out(groups.months).sort((a, b) => a.key.localeCompare(b.key)),
    shops: out(groups.shops).sort(byValue), towns: out(groups.towns).sort((a, b) => (a.name === NO_TOWN) - (b.name === NO_TOWN) || byValue(a, b)), salesmen: out(groups.salesmen).sort(byValue),
    bills: [...lines.values()].sort((a, b) => String(b.date).localeCompare(String(a.date)) || Number(b.voucherId) - Number(a.voucherId)).slice(0, billLimit).map((l) => ({ ...l, qty: round2(l.qty), value: round2(l.value) })),
  };
}
