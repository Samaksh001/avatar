
export const COIL_METRES = 90;

const LENGTH_UNIT = /^(m|mt|mtr|mtrs|mts|metre|metres|meter|meters|rmt|rm)\.?$/i;
export const isLengthUnit = (unit) => LENGTH_UNIT.test(String(unit || '').trim());

export function sellsByMetre({ unit, name } = {}) {
  if (String(unit || '').trim()) return isLengthUnit(unit);
  return /\b(mtr|mtrs|metre|meter)\.?\s*$/i.test(String(name || ''));
}

export function metresInName(name) {
  const m = /(\d{2,4})\s*(?:mtr|mtrs|metre|meter|m)\b/i.exec(String(name || ''));
  return m ? Number(m[1]) : null;
}

export function bookPricesPerMetre(product) {
  return isLengthUnit(product?.unit) || /\b(per|\/)\s*(mtr|metre|meter|m)\b/i.test(String(product?.name || ''));
}

export const coilMetres = (product) => metresInName(product?.name) || COIL_METRES;

const round6 = (n) => Math.round(n * 1e6) / 1e6;

export function metrePack(product, fromRates = null) {
  if (bookPricesPerMetre(product)) return 1;
  if (metresInName(product?.name)) return round6(1 / metresInName(product.name));
  if (fromRates != null && fromRates > 0 && fromRates < 1) return round6(fromRates);
  return round6(1 / COIL_METRES);
}

export function effectivePack(link, item, product) {
  const saved = Number(link?.pack) || 1;
  if (!link || link.confirmed || link.method === 'manual') return saved;
  if (saved >= 1 && sellsByMetre(item) && product && !bookPricesPerMetre(product)) return metrePack(product);
  return saved;
}
