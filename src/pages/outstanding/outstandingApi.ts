import { getAdapter } from '../../config/dataSource';
import { outstandingService } from '../../services';
import type { FirmSelection } from '../../types';

export interface ReceivableRow {
  name: string; group: string; amount: number; firm: string; mobile?: string; gstin?: string; salesman?: string;
  phone?: string; overdue?: number; overdueDays?: number;
  age0to30?: number; age31to60?: number; age61to90?: number; age90plus?: number;
  ageOnAccount?: number; notDue?: number;
  billsOpen?: number; oldestBillDate?: string; oldestBillDays?: number | null; hasBills?: boolean;
}
export interface ReceivableAnswer {
  rows: ReceivableRow[]; total: { amount: number; count: number; gross?: number; advances?: number };
  ageing: { hasBills: boolean; unavailable?: boolean; asOf?: string; asOfNote?: string; latestBillDate?: string; books?: BooksDate[] };
  asOf?: string;
  advances?: { amount: number; count: number };
  ownFirms?: { receivable: number; payable: number; rows: { name: string; amount: number; side: string; firm: string }[] };
}
export interface BooksDate { firm: string; newestBill: string; newestOpenBill: string }

export async function receivableWithAgeing(firm: FirmSelection): Promise<ReceivableAnswer> {
  try {
    return await getAdapter().get<ReceivableAnswer>('/outstanding/ageing', { firm });
  } catch (e: any) {
    if (e?.status === 503) throw e;
    const plain = await outstandingService.receivable(firm);
    return { ...plain, ageing: { hasBills: false, unavailable: true } };
  }
}
