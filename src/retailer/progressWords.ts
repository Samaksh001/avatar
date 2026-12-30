import type { OrderProgress } from './api';

export function progressWords(p: OrderProgress | null | undefined, t: (s: string) => string): string {
  if (!p) return '';
  const bill = p.billNo ? `${p.sure === 'likely' ? `${t('probably')} ` : ''}${t('bill')} ${p.billNo}` : '';
  const withBill = (w: string) => (bill ? `${t(w)} (${bill})` : t(w));
  switch (p.key) {
    case 'approved': case 'sending': return t('Confirmed');
    case 'in_tally': return t('Confirmed, entered in our books');
    case 'billed': return withBill('Bill made');
    case 'packed': return withBill('Packed');
    case 'not_sent': return withBill('Bill made, not sent yet');
    case 'sent': return `${withBill('Sent')}${p.transporter ? ` · ${p.transporter}` : ''}${p.lr ? ` · LR ${p.lr}` : ''}`;
    case 'delivered': return withBill('Delivered');
    default: return '';
  }
}
