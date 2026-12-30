
export interface DispatchItem {
  name: string; orderedQty: number; billedQty: number; shortageQty: number; shortageValue: number; fullyBilled: boolean;
  key?: string; unit?: string; sentQty?: number; shortQty?: number; leftQty?: number; shortNote?: string;
  stockQty?: number | null; stockGodowns?: Record<string, number>;
}

export interface OrderDispatchInfo {
  status: string; statusLine: string; stage: string;
  orderedQty: number; sentQty: number; leftQty: number; shortQty: number;
  orderedText?: string; sentText?: string; leftText?: string; shortText?: string;
  shortItems?: { name: string; qty: number; unit: string }[];
  transporterName: string; lrNumber: string; biltyNumber: string; vehicleNumber: string;
  transportDate: string; expectedDeliveryDate: string; dispatchedAt: string; lastSentAt: string; deliveredAt: string; issueReason: string;
  late?: boolean; dispatcher?: string;
  items: { name: string; unit: string; orderedQty: number; sentQty: number; shortQty: number; leftQty: number }[];
}

export interface DispatchOrderRow {
  source: 'app' | 'tally'; appOrderStatus?: string;
  firm: string; orderNumber: string; orderVoucherNo: string; orderDate: string;
  retailer: string; salesman: string; itemCount: number;
  totalOrderedQty: number; totalBilledQty: number; hasShortage: boolean;
  status: string; dispatcher: string; transporterName: string; lrNumber: string; biltyNumber: string;
  vehicleNumber: string; driverName: string; transportDate: string; expectedDeliveryDate: string;
  packedAt: string; dispatchedAt: string; deliveredAt: string; issueReason: string; deliveryNote: string;
  packedQty: number; dispatchedQty: number; pendingQty: number;
  updatedAt?: string; lastBy?: string; lastSentAt?: string; biltyPhoto?: string;
  station?: string; nag?: number | null; freightAmount?: number | null; freightPayer?: string;
  city?: string; 
  canUndo?: boolean; late?: boolean; statusLine?: string; stage?: string;
  shortQty?: number; itemsKnown?: boolean; orderedText?: string; sentText?: string; leftText?: string; shortText?: string;
  shortItems?: { name: string; qty: number; unit: string }[];
  billedText?: string; oneUnit?: boolean; overBilled?: boolean;
  paymentHold?: { onHold: true; kind: 'order' | 'shop'; reason: string; amount: number | null; since: string | null };
}
export interface DispatchOrderDetail extends DispatchOrderRow {
  items: DispatchItem[];
  alsoMatching?: { retailer: string; orderDate: string; itemCount: number; totalOrderedQty: number }[];
  inDispatch?: boolean;
  orderValue?: number;
  narration?: string;
}

export interface DispatchOverview {
  cards: Record<string, number> & { partLeftText?: any };
  statusSplit: { label: string; value: number }[];
}
export interface DispatchOrdersResponse { rows: DispatchOrderRow[] }

export interface PendingBillItem { name: string; qty: number; amount: number }
export interface PendingBillRow {
  firm: string; externalKey: string; voucherNumber: string; voucherType: string; voucherDate: string;
  retailer: string; salesman: string; itemCount: number; amount: number; items: PendingBillItem[];
  holdStatus: 'None' | 'Held'; holdReason: string | null; capturedAt: string;
}
export interface PendingBillsResponse { rows: PendingBillRow[] }

export interface TransportReportRow extends DispatchOrderRow { delayDays: number | null; bill?: boolean }
export interface TransportReportResponse { rows: TransportReportRow[] }

export interface DispatcherPerfRow {
  dispatcher: string; packed: number; dispatched: number; delayCount: number; issueCount: number; pendingPacking: number; pendingDispatch: number;
}
export interface DispatcherPerfResponse { rows: DispatcherPerfRow[] }

export interface ShortageRow {
  firm: string; orderNumber: string; orderVoucherNo: string; orderDate: string;
  retailer: string; salesman: string; itemName: string;
  orderedQty: number; billedQty: number; shortageQty: number; shortageValue: number;
  recoveryStatus: string; expectedRestockDate: string | null; followUpDate: string | null;
  reasonLost: string | null; recoveredQty: number; recoveredValue: number; lostQty: number; lostValue: number; note: string | null;
  assignedTo: string | null;
  billedState: 'Not billed' | 'Part billed' | 'Billed' | 'Not needed' | 'Lost';
  billedBy: string | null; billedBillNo: string | null;
  laterBills: { no: string; date: string; qty: number; same: boolean }[];
  leftQty: number;            
  stockNow: number | null;    
  arrivedAt: string | null;   
  autoReason: string | null;
}
export interface ShortageOverview {
  cards: Record<string, number>;
  statusSplit: { label: string; value: number }[];
  topShortageProducts: { name: string; value: number; qty: number }[];
}
export interface ShortagesResponse { rows: ShortageRow[] }
export interface LostRevenueResponse {
  rows: ShortageRow[]; total: number;
  bySalesman: { label: string; value: number; qty: number }[]; byProduct: { label: string; value: number; qty: number }[];
  byRetailer: { label: string; value: number; qty: number }[]; byReason: { label: string; value: number; qty: number }[]; byFirm: { label: string; value: number; qty: number }[];
}
export interface RecoveredResponse { rows: ShortageRow[]; total: number }

