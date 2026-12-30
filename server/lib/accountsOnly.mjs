
export const receivableFor = (sees, o) => (sees
  ? { amount: o.receivableTotal, count: o.receivableCount, gross: o.receivableGross, advances: o.advanceTotal }
  : { amount: o.receivableGross, count: o.receivableCount });

export function dashboardFor(sees, d) {
  if (sees || !d?.kpis) return d;
  const { ownFirm: _own, ...sales } = d.kpis.sales;
  const { gross, advances: _adv, ...receivable } = d.kpis.receivable;
  return { ...d, kpis: { ...d.kpis, sales, receivable: { ...receivable, amount: gross ?? receivable.amount } } };
}

export function cardsFor(sees, d) {
  if (sees || !d?.cards) return d;
  const { grossOutstanding, advances: _adv, ...cards } = d.cards;
  return { ...d, cards: { ...cards, totalOutstanding: grossOutstanding ?? cards.totalOutstanding } };
}
