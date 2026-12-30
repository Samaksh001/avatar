// Types for orderWorklist.mjs, which the browser runs too (Order Workspace worklist, cards, action bar).
export type WorklistKey = 'approve' | 'hold' | 'tally' | 'today';
export interface WorklistOrder {
  status: string; id?: number | string; billMade?: boolean; tally_export_status?: string | null; approved_at?: string | null; readOnly?: boolean;
  hold?: { kind?: string } | null; progress?: { key?: string; label?: string } | null;
}
export interface LineChecks { lines: number; noProduct: number; noRate: number; short: number; doubleCheck: number }
export const WORKLIST_KEYS: readonly WorklistKey[];
export function indiaDay(value: string | number | Date | null | undefined): string;
export function isHeld(order: WorklistOrder | null | undefined): boolean;
export function notInTally(order: WorklistOrder | null | undefined): boolean;
export function worklistOf(order: WorklistOrder | null | undefined, todayYmd?: string): WorklistKey[];
export function worklistCounts(rows: readonly WorklistOrder[] | null | undefined, todayYmd?: string): Record<WorklistKey, number>;
export function lineChecks(items: readonly { stock_item_name?: string | null; rate?: number | null; available_stock?: number | null; ordered_qty?: number | null; note?: string | null }[] | null | undefined): LineChecks;
export function lineCheckWords(c: LineChecks | null | undefined): string[];
export function plainStatus(order: WorklistOrder | null | undefined): { text: string; tone: 'bad' | 'warn' | 'ok' | 'ink' | 'accent' };
export function twinGap(minutes: number): string;
export function nextStep(order: WorklistOrder | null | undefined, opts?: { canApprove?: boolean }): string;
