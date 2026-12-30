import { getAdapter } from '../../config/dataSource';
import type { DateRange, FirmSelection } from '../../types';

export interface BookRef { key: string; firm: string; from: string; to: string }
export interface BookReply { ok: boolean; books: BookRef[]; key: string; firm: string; period: { from: string; to: string } }

export interface TbAll { companies: { key: string; firm: string; dr: number; cr: number; balanced: boolean; stockClosing: number }[] }
export interface PlFigures { sales: number; purchases: number; gross: number; indirectExpenses: number; indirectIncomes: number; net: number; grossPct: number | null; netPct: number | null; interFirmSales: number }
export interface PlAll { companies: (PlFigures & { key: string; firm: string; stockKnown: boolean })[]; total: Omit<PlFigures, 'gross' | 'net'> & { gross: number | null; net: number | null; stockMixed?: boolean } }
export interface GstAll { companies: { key: string; firm: string; outTaxable: number; output: number; input: number; net: number }[] }

export interface TbLedger { name: string; group: string; opening: number; debit: number; credit: number; closing: number; dr: number; cr: number; tally: number | null }
export interface TbGroup { group: string; opening: number; debit: number; credit: number; closing: number; dr: number; cr: number; count: number; tally: number | null; ledgers: TbLedger[] }
export interface TbLine { group: string; note: string; closing: number; dr: number; cr: number }
export interface TrialBalanceReply extends BookReply {
  bookFrom: string; bookTo: string;
  groups: TbGroup[]; lines: TbLine[];
  totals: { dr: number; cr: number; debit: number; credit: number };
  balanced: boolean;
  stock: { opening: number; closing: number };
  tally: { asOf: string; lines: { group: string; closing: number; dr: number; cr: number }[] };
  all?: TbAll;
  unbalanced: { voucherId: number; date: string; voucherNo: string; voucherType: string; party: string; difference: number }[];
}

export interface PlLedger { name: string; group: string; debit: number; credit: number; amount: number }
export interface PlGroup { group: string; side: 'income' | 'expense'; amount: number; count: number; ledgers: PlLedger[] }
export interface ProfitLossReply extends BookReply {
  bookFrom: string; bookTo: string;
  sales: number; directIncomes: number; purchases: number; directExpenses: number; indirectExpenses: number; indirectIncomes: number;
  openingStock: number; closingStock: number; interFirmSales: number;
  costOfGoods: number; gross: number; net: number; grossPct: number | null; netPct: number | null; expensePct: number | null;
  stockKnown: boolean; stockAtBookStart: number | null; stockAtLastSync: number | null;
  groups: PlGroup[];
  all?: PlAll;
}

export interface GstAmounts { count: number; taxable: number; cgst: number; sgst: number; igst: number; cess: number; tax: number; value: number }
export interface GstRateRow { rate: number | null; label: string; taxable: number; cgst: number; sgst: number; igst: number; cess: number; tax: number }
export interface GstMonth {
  month: string; outTaxable: number; inTaxable: number;
  outCgst: number; outSgst: number; outIgst: number; outCess: number; outTax: number;
  inCgst: number; inSgst: number; inIgst: number; inCess: number; inTax: number; net: number;
}
export interface GstSummaryReply extends BookReply {
  rows: (GstAmounts & { kind: string; label: string; side: 'out' | 'in' })[];
  output: GstAmounts; input: GstAmounts;
  net: { cgst: number; sgst: number; igst: number; cess: number; tax: number };
  byRate: { out: GstRateRow[]; in: GstRateRow[] };
  months: GstMonth[];
  interFirm: GstAmounts;
  notClear: number; setoffs: number;
  all?: GstAll;
}
export interface GstParty {
  party: string; gstin: string; state: string; stateCode: string; bills: number; notes: number;
  taxable: number; cgst: number; sgst: number; igst: number; cess: number; tax: number; value: number;
  interFirm: boolean; checks: string[];
}
export interface GstPartiesReply extends BookReply { homeStateCode: string; b2b: GstParty[]; b2c: GstParty[]; totals: { b2b: GstAmounts; b2c: GstAmounts }; problems: number }
export interface GstBill {
  voucherId: number; date: string; voucherNo: string; voucherType: string; kind: string; party: string; gstin: string; rate: string;
  taxable: number; cgst: number; sgst: number; igst: number; cess: number; tax: number; value: number;
}
export interface GstBillsReply extends BookReply { side: 'out' | 'in'; rows: GstBill[] }
export interface HsnRow {
  hsn: string; description: string; source: 'master' | 'bills' | 'none'; quantity: string; rate: string; items: number; bills: number;
  taxable: number; cgst: number; sgst: number; igst: number; cess: number; tax: number; value: number;
}
export interface HsnReply extends BookReply { side: 'out' | 'in'; rows: HsnRow[]; total: GstAmounts; withHsnTaxable: number; hsnStillToRead: number; hsnReading?: boolean }

function params(firm: FirmSelection, book: string, range: DateRange | null, extra: Record<string, string> = {}) {
  const p: Record<string, string> = { firm };
  if (book) p.book = book;
  if (range) { p.from = range.from; p.to = range.to; }
  for (const [k, v] of Object.entries(extra)) if (v) p[k] = v;
  return p;
}

export const accountsRepo = {
  trialBalance: (firm: FirmSelection, book: string, range: DateRange | null) =>
    getAdapter().get<TrialBalanceReply>('/accounts/trial-balance', params(firm, book, range)),
  profitLoss: (firm: FirmSelection, book: string, range: DateRange | null) =>
    getAdapter().get<ProfitLossReply>('/accounts/profit-loss', params(firm, book, range)),
  gst: (firm: FirmSelection, book: string, range: DateRange | null) =>
    getAdapter().get<GstSummaryReply>('/accounts/gst', params(firm, book, range)),
  gstParties: (firm: FirmSelection, book: string, range: DateRange | null) =>
    getAdapter().get<GstPartiesReply>('/accounts/gst/parties', params(firm, book, range)),
  gstBills: (firm: FirmSelection, book: string, range: DateRange | null, side: 'out' | 'in', party = '') =>
    getAdapter().get<GstBillsReply>('/accounts/gst/bills', params(firm, book, range, { side, party })),
  gstHsn: (firm: FirmSelection, book: string, range: DateRange | null, side: 'out' | 'in') =>
    getAdapter().get<HsnReply>('/accounts/gst/hsn', params(firm, book, range, { side })),
};
