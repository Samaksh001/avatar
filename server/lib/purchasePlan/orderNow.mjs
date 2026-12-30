/** What Buying & safety stock says about each product, for the other pages, so that every page gives one answer. */
import { buildPlan, currentBooks } from './routes.mjs';
import { firmTag, itemKey } from './engine.mjs';
import { ownMarks, isPlanned } from './planned.mjs';

const CALM = { status: 'none', buy: 0 };

/** Returns (firm, item) => { status, buy, daysLeft, perDay, min, upTo, stock, onOrder }, or null when Buying does not cover the item. */
export function orderNeeds() {
  const plan = buildPlan(currentBooks({ role: 'Admin' }));
  const marks = ownMarks();
  const rows = new Map(plan.rows.map((r) => [`${r.tag}|${r.key}`, r]));
  return (firm, { name, rootStockGroup, directStockGroup }) => rows.get(`${firmTag(firm)}|${itemKey(name)}`)
    || (isPlanned(firm, { brand: rootStockGroup, group: directStockGroup, name }, marks) ? CALM : null);
}
export const mustOrder = (need) => need?.status === 'out' || need?.status === 'below';
