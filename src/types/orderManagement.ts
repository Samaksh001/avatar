import type { OrderDispatchInfo } from './dispatchShortage';

export type OrderStatus =
  | 'Draft' | 'Submitted' | 'Approved' | 'Partially Approved' | 'Payment Hold'
  | 'Shortage Pending' | 'Rejected' | 'Sent to Dispatch' | 'Dispatched' | 'Delivered' | 'Cancelled';

export type ItemStatus = 'Ordered' | 'Available' | 'Unavailable' | 'Approved' | 'Partially Approved' | 'Shortage Pending' | 'Cancelled';

export interface OrderRow {
  id: number;
  dispatch?: OrderDispatchInfo | null;
  order_number: string;
  firm: string;
  tally_company_name: string | null;
  retailer_ledger_name: string;
  salesman: string | null;
  salesman_user_id: number | null;
  senior_salesman_user_id: number | null;
  order_date: string;
  expected_dispatch_date: string | null;
  status: OrderStatus;
  subtotal: number;
  total_qty: number;
  total_amount: number;
  /** Value of what was approved, only when it differs from total_amount. */
  approved_value?: number;
  payment_status: string;
  outstanding_amount: number;
  stock_check_status: string;
  approval_status: string;
  approved_by: string | null;
  approved_at: string | null;
  rejected_by: string | null;
  rejected_at: string | null;
  rejection_reason: string | null;
  payment_hold_reason: string | null;
  linked_hold_id: number | null;
  shortage_reason: string | null;
  tally_export_status: string;
  tally_voucher_number?: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  hold?: OrderHold;            
  source?: string;             
  source_channel?: string | null;
  salesmanLabel?: string;      
  pre_hold_status?: string | null;
}

export interface OrderHold {
  onHold: true; kind: 'order' | 'shop'; holdId: number | null; reason: string; amount: number;
  since: string | null; retailer: string | null; orderRef: string | null;
}
export interface OrderPaymentCheck {
  status: 'OK' | 'Hold Suggested' | 'Not Ready'; basis: 'limit' | 'threshold' | 'none' | 'not-ready'; owes: number | null; limit: number | null;
  notReady?: 'loading' | 'failed'; message?: string;
  limitManual: boolean; over: boolean; overBy: number; usedPct: number | null; threshold: number | null;
  /** This order, the shop's other orders not billed yet, and what the shop would owe with both. */
  thisOrder?: number; openOrders?: number; openCount?: number; after?: number | null; afterOver?: boolean; afterOverBy?: number;
}
export interface OrderShopMoney extends OrderPaymentCheck {
  overdue: number | null; hold: OrderHold | null;
  lastOrders: { id: number; number: string; date: string; status: string; total: number }[];
}
export interface HoldRefusal { ok: false; error: string; onHold?: OrderHold; notReady?: 'loading' | 'failed'; canOverride?: boolean }

export interface OrderItemRow {
  id: number;
  order_id: number;
  stock_item_name: string;
  display_product_name: string | null;
  product_code: string | null;
  stock_group_path: string | null;
  classification: string | null;
  product_status_json: string | null;
  ordered_qty: number;
  approved_qty: number;
  shortage_qty: number;
  unit: string | null;
  billed_unit?: string;
  rate: number;
  amount: number;
  available_stock: number | null;
  /** Approved for other orders and not billed yet; what is left; how much of this line that covers. */
  promised_stock?: number; free_stock?: number; fits_qty?: number;
  item_status: ItemStatus;
  note: string | null;
}

export interface OrderStatusHistoryRow {
  id: number; order_id: number; from_status: string | null; to_status: string;
  changed_by: string | null; role: string | null; note: string | null; created_at: string;
}

export interface TallyOrderListRow extends Omit<OrderRow, 'id'> {
  id: string; source: 'Tally'; readOnly: true; tally_key: string | null; tally_kind: 'order' | 'optional'; voucher_type: string; item_count: number; narration: string; app_source_order: string | null;
}
export interface OrdersListResponse {
  rows: OrderRow[];
  tally?: { count: number; from?: string; duplicates?: number; truncated?: boolean; error?: string };
  shopOrdersElsewhere?: { firm: string; waiting: number }[];
  tallyOff?: TallyOff | null;
}
export interface TallyOrderDetailResponse {
  ok: boolean; error?: string;
  order?: { firm: string; key: string; kind: 'order' | 'optional'; type: string; number: string; date: string; party: string; salesman: string; amount: number; narration: string; appSourceOrder: string | null };
  items?: { item: string; qty: number; unit: string; rate: number; amount: number }[];
}

