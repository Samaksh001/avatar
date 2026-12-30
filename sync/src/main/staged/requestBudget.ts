import type { FetchDepth } from "./stagedXml";

export type Risk = "LOW" | "MEDIUM" | "HIGH";

export type RequestBudget = {
  entityType: string;
  companyName: string;
  dateFrom?: string;
  dateTo?: string;
  voucherType?: string;
  fetchDepth: FetchDepth;
  estimatedRisk: Risk;
};

function parseTallyDate(value?: string): Date | null {
  if (!value || value.length < 8) return null;
  return new Date(Number(value.slice(0, 4)), Number(value.slice(4, 6)) - 1, Number(value.slice(6, 8)));
}

export function daysBetween(from?: string, to?: string): number {
  const start = parseTallyDate(from);
  const end = parseTallyDate(to);
  if (!start || !end) return 0;
  return Math.max(1, Math.round((end.getTime() - start.getTime()) / 86400000) + 1);
}

export function estimateRequestRisk(input: Omit<RequestBudget, "estimatedRisk">): RequestBudget {
  let estimatedRisk: Risk = "LOW";
  if (input.fetchDepth === "BASIC") estimatedRisk = "MEDIUM";
  if (input.fetchDepth === "FULL") estimatedRisk = "HIGH";
  if (isVoucherTransactionEntity(input.entityType) && daysBetween(input.dateFrom, input.dateTo) > 7) estimatedRisk = "HIGH";
  return { ...input, estimatedRisk };
}

export function assertRequestBudget(input: RequestBudget): void {
  const days = daysBetween(input.dateFrom, input.dateTo);
  if (input.fetchDepth === "FULL" && isVoucherTransactionEntity(input.entityType) && days > 7) {
    throw new Error(`Blocked unsafe FULL voucher request over ${days} days. Split into weekly/daily batches.`);
  }
  if (input.fetchDepth === "FULL" && isVoucherTransactionEntity(input.entityType) && !input.voucherType) {
    throw new Error("Blocked unsafe FULL voucher request without voucher type.");
  }
  if (isVoucherTransactionEntity(input.entityType) && (!input.dateFrom || !input.dateTo)) {
    throw new Error("Voucher requests require a date range.");
  }
}

function isVoucherTransactionEntity(entityType: string): boolean {
  return [
    "vouchers",
    "voucher_items",
    "voucher_ledger_entries",
    "bill_references",
    "stock_batches",
    "sales_orders",
    "sales_order_items",
    "purchase_orders",
    "purchase_order_items"
  ].includes(entityType);
}

export function responseSizeMb(rawXml: string): number {
  return Buffer.byteLength(rawXml || "", "utf8") / 1024 / 1024;
}

export function responseGuard(rawXml: string): { sizeMb: number; action: "parse" | "warn_split" | "split" | "unsafe_stop"; message: string } {
  const sizeMb = responseSizeMb(rawXml);
  if (sizeMb > 150) return { sizeMb, action: "unsafe_stop", message: "Response above 150MB. Marked unsafe and stopped before parsing to protect the desktop app." };
  if (sizeMb > 25) return { sizeMb, action: "warn_split", message: "Large response above 25MB. Parsing and saving anyway because full mirror mode requires complete data." };
  if (sizeMb > 10) return { sizeMb, action: "warn_split", message: "Large response above 10MB. Parsed and saved." };
  return { sizeMb, action: "parse", message: "Response size safe to parse." };
}
