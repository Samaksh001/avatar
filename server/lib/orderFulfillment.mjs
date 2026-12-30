import { resolveWarehouses } from './warehouseRuntime.mjs';
import { normName } from './util.mjs';
import { refreshForRead, salesmanMap } from './billLifecycle.mjs';
import { inCombinedScope } from './combinedFirms.mjs';
import * as Store from './billLifecycleStore.mjs';
import { diffBill } from './shortageDetection.mjs';

function sumByName(items) {
  const m = new Map();
  for (const it of items || []) {
    const cur = m.get(it.name) || { name: it.name, qty: 0, amount: 0 };
    cur.qty += Number(it.qty) || 0;
    cur.amount += Number(it.amount) || 0;
    m.set(it.name, cur);
  }
  return m;
}

export function buildOrderFulfillment(firm, { asOf, onlyRetailer = null } = {}) {
  refreshForRead(firm, { asOf });
  const whs = resolveWarehouses(firm || '__combined__');
  const smMap = salesmanMap(whs);
  const keep = inCombinedScope(firm);

  const orders = new Map(); 
  for (const c of Store.listConfirmations(firm, onlyRetailer)) {
    if (!keep(c.firm)) continue;
    const key = c.firm + '::' + c.external_key;
    const origByName = sumByName(c.originalItems);
    const finalByName = sumByName(c.finalItems);
    const items = new Map();
    for (const name of new Set([...origByName.keys(), ...finalByName.keys()])) {
      const o = origByName.get(name); const b = finalByName.get(name);
      items.set(name, { name, orderedQty: o?.qty || 0, billedQty: b?.qty || 0, orderedValue: o?.amount || 0, billedValue: b?.amount || 0 });
    }
    orders.set(key, {
      firm: c.firm, orderNumber: c.external_key, orderVoucherNo: c.voucher_number, orderDate: c.voucher_date,
      retailer: c.party_ledger_name, salesman: smMap.get(c.firm + '::' + normName(c.party_ledger_name)) || '',
      items,
      originalItems: c.originalItems, finalItems: c.finalItems,
    });
  }
  return orders; 
}

function round2(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }

export function flattenItems(order) {
  const changeByItem = new Map(
    diffBill({ originalItems: order.originalItems || [], finalItems: order.finalItems || [] })
      .lines.map((l) => [l.itemName, l]),
  );
  return [...order.items.values()].map((it) => {
    const diff = changeByItem.get(it.name);
    const shortageQty = round2(Math.max(0, it.orderedQty - it.billedQty));
    const unitValue = it.orderedQty > 0 ? it.orderedValue / it.orderedQty : (it.billedQty !== 0 ? Math.abs(it.billedValue / it.billedQty) : 0);
    return {
      name: it.name, orderedQty: round2(it.orderedQty), billedQty: round2(it.billedQty),
      shortageQty, shortageValue: round2(shortageQty * unitValue),
      fullyBilled: shortageQty <= 0.001,
      change: diff?.change || 'unchanged',
      orderedLines: diff?.orderedLines || 0,
    };
  });
}
