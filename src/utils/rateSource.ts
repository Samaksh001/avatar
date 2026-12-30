
export type RateSource =
  | 'tally_price_level'
  | 'last_billed_rate'
  | 'default_price_list'
  | 'default_price_list_no_level_rate'
  | 'recent_billed_rate'
  | string;

export function rateSourceLabel(rate: number | null | undefined, source?: RateSource | null, level?: string | null): string {
  if (!(Number(rate) > 0)) return 'no rate yet';
  switch (source) {
    case 'tally_price_level': return level ? `their rate (${level})` : 'their rate';
    case 'last_billed_rate': return 'their last bill';
    case 'recent_billed_rate': return 'another shop’s bill, check';
    default: return 'list rate less GST';
  }
}

export const paise = (n: number | null | undefined): number => Math.round((Number(n) || 0) * 100) / 100;

export interface ShopRate { rate: number; src: string | null; level: string | null }
type BatchRow = { price?: { sellingPrice: number | null } | null; retailerPrice?: { rate: number; priceLevel: string | null; source: string | null } | null };

export function shopRateOf(row: BatchRow | null | undefined): ShopRate {
  const own = row?.retailerPrice;
  if (own && Number(own.rate) > 0) return { rate: paise(own.rate), src: own.source, level: own.priceLevel };
  const list = Number(row?.price?.sellingPrice) || 0;
  return list > 0 ? { rate: paise(list), src: 'default_price_list', level: null } : { rate: 0, src: null, level: null };
}
