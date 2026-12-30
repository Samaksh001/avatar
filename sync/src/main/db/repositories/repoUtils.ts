export function normalizeName(value: string | undefined | null): string {
  return String(value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function masterExternalKey(companyName: string, name: string, guid?: string, masterId?: string): string {
  const stableId = guid || masterId || normalizeName(name);
  return `${companyName}:${stableId}`;
}

export function voucherExternalKey(companyName: string, voucherType: string, voucherNumber: string, voucherDate: string): string {
  return `${companyName}:${normalizeName(voucherType)}:${normalizeName(voucherNumber)}:${normalizeName(voucherDate)}`;
}

export type UpsertStats = {
  inserted: number;
  updated: number;
  unchanged?: number;
  failed: number;
  changedKeys?: string[];
  insertedKeys?: string[];
  unchangedKeys?: string[];
};
