// How many vouchers to ask Tally for at once.
//
// Decided by what the last answers actually cost -- their size in bytes and
// Tally's own time -- rather than by a count somebody picked. A leaf module:
// no database, no network, no Electron, so it is tested directly.
//
// Two things the old sizer got wrong are fixed here. It only ever shrank after
// a split, never because a clean answer was simply big; and it was consulted
// once per MONTH, so a month of heavy invoices kept the size it started with.
// This one is asked before every single request.
export const VOUCHER_BATCH_LIMITS = {
  // Where a run starts before it has seen a single answer.
  start: 40,
  // Never more than this many vouchers in one request, however small they
  // are. The >= 15 MB bucket above averaged 248.
  ceiling: 250,
  targetBytes: 3 * 1024 * 1024,
  maxBytes: 8 * 1024 * 1024,
  // A request that makes Tally work longer than this is too big whatever its
  // size, because every other request is queued behind it.
  slowTallyMs: 30_000
} as const;

export type VoucherBatchOutcome = "ok" | "too_large" | "timed_out" | "failed";

export type VoucherBatchObservation = {
  requested: number;
  returned: number;
  responseBytes: number;
  tallyMs: number;
  outcome: VoucherBatchOutcome;
};

export class VoucherBatchSizer {
  private size: number;
  private bytesPerVoucher: number | null = null;
  readonly ceiling: number;

  constructor(ceiling: number = VOUCHER_BATCH_LIMITS.ceiling, start: number = VOUCHER_BATCH_LIMITS.start) {
    this.ceiling = Math.max(1, Math.floor(Math.min(ceiling, VOUCHER_BATCH_LIMITS.ceiling)));
    this.size = clamp(Math.floor(start), 1, this.ceiling);
  }

  next(): number {
    return this.size;
  }

  estimatedBytesPerVoucher(): number | null {
    return this.bytesPerVoucher;
  }

  observe(observation: VoucherBatchObservation): void {
    const { requested, returned, responseBytes, tallyMs, outcome } = observation;
    if (returned > 0 && responseBytes > 0) this.learnDensity(responseBytes / returned);

    if (outcome === "timed_out" || outcome === "too_large") {
      // Halve what was actually asked for, not what the sizer had in mind:
      // a split child reports its own, smaller request.
      this.size = Math.max(1, Math.floor(Math.min(this.size, Math.max(1, requested)) / 2));
      return;
    }
    if (outcome !== "ok" || returned <= 0) return;

    const density = this.bytesPerVoucher ?? responseBytes / returned;
    let wanted = Math.floor(VOUCHER_BATCH_LIMITS.targetBytes / Math.max(1, density));
    if (tallyMs > VOUCHER_BATCH_LIMITS.slowTallyMs && returned > 1) {
      wanted = Math.min(wanted, Math.floor((returned * VOUCHER_BATCH_LIMITS.slowTallyMs) / tallyMs));
    }
    // Grow at most twofold per answer. Density changes month to month, and
    // overshooting costs a slow request to discover.
    wanted = Math.min(wanted, Math.max(2, this.size * 2));
    wanted = Math.min(wanted, Math.floor(VOUCHER_BATCH_LIMITS.maxBytes / Math.max(1, density)));
    this.size = clamp(wanted, 1, this.ceiling);
  }

  private learnDensity(observed: number): void {
    if (this.bytesPerVoucher === null || observed > this.bytesPerVoucher) {
      // Heavier vouchers are believed at once: one oversized request is the
      // expensive mistake.
      this.bytesPerVoucher = observed;
    } else {
      // Lighter ones only gradually, so one small month does not undo what a
      // heavy one taught.
      this.bytesPerVoucher = this.bytesPerVoucher * 0.7 + observed * 0.3;
    }
  }
}

// The next request's ALTERIDs: at most `count` of them, and never spanning more
// than `maxSpan` ALTERID values, from the front of an ascending list.
export function takeAlterIdBatch(sortedIds: number[], count: number, maxSpan: number): number[] {
  if (!sortedIds.length) return [];
  const first = sortedIds[0];
  const taken: number[] = [];
  for (const id of sortedIds) {
    if (taken.length >= Math.max(1, count)) break;
    if (taken.length && id - first + 1 > maxSpan) break;
    taken.push(id);
  }
  return taken;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
