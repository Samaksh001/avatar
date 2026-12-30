import type { OrderPaymentCheck } from '../types/orderManagement';
import { inr } from '../utils/format';

/** "After this order: ₹45,000 of ₹50,000 limit", counting the shop's other orders that are not billed yet. */
export function creditAfterWords(pc?: OrderPaymentCheck | null): { text: string; more: string; over: boolean } | null {
  if (!pc || pc.status === 'Not Ready' || pc.after == null) return null;
  const line = pc.basis === 'limit' ? pc.limit : pc.basis === 'threshold' ? pc.threshold : null;
  const name = pc.basis === 'limit' ? 'limit' : 'hold line';
  const text = line == null ? `After this order: ${inr(pc.after)}`
    : pc.afterOver ? `After this order: ${inr(pc.after)}, ${inr(pc.afterOverBy || 0)} over the ${inr(line)} ${name}`
      : `After this order: ${inr(pc.after)} of ${inr(line)} ${name}`;
  const more = pc.openCount ? `Counts ${inr(pc.openOrders || 0)} from ${pc.openCount} other order${pc.openCount === 1 ? '' : 's'} not billed yet.` : '';
  return { text, more, over: !!pc.afterOver };
}
