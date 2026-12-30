/** Which goods Buying, minimum stock, Product plan, Product Intelligence and Margins look after. One test, so the pages agree. */
import { hasOwnBrand, isOwnBrandGroup } from '../companyProfileCore.mjs';
import { openMetaDb } from '../metaDbRuntime.mjs';
import { normName } from '../util.mjs';
import { isAvatarBrand } from './engine.mjs';

const NO_MARKS = { stamp: '', has: () => false };

/** Products marked as our own brand in Product Intelligence. A mark the app itself made for a brand that is no longer ours does not count. */
export function ownMarks() {
  if (!hasOwnBrand()) return NO_MARKS;
  let db;
  try {
    db = openMetaDb();
    const rows = db.prepare("SELECT item_key, updated_at FROM product_intelligence WHERE classification = 'Avatar'").all();
    if (!rows.length) return NO_MARKS;
    let old = [];
    try {
      old = db.prepare("SELECT value FROM classification_rules WHERE field = 'rootStockGroup' AND operator = 'equals' AND result = 'Avatar' AND (rule_name = 'Avatar brand (own)' OR rule_name LIKE 'Brand: %')").all()
        .filter((r) => !isOwnBrandGroup(r.value)).map((r) => normName(r.value));
    } catch { old = []; }
    const keys = new Set(rows.map((r) => normName(r.item_key)));
    const notOurs = new Set(old);
    const last = rows.reduce((a, r) => (String(r.updated_at || '') > a ? String(r.updated_at) : a), '');
    return {
      stamp: `${keys.size}|${last}|${old.join('/')}`,
      has: (firm, { name, brand }) => keys.has(normName(`${String(firm || '').trim()}::${String(name || '').trim()}`)) && !notOurs.has(normName(brand)),
    };
  } catch { return NO_MARKS; } finally { try { db?.close(); } catch { /* already closed */ } }
}

/** Is this one of our goods? With no own brand set, everything the company trades is. */
export const isPlanned = (firm, { brand, group, name }, marks = NO_MARKS) => !hasOwnBrand()
  || isAvatarBrand({ brand, group, name }) || marks.has(firm, { name, brand });
