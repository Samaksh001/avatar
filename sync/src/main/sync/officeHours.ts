export type OfficeHours = { from: number; to: number };
// Until the user sets their own (settings: officeFrom, officeTo).
export const OFFICE_HOURS: OfficeHours = { from: 8, to: 21 };
export const OFFICE_VOUCHER_CEILING = 20;
export const OFFICE_VOUCHER_PACE_MS = 2000;
export const OFFICE_LIST_DAYS = 2;
export const OFFICE_SLOW_ANSWER_MS = 20_000;
export const OFFICE_BAD_ANSWERS = 4;
export const OFFICE_COMPANY_GAP_MS = 30 * 60_000;
export const TALLY_REST_MS = 10 * 60_000;

export type GentleLimits = {
  voucherCeiling?: number;
  voucherPaceMs?: number;
  voucherListDays?: number;
  slowAnswerMs?: number;
  badAnswerLimit?: number;
};

// Is hour h in [from, to)? Works across midnight too. The same hour twice means no hours at all.
export function inHours(h: number, from: number, to: number): boolean {
  return from <= to ? h >= from && h < to : h >= from || h < to;
}

export function officeHoursGentle(at = new Date(), hours: OfficeHours = OFFICE_HOURS): GentleLimits {
  return inHours(at.getHours(), hours.from, hours.to)
    ? {
        voucherCeiling: OFFICE_VOUCHER_CEILING,
        voucherPaceMs: OFFICE_VOUCHER_PACE_MS,
        voucherListDays: OFFICE_LIST_DAYS,
        slowAnswerMs: OFFICE_SLOW_ANSWER_MS,
        badAnswerLimit: OFFICE_BAD_ANSWERS
      }
    : {};
}

// Watches one pass. Says why the pass should stop, or "" to go on.
export class TallyStrain {
  private bad = 0;
  private why = "";
  constructor(private readonly limits: GentleLimits) {}
  observe(tallyMs: number, complete: boolean): void {
    if (this.why) return;
    if (this.limits.slowAnswerMs && tallyMs > this.limits.slowAnswerMs) {
      this.why = `Tally took ${Math.round(tallyMs / 1000)} seconds for one answer.`;
      return;
    }
    if (!complete) this.bad += 1;
    if (this.limits.badAnswerLimit && this.bad >= this.limits.badAnswerLimit) this.why = `Tally gave ${this.bad} incomplete answers.`;
  }
  reason(): string {
    return this.why;
  }
}

// The dates one voucher request covers: `days` at a time up to today, then
// everything after today together (a handful of post-dated bills).
export function gentleRanges(fromDate: string, toDate: string, days: number, today: string): Array<{ fromDate: string; toDate: string }> {
  const out: Array<{ fromDate: string; toDate: string }> = [];
  let from = fromDate;
  while (from <= toDate) {
    const last = from > today ? toDate : earliest(plusDays(from, Math.max(1, days) - 1), today, toDate);
    out.push({ fromDate: from, toDate: last });
    from = plusDays(last, 1);
  }
  return out;
}

const earliest = (...dates: string[]): string => dates.reduce((a, b) => (a < b ? a : b));
function plusDays(date: string, days: number): string {
  const d = new Date(Number(date.slice(0, 4)), Number(date.slice(4, 6)) - 1, Number(date.slice(6, 8)) + days);
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
}