export interface OrderDetailResponse {
  ok: boolean; error?: string;
  order?: OrderRow; items?: OrderItemRow[]; linesKey?: string; statusHistory?: OrderStatusHistoryRow[];
  dispatch?: OrderDispatchInfo | null;
  twin?: OrderTwin | null; hold?: OrderHold | null; paymentCheck?: OrderPaymentCheck; approvedValue?: number | null; shop?: OrderShopMoney | null; tallyOff?: TallyOff | null;
}
export interface TallyOff { since: string | null; last: string | null }

export interface OrderOverview {
  totalOrders: number; draft: number; submitted: number; approved: number; partiallyApproved: number;
  paymentHold: number; shortagePending: number; rejected: number; sentToDispatch: number; cancelled: number;
  totalValue: number; pendingApprovalValue: number;
  toCheck?: number; readyToDispatch?: number; tallyFailed?: number;
  needsApproval?: number; onHold?: number; tallyQueue?: number; approvedToday?: number;
}

export interface StockItemSearchRow { name: string; group: string;  unit?: string; closingQty: number; elsewhere?: { firm: string; name: string; qty: number }[]; godowns?: Record<string, number>; godownsAt?: string | null }
export interface StockItemSearchResponse { rows: StockItemSearchRow[] }

export interface PickCatalogueRow { name: string; group: string; alias: string; unit: string; qty: number; rate: number }
export interface PickCatalogueResponse { rows: PickCatalogueRow[]; builtAt: string }

export interface PriceLookupResult { sellingPrice: number | null; productCode: string | null; matchedTallyName: string | null }
export interface PriceLookupResponse { price: PriceLookupResult | null }

export interface RetailerPriceResult { rate: number; priceLevel: string | null; source: string | null }
export interface PriceLookupBatchRow { itemName: string; price: PriceLookupResult | null; status: ProductStatusLookupResult | null; retailerPrice?: RetailerPriceResult | null }
export interface PriceLookupBatchResponse { rows: PriceLookupBatchRow[]; requested: number; resolved: number; limit: number }

export interface ProductStatusLookupResult { classification: string | null; statuses: string[] }
export interface ProductStatusLookupResponse { status: ProductStatusLookupResult | null }

export interface NewOrderItemInput {
  stockItemName: string; displayProductName?: string; productCode?: string | null; stockGroupPath?: string | null;
  classification?: string | null; productStatus?: string[] | null;
  quantity: number; unit?: string; rate: number; amount: number;
}

export interface CreateOrderPayload {
  firm: string; tallyCompanyName?: string; retailerLedgerName: string; salesman?: string | null;
  orderDate: string; expectedDispatchDate?: string;
  items: NewOrderItemInput[];
  requestId?: string;
}
export interface OrderTwin { id: number; orderNumber: string; status: string; minutesApart: number }

export interface CreateOrderResponse { ok: boolean; error?: string; id?: number; orderNumber?: string; status?: string; repeated?: boolean; alreadySaved?: boolean; stockCheckStatus?: string; paymentStatus?: string }

export interface OrderActionResponse { ok: boolean; error?: string; order?: OrderRow; onHold?: OrderHold; notReady?: 'loading' | 'failed'; canOverride?: boolean;
  needsConfirm?: string; asks?: OrderAsk[]; cancelled?: boolean; tallyWaits?: string; changed?: boolean }
/** What the approver had on his screen: the server refuses when the order is not that any more. */
export interface OrderSeen { lines?: string; total?: number; qty?: number }
/** A question the server wants answered before it goes on. */
export interface OrderAsk { kind: 'free' | 'stock' | 'credit'; title: string; body: string; lines: string[]; yes: string }

export interface PartialApproveItemInput { orderItemId: number; approvedQty: number; note?: string }

export interface OrderAuditRow {
  id: number; firm: string | null; module: string; action: string; entity: string | null; entity_id: number | null;
  before_json: string | null; after_json: string | null; note: string | null; author: string; created_at: string;
}
export interface OrderAuditResponse { rows: OrderAuditRow[] }
