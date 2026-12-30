import { normName, round2 } from './util.mjs';

export function pickCatalogueRows(warehouses, { listRate } = {}) {
  const byName = new Map();
  for (const wh of warehouses || []) {
    for (const s of wh.stockSummary || []) {
      if (!s?.name) continue;
      const key = normName(s.name);
      const meta = wh.itemMeta?.get(key) || {};
      const have = byName.get(key);
      if (have) { have.qty = round2(have.qty + (Number(s.closingQty) || 0)); continue; }
      let rate = 0;
      try { rate = Number(listRate?.(s.name)) || 0; } catch { rate = 0; }
      byName.set(key, {
        name: s.name,
        group: s.group || meta.group || '',
        alias: String(meta.aliases || '').slice(0, 200),
        unit: meta.unit || '',
        qty: round2(Number(s.closingQty) || 0),
        rate: rate > 0 ? round2(rate) : 0,
      });
    }
  }
  return [...byName.values()];
}

export function repriceForRetailer(items, { retailerRate, listRate } = {}) {
  return (items || []).map((it) => {
    const name = it?.stockItemName;
    let rate = null;
    try {
      const r = retailerRate?.(name);
      if (r?.ok && Number(r.rate) > 0) rate = Number(r.rate);
    } catch {  }
    if (rate == null) {
      try { const l = Number(listRate?.(name)); if (l > 0) rate = l; } catch {  }
    }
    if (rate == null) rate = Number(it?.rate) > 0 ? Number(it.rate) : 0;
    rate = round2(rate);
    const quantity = Number(it?.quantity) || 0;
    return { ...it, rate, amount: round2(quantity * rate) };
  });
}
