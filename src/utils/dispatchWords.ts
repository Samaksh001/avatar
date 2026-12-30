import type { OrderDispatchInfo } from '../types/dispatchShortage';
import { indiaDateLabel } from './indiaDate';

export type DispatchTone = 'amber' | 'blue' | 'green' | 'red' | 'ink';

export function dispatchWord(d?: Pick<OrderDispatchInfo, 'status' | 'sentQty' | 'leftQty'> | null): { text: string; tone: DispatchTone } | null {
  if (!d) return null;
  const part = (Number(d.sentQty) || 0) > 0 && (Number(d.leftQty) || 0) > 0;
  switch (d.status) {
    case 'Delivery Issue': return { text: 'Delivery problem', tone: 'red' };
    case 'Delivered': return { text: part ? 'Delivered in part' : 'Delivered', tone: 'green' };
    case 'Partially Dispatched':
    case 'Dispatched':
    case 'In Transport': return part ? { text: 'Part sent', tone: 'amber' } : { text: 'On the way', tone: 'blue' };
    case 'Packed': return { text: 'Packed', tone: 'blue' };
    case 'Packing Pending': return { text: 'Being packed', tone: 'amber' };
    case 'Returned': return { text: 'Returned', tone: 'ink' };
    default: return null;
  }
}

export function transportWords(d?: Partial<OrderDispatchInfo> | null): string {
  if (!d) return '';
  return [
    d.transporterName,
    d.lrNumber ? `LR ${d.lrNumber}` : '',
    d.biltyNumber ? `bilty ${d.biltyNumber}` : '',
    d.vehicleNumber,
    d.expectedDeliveryDate ? `expected ${indiaDateLabel(d.expectedDeliveryDate)}` : '',
  ].filter(Boolean).join(' · ');
}
