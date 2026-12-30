/** Stock of one godown. A number is given only when the books really know it; never a made-up 0. */
import { normName } from './util.mjs';

const bad = (message) => Object.assign(new Error(message), { status: 400 });
const namesOf = (wh) => wh.godowns || [];
const hasSplit = (wh) => wh.godownSource === 'tally' || (wh.godownStock?.size || 0) > 0;

/** Can a page show this firm's stock godown by godown? One godown simply holds everything. */
export const godownStockKnown = (wh) => hasSplit(wh) || namesOf(wh).length === 1;

/** Returns (wh, itemName, fullQty) => quantity in that godown, or null when the item is not kept there. */
export function godownReader(whs, godown) {
  const asked = String(godown || '').trim();
  if (!asked) return null;
  const has = (wh) => namesOf(wh).includes(asked) || [...(wh.godownStock?.values?.() || [])].some((per) => per.has(asked));
  const mine = new Set(whs.filter(has));
  if (!mine.size) throw bad(`There is no godown called "${asked}" in these books.`);
  if (![...mine].some(godownStockKnown)) throw bad('Godown-wise stock is not in these books yet. Choose All Godowns.');
  return (wh, name, full) => {
    if (!mine.has(wh) || !godownStockKnown(wh)) return null;
    if (!hasSplit(wh)) return full || 0;
    const per = wh.godownStock.get(normName(name));
    return per ? per.get(asked) || 0 : null;
  };
}
