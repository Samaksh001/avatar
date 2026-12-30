import { resolveWarehouses } from './warehouseRuntime.mjs';
import { normName } from './util.mjs';
import { gstRateOf } from './gstRate.mjs';

const RANK = { tally_item: 3, tally_bills: 2 };

export function itemGstRate(itemName, { firm = null, sheetPct = null } = {}) {
  const key = normName(itemName || '');
  let best = null;
  if (key) {
    let whs = [];
    try { whs = resolveWarehouses(firm && firm !== '__combined__' ? firm : '__combined__') || []; } catch { whs = []; }
    for (const wh of whs) {
      const meta = wh?.itemMeta?.get?.(key);
      if (!meta) continue;
      const g = gstRateOf(meta);
      if (!best || (RANK[g.source] || 0) > (RANK[best.source] || 0)) best = g;
      if (best.source === 'tally_item') break;
    }
  }
  if (best && !best.assumed) return best;
  return gstRateOf(null, { sheetPct });
}
