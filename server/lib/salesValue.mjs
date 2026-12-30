
export const SALES_BASIS = 'Before GST, less returns (credit notes), without bills between our own firms';
export const SALES_CLASSES = ['SALES', 'CREDIT_NOTE'];

export const isSaleLine = (it) => !!it && (it.cls === 'SALES' || it.cls === 'CREDIT_NOTE');

export function saleValue(it) {
  if (!it) return 0;
  const m = Number(it.mag) || 0;
  return it.cls === 'SALES' ? m : it.cls === 'CREDIT_NOTE' ? -m : 0;
}

export function saleQty(it) {
  if (!it) return 0;
  const q = Math.abs(Number(it.qty) || 0);
  return it.cls === 'SALES' ? (Number(it.qty) || 0) : it.cls === 'CREDIT_NOTE' ? -q : 0;
}

export function countsAsSale(it, isOwnFirm) {
  return isSaleLine(it) && !(isOwnFirm && isOwnFirm(it.party));
}
