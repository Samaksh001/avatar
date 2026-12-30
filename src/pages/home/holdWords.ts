
export const isWholeShop = (h: { orderRef?: string | null }) => !String(h.orderRef || '').trim();

export const holdWhat = (h: { orderRef?: string | null }) => (isWholeShop(h) ? 'Shop on payment hold' : `order ${String(h.orderRef).trim()}`);

export function holdsTitle(rows: { orderRef?: string | null }[]): string {
  const shops = rows.filter(isWholeShop).length;
  if (!rows.length || shops === 0) return 'Orders on payment hold';
  return shops === rows.length ? 'Shops on payment hold' : 'Shops and orders on payment hold';
}
