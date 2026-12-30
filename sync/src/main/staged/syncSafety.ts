export type SyncRangeInput = {
  ip: string;
  port: number;
  companyName: string;
  fromDate: string;
  toDate: string;
  batchSize?: number;
};

export function isValidTallyDate(value: string): boolean {
  if (!/^\d{8}$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(4, 6));
  const day = Number(value.slice(6, 8));
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

export function assertValidSyncRange(input: SyncRangeInput): void {
  if (!String(input.ip || "").trim()) throw new Error("Tally IP address is required.");
  if (!Number.isInteger(input.port) || input.port < 1 || input.port > 65535) {
    throw new Error("Tally port must be an integer between 1 and 65535.");
  }
  if (!String(input.companyName || "").trim()) throw new Error("A Tally company is required.");
  if (!isValidTallyDate(input.fromDate)) throw new Error("From date must be a real calendar date in YYYYMMDD format.");
  if (!isValidTallyDate(input.toDate)) throw new Error("To date must be a real calendar date in YYYYMMDD format.");
  if (input.fromDate > input.toDate) throw new Error("From date must be on or before To date.");
  if (input.batchSize !== undefined && (!Number.isInteger(input.batchSize) || input.batchSize < 1 || input.batchSize > 10000)) {
    throw new Error("ALTERID range interval must be an integer between 1 and 10000.");
  }
}

export function allSyncStatusesSucceeded(statuses: string[]): boolean {
  return statuses.length > 0 && statuses.every((status) => status === "success");
}

export function normalizedVoucherType(value: string): string {
  return String(value || "").trim().replace(/\s+/g, " ").toLowerCase();
}

export function isExactVoucherType(actual: string, expected: string): boolean {
  return normalizedVoucherType(actual) === normalizedVoucherType(expected);
}