export interface GroupedDispatchRow {
  key: string; orders: number; delivered: number; deliveryIssues: number; returned: number; pending: number; shortageOrders: number;
}
export interface GroupedDispatchResponse { rows: GroupedDispatchRow[] }

export interface ShortageBreakdownRow {
  key: string; lines: number; shortageQty: number; shortageValue: number; pending: number; restocked: number; recovered: number; lost: number;
}
export interface ShortageBreakdownResponse { rows: ShortageBreakdownRow[]; error?: string }

export interface DispatchReason { code: string; label: string }

export interface BoardBill {
  firm: string;
  externalKey: string;
  voucherNumber: string;
  retailer: string;
  salesman: string;
  tallyVoucherDate: string;
  originalPlannedDate: string;
  plannedDate: string;
  actualDispatchDate: string | null;
  status: 'PLANNED' | 'HELD' | 'DISPATCHED' | 'CANCELLED';
  reasonCode: string | null;
  reasonLabel: string | null;
  reasonNote: string | null;
  rollCount: number;
  needsReason: boolean;
  slipDays: number;
  itemCount: number;
  amount: number;
  creditHold: string | null;
}

export interface DispatchBoardResponse {
  asOf: string;
  tomorrow: string;
  cards: {
    todayPlanned: number; todayPlannedValue: number; todayHeld: number;
    dispatchedToday: number; dispatchedTodayValue: number;
    tomorrowPlanned: number; tomorrowPlannedValue: number;
    needsReason: number; repeatedlyPushed: number;
  };
  today: { ready: BoardBill[]; held: BoardBill[]; creditHeld: BoardBill[]; dispatched: BoardBill[] };
  next: { planned: BoardBill[]; held: BoardBill[] };
  later: BoardBill[];
  needsReason: BoardBill[];
  repeatedlyPushed: BoardBill[];
  reasons: { hold: DispatchReason[]; roll: DispatchReason[] };
}

export interface BillTimelineEvent {
  event: string; fromDate: string | null; toDate: string | null;
  reasonCode: string | null; reasonLabel: string | null;
  note: string | null; author: string | null; at: string;
}
export interface BillTimelineResponse {
  error?: string;
  plan: {
    status: string; plannedDate: string; originalPlannedDate: string; tallyVoucherDate: string;
    actualDispatchDate: string | null; rollCount: number;
    reasonCode: string | null; reasonLabel: string | null; reasonNote: string | null;
    needsReason: boolean; slipDays: number;
  } | null;
  orderedItems: { name: string; qty: number; amount: number; lines?: number }[];
  dispatchedItems: { name: string; qty: number; amount: number; lines?: number }[];
  events: BillTimelineEvent[];
}

export interface DelayReasonsResponse {
  asOf: string;
  byReason: { code: string | null; label: string; bills: number; value: number; totalRolls: number }[];
  bySalesman: { label: string; bills: number; value: number; totalRolls: number }[];
  oldest: BoardBill[];
}

export type BillDispatchStatus = 'to_send' | 'sent' | 'not_sent';
export interface BillLine { name: string; qty: number; unit: string; amount: number }
export interface BillRow {
  firm: string; key: string; no: string; type: string; date: string; party: string; narration?: string; salesman: string;
  amount: number; itemCount: number; qty: number;
  status: BillDispatchStatus; assumed: boolean; reason?: string; packed?: boolean;
  vehicleNumber: string; transporterName: string; lrNumber: string; note: string; markedBy: string; markedAt: string;
  nag?: number | null; freightAmount?: number | null; freightPayer?: '' | 'we' | 'party' | 'own'; station?: string;
  city?: string; 
  delivered?: boolean; canUndo?: boolean; sentOn?: string;
  paymentHold?: DispatchOrderRow['paymentHold'];
  items?: BillLine[];
}
export interface BillsResponse {
  today: string; from: string; windowDays: number; sendFrom?: string; sendDays?: number;
  counts: { toSend: number; toSendValue: number; notSent: number; notSentValue: number; sent: number; sentValue: number; sentAssumed: number; sentToday: number; sentTodayValue: number; packed?: number };
  reasons: { code: string; label: string }[];
  rows: BillRow[];
}
export interface BillDetail extends Partial<Omit<BillRow, 'items'>> {
  ok: boolean; error?: string; kind?: 'bill' | 'order'; items?: BillLine[];
}
export interface WaitingOrderRow {
  firm: string; key: string; no: string; type: string; date: string; party: string; salesman: string;
  amount: number; itemCount: number; qty: number; upcoming: boolean; narration?: string;
}
export interface TallyOrdersResponse {
  today: string; from: string;
  rows: WaitingOrderRow[];
  byType: Record<string, { count: number; amount: number }>;
  total: { count: number; amount: number };
  salesOrders: { no: string; key?: string; date: string; party: string; itemCount: number; amount: number; firm: string; type: string }[];
  salesOrderTotal: { count: number; amount: number };
  ownShopsOnly?: boolean;
}
