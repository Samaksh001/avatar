// Types for orderQueues.mjs, which the browser runs too (Order Workspace tabs,
// PC Today, phone Home, phone Orders), so every screen counts the same queues.
export interface QueueOrder { status: string; tally_export_status?: string | null }
export const OPEN_ORDER_STATUSES: readonly string[];
export const TO_CHECK_STATUSES: readonly string[];
export const READY_TO_DISPATCH_STATUSES: readonly string[];
export function isOpenOrder(order: QueueOrder | null | undefined): boolean;
export function isToCheck(order: QueueOrder | null | undefined): boolean;
export function isReadyToDispatch(order: QueueOrder | null | undefined): boolean;
export function isTallyFailed(order: QueueOrder | null | undefined): boolean;
export const SHOP_ORDER_AUTHOR: RegExp;
export function isShopOwnOrder(order: { created_by?: string | null } | null | undefined): boolean;
export function isShopOrderWaiting(order: (QueueOrder & { created_by?: string | null }) | null | undefined): boolean;
export function isWaitingOnOffice(order: QueueOrder | null | undefined): boolean;
export function orderQueueCounts(rows: readonly QueueOrder[] | null | undefined): { open: number; toCheck: number; readyToDispatch: number; tallyFailed: number };
