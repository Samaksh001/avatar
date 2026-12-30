import React from 'react';
import { StatusText, type Tone } from './ui';
import { dispatchWord } from '../utils/dispatchWords';
import type { OrderRow } from '../types/orderManagement';

export const STATUS_TONE: Record<string, Tone> = {
  Draft: 'ink', Submitted: 'amber', Approved: 'green', 'Partially Approved': 'amber', 'Payment Hold': 'red',
  'Shortage Pending': 'amber', Rejected: 'red', 'Sent to Dispatch': 'blue', Dispatched: 'blue', Delivered: 'green', Cancelled: 'ink',
};

export function OrderState({ o }: { o: { status: string; dispatch?: Pick<NonNullable<OrderRow['dispatch']>, 'status' | 'sentQty' | 'leftQty'> | null } }) {
  const w = dispatchWord(o.dispatch);
  return w ? <StatusText tone={w.tone}>{w.text}</StatusText> : <StatusText tone={STATUS_TONE[o.status] || 'ink'}>{o.status}</StatusText>;
}
