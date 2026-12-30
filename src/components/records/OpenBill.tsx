import React from 'react';
import { createPortal } from 'react-dom';
import { BillSheet } from '../../mobile/owner';
import { RecordSheet } from './RecordSheet';

export interface OpenBillRef { firm: string; id: number; title: string }
export function OpenBill({ bill, wide, onClose }: { bill: OpenBillRef | null; wide: boolean; onClose: () => void }) {
  if (!bill) return null;
  if (wide) return createPortal(<RecordSheet request={{ kind: 'bill', firm: bill.firm, voucherId: bill.id, label: bill.title }} onClose={onClose} />, document.body);
  return <BillSheet firmKey={bill.firm} voucherId={bill.id} title={bill.title} onClose={onClose} />;
}
