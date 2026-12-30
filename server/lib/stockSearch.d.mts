// Types for stockSearch.mjs, which the retailer order page also runs in the
// browser so its search ranks exactly like the app's product boxes.
export interface StockSearchRow { name: string; group?: string; closingQty?: number }
export interface StockSearchMeta { aliases?: string; stockGroupPath?: string }
export function rankStockSearch<T extends StockSearchRow>(
  rows: T[],
  query: string,
  options?: { metaOf?: (row: T) => StockSearchMeta | null | undefined; limit?: number; keepUnmatched?: boolean },
): T[];
export function mergeStockSearchResults<T extends StockSearchRow>(results: { rows?: T[] }[], query: string): { rows: T[] };
