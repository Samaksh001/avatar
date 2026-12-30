import { useEffect, useState } from 'react';
import { searchRepo } from '../data/repositories/searchRepo';
import { READY_TO_DISPATCH_STATUSES } from './openOrders';

const WHY: Record<string, string> = {
  Draft: 'It is still a draft: it has not been sent to the office.',
  Submitted: 'The office has not approved it yet.',
  'Payment Hold': 'It is on payment hold in the office.',
  'Shortage Pending': 'It waits for stock in the office.',
  Rejected: 'The office rejected it.',
  Cancelled: 'It was cancelled.',
};

export function notInDispatchText(orderNumber: string, status: string | null | undefined): string {
  const s = String(status || '');
  if (!WHY[s] || s === 'Sent to Dispatch' || READY_TO_DISPATCH_STATUSES.includes(s)) return '';
  return `${orderNumber} is not in dispatch. ${WHY[s]}`;
}

export function useNotInDispatch(firm: string, typed: string, nothingFound: boolean): string {
  const [text, setText] = useState('');
  const want = typed.trim();
  useEffect(() => {
    setText('');
    if (!nothingFound || want.length < 4 || !/\d/.test(want)) return;
    const ctl = new AbortController();
    const t = window.setTimeout(() => {
      searchRepo.global(firm, want, ctl.signal).then((r) => {
        const hit = (r.orders || []).find((o) => String(o.number || o.title || '').trim().toLowerCase() === want.toLowerCase());
        if (hit && !ctl.signal.aborted) setText(notInDispatchText(String(hit.number || hit.title), hit.status));
      }).catch(() => {  });
    }, 300);
    return () => { window.clearTimeout(t); ctl.abort(); };
  }, [firm, want, nothingFound]);
  return text;
}
