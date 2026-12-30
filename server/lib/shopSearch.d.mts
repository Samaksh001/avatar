// Types for shopSearch.mjs, which the shop app's search boxes run too.
export interface ShopIndex<T> { rows: { item: T }[] }
export interface ShopFound<T> { hits: T[]; total?: number; kind: 'all' | 'size' | 'close' | 'none'; read: Record<string, string>; unknown: string[]; words: string[]; missingSize?: string[] }
export function shopTokens(text: string): string[];
export function slips(a: string, b: string, max: number): number;
export function shopIndex<T>(items: T[], extra?: ((i: T) => string) | null): ShopIndex<T>;
export function shopSearch<T>(index: ShopIndex<T>, text: string | string[], opts?: { limit?: number; drop?: string[] }): ShopFound<T>;
