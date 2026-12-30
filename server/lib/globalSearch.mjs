import { resolveWarehouses } from './warehouseRuntime.mjs';
import { encodeRetailerId } from './retailer360.mjs';
import { openMetaDb } from './metaDbRuntime.mjs';
import { round2 } from './util.mjs';
import { isShopAccount } from './shopLedger.mjs';

export function globalSearch({ firm, query, keepRows = null, shopsOnly = false, opensFirm = null } = {}) {
  const q = (query || '').trim();
  if (q.length < 2) return { retailers: [], products: [], salesmen: [], orders: [] };
  const ql = q.toLowerCase();
  const f = firm || '__combined__';
  const whs = resolveWarehouses(f);

  let retailers = [];
  const products = [];
  const salesmenSet = new Map(); 
  const seenR = new Set();
  const seenP = new Set();
  const wantR = 200;
  for (const wh of whs) {
    if (opensFirm && !opensFirm(wh.firm)) continue;
    for (const l of wh.isPeriodView ? [] : wh.ledgersArr || []) {
      const sm = l.salesmen && l.salesmen !== '(Ungrouped)' ? l.salesmen : '';
      if (sm && sm.toLowerCase().includes(ql)) salesmenSet.set(sm, true);
      if (!l.isCustomer) continue;
      if (retailers.length < wantR && l.name.toLowerCase().includes(ql)) {
        const key = wh.firm + '::' + l.name;
        const shop = isShopAccount(l);
        if (!seenR.has(key) && (shop || !shopsOnly)) {
          seenR.add(key);
          retailers.push({
            shop,
            id: encodeRetailerId(wh.firm, l.name), title: l.name, firm: wh.firm,
            city: l.city, group: sm, mobile: l.mobile,
            salesman: l.salesmen || '',
          });
        }
      }
    }
    for (const s of wh.stockSummary || []) {
      if (products.length >= 8) break;
      if (s.name && s.name.toLowerCase().includes(ql)) {
        const key = s.name.toLowerCase();
        if (!seenP.has(key)) {
          seenP.add(key);
          products.push({
            title: s.name, firm: wh.firm,
            subtitle: [s.group, s.closingQty != null ? `${round2(s.closingQty)} in stock` : ''].filter(Boolean).join(' · '),
          });
        }
      }
    }
  }

  let orders = [];
  try {
    const db = openMetaDb();
    const like = '%' + q + '%';
    const scoped = f !== '__combined__';
    const sql = `SELECT id, firm, order_number, retailer_ledger_name, status, salesman, salesman_user_id FROM orders
      WHERE (order_number LIKE ? OR retailer_ledger_name LIKE ?) ${scoped ? 'AND firm = ?' : ''}
      ORDER BY id DESC LIMIT ${keepRows ? 100 : 6}`;
    let rows = db.prepare(sql).all(...(scoped ? [like, like, f] : [like, like]));
    if (opensFirm) rows = rows.filter((o) => opensFirm(o.firm));
    if (keepRows) rows = keepRows(rows).slice(0, 6);
    orders = rows.map((o) => ({ id: o.id, firm: o.firm, status: o.status, number: o.order_number, title: o.order_number, subtitle: [o.retailer_ledger_name, o.status].filter(Boolean).join(' · '), retailer: o.retailer_ledger_name || '' }));
  } catch { orders = []; }

  retailers = shopHits(retailers, keepRows);
  const salesmen = [...salesmenSet.keys()].slice(0, 5).map((title) => ({ title }));
  return { retailers, products, salesmen, orders };
}

export function shopHits(retailers, keepRows = null) {
  let list, mine = null;
  if (keepRows) {
    mine = new Set(keepRows(retailers).map((r) => r.id));
    list = [...retailers.filter((r) => mine.has(r.id)), ...retailers.filter((r) => !mine.has(r.id))];
  } else list = [...retailers.filter((r) => r.shop), ...retailers.filter((r) => !r.shop)];
  return list.slice(0, 8).map(({ salesman: _s, shop: _p, city, group, mobile, ...r }) => ({
    ...r, subtitle: [city, group, !mine || mine.has(r.id) ? mobile : ''].filter(Boolean).join(' · '),
  }));
}
