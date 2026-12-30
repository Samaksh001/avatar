
const CODE = /^[A-Z]{0,4}-?\d{4,}$/;
export function itemCodeOf(name) {
  const first = String(name || '').trim().split(/\s+/)[0].toUpperCase();
  return first && CODE.test(first) ? first : null;
}

const UNGROUPED = '(Ungrouped)';
const codeCache = new WeakMap(); 
function brandsByCode(itemMeta) {
  let m = codeCache.get(itemMeta);
  if (m) return m;
  m = new Map();
  for (const x of itemMeta.values()) {
    const code = itemCodeOf(x?.name), brand = x?.rootStockGroup;
    if (!code || !brand || brand === UNGROUPED) continue;
    if (!m.has(code)) m.set(code, new Set());
    m.get(code).add(brand);
  }
  codeCache.set(itemMeta, m);
  return m;
}

export function brandByItemCode(itemMeta, name) {
  const code = itemCodeOf(name);
  if (!code || !itemMeta || typeof itemMeta.values !== 'function') return null;
  const brands = brandsByCode(itemMeta).get(code);
  return brands && brands.size === 1 ? [...brands][0] : null;
}

export const unplacedLine = (it) => it?.directStockGroup === UNGROUPED;
